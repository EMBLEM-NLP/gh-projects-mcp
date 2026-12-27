// Normalized, fabricated observations only. MATCH proves neither provenance nor
// causation, branch protection, review status, or permission to act.
// Narrow scope: same-repository retained head, no concurrent base movement.
// A draft pair confirms stable identity only (no prior-absence assertion).
// The expected method selects checks. Squash and rebase are indistinguishable
// from these observations, which cannot establish the strategy used.
import { types, isDeepStrictEqual as same } from 'node:util';

function requireEvidence(ok) {
  if (!ok) throw Error('Incomplete evidence');
}
function exact(o, names) {
  const keys = names.split(' ');
  requireEvidence(o && typeof o === 'object' && !types.isProxy(o) && Object.getPrototypeOf(o) === Object.prototype &&
    Reflect.ownKeys(o).length === keys.length && keys.every(k => {
      const d = Object.getOwnPropertyDescriptor(o,k);
      return d?.enumerable && Object.hasOwn(d,'value');
    }));
}
const valid = (pattern,x) => typeof x === 'string' && pattern.test(x);
const oid = x => valid(/^(?!0{40}$)[0-9a-f]{40}$/,x);
const instant = x => valid(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/,x) &&
  !x.startsWith('0000') && new Date(x).toISOString() === x.slice(0,-1)+'.000Z';
const ref = x => valid(/^refs\/heads\/[A-Za-z0-9_][A-Za-z0-9._/-]*$/,x) &&
  !x.includes('..') && x.split('/').every(part => part && !part.startsWith('.') &&
    !part.endsWith('.') && !part.endsWith('.lock'));

export function comparePrEvidence(target, evidence) {
  try {
    exact(target,'repository prId number headRef headSha baseRef baseSha method resultSha');
    const {repository,prId,number,headRef,headSha,baseRef,baseSha,method,resultSha} = target;
    exact(repository,'id nameWithOwner');
    requireEvidence(valid(/^R_[A-Za-z0-9_-]+$/,repository.id) &&
      valid(/^[a-zA-Z0-9]+(?:-[a-zA-Z0-9]+)*\/(?!\.{1,2}$)[a-zA-Z0-9._-]+$/,repository.nameWithOwner) &&
      valid(/^PR_[A-Za-z0-9_-]+$/,prId) && Number.isSafeInteger(number) && number > 0 && number <= 2147483647 &&
      ref(headRef) && ref(baseRef) && headRef !== baseRef &&
      oid(headSha) && oid(baseSha) && headSha !== baseSha);
    const draft = method === 'draft';
    requireEvidence(draft ? resultSha === null :
      ['merge','squash','rebase'].includes(method) && oid(resultSha) &&
      resultSha !== baseSha && resultSha !== headSha);
    const headParent = method === 'merge';
    exact(evidence,'before beforeRefs after afterRefs' +
      (draft ? '' : ' baseAncestry') + (headParent ? ' headAncestry' : ''));

    const seen = new Set();
    let last = '';
    function observation(record, kind, expected) {
      exact(record,'observationId observedAt repository kind value');
      const {observationId,observedAt} = record;
      requireEvidence(valid(/^[a-zA-Z0-9_-]{1,128}$/,observationId) && !seen.has(observationId) &&
        instant(observedAt) && last < observedAt && record.kind === kind);
      seen.add(observationId);
      last = observedAt;
      exact(record.repository,'id nameWithOwner');
      exact(record.value,Object.keys(expected).join(' '));
      requireEvidence(same(record.repository,repository) && same(record.value,expected));
    }
    const refs = {headRef,headSha,baseRef,baseSha};
    const pr = {prId,number,headRepositoryId:repository.id,baseRepositoryId:repository.id,
      ...refs,state:'OPEN',isDraft:draft,mergedAt:null,mergeCommit:null};
    observation(evidence.before,'pullRequest',pr);
    observation(evidence.beforeRefs,'branches',refs);
    if (draft) {
      observation(evidence.after,'pullRequest',pr);
      observation(evidence.afterRefs,'branches',refs);
    } else {
      exact(evidence.after,'observationId observedAt repository kind value');
      exact(evidence.after.value,Object.keys(pr).join(' '));
      const mergedAt = evidence.after.value.mergedAt;
      requireEvidence(instant(evidence.after.observedAt));
      requireEvidence(instant(mergedAt) && last < mergedAt && mergedAt <= evidence.after.observedAt);
      observation(evidence.after,'pullRequest',
        {...pr,state:'MERGED',baseSha:resultSha,mergeCommit:resultSha,mergedAt});
      observation(evidence.afterRefs,'branches',{...refs,baseSha:resultSha});
      const ancestry = sha => ({ancestor:sha,descendant:resultSha,isAncestor:true});
      observation(evidence.baseAncestry,'ancestry',ancestry(baseSha));
      // Rewritten commits do not require the original topic tip as an ancestor.
      if (headParent) observation(evidence.headAncestry,'ancestry',ancestry(headSha));
    }
    return 'MATCH';
  } catch {
    return 'UNKNOWN';
  }
}
