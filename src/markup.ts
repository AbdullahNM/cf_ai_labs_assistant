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

export function escapeHtml(input: string) {
  return markdown.utils.escapeHtml(input);
}
