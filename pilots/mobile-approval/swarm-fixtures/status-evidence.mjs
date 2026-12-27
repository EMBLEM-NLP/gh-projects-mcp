// Offline counterpart of status-update-exact.mjs. Only the fixed disposable
// fixture is described here. No writer, receipt validation or authority.
// MATCH concerns supplied observations, not execution or wider collateral.
import { isDeepStrictEqual as same, types } from 'node:util';

const project = 'id number updatedAt public closed owner { __typename ... on Organization { id login } }';
const fields = `__typename id status body startDate targetDate createdAt updatedAt
  creator { __typename login ... on User { id } } project { ${project} }`;
export const statusReads = Object.freeze({
  list: `query StatusList($project: ID!, $cursor: String) {
    node(id:$project) { __typename ... on ProjectV2 {
      ${project}
      statusUpdates(first: 2, after:$cursor, orderBy:{field:CREATED_AT,direction:DESC}) {
        totalCount pageInfo { hasNextPage endCursor } nodes { ${fields} }
      }
    } }
  }`,
  single: `query StatusNode($id: ID!) {
    node(id:$id) { ... on ProjectV2StatusUpdate { ${fields} } }
  }`
});
const original = 'Disposable qualification status update';
const revised = original+' revised';
function check(ok) {
  if (!ok) throw Error('Incomplete synthetic read');
}
function exact(o, names) {
  const keys = names.split(' ');
  check(o && typeof o === 'object' && !types.isProxy(o) &&
    [Object.prototype,null].includes(Object.getPrototypeOf(o)) &&
    Reflect.ownKeys(o).length === keys.length && keys.every(k => {
      const d = Object.getOwnPropertyDescriptor(o,k);
      return d?.enumerable && Object.hasOwn(d,'value');
    }));
}
const valid = (pattern,x) => typeof x === 'string' && pattern.test(x);
const validId = x => valid(/^PSU_FIXTURE_[A-Za-z0-9_-]{1,100}$/,x);
function time(x) {
  check(valid(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/,x) && !x.startsWith('0000') &&
    new Date(x).toISOString() === x.slice(0,-1)+'.000Z');
  return Date.parse(x);
}
function date(x) {
  return x === null || (valid(/^\d{4}-\d\d-\d\d$/,x) && !x.startsWith('0000') &&
    new Date(x).toISOString().slice(0,10) === x);
}

export function compareStatusEvidence(target,before,after) {
  try {
    exact(target,'action ownerId projectId number actorId updateId createdAt beforeUpdatedAt afterUpdatedAt');
    const {action,ownerId,projectId,number,actorId,updateId,createdAt,beforeUpdatedAt,afterUpdatedAt} = target;
    check(['create','body-edit'].includes(action) && valid(/^O_FIXTURE_[\w-]+$/,ownerId) &&
      valid(/^PVT_FIXTURE_[\w-]+$/,projectId) && Number.isInteger(number) && number > 0 &&
      number <= 2147483647 && valid(/^U_FIXTURE_[\w-]+$/,actorId) && validId(updateId));
    check(time(beforeUpdatedAt) <= time(afterUpdatedAt) && time(createdAt) <= time(afterUpdatedAt));
    const edit = action === 'body-edit';
    const ids = new Set(), envelopes = new Set(), rawRows = new Set();
    const actors = new Map(), logins = new Map();
    let last = -Infinity;
    function read(r,variables,stamp) {
      exact(r,'observationId observedAt variables response');
      check(valid(/^[\w-]{1,128}$/,r.observationId) && !ids.has(r.observationId) &&
        same(r.variables,variables) && !envelopes.has(r.response));
      ids.add(r.observationId);
      envelopes.add(r.response);
      const now = time(r.observedAt);
      check(now > last && now >= stamp);
      last = now;
      exact(r.response,'data');
      exact(r.response.data,'node');
      return r.response.data.node;
    }
    function side(s,updatedAt) {
      exact(s,'first second single');
      const stamp = time(updatedAt);
      function projectScope(p) {
        check(p.id === projectId && p.number === number && p.updatedAt === updatedAt &&
          p.public === false && p.closed === false);
        exact(p.owner,'__typename id login');
        check(p.owner.__typename === 'Organization' && p.owner.id === ownerId && p.owner.login === 'SYNTHETIC');
      }
      function normalize(row) {
        check(!rawRows.has(row));
        rawRows.add(row);
        exact(row,'__typename id project creator status body startDate targetDate createdAt updatedAt');
        exact(row.project,'id number updatedAt public closed owner');
        projectScope(row.project);
        const c = row.creator;
        exact(c,'__typename id login');
        check(c.__typename === 'User' && valid(/^U_FIXTURE_[\w-]+$/,c.id) &&
          valid(/^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/,c.login) &&
          (c.id === actorId) === (c.login.toLowerCase() === 'fixture-owner') &&
          (c.id !== actorId || c.login === 'fixture-owner'));
        const login = c.login.toLowerCase();
        check((!actors.has(c.id) || actors.get(c.id) === c.login) &&
          (!logins.has(login) || logins.get(login) === c.id));
        actors.set(c.id,c.login);
        logins.set(login,c.id);
        check(row.__typename === 'ProjectV2StatusUpdate' && validId(row.id) &&
          [null,'ON_TRACK','AT_RISK','OFF_TRACK','COMPLETE','INACTIVE'].includes(row.status) &&
          (row.body === null || typeof row.body === 'string') && date(row.startDate) && date(row.targetDate) &&
          (!row.startDate || !row.targetDate || row.startDate <= row.targetDate) &&
          time(row.createdAt) <= time(row.updatedAt) && time(row.updatedAt) <= stamp);
        return {...row,creator:{...c},project:{id:projectId}};
      }
      function list(pages) {
        check(Array.isArray(pages) && pages.length > 0 && pages.length <= 99);
        const rows = [], seen = new Set(), cursors = new Set();
        let cursor = null, total;
        for (const [i,page] of pages.entries()) {
          const p = read(page,{project:projectId,cursor},stamp);
          exact(p,'__typename id number updatedAt public closed owner statusUpdates');
          projectScope(p);
          const conn = p.statusUpdates;
          exact(conn,'totalCount pageInfo nodes');
          const info = conn.pageInfo;
          exact(info,'hasNextPage endCursor');
          total ??= conn.totalCount;
          check(p.__typename === 'ProjectV2' && Number.isInteger(total) && total > 0 && total < 100 &&
            conn.totalCount === total && Array.isArray(conn.nodes) &&
            conn.nodes.length === Math.min(2,total-rows.length) && conn.nodes.length > 0);
          for (const raw of conn.nodes) {
            const row = normalize(raw);
            check(!seen.has(row.id) && (!rows.length || rows.at(-1).createdAt >= row.createdAt));
            seen.add(row.id);
            rows.push(row);
          }
          cursor = info.endCursor;
          check(typeof cursor === 'string' && cursor.trim() && cursor.length <= 2048 && !cursors.has(cursor) &&
            info.hasNextPage === (rows.length < total) && info.hasNextPage === (i+1 < pages.length));
          cursors.add(cursor);
        }
        check(rows.length === total);
        return rows;
      }
      const rows = list(s.first);
      check(same(rows,list(s.second)));
      const selected = rows.find(row=>row.id === updateId) ?? null;
      const node = read(s.single,{id:updateId},stamp);
      check(node === null ? selected === null : same(normalize(node),selected));
      check(rows.every(r=>r.id === updateId || ![original,revised].includes(r.body)));
      return {rows,selected};
    }
    const a = side(before,beforeUpdatedAt);
    const boundary = last;
    const b = side(after,afterUpdatedAt);
    const next = b.selected;
    check(next && next.creator.id === actorId && next.createdAt === createdAt &&
      next.body === (edit ? revised : original) && next.status === 'ON_TRACK' &&
      next.startDate === null && next.targetDate === null && time(next.updatedAt) >= boundary);
    if (edit) {
      check(a.selected && a.selected.body === original && time(a.selected.updatedAt) <= time(next.updatedAt));
      check(same(a.rows.map(r=>r===a.selected?{...r,body:revised,updatedAt:next.updatedAt}:r),b.rows));
    } else {
      check(a.selected === null && time(createdAt) >= boundary && same(a.rows,b.rows.filter(r=>r!==next)));
    }
    return {kind:'MATCH',before:edit?'OBSERVED':'ABSENT_IN_SUPPLIED_READS',after:'OBSERVED'};
  } catch {
    return {kind:'UNKNOWN'};
  }
}
