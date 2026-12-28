// Disconnected comparison of two supplied observations. No transport, write,
// approval or causal attribution. The caller supplies independent expectations.
import { types } from 'node:util';

const query = `query TemplateEvidence($owner: String!, $number: Int!) {
  organization(login: $owner) {
    id login
    projectV2(number: $number) {
      id number url title public closed createdAt updatedAt template
      owner { __typename ... on Organization { id login } }
    }
  }
}`;

function requireValid(ok) {
  if (!ok) throw new Error('Invalid template evidence');
}

// Only decoded JSON records, including null-prototype GraphQL responses.
// Never invoke untrusted getters, proxy traps or coercions.
function exact(record, names) {
  requireValid(record !== null && typeof record === 'object' && !types.isProxy(record) &&
    !Array.isArray(record) && [null, Object.prototype].includes(Object.getPrototypeOf(record)) &&
    Reflect.ownKeys(record).length === names.length && names.every(name => {
      const d = Object.getOwnPropertyDescriptor(record, name);
      return d?.enumerable && Object.hasOwn(d, 'value');
    }));
}

function timestamp(value) {
  requireValid(typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value));
  const ms = Date.parse(value);
  requireValid(Number.isFinite(ms) && new Date(ms).toISOString() ===
    (value.length === 20 ? value.slice(0, -1) + '.000Z' : value));
  return ms;
}

export function templateEvidence(target) {
  exact(target, ['owner', 'ownerId', 'projectId', 'number', 'url', 'title', 'public', 'closed',
    'createdAt', 'beforeUpdatedAt', 'afterUpdatedAt', 'beforeTemplate', 'afterTemplate']);
  const { owner, ownerId, projectId, number, url, title, public: isPublic, closed, createdAt,
    beforeUpdatedAt, afterUpdatedAt, beforeTemplate, afterTemplate } = target;
  requireValid(typeof owner === 'string' && /^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$/i.test(owner) &&
    typeof ownerId === 'string' && /^O_[a-zA-Z0-9_-]+$/.test(ownerId) &&
    typeof projectId === 'string' && /^PVT_[a-zA-Z0-9_-]+$/.test(projectId) &&
    Number.isInteger(number) && number > 0 && number <= 2147483647 &&
    url === `https://github.com/orgs/${owner}/projects/${number}` &&
    typeof title === 'string' && title.trim().length > 0 &&
    [isPublic, closed, beforeTemplate, afterTemplate].every(v => typeof v === 'boolean') &&
    beforeTemplate !== afterTemplate && timestamp(createdAt) <= timestamp(beforeUpdatedAt) &&
    timestamp(beforeUpdatedAt) < timestamp(afterUpdatedAt));

  function matches(response, updatedAt, template) {
    exact(response, ['data']);
    exact(response.data, ['organization']);
    const org = response.data.organization;
    exact(org, ['id', 'login', 'projectV2']);
    const p = org.projectV2;
    exact(p, ['id', 'number', 'url', 'title', 'public', 'closed', 'createdAt', 'updatedAt', 'template', 'owner']);
    exact(p.owner, ['__typename', 'id', 'login']);
    return org.id === ownerId && org.login === owner && p.owner.__typename === 'Organization' &&
      p.owner.id === ownerId && p.owner.login === owner && p.id === projectId &&
      p.number === number && p.url === url && p.title === title && p.public === isPublic &&
      p.closed === closed && p.createdAt === createdAt && p.updatedAt === updatedAt && p.template === template;
  }

  function compare(before, after) {
    try {
      if (matches(before, beforeUpdatedAt, beforeTemplate) &&
          matches(after, afterUpdatedAt, afterTemplate)) return 'MATCH';
    } catch { /* Unknown includes partial, malformed and unsupported observations. */ }
    return 'UNKNOWN';
  }
  return Object.freeze({ query, variables: Object.freeze({ owner, number }), compare });
}
