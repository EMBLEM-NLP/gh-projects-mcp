const TARGET = Object.freeze({ owner: 'fixture-org', number: 1 });
const rows = Object.freeze([
 { number: 101, title: 'Collect sample inputs', status: 'Done' },
 { number: 102, title: 'Test sample filters', status: 'Todo' },
 { number: 103, title: 'Write sample documentation', status: 'In Progress' },
 { number: 104, title: 'Review sample output', status: 'Todo' },
 { number: 105, title: 'Close sample milestone', status: 'Done' },
]);
const fields = Object.freeze([{name: 'Status', type: 'SINGLE_SELECT'}, {name: 'Priority', type: 'SINGLE_SELECT'}]);
const views = Object.freeze([{name: 'All items', layout: 'TABLE'}, {name: 'Workflow', layout: 'BOARD'}]);
const status = ['Todo','In Progress','Done'];
const operations = {
 '/projects/board': ['getBoard','Read synthetic board metadata'],
 '/projects/fields': ['listFields','Read synthetic board fields'],
 '/projects/views': ['listViews','Read synthetic board views'],
 '/projects/items': ['listItems','Read a filtered page of synthetic items'],
};
const params = [
 { name: 'owner', in: 'query', required: true, schema: {type:'string',enum:[TARGET.owner]} },
 { name: 'number', in: 'query', required: true, schema: {type:'integer',enum:[TARGET.number]} },
];
const string = {type:'string'};
const integer = {type:'integer'};
const choice = {type:'string',enum:status};
const object = properties => ({type:'object',properties,required:Object.keys(properties),additionalProperties:false});
const list = items => ({type:'array',items});
const outputs = {
 '/projects/board':object({board:object({owner:string,number:integer,title:string,closed:{type:'boolean'}})}),
 '/projects/fields':object({fields:list(object({name:string,type:string}))}),
 '/projects/views':object({views:list(object({name:string,layout:string}))}),
 '/projects/items':object({items:list(object({number:integer,title:string,status:choice})),nextCursor:{type:'string',nullable:true}}),
};
export const spec = {
 openapi: '3.0.3',
 info: { title: 'Read-only Projects fixture', version: '0.1.0', description:'Synthetic only; no GitHub connection.' },
 paths: Object.fromEntries(Object.entries(operations).map(([path, [operationId,description]]) => [path,{get: {
  operationId, description, parameters: path.endsWith('/items') ? [...params,
   {name:'status', in:'query', schema:{type:'string',enum:status}},
   {name:'limit', in:'query', schema:{type:'integer',minimum:1,maximum:5,default:2}},
   {name:'cursor', in:'query', schema:{type:'string',pattern:'^[0-9]$'}},
  ] : params,
  responses: {200:{description:'Synthetic result', content:{'application/json':{schema:outputs[path]}}}},
 }}])),
};
export function createRequest(maxCalls=8) {
 let calls = 0;
 return async function request(options) {
  if (++calls > maxCalls) throw new Error('Fixture call limit exceeded');
  if (options.method !== 'GET' || !Object.hasOwn(operations,options.path)
   || options.body !== undefined || options.rawBody !== undefined
   || options.contentType !== undefined || Object.keys(options.headers ?? {}).length) {
   throw new Error('Operation is outside the read-only fixture allowlist');
  }
  const query = options.query ?? {};
  const items = options.path === '/projects/items';
  if (typeof query !== 'object' || Array.isArray(query) ||
      Object.keys(query).some(k => !['owner','number',...(items ? ['status','limit','cursor'] : [])].includes(k))) {
    throw new Error('Unexpected fixture parameters');
  }
  if (query.owner !== TARGET.owner || ![1,'1'].includes(query.number)) throw new Error('Fixture scope only');
  if (!items) {
    if (options.path.endsWith('/fields')) return {fields: fields.map(row => ({...row}))};
    if (options.path.endsWith('/views')) return {views: views.map(row => ({...row}))};
    return {board:{...TARGET,title:'Synthetic Projects pilot',closed:false}};
  }
  if (query.status !== undefined && !status.includes(query.status)) throw new Error('Unknown fixture status');
  const limit = query.limit ?? 2;
  if (!/^[1-5]$/.test(String(limit)) || !['number','string'].includes(typeof limit)) throw new Error('Fixture limit must be from 1 to 5');
  const cursor = query.cursor ?? '0';
  if (typeof cursor !== 'string' || !/^[0-5]$/.test(cursor)) throw new Error('Invalid fixture cursor');
  const list = rows.filter(row => query.status === undefined || row.status === query.status);
  const i = Number(cursor);
  if (i > list.length) throw new Error('Fixture cursor outside page range');
  return {items:list.slice(i,i+Number(limit)).map(row => ({...row})),
    nextCursor: i+Number(limit) < list.length ? String(i+Number(limit)) : null};
 }
}
export const fixtureTarget = TARGET;
export const fixturePaths = Object.keys(operations);
