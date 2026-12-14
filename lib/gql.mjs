/**
 * Shared GitHub backend compatibility utilities.
 *
 * Existing tool code still imports `gh()` / `gql()` from this module. Those
 * functions now delegate to a selected backend so the MCP can keep its public
 * tool contracts while the implementation migrates away from a mandatory local
 * `gh` binary.
 */

import { createBackend } from './github-backend.mjs';
import { handleProjectApiCompat } from './project-api-compat.mjs';
import { handleIssueApiCompat } from './issue-api-compat.mjs';
import { getRequestBackend } from './request-context.mjs';

let backend = createBackend();

/**
 * The backend that should service the current call: a request-scoped
 * backend bound by `withRequestBackend` (lib/request-context.mjs — used by
 * the HTTP transport so each request uses its own Authorization-header
 * credential) when one is active, otherwise the process-wide backend
 * selected from env at startup (the stdio path, unchanged).
 */
export function activeBackend() {
  return getRequestBackend() ?? backend;
}

/** Return the currently active backend's capability summary. */
export function backendCapabilities() {
  return activeBackend().capabilities();
}

/** Test hook for dependency injection without mutating process.env. */
export function setBackendForTests(nextBackend) {
  backend = nextBackend;
}

/** Restore environment-based backend selection after a test. */
export function resetBackendForTests() {
  backend = createBackend();
}

/**
 * Run one GraphQL query through the selected backend.
 * @param {string} query
 * @param {...string} extra gh-compatible -f/-F variable arguments
 * @returns {object}
 */
export function gql(query, ...extra) {
  return activeBackend().gql(query, ...extra);
}

/**
 * Paginate a GraphQL query that uses cursor-based pagination.
 *
 * @param {(afterClause: string) => string} makeQuery
 * @param {(data: object) => { nodes: any[], pageInfo: { hasNextPage: boolean, endCursor: string } }} getPage
 * @returns {any[]} All nodes across all pages.
 */
export function gqlAll(makeQuery, getPage) {
  const items = [];
  let cursor = null;
  let hasNext = true;
  while (hasNext) {
    const afterClause = cursor ? `, after: "${cursor}"` : '';
    const result = gql(makeQuery(afterClause));
    const page = getPage(result.data);
    items.push(...(page.nodes ?? []));
    hasNext = page.pageInfo?.hasNextPage ?? false;
    cursor = page.pageInfo?.endCursor ?? null;
  }
  return items;
}

/**
 * Run a gh-compatible operation through the selected backend.
 *
 * Project and issue commands that have been migrated to direct API operations
 * are handled by small compatibility modules before falling through to the
 * backend's generic gh compatibility layer.
 */
export function gh(...args) {
  const active = activeBackend();
  if (active.kind === 'github-api') {
    const projectResult = handleProjectApiCompat(active, args);
    if (projectResult) return projectResult;
    const issueResult = handleIssueApiCompat(active, args);
    if (issueResult) return issueResult;
  }
  return active.gh(...args);
}
