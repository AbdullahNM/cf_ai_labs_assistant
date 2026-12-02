import type { Concept } from './catalog.ts';
import { conceptPath, escapeHtml } from './markup.ts';

type FlowNode = {
  id: string;
  stage: string;
  title: string;
  shortTitle?: string;
  description: string;
  // Replicas of one logical node share all of its connections.
  replicas?: string[];
};
type FlowEdge = { from: string; to: string; label: string };
type FlowGraph = {
  stages: { id: string; label: string }[];
  nodes: FlowNode[];
  edges: FlowEdge[];
  source?: Pick<Concept, 'id' | 'title'>;
};

const childLimit = 10;
export const accessPathHref = '/access-path';

export function accessPathGraph(source: Concept): FlowGraph {
  // This route illustrates the published Private access lab.
  return {
    source,
    stages: [
      { id: 'client', label: 'Client' },
      { id: 'hostname', label: 'Hostname' },
      { id: 'tunnel', label: 'Tunnel' },
      { id: 'origin', label: 'Origin' },
    ],
    nodes: [
      { id: 'warp-device', stage: 'client', title: 'WARP device', shortTitle: 'WARP',
        description: 'An enrolled device connects through WARP. Access is restricted to approved users.' },
      { id: 'private-hostname', stage: 'hostname', title: 'connect.example.com', shortTitle: 'connect',
        description: 'The sample private hostname is verified over HTTPS from an approved device.' },
      { id: 'cloudflare-tunnel', stage: 'tunnel', title: 'Cloudflare Tunnel', shortTitle: 'Tunnel',
        description: 'The tunnel routes requests for the hostname to the private origin.' },
      { id: 'oci-service', stage: 'origin', title: 'OCI service', shortTitle: 'OCI',
        description: 'The private service hosted on OCI answers requests at the origin.' },
    ],
    edges: [
      { from: 'warp-device', to: 'private-hostname', label: 'HTTPS request' },
      { from: 'private-hostname', to: 'cloudflare-tunnel', label: 'Hostname routing' },
      { from: 'cloudflare-tunnel', to: 'oci-service', label: 'Private origin' },
    ],
  };
}

export function nodeRoute(edges: FlowEdge[], focus: string) {
  const nodes = new Set([focus]);
  const routeEdges = new Set<number>();
  // Traverse each direction independently so a shared ancestor or descendant
  // cannot pull an unrelated sibling branch into the route.
  for (const [start, end] of [['to', 'from'], ['from', 'to']] as const) {
    const pending = new Set([focus]);
    for (const id of pending) {
      edges.forEach((edge, index) => {
        if (edge[start] !== id) return;
        routeEdges.add(index);
        pending.add(edge[end]);
        nodes.add(edge[end]);
      });
    }
  }
  return { nodes: [...nodes], edges: [...routeEdges].sort((a, b) => a - b) };
}

export function visibleGraph(graph: FlowGraph, focus: string) {
  const targets = new Set(graph.edges.map(edge => edge.to));
  const visible = new Set(graph.nodes.filter(node => !targets.has(node.id)).map(node => node.id));
  const focusRoute = new Set(nodeRoute(graph.edges, focus).edges);
  const hiddenChildren = new Map<string, number>();
  const visibleEdges = new Set<number>();

  for (const id of visible) {
    const outgoing = graph.edges.flatMap((edge, index) => edge.from === id ? [index] : []);
    // Reserve room for the route to a deep-linked node before taking other children.
    const ordered = outgoing.sort((a, b) => Number(focusRoute.has(b)) - Number(focusRoute.has(a)));
    if (ordered.length > childLimit) hiddenChildren.set(id, ordered.length - childLimit);
    for (const index of ordered.slice(0, childLimit)) {
      visibleEdges.add(index);
      visible.add(graph.edges[index].to);
    }
  }
  return {
    nodes: graph.nodes.filter(node => visible.has(node.id)),
    edges: graph.edges.filter((_, index) => visibleEdges.has(index)),
    hiddenChildren,
  };
}

export function renderAccessPath(graph: FlowGraph, requested: string | null) {
  const focus = graph.nodes.find(node => node.id === requested)?.id ?? graph.nodes[0].id;
  const { nodes, edges, hiddenChildren } = visibleGraph(graph, focus);
  const titles = new Map(nodes.map(node => [node.id, node.title]));
  const escape = escapeHtml;

  const stages = graph.stages.map(stage => {
    const cards = nodes.filter(node => node.stage === stage.id).map(node => {
      const id = escape(node.id);
      const route = nodeRoute(edges, node.id);
      const selected = node.id === focus;
      const connections = edges.flatMap(edge => {
        if (edge.from === node.id) return [edge.label + ' to ' + titles.get(edge.to) + '.'];
        if (edge.to === node.id) return [edge.label + ' from ' + titles.get(edge.from) + '.'];
        return [];
      });
      return `<li class="flow-card">
        <a id="flow-node-${id}" class="flow-node" href="${accessPathHref}?node=${encodeURIComponent(node.id)}"
          data-flow-node="${id}" data-route-nodes="${escape(route.nodes.join(' '))}" data-route-edges="${route.edges.join(' ')}"
          aria-expanded="${selected}" aria-controls="flow-detail-${id}"${selected ? ' aria-current="true"' : ''}
          aria-describedby="flow-connections-${id}" aria-label="${escape(node.title)}">${node.shortTitle
            ? `<span class="flow-title">${escape(node.title)}</span><span class="flow-short">${escape(node.shortTitle)}</span>`
            : escape(node.title)}</a>
        <span class="flow-visually-hidden" id="flow-connections-${id}">${escape(connections.join(' '))}</span>
      </li>`;
    }).join('');

    return `<li class="flow-stage"><h2>${escape(stage.label)}</h2><ul role="list">${cards}</ul></li>`;
  }).join('');
  const connectors = edges.map((edge, index) => `<g data-flow-edge="${index}" data-from="${escape(edge.from)}" data-to="${escape(edge.to)}">
    <path/><text>${escape(edge.label)}</text>
  </g>`).join('');
  const edgeLabels = edges.map((edge, index) => `<li data-flow-edge-label="${index}">
    <strong>${escape(edge.label)}</strong>
    <span>From ${escape(titles.get(edge.from) ?? '')} to ${escape(titles.get(edge.to) ?? '')}</span>
  </li>`).join('');
  const details = nodes.map(node => {
    const more = hiddenChildren.get(node.id);
    const replicas = node.replicas ?? [];
    return `<section class="flow-detail" id="flow-detail-${escape(node.id)}"${node.id === focus ? '' : ' hidden'}>
      <h2>${escape(node.title)}</h2>
      <p>${escape(node.description)}</p>
      ${more ? `<p>${more} more connections</p>` : ''}
      ${replicas.length ? `<p>${replicas.length} replicas</p>
      <ul>${replicas.slice(0, childLimit).map(replica => `<li>${escape(replica)}</li>`).join('')}</ul>` : ''}
      ${replicas.length > childLimit ? `<p>${replicas.length - childLimit} more replicas</p>` : ''}
    </section>`;
  }).join('');

  return `<section class="flow wrap" aria-label="Access path diagram" data-flow data-default-node="${escape(graph.nodes[0].id)}"${hiddenChildren.size ? ' data-flow-limited' : ''}>
    <p class="flow-instructions">Select a node for details.</p>
    <div class="flow-board">
      <svg class="flow-edges" aria-hidden="true">${connectors}</svg>
      <ol class="flow-stages" role="list">${stages}</ol>
    </div>
    ${details}
    ${edgeLabels ? `<section class="flow-edge-labels" aria-labelledby="flow-connection-heading">
      <h2 id="flow-connection-heading">Connections</h2><ol role="list">${edgeLabels}</ol>
    </section>` : ''}
    ${graph.source ? `<p class="flow-source"><a href="${conceptPath(graph.source.id)}#access-path">Read the ${escape(graph.source.title)}</a></p>` : ''}
    <script type="module" src="/flow.js"></script>
  </section>`;
}
