// Fixture-only qualification contract; no production allowlist or backend route.
import {createHash} from 'node:crypto';
const norm=v=>JSON.stringify(v,(_,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
const eq=(a,b)=>norm(a)===norm(b),hash=v=>createHash('sha256').update(norm(v)).digest('hex');
const deny=m=>{throw Error('Item lifecycle fixture denied: '+m)};
const str=x=>typeof x==='string'&&x.length>0;
const keys=(a,k)=>Object.keys(a).every(x=>k.includes(x));
const unique=(a,k)=>new Set(a.map(x=>x[k])).size===a.length;
export async function createItemLifecycleFixturePlan({scope,operation,arguments:args,readState}={}){
 if(scope?.fixtureOnly!==true||!str(scope.owner)||!str(scope.projectId)||!Number.isSafeInteger(scope.number)||!Array.isArray(scope.disposableItemIds)||typeof readState!=='function')deny('explicit private fixture required');
 if(!args||typeof args!=='object'||Array.isArray(args))deny('object required');
 const exact=structuredClone(args);
 const normalize=s=>{
  if(s?.complete!==true||s.project?.id!==scope.projectId||s.project.owner!==scope.owner||s.project.number!==scope.number||s.project.visibility!=='PRIVATE'||s.project.closed!==false||!Array.isArray(s.items)||!unique(s.items,'id')||!unique(s.items,'contentId')||!Array.isArray(s.repositoryRecords)||!unique(s.repositoryRecords,'id')||!Array.isArray(s.fields)||!Array.isArray(s.views)||!Array.isArray(s.workflows))deny('incomplete private Project or repository fixture');
  for(const i of s.items)if(!str(i.id)||!str(i.contentId)||!['DRAFT_ISSUE','ISSUE','PULL_REQUEST'].includes(i.type)||typeof i.archived!=='boolean'||!str(i.title)||typeof i.body!=='string'||!i.fieldValues||typeof i.fieldValues!=='object')deny('incomplete item record');
  return structuredClone(s);
 };
 const base=normalize(await readState()),after=structuredClone(base);
 const item=base.items.find(x=>x.id===exact.itemId),next=after.items.find(x=>x.id===exact.itemId);
 if(!item||!scope.disposableItemIds.includes(item.id))deny('not a configured disposable item');
 let display={operation,owner:scope.owner,projectNumber:scope.number,itemTitle:item.title};
 if(operation==='gh_project_draft_edit'){
  if(!keys(exact,['itemId','title','body'])||item.type!=='DRAFT_ISSUE'||item.archived||(!Object.hasOwn(exact,'title')&&!Object.hasOwn(exact,'body'))||(exact.title!==undefined&&!str(exact.title))||(exact.body!==undefined&&typeof exact.body!=='string'))deny('invalid exact draft edit');
  if(exact.title!==undefined)next.title=exact.title;if(exact.body!==undefined)next.body=exact.body;
  display={...display,oldTitle:item.title,oldBody:item.body,newTitle:next.title,newBody:next.body};
 }else if(operation==='gh_project_item_move'){
  if(!keys(exact,['projectId','itemId','afterItemId'])||exact.projectId!==scope.projectId||item.archived||exact.afterItemId===item.id)deny('invalid move');
  const anchor=exact.afterItemId===undefined?null:base.items.find(x=>x.id===exact.afterItemId&&!x.archived);
  if(exact.afterItemId!==undefined&&!anchor)deny('invalid ordered anchor');
  after.items=after.items.filter(x=>x.id!==item.id);after.items.splice(anchor?after.items.findIndex(x=>x.id===anchor.id)+1:0,0,next);
  display={...display,oldOrder:base.items.map(x=>x.id),newOrder:after.items.map(x=>x.id)};
 }else if(operation==='gh_project_item_archive'||operation==='gh_project_item_delete'){
  if(exact.owner!==scope.owner||exact.number!==scope.number||item.type==='DRAFT_ISSUE'||!base.repositoryRecords.some(x=>x.id===item.contentId))deny('repository-backed disposable item only');
  if(operation==='gh_project_item_archive'){
   if(!keys(exact,['owner','number','itemId','undo'])||exact.undo!==undefined&&typeof exact.undo!=='boolean'||item.archived!==Boolean(exact.undo))deny('invalid archive precondition');
   next.archived=!exact.undo;display={...display,archivedBefore:item.archived,archivedAfter:next.archived};
  }else{
   if(!keys(exact,['owner','number','itemId','confirm'])||exact.confirm!==true||item.archived!==true)deny('only explicitly confirmed archived membership deletion in fixture');
   after.items=after.items.filter(x=>x.id!==item.id);display={...display,removeMembership:true,underlyingRecordPreserved:true};
  }
 }else deny('operation excluded');
 const ordered=operation==='gh_project_item_move'||operation==='gh_project_draft_edit';
 const comparable=s=>ordered?s:{...s,items:[...s.items].sort((a,b)=>a.id.localeCompare(b.id))};
 if(eq(comparable(base),comparable(after)))deny('no-op');
 const intentKey=hash(['item-lifecycle-fixture-v1',scope.projectId,operation,exact,item]);const fingerprint=hash([intentKey,base]);
 return Object.freeze({operation,intentKey,display:Object.freeze(display),validate(name,a){if(name!==operation||!eq(a,exact))deny('changed exact arguments');return structuredClone(exact);},async read(){const s=normalize(await readState());return {before:eq(comparable(base),comparable(s)),after:eq(comparable(after),comparable(s)),fingerprint};}});
}
