// Read-only recovery for one exact single-select field after lost acknowledgement.
// Deliberately not a mutation retry: an observed value is not causal proof that
// the previous call applied, and no outcome authorizes a replay.
const MAX_FIELDS = 1000;
const MAX_PAGES = 10;
const nonempty = value => typeof value === 'string' && value.length > 0;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function targetFrom(args) {
  if (!object(args) ||
    !['owner', 'projectId', 'itemId', 'fieldId', 'optionId'].every(k => nonempty(args[k])) ||
    !Number.isSafeInteger(args.number) || args.number < 1 || args.number > 2147483647) {
    throw new TypeError('A complete Project, item, field and desired single-select option identity is required.');
  }
  return Object.freeze({owner:args.owner, number:args.number, projectId:args.projectId,
    itemId:args.itemId, fieldId:args.fieldId, optionId:args.optionId});
}

function parsed(result) {
  if (!object(result) || result.isError || result.content?.length !== 1 ||
    result.content[0]?.type !== 'text' || typeof result.content[0].text !== 'string') {
    throw new Error('Unverified result.');
  }
  return JSON.parse(result.content[0].text);
}

// Accepts the same authenticated SDK client (including a freshly reconnected
// instance after restart) and the immutable identity of the earlier write.
// Does not accept credentials, callbacks that mutate, or retry instructions.
export async function reconcileProjectItemSingleSelect(client, args) {
  const target = targetFrom(args);
  const {owner, number, projectId, itemId, fieldId, optionId} = target;
  const receipt = (outcome, reason, details = {}) => Object.freeze({
    operation:'single-select-state-readback', target, outcome, reason,
    replayPermitted:false, writeAttributionVerified:false, ...details,
  });
  let scope;
  try {
    scope = parsed(await client.call('gh_project_item_scope', {owner, number, projectId, itemId, fieldId}));
  } catch {
    return receipt('unknown','scope-unavailable');
  }
  if (!object(scope) || typeof scope.owner !== 'string' || scope.owner.toLowerCase() !== owner.toLowerCase() ||
    scope.number !== number || scope.projectId !== projectId || scope.itemId !== itemId || scope.fieldId !== fieldId) {
    return receipt('unknown','scope-mismatch');
  }

  const ids = new Set(), cursors = new Set();
  let next, seen = 0, expectedTotal, expectedUpdatedAt, targetValue;
  for (let pageIndex = 0; pageIndex < MAX_PAGES; pageIndex++) {
    let page;
    try {
      page = parsed(await client.call('gh_project_item_list',{
        owner,number,itemId,fieldValuesPageSize:100,
        ...(next === undefined ? {} : {fieldValuesContinuation:next}),
      }));
    } catch {
      return receipt('unknown','field-read-unavailable');
    }
    if (!object(page) || page.projectId !== projectId || page.itemId !== itemId ||
      page.isArchived !== false || !nonempty(page.itemUpdatedAt) || !Array.isArray(page.fieldValues)) {
      return receipt('unknown','field-read-identity-or-archive-mismatch');
    }
    const p = page.fieldValuesPage;
    if (!object(p) || !Number.isSafeInteger(p.totalCount) || p.totalCount < 0 || p.totalCount > MAX_FIELDS ||
      typeof p.hasNextPage !== 'boolean' || p.returnedCount !== page.fieldValues.length ||
      page.fieldValues.length > 100 || p.seenCount !== seen + page.fieldValues.length ||
      (pageIndex > 0 && (expectedTotal !== p.totalCount || expectedUpdatedAt !== page.itemUpdatedAt))) {
      return receipt('unknown','incomplete-or-changed-field-page');
    }
    expectedTotal = p.totalCount;
    expectedUpdatedAt = page.itemUpdatedAt;
    seen = p.seenCount;
    if (seen > expectedTotal || (!p.hasNextPage && seen !== expectedTotal)) {
      return receipt('unknown','incomplete-or-changed-field-page');
    }
    for (const row of page.fieldValues) {
      const id = row?.field?.id;
      if (!nonempty(id) || ids.has(id)) return receipt('unknown','missing-or-duplicate-field');
      ids.add(id);
      if (id === fieldId) {
        if (row.__typename !== 'ProjectV2ItemFieldSingleSelectValue' || !nonempty(row.optionId)) {
          return receipt('unknown','target-field-type-unverified');
        }
        targetValue = row.optionId;
      }
    }
    if (!p.hasNextPage) {
      if (p.continuation !== null || p.nextCursor !== null) {
        return receipt('unknown','unexpected-final-page-cursor');
      }
      const details = {observedOptionId:targetValue ?? null, itemUpdatedAt:expectedUpdatedAt, fieldsVerified:seen};
      if (targetValue === undefined) return receipt('unknown','target-option-not-returned',details);
      return targetValue === optionId
        ? receipt('desired-state-present','exact-option-observed',details)
        : receipt('different','different-option-observed',details);
    }
    if (!nonempty(p.continuation) || p.continuation.length > 8198 || !nonempty(p.nextCursor) ||
      cursors.has(p.continuation) || page.fieldValues.length === 0 || seen >= expectedTotal) {
      return receipt('unknown','incomplete-or-repeated-continuation');
    }
    cursors.add(p.continuation);
    next = p.continuation;
  }
  return receipt('unknown','field-read-budget-exhausted');
}
