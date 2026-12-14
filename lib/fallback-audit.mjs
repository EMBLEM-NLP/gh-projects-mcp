import { logEvent } from './request-log.mjs';

// Only fixed identifiers may reach stderr. Never export a board URL, owner,
// query, credentials, response body, or the arguments to a requested write.
const operations = {
  groupBy: [28,'existing-view-grouping'],
  autoadd: [18,'workflow-authoring'],
  hierarchy: [28,'view-hierarchy'],
  sortEdit: [28,'existing-view-sort'],
};
export function reportFallback(operation, options) {
  if (!Object.hasOwn(operations,operation)) throw new Error('Unknown browser fallback.');
  const [issue, gap] = operations[operation];
  logEvent({event:'browser_fallback_required',operation,gap,reason:'unsupported_api_operation',
    tracking:'https://github.com/EMBLEM-NLP/gh-projects-mcp/issues/'+issue}, options);
}
