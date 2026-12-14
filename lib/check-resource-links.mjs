import { Parser } from 'commonmark';

// Match the number first, then classify its immediate prefix. A bare #N can
// identify either an issue or a PR because they share a repository sequence.
const numbers = /#(\d+)\b|\b(issue|pr|pull request|project|view) +(\d+)\b/gi;
const slug = /(?:^|\s)([\w-]+\/[\w.-]+)$/;
const same = (a, b) => a?.toLowerCase() === b?.toLowerCase();

function targetError(label, destination, repository) {
  let url;
  try { url = new URL(destination); } catch { return 'Expected an absolute HTTPS link.'; }
  if (url.protocol !== 'https:' || url.username || url.password || !/^https:\/\//i.test(destination)) {
    return 'Unsafe link. Use HTTPS without embedded credentials.';
  }
  if (!label.trim() || /^https?:\/\//i.test(label.trim())) return 'Use a descriptive link label.';
  // Titles may quote other issues. Validate the identity preceding the title.
  const identity = label.split(' — ')[0].trim();
  const path = url.pathname.replace(/\/$/, '');
  const project = /^\/(?:orgs|users)\/([^/]+)\/projects\/(\d+)(?:\/views\/(\d+))?$/.exec(path);
  const item = /^\/([^/]+\/[^/]+)\/(issues|pull|actions\/runs)\/(\d+)$/.exec(path);
  const github = url.origin === 'https://github.com';
  if (slug.test(identity) && !identity.includes(' ') && (!github || !same(path, '/' + identity))) {
    return 'Repository label and URL disagree.';
  }
  for (const match of identity.matchAll(numbers)) {
    const id = match[1] || match[3];
    const before = identity.slice(0, match.index).trimEnd();
    const kind = (match[2] || /\b(project|view|run)$/i.exec(before)?.[1])?.toLowerCase();
    if (!github || !/^[1-9]\d*$/.test(id)) return 'Expected a canonical GitHub resource URL and positive number.';
    if (kind === 'project' || kind === 'view') {
      if (!project || project[kind === 'view' ? 3 : 2] !== id) return 'Project or view number and URL disagree.';
      const owner = /^([\w-]+) Project #/i.exec(identity)?.[1];
      if (owner && !same(owner, project[1])) return 'Project owner and URL disagree.';
      continue;
    }
    const prefix = before.replace(/\s+run$/i, '');
    const repo = slug.exec(prefix)?.[1] || repository;
    const type = match[2] || /\b(pr|pull request|issue|run)(?:\s+[\w-]+\/[\w.-]+)?$/i.exec(before)?.[1];
    const route = type && ({ pr: 'pull', 'pull request': 'pull', issue: 'issues', run: 'actions/runs' })[type.toLowerCase()];
    if (!item || item[3] !== id || (route ? item[2] !== route : item[2] === 'actions/runs')) {
      return 'Issue, PR or run kind or number and URL disagree.';
    }
    if (repo && !same(repo, item[1])) return 'Repository and URL disagree. Qualify cross-repository references.';
  }
}

// CommonMark supplies block locations. Track line breaks within paragraphs,
// joining emphasis and escaped punctuation before inspecting visible text.
export function checkResourceLinks(markdown, { repository } = {}) {
  const walker = new Parser().parse(markdown).walker();
  const diagnostics = [];
  let line = 1, prose = '', link;
  function flush() {
    for (const match of prose.matchAll(numbers)) {
      diagnostics.push({ line, message: 'Missing resource hyperlink for ' + match[0] + '.' });
    }
    if (/\bhttps?:\/\//i.test(prose)) diagnostics.push({ line, message: 'Replace bare URL with a descriptive Markdown link.' });
    prose = '';
  }
  for (let event; (event = walker.next());) {
    const { node, entering } = event;
    if (node.type === 'paragraph' || node.type === 'heading') {
      if (entering) line = node.sourcepos[0][0];
      else flush();
    } else if (node.type === 'link' || node.type === 'image') {
      if (entering) {
        if (link) {
          diagnostics.push({ line, message: 'Use separate image and link destinations in reports.' });
          continue;
        }
        const prefix = /\b(PR|issue|pull request|project|view) +$/i.exec(prose)?.[0] || '';
        flush();
        link = { node, line, label: prefix };
      } else if (node === link?.node) {
        const message = targetError(link.label, node.destination, repository);
        if (message) diagnostics.push({ line: link.line, message });
        link = undefined;
      }
    } else if (node.type === 'softbreak' || node.type === 'linebreak') {
      if (link) link.label += ' ';
      else flush();
      line++;
    } else if (node.type === 'text' || node.type === 'code') {
      if (link) link.label += node.literal;
      else prose += node.type === 'code' ? ' ' : node.literal;
    } else if (node.type === 'html_block' || node.type === 'html_inline') {
      diagnostics.push({ line: node.sourcepos?.[0][0] ?? line, message: 'Use Markdown instead of raw HTML in reports.' });
    }
  }
  return diagnostics;
}
