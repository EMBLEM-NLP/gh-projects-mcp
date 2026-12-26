// Shared routine-write canary acceptance plans. This is an offline candidate,
// not an authorization to deploy. The host must independently construct a
// complete normalized PRIVATE Project snapshot and fixed configuration.
import {createHash} from 'node:crypto';
import {prepareProjectOperation,existingRoutineWrites} from '../../lib/project-operation-policy.mjs';
const reject=m=>{throw Error('Routine canary denied: '+m)};
const obj=x=>x&&typeof x==='object'&&!Array.isArray(x);
const text=x=>typeof x==='string';
const nonempty=x=>text(x)&&x.length>0;
function canonical(x){if(x===null||text(x)||typeof x==='boolean'||typeof x==='number'&&Number.isFinite(x))return JSON.stringify(x);if(Array.isArray(x))return '['+x.map(canonical).join(',')+']';if(obj(x)&&[Object.prototype,null].includes(Object.getPrototypeOf(x)))return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}';return reject('non-JSON input');}
const equal=(a,b)=>canonical(a)===canonical(b),hash=x=>createHash('sha256').update(canonical(x)).digest('hex'),copy=x=>JSON.parse(canonical(x));
const only=(x,keys)=>Object.keys(x).every(k=>keys.includes(k));
const unique=(xs,k)=>new Set(xs.map(x=>x[k])).size===xs.length;
const layout=x=>({table:'TABLE_LAYOUT',board:'BOARD_LAYOUT',roadmap:'ROADMAP_LAYOUT'})[x];
const cleanId=(obj,keys)=>Object.fromEntries(Object.entries(obj).filter(([k])=>!keys.includes(k)));
function normalize(s,scope){
 if(!obj(s)||s.complete!==true||s.project?.owner!==scope.owner||s.project?.number!==scope.number||s.project?.id!==scope.projectId||s.project?.visibility!=='PRIVATE'||s.project?.closed!==false||!Array.isArray(s.items)||!Array.isArray(s.views)||!Array.isArray(s.fields)||!unique(s.items,'id')||!unique(s.views,'id')||!unique(s.fields,'id'))reject('complete private project required');
 for(const i of s.items)if(!obj(i)||!nonempty(i.id)||!nonempty(i.contentId)||!['DRAFT_ISSUE','ISSUE','PULL_REQUEST'].includes(i.type)||!text(i.title)||!text(i.body)||!(i.url===null||text(i.url))||!(i.status===null||text(i.status))||i.archived!==false)reject('incomplete item');
 for(const v of s.views)if(!obj(v)||!nonempty(v.id)||!nonempty(v.name)||!['TABLE_LAYOUT','BOARD_LAYOUT','ROADMAP_LAYOUT'].includes(v.layout)||!(v.filter===null||text(v.filter))||!Array.isArray(v.visibleFieldIds)||!v.visibleFieldIds.every(nonempty))reject('incomplete saved view');
 if(!unique(s.views,'name'))reject('ambiguous view names');
 for(const f of s.fields)if(!nonempty(f.id)||!nonempty(f.name)||!nonempty(f.dataType))reject('incomplete field');
 return copy(s);
}
function requireKeys(a,allowed){if(!only(a,allowed))reject('unqualified arguments');}
function exactProject(a,s){if(a.owner!==s.owner||a.number!==s.number)reject('wrong project');}
function matchAdded(before,after,collection,expected,ignore){
 const old=before[collection],next=after[collection];
 if(next.length!==old.length+1)return false;
 const added=next.filter(n=>!old.some(o=>o.id===n.id));
 if(added.length!==1||!equal(cleanId(added[0],ignore),expected))return false;
 return equal({...after,[collection]:next.filter(n=>n.id!==added[0].id)},before);
}
export function createRoutineFixturePlan({scope,operation,arguments:chosen,before,readSnapshot,expectedAdded}={}){
 if(!nonempty(scope?.owner)||!Number.isSafeInteger(scope?.number)||scope.number<1||!nonempty(scope?.projectId)||!existingRoutineWrites.includes(operation)||typeof readSnapshot!=='function')reject('fixed host configuration required');
 const base=normalize(before,scope),a=prepareProjectOperation(operation,chosen).arguments;
 let after=copy(base),compare=null,display={owner:scope.owner,projectNumber:scope.number,operation};
 const pickItem=id=>{const matches=base.items.filter(x=>x.id===id);if(matches.length!==1)reject('item not in project');return matches[0]};
 const fieldIds=new Set(base.fields.map(x=>x.id));
 const checkFields=ids=>{if(!Array.isArray(ids)||!ids.every(x=>fieldIds.has(x))||new Set(ids).size!==ids.length)reject('unverified visible fields');return ids.slice()};
 if(operation==='gh_project_draft_edit'){
  requireKeys(a,['itemId','title','body']);const item=base.items.find(x=>x.id===a.itemId||x.contentId===a.itemId);
  if(!item||item.type!=='DRAFT_ISSUE'||(a.title===undefined&&a.body===undefined)||a.title!==undefined&&!nonempty(a.title)||a.body!==undefined&&!text(a.body))reject('draft edit invalid');
  const next=after.items.find(x=>x.id===item.id);if(a.title!==undefined)next.title=a.title;if(a.body!==undefined)next.body=a.body;
  display={...display,draftTitle:item.title,requestedTitle:next.title,oldBody:item.body,newBody:next.body};
 }else if(operation==='gh_project_item_edit'){
  requireKeys(a,['projectId','itemId','fieldId','valueType','value']);const item=pickItem(a.itemId),f=base.fields.find(x=>x.id===a.fieldId);
  if(a.projectId!==scope.projectId||a.valueType!=='single_select'||f?.name!=='Status'||f.dataType!=='SINGLE_SELECT'||!Array.isArray(f.options)||!f.options.some(x=>x.id===a.value&&nonempty(x.name)))reject('unqualified field edit');
  after.items.find(x=>x.id===item.id).status=a.value;display={...display,draftTitle:item.title,currentStatus:f.options.find(x=>x.id===item.status)?.name??item.status,requestedStatus:f.options.find(x=>x.id===a.value).name};
 }else if(operation==='gh_project_item_add'){
  requireKeys(a,['owner','number','url']);exactProject(a,scope);let u;try{u=new URL(a.url)}catch{reject('invalid URL');}
  const path=u.pathname.split('/');
  if(u.origin!=='https://github.com'||u.search||u.hash||u.username||u.password||path.length!==5||path[1].toLowerCase()!==scope.owner.toLowerCase()||!(/^[A-Za-z0-9_.-]+$/.test(path[2]))||!['issues','pull'].includes(path[3])||!(/^[1-9][0-9]*$/.test(path[4]))||base.items.some(i=>i.url===a.url)||!obj(expectedAdded)||expectedAdded.url!==a.url||!['ISSUE','PULL_REQUEST'].includes(expectedAdded.type)||!nonempty(expectedAdded.title)||!text(expectedAdded.body)||expectedAdded.archived!==false)reject('unqualified membership addition');
  compare=s=>matchAdded(base,s,'items',expectedAdded,['id','contentId']);display={...display,addUrl:a.url};
 }else if(operation==='gh_project_item_create'){
  requireKeys(a,['owner','number','title','body']);exactProject(a,scope);if(!nonempty(a.title)||a.body!==undefined&&!text(a.body)||base.items.some(i=>i.type==='DRAFT_ISSUE'&&i.title===a.title)||!obj(expectedAdded)||expectedAdded.type!=='DRAFT_ISSUE'||expectedAdded.title!==a.title||expectedAdded.body!==(a.body??'')||expectedAdded.url!==null||expectedAdded.archived!==false)reject('unqualified draft creation');
  compare=s=>matchAdded(base,s,'items',expectedAdded,['id','contentId']);display={...display,newDraft:a.title,body:a.body??''};
 }else if(operation==='gh_project_item_move'){
  requireKeys(a,['projectId','itemId','afterItemId']);if(a.projectId!==scope.projectId)reject('wrong project');
  const item=pickItem(a.itemId);if(a.afterItemId===a.itemId)reject('self move');if(a.afterItemId!==undefined)pickItem(a.afterItemId);
  after.items=after.items.filter(x=>x.id!==item.id);const n=a.afterItemId===undefined?0:after.items.findIndex(x=>x.id===a.afterItemId)+1;after.items.splice(n,0,copy(item));display={...display,movedItem:item.title,afterItem:a.afterItemId===undefined?'top':pickItem(a.afterItemId).title};
 }else if(operation==='gh_project_view_create'){
  requireKeys(a,['owner','number','views','pruneGhostViews','reapply']);exactProject(a,scope);if(a.pruneGhostViews===true||a.reapply===true||!Array.isArray(a.views)||a.views.length!==1)reject('only one new view');
  const v=a.views[0];requireKeys(v,['name','layout','filter','visibleFieldIds']);if(!nonempty(v.name)||base.views.some(i=>i.name===v.name)||!obj(expectedAdded)||expectedAdded.name!==v.name||expectedAdded.layout!==layout(v.layout??'table')||expectedAdded.filter!==(v.filter??null)||v.visibleFieldIds!==undefined&&!equal(expectedAdded.visibleFieldIds,checkFields(v.visibleFieldIds)))reject('unqualified new view');
  checkFields(expectedAdded.visibleFieldIds);compare=s=>matchAdded(base,s,'views',expectedAdded,['id']);display={...display,newView:v.name,layout:expectedAdded.layout,filter:expectedAdded.filter};
 }else if(operation==='gh_project_view_edit'){
  requireKeys(a,['owner','number','viewName','name','layout','filter','visibleFieldIds']);exactProject(a,scope);const v=base.views.find(x=>x.name===a.viewName);if(!v)reject('view not found');
  if(a.name!==undefined&&(!nonempty(a.name)||base.views.some(x=>x.name===a.name&&x.id!==v.id)))reject('ambiguous rename');
  const next=after.views.find(x=>x.id===v.id);
  if(a.name!==undefined)next.name=a.name;if(a.layout!==undefined){const l=layout(a.layout);if(!l)reject('layout invalid');next.layout=l;}if(a.filter!==undefined){if(!text(a.filter))reject('invalid filter');next.filter=a.filter||null;}if(a.visibleFieldIds!==undefined)next.visibleFieldIds=checkFields(a.visibleFieldIds);
  display={...display,oldView:v,newView:next};
 }
 if(!compare&&equal(base,after))reject('no-op');const matchesAfter=compare??(s=>equal(after,s));
 const intentKey=hash(['routine-canary-v1',scope,operation,a,base,expectedAdded??null]),fingerprint=hash([scope,operation,a,base,expectedAdded??null]);
 return Object.freeze({intentKey,display,validate(name,args){if(name!==operation||!equal(prepareProjectOperation(name,args).arguments,a))reject('exact action changed');return a;},async read(){const s=normalize(await readSnapshot(),scope);return {before:equal(base,s),after:matchesAfter(s),fingerprint};}});
}
