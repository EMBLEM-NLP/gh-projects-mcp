// Disconnected, decoded synthetic JSON only. MATCH describes the supplied
// relationship observations, never their provenance, authorization or cause.
import { isDeepStrictEqual as same, types } from 'node:util';

const identity = '__typename id number url repository { id nameWithOwner }';
export const siblingQuery = `query SiblingPage($id: ID!, $after: String) {
  node(id: $id) { __typename ... on Issue {
    id number url repository { id nameWithOwner }
    subIssues(first: 50, after: $after) {
      totalCount pageInfo { hasNextPage endCursor } nodes { ${identity} }
    }
  } }
}`;
export const parentQuery = `query ReverseParent($id: ID!) {
  node(id: $id) { __typename ... on Issue {
    id number url repository { id nameWithOwner } parent { ${identity} }
  } }
}`;

function check(ok) {
  if (!ok) throw Error('Incomplete relationship evidence');
}
function data(o,k) {
  const d = Object.getOwnPropertyDescriptor(o,k);
  return d?.enumerable && Object.hasOwn(d,'value');
}
function exact(o, names) {
  const keys = names.split(' ');
  check(o !== null && typeof o === 'object' && !types.isProxy(o) &&
    Object.getPrototypeOf(o) === Object.prototype && Reflect.ownKeys(o).length === keys.length &&
    keys.every(k => data(o,k)));
}
function list(values) {
  check(!types.isProxy(values) && Array.isArray(values) &&
    Object.getPrototypeOf(values) === Array.prototype && Reflect.ownKeys(values).length === values.length+1);
  for (let i=0;i<values.length;i++) check(data(values,i));
}
const valid = (x,re) => typeof x === 'string' && re.test(x);
function issue(row) {
  exact(row,'__typename id number url repository');
  exact(row.repository,'id nameWithOwner');
  const {id,nameWithOwner} = row.repository;
  check(row.__typename === 'Issue' && valid(row.id,/^I_[A-Za-z0-9_-]+$/) &&
    valid(id,/^R_[A-Za-z0-9_-]+$/) &&
    valid(nameWithOwner,/^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?\/[a-z0-9_.-]{1,100}$/i) &&
    !/\/\.{1,2}$/.test(nameWithOwner) && Number.isInteger(row.number) &&
    row.number > 0 && row.number <= 2147483647 &&
    row.url === 'https://github.com/'+nameWithOwner+'/issues/'+row.number);
  return row;
}

function plan(target) {
  exact(target,'action parent child siblings beforeIds afterIds');
  const {action,parent,child,siblings,beforeIds,afterIds} = target;
  check(['link','reorder','unlink'].includes(action));
  list(siblings);
  const registry = new Map(), names = new Map(), repos = new Map(), slots = new Set();
  // Only explicitly pinned siblings may belong to another repository.
  for (const row of [parent,child,...siblings]) {
    issue(row);
    const {id,nameWithOwner} = row.repository;
    const name = nameWithOwner.toLowerCase(), slot = id+'#'+row.number;
    check(!registry.has(row.id) && !slots.has(slot) &&
      (!names.has(name) || names.get(name) === id) &&
      (!repos.has(id) || repos.get(id) === nameWithOwner));
    names.set(name,id);
    repos.set(id,nameWithOwner);
    slots.add(slot);
    registry.set(row.id,row);
  }
  check(same(parent.repository,child.repository));
  registry.delete(parent.id);
  function peers(ids,linked) {
    list(ids);
    check(new Set(ids).size === ids.length && ids.every(id => registry.has(id)) &&
      ids.includes(child.id) === linked && ids.length === siblings.length + Number(linked));
    return ids.filter(id => id !== child.id);
  }
  check(same(peers(beforeIds,action !== 'link'),peers(afterIds,action !== 'unlink')) &&
    !same(beforeIds,afterIds));
  return registry;
}

export function compareSubissueEvidence(target,before,after) {
  try {
    const registry = plan(target);
    const {parent,beforeIds,afterIds} = target;
    const samples = new Set(), envelopes = new Set();
    let last = -Infinity;
    function observe(sample,property) {
      exact(sample,'observationId observedAt variables response');
      const {observationId,observedAt,variables,response} = sample;
      check(valid(observationId,/^[A-Za-z0-9_-]{1,128}$/) && !samples.has(observationId) &&
        typeof observedAt === 'string');
      const ms = Date.parse(observedAt);
      check(ms > last && new Date(ms).toISOString() === observedAt);
      last = ms;
      samples.add(observationId);
      check(!envelopes.has(response));
      envelopes.add(response);
      exact(response,'data');
      exact(response.data,'node');
      const node = response.data.node;
      exact(node,'__typename id number url repository '+property);
      const {[property]:value,...row} = node;
      issue(row);
      exact(variables,property === 'parent' ? 'id' : 'id after');
      check(variables.id === row.id);
      return {row,value};
    }
    function side(snapshot,expected) {
      exact(snapshot,'pages reverse');
      list(snapshot.pages);
      list(snapshot.reverse);
      check(snapshot.pages.length > 0 && snapshot.reverse.length === registry.size);
      const cursors = new Set(), linked = new Set();
      let cursor = null;
      for (const [i,page] of snapshot.pages.entries()) {
        const {row,value} = observe(page,'subIssues');
        check(same(row,parent) && page.variables.after === cursor);
        exact(value,'totalCount nodes pageInfo');
        const {totalCount,nodes,pageInfo} = value;
        list(nodes);
        exact(pageInfo,'hasNextPage endCursor');
        const more = i+1 < snapshot.pages.length;
        check(totalCount === expected.length && nodes.length <= 50 &&
          pageInfo.hasNextPage === more && (nodes.length > 0 || (totalCount === 0 && !more)));
        cursor = pageInfo.endCursor;
        if (nodes.length) {
          check(valid(cursor,/^\S{1,2048}$/) && !cursors.has(cursor));
          cursors.add(cursor);
        } else check(cursor === null);
        for (const node of nodes) {
          const id = issue(node).id;
          check(id === expected[linked.size] && !linked.has(id) && same(node,registry.get(id)));
          linked.add(id);
        }
        check(more ? linked.size < totalCount : linked.size === totalCount);
      }
      const seen = new Set();
      for (const sample of snapshot.reverse) {
        const {row,value} = observe(sample,'parent');
        check(!seen.has(row.id) && same(row,registry.get(row.id)));
        seen.add(row.id);
        check(linked.has(row.id) ? same(issue(value),parent) : value === null);
      }
    }
    side(before,beforeIds);
    side(after,afterIds);
    return 'MATCH';
  } catch {
    return 'UNKNOWN';
  }
}
