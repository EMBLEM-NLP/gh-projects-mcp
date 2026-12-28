// Source-only, read-only mixed Roadmap inventory gate. Never creates an owner
// review, approval capability, mutation, backend registration, or listener.
import {createHash} from 'node:crypto';
import {validGregorianDate} from './audited-date-plan.mjs';
const fail=m=>{throw Error('Roadmap inventory refused: '+m)};
const non=v=>typeof v==='string'&&v.length>0&&v.length<=2048;
const canonical=v=>JSON.stringify(v,(_,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
const eq=(a,b)=>canonical(a)===canonical(b);
const hash=v=>createHash('sha256').update(canonical(v)).digest('hex');
const sortRows=v=>[...v].sort((a,b)=>a.id.localeCompare(b.id));
const validRows=(a,max)=>Array.isArray(a)&&a.length<=max&&a.every(x=>non(x?.id))&&new Set(a.map(x=>x.id)).size===a.length;
const MAX_ITEMS=150,MAX_PAGES=10,MAX_CALLS=500;
const observedInventories=new WeakSet();
function freezeTree(v){if(v&&typeof v==='object'){for(const x of Object.values(v))freezeTree(x);Object.freeze(v);}return v;}
function decode(r){if(r?.isError||r?.content?.length!==1||r.content[0]?.type!=='text'||typeof r.content[0].text!=='string'||Buffer.byteLength(r.content[0].text)>524288)fail('incomplete or oversized read response');try{return JSON.parse(r.content[0].text)}catch{fail('malformed read response')}}
function counts(page,rows,size){
 if(!Array.isArray(rows)||rows.length>size||!Number.isSafeInteger(page.totalCount)||page.totalCount<0||page.totalCount>MAX_ITEMS||page.returnedCount!==rows.length||typeof page.hasNextPage!=='boolean')fail('bad page count');
}
const projectKey=p=>({id:p.id,owner:p.owner,number:p.number,visibility:p.visibility,closed:p.closed,updatedAt:p.updatedAt});
function identity(row){
 const c=row.content;
 const expected={ISSUE:'Issue',PULL_REQUEST:'PullRequest',DRAFT_ISSUE:'DraftIssue'}[row.type];
 if(!expected||typeof row.isArchived!=='boolean'||!non(row.updatedAt)||!non(row.createdAt)||c?.__typename!==expected||!non(c.id)||!non(c.title)||typeof c.body!=='string')fail('unavailable or unsupported item identity');
 if(expected!=='DraftIssue'&&(!Number.isSafeInteger(c.number)||c.number<1||!non(c.url)||!non(c.state)||!non(c.repository?.nameWithOwner)))fail('repository-backed item identity incomplete');
 return {id:row.id,type:row.type,isArchived:row.isArchived,createdAt:row.createdAt,updatedAt:row.updatedAt,content:row.content};
}
function snapshotIdentity(s,r){
 if(s.id!==r.id||s.type!==r.type||s.archived!==r.isArchived||s.content?.id!==r.content.id||s.content?.title!==r.content.title)fail('snapshot and independent item identity differ');
 if(r.type!=='DRAFT_ISSUE'&&(s.content?.number!==r.content.number||s.content.url!==r.content.url||s.content.state!==r.content.state))fail('snapshot issue/PR state differs');
}
function fieldKey(v){if(!non(v?.__typename))fail('unavailable field value');return non(v.field?.id)&&non(v.field?.name)?'field:'+v.field.id:'derived:'+v.__typename;}
function fieldsSorted(rows){const keys=rows.map(fieldKey);if(new Set(keys).size!==keys.length)fail('duplicate/unkeyed field values');return rows.map((value,i)=>({key:keys[i],value})).sort((a,b)=>a.key.localeCompare(b.key));}
const fieldValue=(row,id)=>row.fields.find(x=>x.key==='field:'+id)?.value??null;
export async function collectRoadmapDateInventory({owner,number,projectId,callRead,now=Date.now,pageSize=25,fieldPageSize=50,maxElapsedMs=120000}={}){
 if(!non(owner)||!Number.isSafeInteger(number)||number<1||!non(projectId)||typeof callRead!=='function'||typeof now!=='function'||!Number.isSafeInteger(pageSize)||pageSize<16||pageSize>50||!Number.isSafeInteger(fieldPageSize)||fieldPageSize<1||fieldPageSize>100||!Number.isSafeInteger(maxElapsedMs)||maxElapsedMs<1||maxElapsedMs>120000)fail('bounded owner read configuration required');
 const start=now(),coord={owner,number};if(!Number.isSafeInteger(start))fail('invalid clock');
 let calls=0;
 const read=async(n,a)=>{if(++calls>MAX_CALLS||now()-start>=maxElapsedMs||now()<start)fail('bounded read budget exceeded');let timer;try{const result=await Promise.race([Promise.resolve().then(()=>callRead(n,a)),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Roadmap read timed out')),Math.max(1,maxElapsedMs-(now()-start)));})]);if(now()-start>=maxElapsedMs||now()<start)fail('bounded read budget exceeded');return decode(result);}finally{clearTimeout(timer);}};
 async function snapshot(){
  let cursor=null,first=null,total=null;const all=[],seen=new Set(),cursors=new Set();
  for(let n=0;n<MAX_PAGES;n++){
   const x=await read('gh_project_snapshot',{...coord,limit:pageSize,...(cursor?{cursor}:{})});
   const p=x.project,i=x.items;if(p?.id!==projectId||p.owner!==owner||p.number!==number||p.visibility!=='PRIVATE'||p.closed!==false||!non(p.updatedAt))fail('private Project identity not proven');
   for(const c of [x.fields,x.views])if(!validRows(c?.nodes,MAX_ITEMS)||c.truncated!==false||c.totalCount!==c.nodes.length)fail('field/view snapshot incomplete');
   const page={...i,totalCount:i?.githubConnectionTotalCount},rows=i?.nodes;counts(page,rows,pageSize);if(!validRows(rows,pageSize)||i.query!==null)fail('snapshot is filtered or incomplete');
   if(!first){first=x;total=page.totalCount;}else if(!eq(projectKey(p),projectKey(first.project))||!eq(x.fields,first.fields)||!eq(x.views,first.views)||page.totalCount!==total)fail('snapshot changed during paging');
   for(const row of rows){if(seen.has(row.id))fail('duplicate snapshot row');seen.add(row.id);all.push(row);}
   if(all.length>total||all.length>MAX_ITEMS)fail('snapshot exceeds total');
   if(!i.hasNextPage){if(i.nextCursor!==null||all.length!==total)fail('snapshot suffix incomplete');return{project:first.project,fields:first.fields,views:first.views,rows:all};}
   if(!rows.length||!non(i.nextCursor)||cursors.has(i.nextCursor)||all.length>=total)fail('invalid snapshot cursor');cursors.add(i.nextCursor);cursor=i.nextCursor;
  }fail('snapshot page budget exceeded');
 }
 async function list(archive,expectedTimestamp){
  let cursor=null,total=null;const all=[],ids=new Set(),cursors=new Set();
  for(let n=0;n<MAX_PAGES;n++){
   const x=await read('gh_project_item_list',{...coord,pageSize,archive,...(cursor?{cursor}:{})}),rows=x.items;
   if(x.projectId!==projectId||x.projectUpdatedAt!==expectedTimestamp||x.archive!==archive||!validRows(rows,pageSize))fail('item page scope or timestamp mismatch');
   counts(x,rows,pageSize);if(total===null)total=x.totalCount;else if(total!==x.totalCount)fail('item total changed during pagination');
   for(const raw of rows){const row=identity(raw);if(ids.has(row.id)||archive!=='all'&&row.isArchived!==(archive==='archived'))fail('duplicate or archive mismatch');ids.add(row.id);all.push(row);}
   if(all.length>total||all.length>MAX_ITEMS)fail('item list exceeds total');
   if(!x.hasNextPage){if(x.nextCursor!==null||all.length!==total||x.complete!==(n===0))fail('incomplete item suffix');return all;}
   if(x.complete!==false||!rows.length||!non(x.nextCursor)||cursors.has(x.nextCursor)||all.length>=total)fail('invalid item cursor');cursors.add(x.nextCursor);cursor=x.nextCursor;
  }fail('item page budget exceeded');
 }
 async function values(row,timestamp){
  let continuation=null,total=null,seen=0;const all=[],cursors=new Set();
  for(let n=0;n<20;n++){
   const x=await read('gh_project_item_list',{...coord,itemId:row.id,fieldValuesPageSize:fieldPageSize,...(continuation?{fieldValuesContinuation:continuation}:{})}),p=x.fieldValuesPage,rows=x.fieldValues;
   if(x.projectId!==projectId||x.itemId!==row.id||x.isArchived!==row.isArchived||x.projectUpdatedAt!==timestamp||x.itemUpdatedAt!==row.updatedAt||!Array.isArray(rows)||rows.length>fieldPageSize||!Number.isSafeInteger(p?.totalCount)||p.totalCount<0||p.totalCount>1000||p.returnedCount!==rows.length||p.seenCount!==seen+rows.length||typeof p.hasNextPage!=='boolean')fail('field value identity/count drift');
   if(total===null)total=p.totalCount;else if(total!==p.totalCount)fail('field count drift');
   seen=p.seenCount;all.push(...rows);if(seen>total)fail('field total exceeded');
   if(!p.hasNextPage){if(p.nextCursor!==null||p.continuation!==null||seen!==total||p.complete!==(n===0))fail('incomplete field suffix');return fieldsSorted(all);}
   if(!rows.length||!non(p.nextCursor)||!non(p.continuation)||cursors.has(p.nextCursor)||cursors.has(p.continuation)||seen>=total||p.complete!==false)fail('invalid field cursor');cursors.add(p.nextCursor);cursors.add(p.continuation);continuation=p.continuation;
  }fail('field page budget exceeded');
 }
 const s=await snapshot(),timestamp=s.project.updatedAt;
 const all=await list('all',timestamp),active=await list('active',timestamp),archived=await list('archived',timestamp);
 if(!eq(sortRows(all),sortRows([...active,...archived])))fail('all and independent active/archive inventory differ');
 // Snapshot tool has no explicit archivedStates parameter. Accept only
 // exact equality to independently captured all OR active list; never infer
 // archived coverage from snapshot absence.
 const snapshotIds=s.rows.map(r=>r.id),allIds=all.map(r=>r.id),activeIds=active.map(r=>r.id);
 const snapshotScope=eq(snapshotIds,allIds)?'all':eq(snapshotIds,activeIds)?'active':'unconfirmed';
 if(snapshotScope==='unconfirmed')fail('snapshot order or archive scope differs');
 for(const r of s.rows)snapshotIdentity(r,all.find(x=>x.id===r.id));
 const catalog=await read('gh_project_field_list',coord),views=await read('gh_project_views_list',coord);
 if(!validRows(catalog,MAX_ITEMS)||!validRows(views,MAX_ITEMS)||!eq(catalog.map(x=>x.id).sort(),s.fields.nodes.map(x=>x.id).sort())||!eq(views.map(x=>x.id).sort(),s.views.nodes.map(x=>x.id).sort()))fail('catalogue scope incomplete');
 const statuses=catalog.filter(x=>x.name==='Status'&&x.dataType==='SINGLE_SELECT'&&x.isIssueField===false);
 if(statuses.length!==1||!validRows(statuses[0].options,MAX_ITEMS))fail('status catalog not independently known');
 const status=statuses[0],items=[];
 for(const row of all){
  const fields=await values(row,timestamp),r={...row,fields},v=fieldValue(r,status.id),brief=s.rows.find(x=>x.id===row.id);
  if(v!==null&&(v.__typename!=='ProjectV2ItemFieldSingleSelectValue'||v.field.name!==status.name||!status.options.some(o=>o.id===v.optionId&&o.name===v.name)))fail('native status inconsistent');
  if(brief&&!eq(brief.status,v===null?null:{optionId:v.optionId,name:v.name}))fail('snapshot status differs from independent value');
  items.push(r);
 }
 // Recheck both independent inventory and snapshot after every continuation.
 if(!eq(all,await list('all',timestamp))||!eq(s,await snapshot()))fail('Project drift after independent reads');
 const result=freezeTree({classification:'BOUNDED_READ_ONLY_INVENTORY',owner,number,projectId,projectUpdatedAt:timestamp,snapshotScope,counts:{all:items.length,active:active.length,archived:archived.length,issues:items.filter(i=>i.type==='ISSUE').length,pullRequests:items.filter(i=>i.type==='PULL_REQUEST').length,drafts:items.filter(i=>i.type==='DRAFT_ISSUE').length},catalog:sortRows(catalog),views:sortRows(views),items,readCalls:calls,inventorySha256:hash([s,items,catalog,views]),writeQualified:false,blockers:['INDEPENDENT_NATIVE_METADATA_AND_EVENT_ISOLATION_REQUIRED','NO_EXPANDED_DATE_WRITER']});
 observedInventories.add(result);return result;
}
export function checkBlankDateCandidates(inventory,candidates){
 if(!inventory||!observedInventories.has(inventory)||inventory.classification!=='BOUNDED_READ_ONLY_INVENTORY'||!Array.isArray(candidates)||candidates.length<1||candidates.length>11)fail('bounded explicit blank-date candidates required');
 const seen=new Set(),status=inventory.catalog.find(x=>x.name==='Status'&&x.dataType==='SINGLE_SELECT'&&x.isIssueField===false),done=status?.options.filter(o=>o.name==='Done')??[];
 if(done.length!==1)fail('exact Done option unavailable');
 for(const c of candidates){
  const k=c?.itemId+':'+c?.fieldId;if(!c||typeof c!=='object'||seen.has(k)||c.expectedOld!==null||!validGregorianDate(c.date)||!['Implemented','Completed'].includes(c.fieldName))fail('duplicate or invalid blank-date candidate');seen.add(k);
  const row=inventory.items.find(r=>r.id===c.itemId),field=inventory.catalog.find(x=>x.id===c.fieldId);
  if(!row||row.isArchived!==false||row.content.id!==c.contentId||row.content.title!==c.title||field?.name!==c.fieldName||field.dataType!=='DATE'||field.isIssueField!==false||fieldValue(row,status.id)?.optionId!==done[0].id)fail('target identity, archive, Done or date-field mismatch');
  const old=fieldValue(row,c.fieldId);if(old!==null&&(old.__typename!=='ProjectV2ItemFieldDateValue'||old.field.name!==c.fieldName||old.date!==null))fail('expected blank field changed');
 }
 return {classification:'READ_ONLY_BLANK_FIELDS_CHECKED',candidateCount:candidates.length,writeQualified:false,inventorySha256:inventory.inventorySha256};
}
