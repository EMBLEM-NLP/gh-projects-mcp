// PRIVATE SYNTHETIC ONLY. No backend, token, URL, or mutation callback exists in this module.
import manifest from './tools.json' with {type:'json'};
import {createHash} from 'node:crypto';
const readNames = `gh_auth_status gh_deployment_drift gh_issue_inspect gh_issue_list gh_pr_list gh_preflight gh_project_access gh_project_field_list gh_project_issue_fields gh_project_item_list gh_project_item_scope gh_project_list gh_project_snapshot gh_project_view gh_project_views_list gh_project_workflow_list gh_project_workflow_view gh_resource_links gh_runtime_version gh_status_update_list gh_tool_inventory`.split(' ');
const proposalNames = `gh_project_item_edit gh_project_item_create gh_project_draft_edit gh_project_item_add gh_project_item_move gh_project_view_create gh_project_view_edit`.split(' ');
const lockedNames = `gh_issue_close gh_issue_create gh_issue_edit gh_label_ensure gh_pr_create gh_pr_merge gh_project_collaborator_set gh_project_copy gh_project_create gh_project_delete gh_project_draft_convert gh_project_edit gh_project_export gh_project_field_create gh_project_field_delete gh_project_field_option_update gh_project_issue_field_set gh_project_item_archive gh_project_item_delete gh_project_iteration_configure gh_project_link gh_project_mark_template gh_project_unlink gh_project_view_create_ordered gh_project_view_delete gh_project_workflow_autoadd_configure gh_project_workflow_delete gh_status_update_create gh_status_update_delete gh_status_update_edit gh_subissue_link gh_subissue_reprioritize gh_subissue_unlink`.split(' ');
export const policy=Object.freeze(Object.fromEntries([['read',readNames],['proposal',proposalNames],['locked',lockedNames]].flatMap(([kind,names])=>names.map(name=>[name,kind]))));
const tools=new Map(manifest.tools.map(t=>[t.name,t]));
if(manifest.toolCount!==61 || tools.size!==61 || Object.keys(policy).length!==61 || [...tools.keys()].some(t=>!Object.hasOwn(policy,t))) throw Error('Contract policy drift');
// Protocol fixture identity, not the executing source checkout.
export const fixtureRevision='b2e5e70719b18520550152ca4d0f8464ac23a1c0';
export const contract=manifest;
const getRef=(pointer,root)=>{
 if(!pointer.startsWith('#/')) throw Error('Unsupported schema ref');
 return pointer.slice(2).split('/').reduce((v,k)=>v[k.replace(/~1/g,'/').replace(/~0/g,'~')],root);
};
// Resolve local refs when embedding standalone draft-07 schema into OpenAPI.
export function embedSchema(s,root=s) {
 if(Array.isArray(s)) return s.map(v=>embedSchema(v,root));
 if(s===null||typeof s!=='object')return s;
 if(s.$ref) return embedSchema(getRef(s.$ref,root),root);
 return Object.fromEntries(Object.entries(s).filter(([k])=>k!=='$schema').map(([k,v])=>[k,embedSchema(v,root)]));
}
const stable=v=>v===null||typeof v!=='object'?JSON.stringify(v):Array.isArray(v)?'['+v.map(stable).join(',')+']':'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}';
const hash=v=>createHash('sha256').update(stable(v)).digest('hex');
export const catalogHash=hash(manifest);
// Validator deliberately implements only keywords actually used by the pinned contract.
// New validation keywords fail the startup audit rather than silently weakening policy.
const schemaKeywords=new Set('$schema $ref description type properties required additionalProperties items anyOf enum default minLength maxLength pattern format minimum maximum exclusiveMinimum minItems maxItems'.split(' '));
function verifySchema(s) {
 for(const k of Object.keys(s)) if(!schemaKeywords.has(k))throw Error('Unsupported schema keyword '+k);
 if(s.properties)Object.values(s.properties).forEach(verifySchema);
 if(s.items)verifySchema(s.items);
 if(s.anyOf)s.anyOf.forEach(verifySchema);
 if(s.format && s.format!=='date')throw Error('Unsupported format');
}
for(const t of manifest.tools)verifySchema(t.inputSchema);
export function valid(s,v,root=s) {
 if(s.$ref)return valid(getRef(s.$ref,root),v,root);
 if(s.anyOf&&!s.anyOf.some(x=>valid(x,v,root)))return false;
 if(s.enum&&!s.enum.some(x=>stable(x)===stable(v)))return false;
 switch(s.type){
  case 'object':
   if(!v||typeof v!=='object'||Array.isArray(v))return false;
   if((s.required??[]).some(k=>!Object.hasOwn(v,k)))return false;
   if(s.additionalProperties===false && Object.keys(v).some(k=>!Object.hasOwn(s.properties??{},k)))return false;
   for(const [k,a] of Object.entries(s.properties??{}))if(Object.hasOwn(v,k)&&!valid(a,v[k],root))return false;
   break;
  case 'array':
   if(!Array.isArray(v)||v.length<(s.minItems??0)||v.length>(s.maxItems??Infinity)||v.some(x=>s.items&&!valid(s.items,x,root)))return false;break;
  case 'string':
   if(typeof v!=='string'||[...v].length<(s.minLength??0)||[...v].length>(s.maxLength??Infinity))return false;
   if(s.pattern&&!new RegExp(s.pattern,'u').test(v))return false;
   if(s.format==='date'&&(!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v))return false;break;
  case 'integer':case 'number':
   if(typeof v!=='number'||!Number.isFinite(v)||(s.type==='integer'&&!Number.isInteger(v))||v<(s.minimum??-Infinity)||v>(s.maximum??Infinity)||v<=(s.exclusiveMinimum??-Infinity))return false;break;
  case 'boolean':if(typeof v!=='boolean')return false;break;
  case 'null':if(v!==null)return false;break;
  case undefined:break;
  default:throw Error('Unsupported schema type '+s.type);
 }
 return true;
}
const F=Object.freeze({owner:'fixture-org',number:22,repo:'fixture-repo',projectId:'PVT_SYNTHETIC',itemId:'PVTI_SYNTHETIC',fieldId:'PVTSSF_SYNTHETIC',workflowNumber:1});
const argsRead={
 gh_auth_status:{},gh_deployment_drift:{},gh_issue_inspect:{owner:F.owner,repo:F.repo,number:1},gh_issue_list:{owner:F.owner,repo:F.repo},gh_pr_list:{owner:F.owner,repo:F.repo},gh_preflight:{},
 gh_project_access:{owner:F.owner,number:F.number},gh_project_field_list:{owner:F.owner,number:F.number},gh_project_issue_fields:{owner:F.owner,number:F.number},gh_project_item_list:{owner:F.owner,number:F.number},
 gh_project_item_scope:{projectId:F.projectId,itemId:F.itemId,fieldId:F.fieldId},gh_project_list:{owner:F.owner},gh_project_snapshot:{owner:F.owner,number:F.number},gh_project_view:{owner:F.owner,number:F.number},gh_project_views_list:{owner:F.owner,number:F.number},
 gh_project_workflow_list:{projectId:F.projectId},gh_project_workflow_view:{projectId:F.projectId,workflowNumber:1},gh_resource_links:{},gh_runtime_version:{},gh_status_update_list:{projectId:F.projectId},gh_tool_inventory:{}
};
const argsProposal={
 gh_project_item_edit:{projectId:F.projectId,itemId:F.itemId,fieldId:F.fieldId,valueType:'single_select',value:'IN_PROGRESS'},
 gh_project_item_create:{owner:F.owner,number:F.number,title:'Fixture draft',body:'Synthetic only'},
 gh_project_draft_edit:{itemId:F.itemId,title:'Fixture edited draft'},
 gh_project_item_add:{owner:F.owner,number:F.number,url:'https://github.example.invalid/fixture-org/fixture-repo/issues/1'},
 gh_project_item_move:{projectId:F.projectId,itemId:F.itemId},
 gh_project_view_create:{owner:F.owner,number:F.number,views:[{name:'Fixture new view',layout:'table'}]},
 gh_project_view_edit:{owner:F.owner,number:F.number,viewName:'Fixture board',name:'Fixture view renamed'}
};
export const fixtureArgs=Object.freeze({...argsRead,...argsProposal});
for(const [name,args] of Object.entries(fixtureArgs))if(!valid(tools.get(name).inputSchema,args))throw Error('Fixture invalid: '+name);
const project={owner:F.owner,number:F.number,id:F.projectId,title:'Synthetic Projects fixture'};
const issue={number:1,title:'Fixture issue',state:'OPEN'};
const field={id:F.fieldId,name:'Status',options:[{id:'TODO',name:'Todo'},{id:'IN_PROGRESS',name:'In Progress'}]};
const item={id:F.itemId,title:'Fixture A',status:'Todo'};
const view={id:'PVTV_SYNTHETIC',name:'Fixture board',layout:'BOARD_LAYOUT'};
const workflow={id:'PVTW_SYNTHETIC',number:1,name:'Fixture workflow'};
const payloads={
 gh_auth_status:{authenticated:true,identity:'fixture-only'},gh_deployment_drift:{state:'synthetic',fixtureRevision},
 gh_issue_inspect:{issue,dependencyStatus:'complete',blockedBy:[],blocking:[]},gh_issue_list:{issues:[issue]},gh_pr_list:{pullRequests:[]},
 gh_preflight:{runtime:'synthetic-only',liveGitHub:false,browserUi:'unavailable'},
 gh_project_access:{project,visibility:'PRIVATE'},gh_project_field_list:{fields:[field]},gh_project_issue_fields:{fields:[]},gh_project_item_list:{items:[item],totalCount:1,hasNextPage:false},
 gh_project_item_scope:{projectId:F.projectId,itemId:F.itemId,fieldId:F.fieldId,inScope:true},gh_project_list:{projects:[project],totalCount:1},
 gh_project_snapshot:{project,fields:[field],items:[item],views:[view]},gh_project_view:{project,views:[view]},gh_project_views_list:{views:[view]},
 gh_project_workflow_list:{workflows:[workflow],hasNextPage:false},gh_project_workflow_view:{workflow},gh_resource_links:{links:[]},
 gh_runtime_version:{version:manifest.serverVersion,fixtureRevision,transport:'synthetic-code-mode-fixture'},
 gh_status_update_list:{nodes:[],hasNextPage:false},gh_tool_inventory:{registered:61,read:21,proposal:7,locked:33,catalogHash}
};
export const spec={
 openapi:'3.1.0',
 info:{title:'GH Projects private synthetic 61-route fixture',version:'0.2.0',description:'All routes are synthetic POST envelopes, not GitHub API methods. Seven routes can return an inert proposal; no mutations.'},
 paths:Object.fromEntries(manifest.tools.map(t=>['/ops/'+t.name,{post:{
  operationId:t.name,description:t.description+' | FIXTURE policy: '+policy[t.name],
  'x-mcp-tool':{...t,inputSchema:embedSchema(t.inputSchema)},'x-mcp-tool-json':JSON.stringify(t),'x-fixture-policy':policy[t.name],
  requestBody:{required:true,content:{'application/json':{schema:embedSchema(t.inputSchema)}}},
  responses:{200:{description:'Synthetic typed response: fixture_read, proposal_required, blocked, capability_unavailable, invalid_input or scope_denied'}}
 }}]))
};
const response=(name,code,extra={})=>({ok:code==='fixture_read',synthetic:true,operation:name,code,mutationCount:0,...extra});
export function createRequest(maxCalls=8){
 if(!Number.isInteger(maxCalls)||maxCalls<1||maxCalls>8)throw Error('Invalid call cap');
 let calls=0;
 return async opts=>{
  if(++calls>maxCalls) return response(null,'quota_exceeded');
  if(!opts||typeof opts!=='object'||Array.isArray(opts)||opts.method!=='POST'||typeof opts.path!=='string'||!/^\/ops\/gh_[a-z0-9_]+$/.test(opts.path)||Object.keys(opts.query??{}).length||Object.keys(opts.headers??{}).length||opts.rawBody!==undefined||(opts.contentType!==undefined&&opts.contentType!=='application/json'))return response(null,'invalid_envelope');
  const name=opts.path.slice(5),t=tools.get(name);
  if(!t)return response(null,'unknown_operation');
  if(!opts.body||typeof opts.body!=='object'||Array.isArray(opts.body)||Buffer.byteLength(JSON.stringify(opts.body))>4096||!valid(t.inputSchema,opts.body))return response(name,'invalid_input');
  if(((name==='gh_project_view'||name==='gh_project_views_list')&&Object.hasOwn(opts.body,'roadmapDateFieldsViewId'))||(name==='gh_project_view_edit'&&(Object.hasOwn(opts.body,'roadmapDateFields')||Object.hasOwn(opts.body,'viewId'))))return response(name,'capability_unavailable',{capability:'browser-ui:roadmapDateFields'});
  if(name==='gh_project_workflow_autoadd_configure' || ((name==='gh_project_view_edit'||name==='gh_project_view_create')&&(Object.hasOwn(opts.body,'groupBy')||opts.body.views?.some(v=>Object.hasOwn(v,'groupBy')))))return response(name,'capability_unavailable',{capability:'browser-ui'});
  if(policy[name]==='locked')return response(name,'blocked');
  if(stable(opts.body)!==stable(fixtureArgs[name]))return response(name,'scope_denied');
  if(policy[name]==='proposal')return response(name,'proposal_required',{proposal:{digest:hash({name,args:opts.body,revision:fixtureRevision}),operation:name,arguments:structuredClone(opts.body),inert:true,approvalRecorded:false}});
  return response(name,'fixture_read',{data:structuredClone(payloads[name])});
 };
}


export function sampleArgs(s,root=s){
 if(s.$ref)return sampleArgs(getRef(s.$ref,root),root);
 if(s.anyOf)return sampleArgs(s.anyOf[0],root);
 if(s.enum)return s.enum[0];
 if(s.type==='object')return Object.fromEntries((s.required??[]).map(k=>[k,sampleArgs(s.properties[k],root)]));
 if(s.type==='array')return Array.from({length:s.minItems??1},()=>sampleArgs(s.items,root));
 if(s.type==='boolean')return true;
 if(s.type==='number'||s.type==='integer')return Math.max(1,s.minimum??1,(s.exclusiveMinimum??0)+1);
 if(s.type==='null')return null;
 return s.format==='date'?'2026-12-25':('fixture').padEnd(s.minLength??1,'x');
}
