// Offline canonicalization only. Identity and existence must come from a trusted
// record. Never infer a repository from the current checkout or an issue title.
function required(value, field) {
  if (typeof value !== 'string' || !value.trim() || /\p{Cc}/u.test(value)) {
    throw new Error(`Expected nonempty ${field} without control characters.`);
  }
  return value;
}

function positive(n, field = 'number') {
  if (!Number.isSafeInteger(n) || n <= 0) throw new Error(`Expected positive integer ${field}.`);
  return n;
}

function encodePath(value, field) {
  return required(value, field).split('/').map(part => {
    if (!part || part === '.' || part === '..' || part.includes('\\')) throw new Error(`Invalid ${field} segment.`);
    return encodeURIComponent(part);
  }).join('/');
}

function encodeRef(ref) {
  const encoded = encodePath(ref, 'ref');
  if (ref.startsWith('-') || ref === '@' || /[ ~^:?*[]|\.\.|@\{|\.$/.test(ref)
    || ref.split('/').some(p => p.startsWith('.') || p.endsWith('.lock'))) {
    throw new Error('Invalid Git ref.');
  }
  return encoded;
}

function target({ kind, owner, repo, ownerType, number, projectNumber, ref, path, url }) {
  if (kind === 'external') {
    if (!/^https:\/\/[^/\\\s]/i.test(required(url, 'url')) || url.includes('\\')) {
      throw new Error('Expected an absolute HTTPS URL.');
    }
    const parsed = new URL(url);
    if (parsed.username || parsed.password) throw new Error('Remove credentials from the URL.');
    return [parsed.href, parsed.hostname];
  }
  if (!/^[a-z0-9_-]+$/i.test(required(owner, 'owner'))) throw new Error('Invalid GitHub owner.');
  if (kind === 'project' || kind === 'view') {
    if (!['org', 'user'].includes(ownerType)) throw new Error('Specify ownerType as org or user.');
    const id = kind === 'view' ? positive(projectNumber, 'projectNumber') : positive(number);
    const base = `https://github.com/${ownerType}s/${owner}/projects/${id}`;
    const label = `${owner} Project #${id}`;
    return kind === 'view' ? [`${base}/views/${positive(number)}`, `${label} View #${number}`] : [base, label];
  }
  if (!/^(?!\.{1,2}$)[a-z0-9_.-]+$/i.test(required(repo, 'repo'))) throw new Error('Invalid GitHub repo.');
  const slug = `${owner}/${repo}`;
  const base = `https://github.com/${slug}`;
  switch (kind) {
    case 'repo': return [base, slug];
    case 'issue': return [`${base}/issues/${positive(number)}`, `${slug}#${number}`];
    case 'pr': return [`${base}/pull/${positive(number)}`, `PR ${slug}#${number}`];
    case 'run': return [`${base}/actions/runs/${positive(number)}`, `${slug} Run #${number}`];
    case 'branch': return [`${base}/tree/${encodeRef(ref)}`, `${slug}@${ref}`];
    case 'commit':
      if (!/^[0-9a-f]{7,40}$/i.test(required(ref, 'ref'))) throw new Error('Expected Git commit SHA in ref.');
      return [`${base}/commit/${ref}`, `${slug}@${ref}`];
    case 'file': return [`${base}/blob/${encodeRef(ref)}/${encodePath(path, 'path')}`, `${slug}/${path}`];
    default: throw new Error('Unsupported resource kind.');
  }
}

export function resolveResource(resource) {
  if (!resource || typeof resource.kind !== 'string') throw new Error('Specify resource kind.');
  const [destination, identity] = target(resource);
  const url = destination.replace(/[()|\x60]/g, char => '%' + char.charCodeAt(0).toString(16).toUpperCase());
  if (resource.kind !== 'external' && resource.url !== undefined
    && resource.url !== destination && resource.url !== url) {
    throw new Error('Supplied URL does not match the canonical GitHub target.');
  }
  const title = resource.title === undefined ? '' : required(resource.title, 'title').trim();
  const label = resource.kind === 'external' && title ? title : identity + (title ? ' — ' + title : '');
  const safe = label.replace(/[\\[\]\x60*_~|<>&]/g, '\\$&');
  return { url, label, markdown: `[${safe}](${url})` };
}
