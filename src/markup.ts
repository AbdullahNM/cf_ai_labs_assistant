import MarkdownIt from 'markdown-it';

const markdown = new MarkdownIt({ html: false, linkify: false }).disable('image');
const validateLink = markdown.validateLink.bind(markdown);
markdown.validateLink = url => !/^(?:data:|\/\/)/i.test(url.trim()) && validateLink(url);
const renderLink = markdown.renderer.rules.link_open;
markdown.renderer.rules.link_open = (tokens, index, options, env, renderer) => {
  const token = tokens[index];
  const href = String(token.attrGet('href') ?? '');
  const concept = /^\.\/([a-z0-9-]+)\.md$/.exec(href)?.[1];
  if (env?.documentation && concept) token.attrSet('href', conceptPath(concept));
  return renderLink
    ? renderLink(tokens, index, options, env, renderer)
    : renderer.renderToken(tokens, index, options);
};

export function conceptPath(id: string) {
  return id === 'getting-started' ? '/guide' : '/labs/' + encodeURIComponent(id);
}

export function renderMarkdown(input: string, documentation = false) {
  return markdown.render(input, { documentation });
}

export function splitDocument(input: string) {
  const tokens = markdown.parse(input, {});
  const index = tokens.findIndex(token => token.type === 'ordered_list_open' && token.level === 0);
  const range = tokens[index]?.map;
  if (!range) return { steps: input, details: '' };

  const lines = input.split(/\r?\n/);
  const precedingHeading = tokens[index - 3];
  const detailsBefore = precedingHeading?.type === 'heading_open' && precedingHeading.map
    ? precedingHeading.map[0]
    : range[0];
  const before = lines.slice(0, detailsBefore).join('\n').trim();
  const after = lines.slice(range[1]).join('\n').trim();
  return {
    steps: lines.slice(...range).join('\n').trim(),
    details: [before, after].filter(Boolean).join('\n\n'),
  };
}

export function escapeHtml(input: string) {
  return markdown.utils.escapeHtml(input);
}
