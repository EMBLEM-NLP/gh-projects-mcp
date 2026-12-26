import{test}from'node:test';import assert from'node:assert/strict';
import{createMembershipConversionReader,REPOSITORY_READ_QUERY,DRAFT_READ_QUERY}from'./membership-conversion-reader.mjs';
import{createMembershipAddPlan,createDraftConversionPlan}from'./membership-conversion-plan.mjs';
import{readProjectItems}from'../../lib/project-reads.mjs';
const target={owner:'FIXTURE',number:22,projectId:'PVT_DISPOSABLE',repoOwner:'FIXTURE',repo:'private-canary',repositoryId:'R_PRIVATE'};
const page=nodes=>({totalCount:nodes.length,nodes,pageInfo:{hasNextPage:false,endCursor:null}});
const record={id:'I_SOURCE',number:1,title:'Membership canary',body:'source',url:'https://github.com/FIXTURE/private-canary/issues/1',state:'OPEN',repository:{id:'R_PRIVATE'},assignees:page([]),labels:page([]),milestone:null};
const converted={...record,id:'I_CREATED',number:2,title:'Conversion canary',body:'draft exact',url:'https://github.com/FIXTURE/private-canary/issues/2'};
const draft={id:'DI_SOURCE',title:'Conversion canary',body:'draft exact',__typename:'DraftIssue'};
const field={id:'PVTSSF_STATUS',name:'Status',dataType:'SINGLE_SELECT',isIssueField:false,type:'ProjectV2SingleSelectField',options:[{id:'todo',name:'Todo',color:'GRAY',description:''}]};
const value={__typename:'ProjectV2ItemFieldSingleSelectValue',optionId:'todo',name:'Todo',color:'GRAY',field:{id:field.id,name:'Status'}};
const newFields={[field.id]:{type:value.__typename,optionId:'todo',name:'Todo',color:'GRAY'}};
const draftRow={id:'PVTI_DRAFT',type:'DRAFT_ISSUE',isArchived:false,createdAt:'2026-01-01T00:00:00Z',updatedAt:'2026-01-01T00:00:00Z',content:draft,fieldValues:page([value])};
const nativeRow=r=>({id:'PVTI_'+r.id,type:'ISSUE',isArchived:false,createdAt:'2026-01-01T00:00:00Z',updatedAt:'2026-01-01T00:00:00Z',content:{id:r.id,number:r.number,title:r.title,body:r.body,url:r.url,state:r.state,repository:{nameWithOwner:'FIXTURE/private-canary'},__typename:'Issue'},fieldValues:page([value,{__typename:'ProjectV2ItemFieldRepositoryValue'}])});
const clone=structuredClone;
function fixture(){
 const backing={items:[clone(draftRow)],records:[clone(record)],fields:[clone(field)],views:[],workflows:[],repoId:target.repositoryId,visibility:'PRIVATE',audit:true,external:true,calls:[],draftAssignees:[],changeOnRead:false};
 const response=v=>({content:[{type:'text',text:JSON.stringify(v)}]});
 const query=async(q,args)=>{
   backing.calls.push(q===REPOSITORY_READ_QUERY?'repository':q===DRAFT_READ_QUERY?'draft':'unexpected');
   assert.match(q,/^query /); // never invoke a mutation in read adapter
   if(q===REPOSITORY_READ_QUERY){assert.deepEqual(args,{owner:target.repoOwner,repo:target.repo});return{data:{repository:{id:backing.repoId,name:target.repo,owner:{login:target.repoOwner},visibility:backing.visibility,isArchived:false,hasIssuesEnabled:true,issues:{...page(backing.records),...(backing.truncated?{pageInfo:{hasNextPage:true}}:{})},pullRequests:page([])}}};}
   assert.equal(q,DRAFT_READ_QUERY);const row=backing.items.find(x=>x.id===args.itemId);return{data:{node:{id:args.itemId,project:{id:target.projectId},isArchived:false,type:row.type,content:{...row.content,assignees:page(backing.draftAssignees)}}}};
 };
 const callRead=async(n,args)=>{
   backing.calls.push(n);
   if(n==='gh_project_snapshot'){
    return response({project:{id:target.projectId,owner:target.owner,number:target.number,visibility:'PRIVATE',closed:false,title:'Disposable',updatedAt:'2026-01-01T00:00:00Z'},items:{nodes:backing.items.map(i=>({id:i.id,type:i.type,archived:i.isArchived,content:{id:i.content.id,title:i.content.title,...(i.type!=='DRAFT_ISSUE'?{number:i.content.number,url:i.content.url,state:i.content.state}:{})},status:{optionId:'todo',name:'Todo'}})),returnedCount:backing.items.length,githubConnectionTotalCount:backing.items.length,query:null,nextCursor:null,hasNextPage:false},fields:{nodes:backing.fields,totalCount:backing.fields.length,truncated:false},views:{nodes:backing.views,totalCount:backing.views.length,truncated:false}});
   }
   if(n==='gh_project_item_list'){
    assert.equal(args.archive,'all');
    // Run actual pinned repo readProjectItems normalizer, same one registered by server-factory.
    const value=readProjectItems('organization',()=>({data:{organization:{projectV2:{id:target.projectId,updatedAt:'2026-01-01T00:00:00Z',items:page(backing.items)}}}}),{owner:target.owner,number:target.number,limit:args.pageSize,archive:args.archive});
    if(backing.badPage)value.complete=false;
    return response(value);
   }
   if(n==='gh_project_field_list')return response(backing.fields);
   if(n==='gh_project_views_list')return response(backing.views);
   if(n==='gh_project_workflow_list')return response({nodes:backing.workflows,totalCount:backing.workflows.length,hasNextPage:false,nextCursor:null});
   throw Error('unexpected read');
 };
 const verifyIsolation=async audit=>({verified:backing.audit,projectId:target.projectId,repositoryId:target.repositoryId,scopeFingerprint:audit.scopeFingerprint,auditId:'fixture-only',externalSideEffectsExcluded:backing.external,workflowTriggersVerified:backing.audit});
 const readState=createMembershipConversionReader({target,callRead,query,verifyIsolation});
 return {backing,readState};
}
const add=f=>createMembershipAddPlan({target:{...target,contentId:record.id,kind:'ISSUE',contentNumber:1,expectedProjectFieldValues:newFields},readState:f.readState});
const conv=f=>createDraftConversionPlan({target:{...target,itemId:draftRow.id,draftId:draft.id,title:draft.title,body:draft.body},readState:f.readState});
const encode=v=>({content:[{type:'text',text:JSON.stringify(v)}]});
test('actual page read normalizer plus authoritative native repository/draft query builds prior plan',async()=>{const f=fixture();const p=await add(f);assert.equal((await p.read()).before,true);f.backing.items.push(nativeRow(record));assert.equal((await p.read()).after,true);const ack=p.decodeAcknowledgement(encode({id:'PVTI_I_SOURCE'}));assert.equal((await p.confirmAcknowledgement({ack,read:p.read,delay:async()=>{}})).verified,true);assert.ok(f.backing.calls.includes('repository'));assert.ok(f.backing.calls.includes('draft'));});
test('conversion authoritative replacement and acknowledgement native id/issue number/url',async()=>{const f=fixture();const p=await conv(f);f.backing.items[0]={...nativeRow(converted),id:draftRow.id};f.backing.records.push(converted);const ack=p.decodeAcknowledgement(encode({id:draftRow.id,content:{number:2,url:converted.url}}));assert.equal((await p.read()).after,true);assert.equal((await p.confirmAcknowledgement({ack,read:p.read,delay:async()=>{}})).verified,true);assert.equal((await p.confirmAcknowledgement({ack:{...ack,url:record.url},read:p.read,delay:async()=>{}})).verified,false);});
test('private repository wrong ID, public destination and incomplete records fail closed',async()=>{const f=fixture();f.backing.repoId='R_OTHER';await assert.rejects(add(f),/repository ID/);f.backing.repoId=target.repositoryId;f.backing.visibility='PUBLIC';await assert.rejects(add(f),/repository ID/);f.backing.visibility='PRIVATE';f.backing.truncated=true;await assert.rejects(add(f),/incomplete or bounded/);});
test('workflow enablement alone never verifies external isolation',async()=>{const f=fixture();f.backing.workflows.push({id:'PVTFW_1',project:{id:target.projectId},name:'Auto-add',enabled:true,number:1,updatedAt:'2026-01-01'});f.backing.audit=false;await assert.rejects(add(f),/isolation audit/);f.backing.audit=true;f.backing.external=false;await assert.rejects(add(f),/isolation audit/);});
test('incomplete archive page and unsupported field values fail closed',async()=>{const f=fixture();f.backing.badPage=true;await assert.rejects(add(f),/project page/);f.backing.badPage=false;f.backing.items[0].fieldValues=page([{__typename:'ProjectV2ItemIssueFieldValue'}]);await assert.rejects(add(f),/unsupported or duplicate/);});
test('unknown issue-backed fields fail closed',async()=>{const f=fixture();f.backing.fields[0].isIssueField=true;await assert.rejects(conv(f),/field\/view catalogue/);});
test('draft assignees and source body must remain exact',async()=>{const f=fixture();f.backing.draftAssignees=[{id:'U_1',login:'fixture'}];const p=await conv(f);f.backing.items[0]={...nativeRow(converted),id:draftRow.id};f.backing.records.push(converted);assert.equal((await p.read()).after,false);});


test('native backend read adapter binds only two fixed documents with scalar flags',async()=>{const {createMembershipReadQuery}=await import('./membership-conversion-reader.mjs');const calls=[];const query=createMembershipReadQuery({gql:(q,...args)=>{calls.push({q,args});return {data:{}};}});await query(REPOSITORY_READ_QUERY,{owner:'FIXTURE',repo:'private-canary'});await query(DRAFT_READ_QUERY,{itemId:'PVTI_DRAFT'});assert.deepEqual(calls,[{q:REPOSITORY_READ_QUERY,args:['-f','owner=FIXTURE','-f','repo=private-canary']},{q:DRAFT_READ_QUERY,args:['-f','itemId=PVTI_DRAFT']}]);await assert.rejects(query('mutation{bad}',{}),/unexpected read/);await assert.rejects(query(DRAFT_READ_QUERY,{itemId:'PVTI_DRAFT',extra:'bad'}),/unexpected read/);assert.equal(calls.length,2);});
