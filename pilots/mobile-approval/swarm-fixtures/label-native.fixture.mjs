// Offline-only fixture for one exact unassigned repository label creation.
// Uses GitHubApiBackend transport but rejects any non-fixture host or real endpoint.
import {createHash} from 'node:crypto';
const fail=m=>{throw Error('Label canary denied: '+m)};
const stable=x=>JSON.stringify(x,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b))):v);
const same=(a,b)=>stable(a)===stable(b);
const digest=x=>createHash('sha256').update(stable(x)).digest('hex');
const non=x=>typeof x==='string'&&x.length>0;
const identifier=x=>typeof x==='string'&&/^[A-Za-z0-9_=-]{4,256}$/.test(x);
const color=x=>typeof x==='string'&&/^[0-9a-fA-F]{6}$/.test(x);
const safeName=x=>typeof x==='string'&&/^canary-label-[a-z0-9-]{1,30}$/.test(x);
const safeDesc=x=>typeof x==='string'&&x.length>0&&x.length<=100&&!/[@#\n\r]/.test(x)&&!(/https?:\/\//i.test(x));
const sortById=x=>[...x].sort((a,b)=>a.id.localeCompare(b.id));
const unique=a=>a.every(x=>identifier(x.id))&&new Set(a.map(x=>x.id)).size===a.length;
function complete(c){return Number.isSafeInteger(c?.totalCount)&&Array.isArray(c?.nodes)&&c.nodes.length===c.totalCount&&c.pageInfo?.hasNextPage===false&&unique(c.nodes);}
function requireFixture(backend,target){if(target?.offlineFixture!==true||!non(target.owner)||!non(target.repo)||!(/^[A-Za-z0-9_-]+$/.test(target.owner))||!(/^(?!\.{1,2}$)[A-Za-z0-9_.-]+$/.test(target.repo))||!identifier(target.repositoryId)||!Array.isArray(target.controlIds)||target.controlIds.length<2||target.controlIds.length>20||!target.controlIds.every(identifier)||new Set(target.controlIds).size!==target.controlIds.length)fail('exact private fixture control set required');if(backend?.kind!=='github-api'||backend.apiUrl!=='https://fixture.invalid'||backend.graphqlUrl!=='https://fixture.invalid/graphql'||typeof backend.rest!=='function'||typeof backend.graphql!=='function')fail('only isolated synthetic API transport allowed');}
export function prepareOfflineLabelEnsure(name,args){
 if(name!=='gh_label_ensure'||!args||Object.getPrototypeOf(args)!==Object.prototype||Object.keys(args).some(k=>!['owner','repo','name','color','description'].includes(k))||!non(args.owner)||!non(args.repo)||!safeName(args.name)||!color(args.color)||!safeDesc(args.description))fail('exact new disposable label name/color/description required');
 return Object.freeze({name,arguments:Object.freeze({...args}),mode:'approval-required'});
}
const page='totalCount nodes{id} pageInfo{hasNextPage endCursor}';
const label='id name color description isDefault';
export const LABEL_READ=`query ExactLabelRead($owner:String!,$repo:String!){repository(owner:$owner,name:$repo){id nameWithOwner isPrivate isArchived viewerPermission labels(first:100){totalCount nodes{${label}} pageInfo{hasNextPage endCursor}} issues(first:100,states:[OPEN,CLOSED]){totalCount nodes{id number title body state repository{id} labels(first:100){${page}} assignees(first:100){${page}} parent{id} subIssues(first:100){${page}} projectItems(first:100){${page}}} pageInfo{hasNextPage endCursor}} pullRequests(first:1){${page}}}}`;
export const LABEL_MUTATION=`mutation ExactLabelCreate($repositoryId:ID!,$name:String!,$color:String!,$description:String!){createLabel(input:{repositoryId:$repositoryId,name:$name,color:$color,description:$description}){label{${label}}}}`;
function graphLabel(l){if(!identifier(l?.id)||!non(l.name)||!color(l.color)||!(l.description===null||typeof l.description==='string')||typeof l.isDefault!=='boolean')fail('incomplete GraphQL label');return{id:l.id,name:l.name,color:l.color.toLowerCase(),description:l.description??'',isDefault:l.isDefault};}
function restLabel(l){return graphLabel({id:l?.node_id,name:l?.name,color:l?.color,description:l?.description,isDefault:l?.default});}
function graphIssue(i,t){if(!identifier(i?.id)||!Number.isSafeInteger(i.number)||!non(i.title)||typeof i.body!=='string'||!['OPEN','CLOSED'].includes(i.state)||i.repository?.id!==t.repositoryId||!(i.parent===null||identifier(i.parent?.id))||![i.labels,i.assignees,i.subIssues,i.projectItems].every(complete))fail('incomplete control issue fields');return{id:i.id,number:i.number,title:i.title,body:i.body,state:i.state,parent:i.parent?.id??null,labels:sortById(i.labels.nodes).map(x=>x.id),assignees:sortById(i.assignees.nodes).map(x=>x.id),subIssues:i.subIssues.nodes.map(x=>x.id),projectItems:sortById(i.projectItems.nodes).map(x=>x.id)};}
export function createLabelReadback({target,backend}={}){
 const t=structuredClone(target);requireFixture(backend,t);const path=`/repos/${t.owner}/${t.repo}`;
 return async function read(){
  const repo=backend.rest('GET',path);
  if(repo?.node_id!==t.repositoryId||repo.full_name!==t.owner+'/'+t.repo||repo.private!==true||repo.archived!==false||repo.has_discussions!==false||repo.has_issues!==true)fail('private repository, disabled Discussions and exact identity needed');
  const g=backend.graphql(LABEL_READ,{owner:t.owner,repo:t.repo})?.data?.repository;
  if(g?.id!==t.repositoryId||g.nameWithOwner!==repo.full_name||g.isPrivate!==true||g.isArchived!==false||!['ADMIN','MAINTAIN','WRITE'].includes(g.viewerPermission)||![g.labels,g.issues,g.pullRequests].every(complete)||g.labels.totalCount>=100||g.pullRequests.totalCount!==0)fail('incomplete/broad repository connection');
  const labels=sortById(g.labels.nodes.map(graphLabel));
  if(new Set(labels.map(x=>x.name.toLowerCase())).size!==labels.length)fail('case-ambiguous labels');
  const restLabels=backend.rest('GET',path+'/labels?per_page=100&page=1');
  if(!Array.isArray(restLabels)||restLabels.length>=100||!same(sortById(restLabels.map(restLabel)),labels))fail('independent REST and GraphQL label inventory mismatch');
  const controls=sortById(g.issues.nodes.map(x=>graphIssue(x,t)));
  if(!same(controls.map(x=>x.id),[...t.controlIds].sort()))fail('known issue control set changed');
  for(const i of controls){const raw=backend.rest('GET',path+'/issues/'+i.number);if(raw?.pull_request||raw?.node_id!==i.id||raw.number!==i.number||raw.title!==i.title||raw.body!==i.body||raw.state?.toUpperCase()!==i.state||!Array.isArray(raw.labels)||!same(raw.labels.map(x=>restLabel(x).id).sort(),i.labels)||!Array.isArray(raw.assignees)||!same(raw.assignees.map(x=>x.node_id).sort(),i.assignees))fail('control issue REST/GraphQL mismatch');}
  return {repositoryId:t.repositoryId,labels,controls};
 };
}
export async function createLabelPlan({target,backend,arguments:raw}={}){
 const t=structuredClone(target);requireFixture(backend,t);
 const args=prepareOfflineLabelEnsure('gh_label_ensure',raw).arguments;
 if(args.owner!==t.owner||args.repo!==t.repo)fail('wrong target');
 const read=createLabelReadback({target:t,backend}),base=await read();
 if(base.labels.some(x=>x.name.toLowerCase()===args.name.toLowerCase()))fail('existing label is a no-op, not a write');
 const requested={name:args.name,color:args.color.toLowerCase(),description:args.description,isDefault:false};
 const intentKey=digest(['label-create-v1',t.repositoryId,args.name.toLowerCase()]),fingerprint=digest([t,base,requested]);
 return Object.freeze({operation:'gh_label_ensure',intentKey,display:{repository:t.owner+'/'+t.repo,repositoryId:t.repositoryId,requested,controlIds:t.controlIds,scope:'offline exact new unassigned label only'},validate(n,a){if(!same(prepareOfflineLabelEnsure(n,a).arguments,args))fail('action changed');return args;},async read(){const now=await read();const added=now.labels.filter(x=>!base.labels.some(y=>x.id===y.id));const old=now.labels.filter(x=>base.labels.some(y=>x.id===y.id));const after=added.length===1&&same({...added[0],id:null},{...requested,id:null})&&same(old,base.labels)&&same(now.controls,base.controls)&&now.repositoryId===base.repositoryId;return{before:same(now,base),after,fingerprint,observedId:after?added[0].id:null};},verifyAcknowledgement(ack,result){return ack?.ok===true&&identifier(ack.id)&&result?.after===true&&ack.id===result.observedId;}});
}
export function createFixedLabelWriter({target,backend,plan}={}){
 const t=structuredClone(target);requireFixture(backend,t);
 if(plan?.operation!=='gh_label_ensure'||typeof plan.validate!=='function')fail('trusted fixed plan required');
 return async function writeOnce(n,raw){const args=plan.validate(n,raw);if(args.owner!==t.owner||args.repo!==t.repo)fail('wrong target');const r=backend.graphql(LABEL_MUTATION,{repositoryId:t.repositoryId,name:args.name,color:args.color.toLowerCase(),description:args.description});const l=graphLabel(r?.data?.createLabel?.label);if(!same({...l,id:null},{name:args.name,color:args.color.toLowerCase(),description:args.description,isDefault:false,id:null}))fail('wrong label ack');return {ok:true,id:l.id};};
}
