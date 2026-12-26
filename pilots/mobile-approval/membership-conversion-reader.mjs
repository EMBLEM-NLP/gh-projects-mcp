// Host-only read adapter for disposable membership and draft conversion.
// No mutation transport, client-provided audit data, or deployment is exposed here.
import {createHash} from 'node:crypto';
const fail=m=>{throw Error('Membership/conversion reader denied: '+m)};
const s=v=>typeof v==='string'&&v.length>0;
const stable=v=>JSON.stringify(v,(_,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
const eq=(a,b)=>stable(a)===stable(b);
const digest=v=>createHash('sha256').update(stable(v)).digest('hex');
const unique=(v,k='id')=>Array.isArray(v)&&v.every(x=>s(x?.[k]))&&new Set(v.map(x=>x[k])).size===v.length;
const byId=v=>[...v].sort((a,b)=>a.id.localeCompare(b.id));
const strip=(v,...keys)=>Object.fromEntries(Object.entries(v).filter(([k])=>!keys.includes(k)));
const decode=r=>{
 if(r?.isError||r?.content?.length!==1||r.content[0]?.type!=='text'||typeof r.content[0].text!=='string'||Buffer.byteLength(r.content[0].text)>524288)fail('incomplete MCP envelope');
 try{return JSON.parse(r.content[0].text);}catch{fail('malformed MCP envelope');}
};
// These fields are from GitHub's public GraphQL Repository, Issue, PullRequest,
// DraftIssue documentation. The query is bounded (no truncated connection is accepted).
const page='totalCount pageInfo { hasNextPage }';
const actor='nodes { id login } '+page;
const labels='nodes { id name } '+page;
const record='id number title body url state repository { id } assignees(first:25) { '+actor+' } labels(first:25) { '+labels+' } milestone { id number title }';
export const REPOSITORY_READ_QUERY=`query DisposableMembershipRepository($owner:String!,$repo:String!){
 repository(owner:$owner,name:$repo){id name owner{login} visibility isArchived hasIssuesEnabled
  issues(first:30){ ${page} nodes{${record}}}
  pullRequests(first:30){ ${page} nodes{${record}}}
 }
}`;
export const DRAFT_READ_QUERY=`query DisposableDraftContent($itemId:ID!){node(id:$itemId){... on ProjectV2Item{
 id project{id} isArchived type content{__typename ... on DraftIssue{id title body assignees(first:25){${actor}}}}
}}}`;
function connection(c,max,what){
 if(c?.pageInfo?.hasNextPage!==false||!Number.isSafeInteger(c.totalCount)||c.totalCount<0||c.totalCount>=max||!unique(c.nodes)||c.totalCount!==c.nodes.length)fail('incomplete or bounded '+what);
 return c.nodes;
}
const data=r=>{if(!r?.data||r.errors?.length)fail('GraphQL response incomplete');return r.data;};
function recordFrom(raw,kind,repo){
 if(!s(raw.id)||!s(raw.title)||typeof raw.body!=='string'||!Number.isSafeInteger(raw.number)||raw.number<1||raw.repository?.id!==repo.id||raw.url!=='https://github.com/'+repo.owner+'/'+repo.name+'/'+(kind==='ISSUE'?'issues':'pull')+'/'+raw.number||!['OPEN','CLOSED','MERGED'].includes(raw.state)||kind==='ISSUE'&&raw.state==='MERGED'||!Object.hasOwn(raw,'milestone'))fail('repository record identity incomplete');
 const assignees=byId(connection(raw.assignees,25,'assignees'));if(!assignees.every(a=>s(a.login)))fail('assignee login missing');
 const labels=byId(connection(raw.labels,25,'labels'));if(!labels.every(a=>s(a.name)))fail('label name missing');
 if(raw.milestone!==null&&(!s(raw.milestone?.id)||!Number.isSafeInteger(raw.milestone.number)||!s(raw.milestone.title)))fail('milestone incomplete');
 return {id:raw.id,kind,number:raw.number,repositoryId:repo.id,url:raw.url,title:raw.title,body:raw.body,state:raw.state,assignees,labels,milestone:raw.milestone};
}
function repoState(raw,target){
 if(raw?.id!==target.repositoryId||raw.owner?.login!==target.repoOwner||raw.name!==target.repo||raw.visibility!=='PRIVATE'||raw.isArchived!==false||raw.hasIssuesEnabled!==true)fail('private repository ID or scope mismatch');
 const repository={id:raw.id,owner:raw.owner.login,name:raw.name,visibility:raw.visibility,archived:raw.isArchived,hasIssuesEnabled:raw.hasIssuesEnabled};
 const repositoryRecords=byId([...connection(raw.issues,30,'repository issues').map(x=>recordFrom(x,'ISSUE',repository)),...connection(raw.pullRequests,30,'repository pull requests').map(x=>recordFrom(x,'PULL_REQUEST',repository))]);
 if(!unique(repositoryRecords)||new Set(repositoryRecords.map(x=>x.number)).size!==repositoryRecords.length)fail('duplicate repository record');
 return {repository,repositoryRecords};
}
function meta(snap,target){
 const p=snap?.project,i=snap?.items;
 if(p?.id!==target.projectId||p.owner!==target.owner||p.number!==target.number||p.visibility!=='PRIVATE'||p.closed!==false||i?.query!==null||i.hasNextPage!==false||i.nextCursor!==null||!unique(i.nodes)||i.returnedCount!==i.nodes.length||i.githubConnectionTotalCount!==i.nodes.length||i.nodes.length>=50)fail('private project snapshot incomplete');
 for(const c of [snap.fields,snap.views])if(c?.truncated!==false||!unique(c.nodes)||c.totalCount!==c.nodes.length)fail('metadata snapshot incomplete');
 return snap;
}
function sameIds(a,b){return eq(byId(a).map(x=>x.id),byId(b).map(x=>x.id));}
const customTypes=new Set(['ProjectV2ItemFieldTextValue','ProjectV2ItemFieldNumberValue','ProjectV2ItemFieldDateValue','ProjectV2ItemFieldSingleSelectValue','ProjectV2ItemFieldIterationValue','ProjectV2ItemFieldMultiSelectValue']);
const derived=['ProjectV2ItemFieldUserValue','ProjectV2ItemFieldLabelValue','ProjectV2ItemFieldMilestoneValue','ProjectV2ItemFieldRepositoryValue'];
function fieldsFor(row,fields){
 const a=row.fieldValues,b=row.fieldValuesPage;
 if(!Array.isArray(a)||!a.every(Boolean)||b?.complete!==true||b.hasNextPage!==false||b.nextCursor!==null||b.continuation!==null||b.totalCount!==a.length||b.seenCount!==a.length||b.returnedCount!==a.length)fail('incomplete item field values');
 const out={},seenDerived=new Set();
 for(const f of a){
  if(derived.includes(f.__typename)){
   // Existing page-mode GraphQL only returns __typename for these repository-
   // derived fields. They are checked from authoritative Issue/DraftIssue data.
   // Only allow once per type, never ignore an unknown/custom field silently.
   if(seenDerived.has(f.__typename)||Object.keys(f).some(k=>k!=='__typename'))fail('unsupported derived field value');
   seenDerived.add(f.__typename);continue;
  }
  if(!customTypes.has(f.__typename)||!s(f.field?.id)||Object.hasOwn(out,f.field.id))fail('unsupported or duplicate field value');
  const def=fields.find(x=>x.id===f.field.id);
  if(!def||def.name!==f.field.name||def.isIssueField!==false)fail('field identity or issue-backed field unknown');
  const v=strip(f,'field','__typename');
  const required={ProjectV2ItemFieldTextValue:['text'],ProjectV2ItemFieldNumberValue:['number'],ProjectV2ItemFieldDateValue:['date'],ProjectV2ItemFieldSingleSelectValue:['optionId','name','color'],ProjectV2ItemFieldIterationValue:['iterationId','title','startDate','duration'],ProjectV2ItemFieldMultiSelectValue:['value','options']}[f.__typename];
  if(!required.every(k=>Object.hasOwn(v,k))||Object.keys(v).some(k=>!required.includes(k)))fail('field value incomplete');
  out[f.field.id]={type:f.__typename,...v};
 }
 return out;
}
export function createMembershipConversionReader({target,callRead,query,verifyIsolation}={}){
 target=structuredClone(target??{});
 if(![target.owner,target.projectId,target.repoOwner,target.repo,target.repositoryId].every(s)||target.owner!==target.repoOwner||!Number.isSafeInteger(target.number)||target.number<1||![callRead,query,verifyIsolation].every(f=>typeof f==='function'))fail('fixed owner target and trusted host callbacks required');
 const coord={owner:target.owner,number:target.number};
 const read=async(n,a)=>decode(await callRead(n,a));
 const snapshot=async()=>meta(await read('gh_project_snapshot',{...coord,limit:50}),target);
 const repertoire=async()=>repoState(data(await query(REPOSITORY_READ_QUERY,{owner:target.repoOwner,repo:target.repo})).repository,target);
 async function collect(){
  const snap=await snapshot(), repo=await repertoire();
  const rows=await read('gh_project_item_list',{...coord,pageSize:50,archive:'all'});
  if(rows.projectId!==target.projectId||rows.archive!=='all'||rows.complete!==true||rows.hasNextPage!==false||rows.nextCursor!==null||!unique(rows.items)||rows.totalCount!==rows.items.length||rows.returnedCount!==rows.items.length||!sameIds(rows.items,snap.items.nodes)||!eq(rows.items.map(i=>i.id),snap.items.nodes.map(i=>i.id)))fail('project page incomplete or archive membership changed');
  const fields=await read('gh_project_field_list',coord),views=await read('gh_project_views_list',coord);
  if(!unique(fields)||!unique(views)||!sameIds(fields,snap.fields.nodes)||!sameIds(views,snap.views.nodes)||fields.some(f=>typeof f.isIssueField!=='boolean'||f.isIssueField))fail('unsupported or incomplete field/view catalogue');
  const wf=await read('gh_project_workflow_list',{projectId:target.projectId,pageSize:100});
  if(wf.hasNextPage!==false||wf.nextCursor!==null||!unique(wf.nodes)||wf.totalCount!==wf.nodes.length||wf.nodes.some(w=>w.project?.id!==target.projectId||typeof w.enabled!=='boolean'||!s(w.name)||!Number.isSafeInteger(w.number)||!s(w.updatedAt)))fail('workflow inventory incomplete');
  const workflows=byId(wf.nodes);
  const items=[];
  for(const row of rows.items){
   const native=snap.items.nodes.find(x=>x.id===row.id),r=row.content,c=native?.content;
   if(row.isArchived!==false||native.archived!==false||row.type!==native.type||!c||!r||r.id!==c.id||r.title!==c.title||typeof r.body!=='string')fail('redacted or mismatched item identity');
   let content;
   if(row.type==='DRAFT_ISSUE'){
    const d=data(await query(DRAFT_READ_QUERY,{itemId:row.id})).node;
    if(d?.id!==row.id||d.project?.id!==target.projectId||d.isArchived!==false||d.type!=='DRAFT_ISSUE'||d.content?.__typename!=='DraftIssue'||d.content.id!==r.id||d.content.title!==r.title||d.content.body!==r.body||r.__typename!=='DraftIssue')fail('draft identity or body mismatch');
    const assignees=byId(connection(d.content.assignees,25,'draft assignees'));if(assignees.some(a=>!s(a.login)))fail('draft assignees incomplete');
    content={id:r.id,kind:'DRAFT_ISSUE',title:r.title,body:r.body,assignees};
   }else{
    content=repo.repositoryRecords.find(x=>x.id===r.id);
    if(!content||content.kind!==row.type||content.title!==r.title||content.body!==r.body||content.number!==r.number||content.url!==r.url||content.state!==r.state||r.repository?.nameWithOwner!==target.repoOwner+'/'+target.repo||c.url!==content.url||c.number!==content.number||c.state!==content.state)fail('native item is not exact repository record');
   }
   items.push({id:row.id,archived:false,content,projectFieldValues:fieldsFor(row,fields)});
  }
  const last=await snapshot(),lastRepo=await repertoire();
  if(!eq(snap,last)||!eq(repo,lastRepo))fail('project or repository changed during read');
  // Keep all workflows and full view/field catalogs in the fingerprint. Exclude
  // only project updatedAt (mutation changes timestamp), not configuration.
  const project=strip(snap.project,'updatedAt');
  const result={complete:true,project,...repo,items,fields:byId(fields),views:byId(views),workflows};
  // verifyIsolation must be configured outside connector arguments. Native list
  // only exposes name/enabled, not trigger or filter. It cannot certify safety.
  // Bind a separately verified isolation audit to exact IDs and workflow state.
  const scopeFingerprint=digest({project,repository:repo.repository,workflows});
  const proof=await verifyIsolation({project:structuredClone(project),repository:structuredClone(repo.repository),workflows:structuredClone(workflows),scopeFingerprint});
  if(proof?.verified!==true||proof.scopeFingerprint!==scopeFingerprint||proof.projectId!==target.projectId||proof.repositoryId!==target.repositoryId||!s(proof.auditId)||proof.externalSideEffectsExcluded!==true||proof.workflowTriggersVerified!==true)fail('owner-host isolation audit not independently verified');
  return {...result,workflowScopeVerified:true};
 }
 return async()=>{const first=await collect(),last=await collect();if(!eq(first,last))fail('two complete inventories disagree');return last;};
}


// Adapter for pinned GhCliBackend.gql and GitHubApiBackend.gql scalar-flag contract.
// Do not export to connector; this accepts exactly the reader's two static queries.
export function createMembershipReadQuery(backend){
 if(typeof backend?.gql!=='function')fail('authenticated native backend required');
 return async(document,values)=>{
  const keys=document===REPOSITORY_READ_QUERY?['owner','repo']:document===DRAFT_READ_QUERY?['itemId']:null;
  if(!keys||!values||Object.keys(values).length!==keys.length||keys.some(k=>!s(values[k])||values[k].length>256))fail('unexpected read document or variables');
  return backend.gql(document,...keys.flatMap(k=>['-f',k+'='+values[k]]));
 };
}

