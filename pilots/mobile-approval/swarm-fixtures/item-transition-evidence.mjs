// Offline, decoded synthetic observations only. A match describes membership
// and selected content, never provenance, authority, execution or causation.
import { isDeepStrictEqual as same, types } from 'node:util';
import { compareInventory } from '../private-export-inventory.mjs';

function check(ok) {
  if (!ok) throw Error('Incomplete transition evidence');
}
function exact(o, names) {
  const keys = names.split(' ');
  check(o && typeof o === 'object' && !types.isProxy(o) &&
    Object.getPrototypeOf(o) === Object.prototype && Reflect.ownKeys(o).length === keys.length &&
    keys.every(k => {
      const d = Object.getOwnPropertyDescriptor(o,k);
      return d?.enumerable && Object.hasOwn(d,'value');
    }));
}
const valid = (pattern,x) => typeof x === 'string' && pattern.test(x);
const unknown = {kind:'UNKNOWN',membership:'UNKNOWN',underlying:'UNKNOWN'};

// Target scope is identical on both sides except for the pinned updatedAt.
// Reads may share a source second only with strictly ordered distinct samples
// and a complete structural difference. Equal source timestamps alone prove nothing.
export function compareItemTransition(target, before, after) {
  try {
    exact(target,'scope beforeUpdatedAt afterUpdatedAt action itemId content');
    const {scope,beforeUpdatedAt,afterUpdatedAt,action,itemId,content} = target;
    exact(scope,'owner organizationId projectId number repositories');
    check(valid(/^O_[A-Za-z0-9_-]+$/,scope.organizationId) &&
      valid(/^PVTI_[A-Za-z0-9_-]+$/,itemId) && ['archive','remove'].includes(action));
    const archive = action === 'archive';
    const draft = content?.type === 'DRAFT_ISSUE';
    exact(content,draft ? 'type id title' : 'type id title repository number state url');
    const prefix = {DRAFT_ISSUE:'DI_',ISSUE:'I_',PULL_REQUEST:'PR_'};
    check(typeof content.type === 'string' && Object.hasOwn(prefix,content.type) &&
      valid(/^[A-Za-z0-9_-]+$/,content.id) && content.id.startsWith(prefix[content.type]) &&
      content.id.length > prefix[content.type].length);
    if (!draft) {
      exact(content.repository,'id nameWithOwner');
      check(scope.repositories.some(r => same(r,content.repository)) &&
        content.url === 'https://github.com/'+content.repository.nameWithOwner+
          (content.type === 'ISSUE'?'/issues/':'/pull/')+content.number);
    }
    check(typeof beforeUpdatedAt === 'string' && typeof afterUpdatedAt === 'string' &&
      beforeUpdatedAt <= afterUpdatedAt);
    const ids = new Set(), pages = new Set();
    let last = -Infinity;
    function sample(read, sourceTime) {
      exact(read,'observationId observedAt value');
      const {observationId,observedAt} = read;
      check(valid(/^[a-zA-Z0-9_-]{1,128}$/,observationId) && !ids.has(observationId) &&
        typeof observedAt === 'string');
      const ms = Date.parse(observedAt);
      check(new Date(ms).toISOString() === observedAt && ms > last && ms >= Date.parse(sourceTime));
      last = ms;
      ids.add(observationId);
      return read.value;
    }
    function observe(side, updatedAt) {
      exact(side,'first second projection underlying');
      const first = sample(side.first,updatedAt), second = sample(side.second,updatedAt);
      for (const transcript of [first,second]) {
        exact(transcript,'preflight pages elapsedMs');
        check(!pages.has(transcript.pages));
        pages.add(transcript.pages);
      }
      const summary = compareInventory({...scope,updatedAt},first,second,side.projection);
      check(summary.kind === 'SYNTHETIC_MATCH');
      if (draft) check(side.underlying === null);
      else {
        const record = sample(side.underlying,updatedAt);
        exact(record,'complete content');
        check(record.complete === true && same(record.content,content));
      }
      return JSON.parse(side.projection);
    }
    const initial = observe(before,beforeUpdatedAt);
    // Project updatedAt has second precision. A later before-read disproves
    // even an otherwise consistent same-second transition.
    check(last < Date.parse(afterUpdatedAt) + 1000);
    const final = observe(after,afterUpdatedAt);
    const rows = initial.items.nodes;
    const index = rows.findIndex(r => r.id === itemId);
    check(index >= 0);
    const row = rows[index], c = row.content;
    check(row.type === content.type && c.id === content.id && c.title === content.title &&
      row.isArchived === !archive);
    if (!draft) check(c.number === content.number && c.url === content.url && c.state === content.state);

    // Compare complete normalized projections, preserving all selected controls
    // and peer order. Inventory validation already reconciled both archive totals.
    initial.project.updatedAt = afterUpdatedAt;
    if (archive) row.isArchived = true;
    else {
      check(!final.items.nodes.some(r => r.id === itemId || r.content.id === content.id));
      rows.splice(index,1);
      initial.items.totalCount--;
    }
    check(same(initial,final));
    if (draft && !archive) return {...unknown,membership:'REMOVED'};
    return {kind:'MATCH',membership:archive?'ARCHIVED':'REMOVED',
      underlying:draft?'DRAFT_RETAINED':'RECORD_RETAINED'};
  } catch {
    return {...unknown};
  }
}
