import test from 'node:test';import assert from 'node:assert/strict';
import {collectRoadmapDateInventory,checkBlankDateCandidates} from './roadmap-date-inventory.mjs';
const projectId='PVT_FIXTURE',owner='SYNTHETIC',number=1,timestamp='2026-12-25T00:00:00Z';
const coord={projectId,owner,number};
const catalog=[{id:'STATUS',name:'Status',dataType:'SINGLE_SELECT',isIssueField:false,options:[{id:'DONE',name:'Done'},{id:'TODO',name:'Todo'}]},{id:'IMPL',name:'Implemented',dataType:'DATE',isIssueField:false},{id:'COMP',name:'Completed',dataType:'DATE',isIssueField:false},{id:'TITLE',name:'Title',dataType:'TEXT',isIssueField:false}];
const views=[{id:'VIEW',name:'Fixture roadmap',layout:'ROADMAP_LAYOUT'}];
const typeOf=i=>i%10===0?'DRAFT_ISSUE':i%3===0?'PULL_REQUEST':'ISSUE';
const rows=Array.from({length:103},(_,i)=>{
 const type=typeOf(i),content={__typename:{ISSUE:'Issue',PULL_REQUEST:'PullRequest',DRAFT_ISSUE:'DraftIssue'}[type],id:'CONTENT'+i,title:'Fixture '+i,body:'Body '+i};
 if(type!=='DRAFT_ISSUE')Object.assign(content,{number:i+1,url:'https://github.com/SYNTHETIC/fixture/'+(type==='ISSUE'?'issues/':'pull/')+(i+1),state:type==='ISSUE'?'CLOSED':'MERGED',repository:{nameWithOwner:'SYNTHETIC/fixture'}});
 return {id:'ITEM'+i,type,isArchived:i>=98,createdAt:timestamp,updatedAt:timestamp,content};
});
const f=(id,name,type,value)=>({__typename:type,field:{id,name},...value});
const values=row=>[f('STATUS','Status','ProjectV2ItemFieldSingleSelectValue',{name:'Done',optionId:'DONE'}),f('TITLE','Title','ProjectV2ItemFieldTextValue',{text:row.content.title}),f('IMPL','Implemented','ProjectV2ItemFieldDateValue',{date:null}),f('COMP','Completed','ProjectV2ItemFieldDateValue',{date:null})];
function fixture({snapshotAll=false,defect}={}){
 let calls=0,snapshots=0,allLists=0;const trace=[];
 const page=(items,size,cursor)=>{const offset=cursor?Number(cursor.split('-').at(-1)):0,part=items.slice(offset,offset+size),next=offset+part.length;return{part,next,hasNextPage:next<items.length}};
 const wrap=v=>({content:[{type:'text',text:JSON.stringify(v)}]});
 const callRead=(name,a)=>{
  calls++;trace.push({name,a});assert.equal(a.owner,owner);assert.equal(a.number,number);
  if(name==='gh_project_snapshot'){
   if(!a.cursor)snapshots++;const source=snapshotAll?rows:rows.filter(x=>!x.isArchived),p=page(source,a.limit,a.cursor);
   const nodes=p.part.map(r=>{const {body:_body,repository:_repository,__typename:_t,...content}=r.content;return{id:r.id,type:r.type,archived:r.isArchived,content,status:{optionId:'DONE',name:'Done'}}});
   if(defect==='snapshotDuplicate'&&a.cursor)nodes[0]={...nodes[0],id:'ITEM0'};
   const stamp=defect==='finalDrift'&&snapshots>1?'2026-12-26T00:00:00Z':timestamp;
   return wrap({project:{...coord,id:projectId,visibility:'PRIVATE',closed:false,updatedAt:stamp},fields:{nodes:catalog,totalCount:catalog.length,truncated:false},views:{nodes:views,totalCount:views.length,truncated:false},items:{nodes,returnedCount:nodes.length,githubConnectionTotalCount:source.length,hasNextPage:p.hasNextPage,nextCursor:p.hasNextPage?'s-'+p.next:null,query:null}});
  }
  if(name==='gh_project_field_list')return wrap(catalog);
  if(name==='gh_project_views_list')return wrap(views);
  assert.equal(name,'gh_project_item_list');
  if(a.itemId){
   const r=rows.find(x=>x.id===a.itemId),v=values(r);if(defect==='nonblankTarget'&&r.id==='ITEM0')v.find(x=>x.field.id==='COMP').date='2026-12-24';const p=page(v,a.fieldValuesPageSize,a.fieldValuesContinuation);
   const sameArchive=defect==='archiveFieldDrift'&&r.isArchived?false:r.isArchived;
   return wrap({projectId,projectUpdatedAt:timestamp,itemId:r.id,itemUpdatedAt:r.updatedAt,isArchived:sameArchive,fieldValues:p.part,fieldValuesPage:{totalCount:v.length,returnedCount:p.part.length,seenCount:p.next,hasNextPage:p.hasNextPage,nextCursor:p.hasNextPage?'c-'+p.next:null,continuation:p.hasNextPage?'f-'+p.next:null,complete:!a.fieldValuesContinuation&&!p.hasNextPage}});
  }
  if(a.archive==='all'&&!a.cursor)allLists++;
  const source=rows.filter(r=>a.archive==='all'||r.isArchived===(a.archive==='archived')),p=page(source,a.pageSize,a.cursor),items=structuredClone(p.part);
  if(defect==='redactedPR'&&a.archive==='all'){const pr=items.find(x=>x.type==='PULL_REQUEST');if(pr)pr.content=null;}
  if(defect==='archiveMismatch'&&a.archive==='archived')items[0].content.title='Drift';
  if(defect==='pageTimestamp'&&a.archive==='all'&&a.cursor)return wrap({projectId,projectUpdatedAt:'changed',archive:a.archive,items});
  if(defect==='cursorRepeated'&&a.archive==='all'&&a.cursor)return wrap({projectId,projectUpdatedAt:timestamp,archive:a.archive,items,totalCount:source.length,returnedCount:items.length,hasNextPage:true,nextCursor:a.cursor,complete:false});
  if(defect==='finalInventoryDrift'&&allLists>1&&a.archive==='all')items[0].content.title='Changed';
  return wrap({projectId,projectUpdatedAt:timestamp,archive:a.archive,items,totalCount:source.length,returnedCount:items.length,hasNextPage:p.hasNextPage,nextCursor:p.hasNextPage?'l-'+p.next:null,complete:!a.cursor&&!p.hasNextPage});
 };
 return{callRead,trace,calls:()=>calls};
}
for(const snapshotAll of [false,true])test('103 mixed rows, independent archive scope and 206 field pages; no write qualification ('+(snapshotAll?'all snapshot':'active snapshot')+')',async()=>{
 const f=fixture({snapshotAll}),r=await collectRoadmapDateInventory({...coord,callRead:f.callRead,pageSize:25,fieldPageSize:2});
 assert.equal(r.classification,'BOUNDED_READ_ONLY_INVENTORY');assert.equal(r.snapshotScope,snapshotAll?'all':'active');
 assert.equal(r.counts.all,103);assert.equal(r.counts.active,98);assert.equal(r.counts.archived,5);assert.ok(r.counts.pullRequests>0&&r.counts.drafts>0);
 assert.equal(r.items.length,103);assert.equal(r.writeQualified,false);assert.equal(f.trace.filter(x=>x.a.itemId).length,206);assert.equal(r.readCalls,f.calls());assert.ok(r.readCalls<500);
 const candidates=r.items.slice(0,11).map(i=>({itemId:i.id,contentId:i.content.id,title:i.content.title,fieldId:'COMP',fieldName:'Completed',date:'2026-12-25',expectedOld:null}));
 assert.equal(checkBlankDateCandidates(r,candidates).candidateCount,11);assert.equal(checkBlankDateCandidates(r,candidates).writeQualified,false);
 const first={...candidates[0]};
 for(const c of [{...first,expectedOld:'2026-12-24'},{...first,date:'2026-02-29'},{...first,contentId:'unknown'},{...first,fieldName:'other'},{itemId:r.items[102].id,contentId:r.items[102].content.id,title:r.items[102].content.title,fieldId:'COMP',fieldName:'Completed',date:first.date,expectedOld:null}])assert.throws(()=>checkBlankDateCandidates(r,[c]));
 assert.throws(()=>checkBlankDateCandidates(r,[first,first]),/duplicate/);
 const changed=structuredClone(r);changed.items[0].fields.find(x=>x.key==='field:COMP').value.date='2026-12-24';assert.throws(()=>checkBlankDateCandidates(changed,[first]),/bounded explicit/);assert.equal(Object.isFrozen(r.items[0].fields),true);
});
for(const defect of ['snapshotDuplicate','archiveFieldDrift','redactedPR','archiveMismatch','pageTimestamp','cursorRepeated','finalDrift','finalInventoryDrift'])test('fails closed on '+defect,async()=>{
 const f=fixture({defect});await assert.rejects(collectRoadmapDateInventory({...coord,callRead:f.callRead,pageSize:25,fieldPageSize:2}),/Roadmap inventory refused/);
});

test('only collector-branded immutable inventory accepted; genuine nonblank candidate refused',async()=>{
 const f=fixture({defect:'nonblankTarget'}),r=await collectRoadmapDateInventory({...coord,callRead:f.callRead,pageSize:25,fieldPageSize:2});
 const row=r.items[0],c={itemId:row.id,contentId:row.content.id,title:row.content.title,fieldId:'COMP',fieldName:'Completed',expectedOld:null,date:'2026-12-25'};
 assert.throws(()=>checkBlankDateCandidates(r,[c]),/expected blank/);
 assert.throws(()=>checkBlankDateCandidates({...r},[c]),/bounded explicit/);
 assert.throws(()=>{r.items[0].fields[0].value.date=null},TypeError);
});
