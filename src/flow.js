const flow = document.querySelector('[data-flow]');
const board = flow.querySelector('.flow-board');
const scroll = flow.querySelector('.flow-scroll');
const nodes = new Map(Array.from(flow.querySelectorAll('[data-flow-node]'), link => [link.dataset.flowNode, link]));
const edges = Array.from(flow.querySelectorAll('[data-flow-edge]'));
const outgoing = new Map();
const incoming = new Map();
for (const { dataset: { from, to } } of edges) {
  outgoing.set(from, (outgoing.get(from) ?? 0) + 1);
  incoming.set(to, (incoming.get(to) ?? 0) + 1);
}
let selected = flow.querySelector('[aria-current="true"]');
let hovered;
let focused;

function drawEdges() {
  const rect = board.getBoundingClientRect();
  for (const edge of edges) {
    const { from: source, to: target } = edge.dataset;
    const from = nodes.get(source).getBoundingClientRect();
    const to = nodes.get(target).getBoundingClientRect();
    const start = from.right - rect.left;
    const end = to.left - rect.left - 2;
    // Split near the source and join near the destination so each branch
    // has a distinct label alongside its own card.
    const joins = incoming.get(target) > 1;
    const splits = outgoing.get(source) > 1 && !joins;
    const middle = start + (end - start) * (splits ? .1 : joins ? .9 : .5);
    const top = from.top - rect.top + 20;
    const bottom = to.top - rect.top + 30;
    const [path, label] = edge.children;
    path.setAttribute('d', `M ${start} ${top} H ${middle} V ${bottom} H ${end} m -6 -4 l 6 4 -6 4`);
    label.setAttribute('x', (start + end) / 2);
    label.setAttribute('y', (splits ? bottom : joins ? top : Math.min(top, bottom)) - 9);
  }
  flow.dataset.edgesReady = '';
}

function highlight() {
  const active = hovered ?? focused ?? selected;
  const route = new Set(active.dataset.routeNodes.split(' '));
  const routeEdges = new Set(active.dataset.routeEdges.split(' '));
  for (const [id, link] of nodes) {
    link.classList.toggle('on-route', route.has(id));
    link.classList.toggle('route-focus', link === active);
  }
  for (const edge of edges) {
    const relevant = routeEdges.has(edge.dataset.flowEdge);
    edge.classList.toggle('on-route', relevant);
    if (relevant) edge.parentElement.append(edge);
  }
}

function select(link) {
  const previous = selected;
  selected = link;
  previous.removeAttribute('aria-current');
  previous.setAttribute('aria-expanded', 'false');
  document.getElementById(previous.getAttribute('aria-controls')).hidden = true;
  link.setAttribute('aria-current', 'true');
  link.setAttribute('aria-expanded', 'true');
  document.getElementById(link.getAttribute('aria-controls')).hidden = false;
  highlight();
  drawEdges();
}

function reveal(link) {
  const view = scroll.getBoundingClientRect();
  const rect = link.getBoundingClientRect();
  if (rect.right > view.right || rect.left < view.left) {
    scroll.scrollBy({ left: rect.left - view.left - 12, behavior: 'instant' });
  }
}

for (const link of nodes.values()) {
  link.addEventListener('pointerenter', event => {
    if (event.pointerType === 'touch') return;
    hovered = link;
    highlight();
  });
  link.addEventListener('pointerleave', () => {
    hovered = undefined;
    highlight();
  });
  link.addEventListener('focus', () => {
    if (link.matches(':focus-visible')) hovered = undefined;
    focused = link;
    highlight();
  });
  link.addEventListener('blur', () => {
    focused = undefined;
    highlight();
  });
  link.addEventListener('click', event => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey ||
        flow.hasAttribute('data-flow-limited')) return;
    event.preventDefault();
    if (location.href !== link.href) history.pushState(null, '', link.href);
    select(link);
  });
}

window.addEventListener('popstate', () => {
  const id = new URL(location.href).searchParams.get('node');
  hovered = undefined;
  select(nodes.get(id) ?? nodes.get(flow.dataset.defaultNode));
  if (focused) selected.focus({ preventScroll: true });
  reveal(selected);
});

new ResizeObserver(drawEdges).observe(board);
let viewportWidth = scroll.clientWidth;
new ResizeObserver(() => {
  if (viewportWidth === scroll.clientWidth) return;
  viewportWidth = scroll.clientWidth;
  reveal(focused ?? selected);
}).observe(scroll);
select(selected);
reveal(selected);
