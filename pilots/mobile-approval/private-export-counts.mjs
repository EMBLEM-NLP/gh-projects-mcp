// Offline only. No transport, registration, approval or destination authority.
// Bind the separately trusted target before consuming an untrusted GraphQL result.
const query = `query PrivateExportCounts($owner: String!, $number: Int!) {
  organization(login: $owner) {
    login
    projectV2(number: $number) {
      id number public
      fields(first: 1) { totalCount }
      views(first: 1) { totalCount }
      statusUpdates(first: 1) { totalCount }
      items(first: 1, archivedStates: [ARCHIVED, NOT_ARCHIVED]) { totalCount }
    }
  }
}`;
const collections = ['fields', 'views', 'statusUpdates', 'items'];
const integer = n => Number.isSafeInteger(n) && n >= 0 && n <= 2147483647;
function requireValid(ok) {
  if (!ok) throw new Error('Invalid private export count evidence');
}

// Accept plain decoded JSON, including null-prototype GraphQL records.
// Reject partial responses, errors, accessors and additional selections.
function exact(record, keys) {
  requireValid(record !== null && typeof record === 'object' &&
    [Object.prototype, null].includes(Object.getPrototypeOf(record)) &&
    Reflect.ownKeys(record).length === keys.length &&
    keys.every(k => {
      const d = Object.getOwnPropertyDescriptor(record, k);
      return d?.enumerable && Object.hasOwn(d, 'value');
    }));
}

export function privateExportCounts(target) {
  exact(target, ['owner', 'number', 'projectId']);
  const { owner, number, projectId } = target;
  requireValid(typeof owner === 'string' && /^[a-zA-Z0-9_-]+$/.test(owner) &&
    integer(number) && number > 0 &&
    typeof projectId === 'string' && /^PVT_[a-zA-Z0-9_-]+$/.test(projectId));

  function validate(response) {
    exact(response, ['data']);
    exact(response.data, ['organization']);
    const org = response.data.organization;
    exact(org, ['login', 'projectV2']);
    const project = org.projectV2;
    exact(project, ['id', 'number', 'public', ...collections]);
    requireValid(org.login === owner && project.id === projectId &&
      project.number === number && project.public === false);

    const counts = {};
    let rows = 0;
    // Two identity checks and project metadata. This separate preflight
    // is outside the guard. Empty collections still cost one page.
    let projectionRequests = 3;
    for (const key of collections) {
      const connection = project[key];
      exact(connection, ['totalCount']);
      const count = connection.totalCount;
      requireValid(integer(count));
      counts[key] = count;
      rows += count;
      projectionRequests += Math.max(1, count);
    }
    // Counts alone cannot establish byte limits, freshness, or complete inventory.
    return Object.freeze({
      counts: Object.freeze(counts), rows, projectionRequests,
      fitsCountBudget: rows <= 99 && projectionRequests <= 20
    });
  }
  return Object.freeze({ query, variables: Object.freeze({ owner, number }), validate });
}
