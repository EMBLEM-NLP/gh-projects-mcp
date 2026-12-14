import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequest, fixtureTarget as target, fixturePaths, spec } from '../src/fixture.mjs';
test('OpenAPI only advertises the four in-memory reads', () => {
 assert.equal(fixturePaths.length,4);
 for (const operation of Object.values(spec.paths)) assert.deepEqual(Object.keys(operation), ['get']);
});
test('bounded filtering and page parity', async () => {
 const req=createRequest();
 const get=(path,query={})=>req({method:'GET',path,query:{...target,...query}});
 assert.equal((await get('/projects/board')).board.title,'Synthetic Projects pilot');
 assert.equal((await get('/projects/fields')).fields.length,2);
 assert.equal((await get('/projects/views')).views.length,2);
 assert.deepEqual((await get('/projects/items',{status:'Todo',limit:1})).items.map(x=>x.number),[102]);
 assert.deepEqual(await get('/projects/items',{status:'Todo',limit:1,cursor:'1'}),
   {items:[{number:104,title:'Review sample output',status:'Todo'}],nextCursor:null});
});
test('rejects method, arbitrary URLs, modified scope, payloads, and query expansions', async () => {
 const template={method:'GET',path:'/projects/items',query:target};
 for(const x of [
   {method:'POST'},{path:'https://example.invalid'},{path:'/projects/items?bogus=ok'},
   {query:{...target,owner:'other'}},{query:{...target,number:2}},
   {query:{...target,limit:999}},{query:{...target,cursor:'999'}},{query:{...target,status:'anything'}},
   {query:{...target,unknown:'abc'}},{body:{}},{rawBody:''},{headers:{Authorization:'dummy'}},
 ]) await assert.rejects(createRequest()({...template,...x}));
});
test('each sandbox has a new capped fixture request budget',async () => {
 const a=createRequest(1);const query=target,path='/projects/board',method='GET';
 await a({query,path,method});
 await assert.rejects(a({query,path,method}),/call limit/);
 assert.equal((await createRequest(1)({query,path,method})).board.number,1);
});
