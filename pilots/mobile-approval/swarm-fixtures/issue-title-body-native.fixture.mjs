// Host-only immutable-node issue text adapter. OFFLINE candidate only.
// No listener, connector registration, credential, browser, or other write path.
// A live installation/event audit must independently rule out downstream effects.
import {createHash} from 'node:crypto';
import {readIssueForLifecycle} from '../../../lib/issue-lifecycle.mjs';
const reject=m=>{throw Error('Issue text canary denied: '+m)};
const text=x=>typeof x==='string';
const non=x=>text(x)&&x.trim().length>0;
const node=x=>typeof x==='string'&&/^[A-Za-z0-9_=-]{4,256}$/.test(x);
const safeTitle=x=>non(x)&&x.length<=256&&!/[\n\r@#]/.test(x)&&!(/https?:\/\//i.test(x));
const safeBody=x=>text(x)&&x.length<=4096&&!/[@#]/.test(x)&&!(/https?:\/\//i.test(x));
const equal=(a,b)=>stable(a)===stable(b);
const stable=x=>JSON.stringify(x,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const hash=x=>createHash('sha256').update(stable(x)).digest('hex');
const canonicalClone=x=>JSON.parse(stable(x));
const complete=(c)=>c&&Number.isSafeInteger(c.totalCount)&&Array.isArray(c.nodes)&&c.nodes.length===c.totalCount&&c.pageInfo?.hasNextPage===false&&new Set(c.nodes.map(n=>n?.id)).size===c.nodes.length&&c.nodes.every(n=>node(n?.id));
const empty=c=>complete(c)&&c.totalCount===0;
const names=(rows,key)=>{if(!Array.isArray(rows)||rows.some(x=>!text(x?.[key])||!node(x?.node_id))||new Set(rows.map(x=>x.node_id)).size!==rows.length)reject('incomplete label/assignee read');return rows.map(r=>({id:r.node_id,name:r[key]})).sort((a,b)=>a.id.localeCompare(b.id));};
const connection='totalCount nodes{id} pageInfo{hasNextPage endCursor}';
const issueSelection=`__typename ... on Issue{id number title body state repository{id} parent{id} subIssues(first:1){${connection}} projectItems(first:1){${connection}}}`;
export const EXACT_ISSUE_TEXT_READ=`query ExactIssueText($owner:String!,$repo:String!,$target:ID!,$control:ID!){repository(owner:$owner,name:$repo){id nameWithOwner isPrivate isArchived viewerPermission issues(first:100,states:[OPEN,CLOSED]){totalCount nodes{id number} pageInfo{hasNextPage endCursor}}} target:node(id:$target){${issueSelection}} control:node(id:$control){${issueSelection}}}`;
export const EXACT_ISSUE_TEXT_MUTATION='mutation ExactIssueText($id:ID!,$title:String,$body:String){updateIssue(input:{id:$id,title:$title,body:$body}){issue{id number title body repository{id}}}}';
export function prepareOfflineTitleBodyIssueEdit(name,args){
 if(name!=='gh_issue_edit'||!args||Object.getPrototypeOf(args)!==Object.prototype||Object.keys(args).some(k=>!['owner','repo','number','title','body'].includes(k))||!Object.hasOwn(args,'title')&&!Object.hasOwn(args,'body')||!non(args.owner)||!non(args.repo)||!Number.isSafeInteger(args.number)||args.number<1||Object.hasOwn(args,'title')&&!safeTitle(args.title)||Object.hasOwn(args,'body')&&!safeBody(args.body))reject('only exact title/body edits without references are eligible');
 return Object.freeze({name,arguments:Object.freeze({...args}),mode:'approval-required'});
}
function validateTarget(t){if(!t||t.offlineFixture!==true||!non(t.owner)||!non(t.repo)||!(/^[A-Za-z0-9_-]+$/.test(t.owner))||!(/^(?!\.{1,2}$)[A-Za-z0-9_.-]+$/.test(t.repo))||![t.repositoryId,t.issueId,t.controlId].every(node)||t.issueId===t.controlId||![t.issueNumber,t.controlNumber].every(n=>Number.isSafeInteger(n)&&n>0)||t.issueNumber===t.controlNumber)reject('trusted exact two-issue disposable fixture required');return canonicalClone(t);}
function restIssueProjection(i,t,id,num){
 const url=`https://github.com/${t.owner}/${t.repo}/issues/${num}`;
 if(i?.pull_request||i?.node_id!==id||i.number!==num||i.html_url!==url||!text(i.title)||!text(i.body)||i.state!=='open'||i.state_reason!==null||!Number.isSafeInteger(i.comments)||i.comments!==0||typeof i.locked!=='boolean'||!['milestone','type'].every(k=>Object.hasOwn(i,k))||i.milestone!==null||i.type!==null)reject('immutable issue readback mismatch');
 return {id:i.node_id,number:i.number,title:i.title,body:i.body,state:i.state,stateReason:i.state_reason,url:i.html_url,comments:i.comments,locked:i.locked,milestone:null,issueType:null,labels:names(i.labels,'name'),assignees:names(i.assignees,'login')};
}
function verifyGraphNode(n,r,t){if(n?.__typename!=='Issue'||n.id!==r.id||n.number!==r.number||n.title!==r.title||n.body!==r.body||n.state!=='OPEN'||n.repository?.id!==t.repositoryId||n.parent!==null||!empty(n.subIssues)||!empty(n.projectItems))reject('GraphQL issue identity, hierarchy or Project membership is not independently complete');}
export function createIssueTitleBodyReader({target,backend}={}){
 const t=validateTarget(target);
 if(typeof backend?.graphql!=='function'||typeof backend?.gh!=='function'||typeof backend?.rest!=='function')reject('trusted actual GitHub backend required');
 return async function read(){
  const r=backend.rest('GET',`/repos/${t.owner}/${t.repo}`);
  if(r?.node_id!==t.repositoryId||r.full_name!==t.owner+'/'+t.repo||r.private!==true||r.archived!==false||r.has_issues!==true)reject('private repository identity mismatch');
  const gh=backend.gh.bind(backend);
  const source=restIssueProjection(readIssueForLifecycle(gh,t.owner,t.repo,t.issueNumber),t,t.issueId,t.issueNumber);
  const control=restIssueProjection(readIssueForLifecycle(gh,t.owner,t.repo,t.controlNumber),t,t.controlId,t.controlNumber);
  const g=backend.graphql(EXACT_ISSUE_TEXT_READ,{owner:t.owner,repo:t.repo,target:t.issueId,control:t.controlId})?.data;
  const repo=g?.repository;
  if(repo?.id!==t.repositoryId||repo.nameWithOwner!==r.full_name||repo.isPrivate!==true||repo.isArchived!==false||!['ADMIN','MAINTAIN','WRITE'].includes(repo.viewerPermission)||!complete(repo.issues)||repo.issues.totalCount!==2||!equal(repo.issues.nodes.map(x=>[x.id,x.number]).sort(),[[t.issueId,t.issueNumber],[t.controlId,t.controlNumber]].sort()))reject('complete repository issue membership not established');
  verifyGraphNode(g.target,source,t);verifyGraphNode(g.control,control,t);
  for(const n of [t.issueNumber,t.controlNumber])for(const direction of ['blocked_by','blocking']){
   // The private disposable canary must have no native dependency edges.
   // Short first page proves empty; unavailable/partial/unexpected edges deny.
   const rows=backend.rest('GET',`/repos/${t.owner}/${t.repo}/issues/${n}/dependencies/${direction}?per_page=100&page=1`);
   if(!Array.isArray(rows)||rows.length!==0)reject('native dependency read not complete and empty');
  }
  return {repositoryId:t.repositoryId,repository:r.full_name,private:true,source,control};
 };
}
export async function createIssueTitleBodyPlan({target,backend,arguments:args}={}){
 const t=validateTarget(target);const proposed=prepareOfflineTitleBodyIssueEdit('gh_issue_edit',args).arguments;
 if(proposed.owner!==t.owner||proposed.repo!==t.repo||proposed.number!==t.issueNumber)reject('wrong issue target');
 const readSnapshot=createIssueTitleBodyReader({target:t,backend});const before=await readSnapshot();const expected=canonicalClone(before);
 if(Object.hasOwn(proposed,'title'))expected.source.title=proposed.title;
 if(Object.hasOwn(proposed,'body'))expected.source.body=proposed.body;
 if(equal(before,expected))reject('no-op');
 const fingerprint=hash([t,before,expected]);const intentKey=hash(['issue-text-v1',t.repositoryId,t.issueId,proposed.title??null,proposed.body??null]);
 return Object.freeze({operation:'gh_issue_edit',intentKey,display:{repository:t.owner+'/'+t.repo,issueId:t.issueId,issueNumber:t.issueNumber,oldTitle:before.source.title,newTitle:expected.source.title,oldBody:before.source.body,newBody:expected.source.body,scope:'offline private two-issue fixture; no known project membership/dependencies'},validate(name,a){const normalized=prepareOfflineTitleBodyIssueEdit(name,a).arguments;if(!equal(normalized,proposed))reject('exact action changed');return proposed;},async read(){const state=await readSnapshot();return {before:equal(state,before),after:equal(state,expected),fingerprint};},expectedTitle:expected.source.title,expectedBody:expected.source.body});
}
export function createFixedIssueTitleBodyWriter({plan,target,backend}={}){
 const t=validateTarget(target);
 if(plan?.operation!=='gh_issue_edit'||typeof plan.validate!=='function'||typeof backend?.graphql!=='function')reject('trusted host-only plan/backend required');
 return async function writeOnce(name,args){
  const a=plan.validate(name,args);
  if(a.owner!==t.owner||a.repo!==t.repo||a.number!==t.issueNumber)reject('wrong identity');
  // Immutable node ID, not a mutable owner/name/number URL. Exactly one updateIssue.
  // Only send fields the owner explicitly reviewed; never replace an omitted field.
  const response=backend.graphql(EXACT_ISSUE_TEXT_MUTATION,{id:t.issueId,...(Object.hasOwn(a,'title')?{title:a.title}:{}),...(Object.hasOwn(a,'body')?{body:a.body}:{})});
  const i=response?.data?.updateIssue?.issue;
  if(i?.id!==t.issueId||i.number!==t.issueNumber||i.repository?.id!==t.repositoryId||i.title!==plan.expectedTitle||i.body!==plan.expectedBody)reject('ambiguous mutation acknowledgement');
  return {ok:true,id:i.id};
 };
}

