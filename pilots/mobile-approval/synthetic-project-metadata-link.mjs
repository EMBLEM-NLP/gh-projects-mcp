// Source-only synthetic qualification fixture. No HTTP registration or live
// native client. Fixture-only IDs and opaque host bindings are required.
import {createHash} from 'node:crypto';
import {assertApprovalDeadline} from '../../lib/approval-deadline.mjs';
const deny=r=>{throw Error('Synthetic project metadata/link refused: '+r)};
const obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
function canonical(v){
 if(v===null||typeof v==='boolean'||typeof v==='string'||typeof v==='number'&&Number.isFinite(v))return JSON.stringify(v);
 if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';
 if(obj(v))return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';
 deny('expected complete JSON evidence');
}
const eq=(a,b)=>canonical(a)===canonical(b),hash=v=>createHash('sha256').update(canonical(v)).digest('hex');
const keys=(v,a)=>obj(v)&&eq(Object.keys(v).sort(),a.slice().sort());
const str=v=>typeof v==='string'&&v.length>0&&v.length<=4096;
const fixture=(v,p)=>typeof v==='string'&&new RegExp('^'+p+'_FIXTURE_[A-Za-z0-9_-]+$').test(v);
const sha=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const freeze=v=>{if(v&&typeof v==='object'){for(const x of Object.values(v))freeze(x);Object.freeze(v)}return v;};
const EDIT='gh_project_edit',LINK='gh_project_link';
const scopes=new WeakMap(),transports=new WeakMap(),plans=new WeakMap();
const collectionNames=['repositories','teams','items','fields','views','workflows','statusUpdates','collaborators','controls'];
export const DESCRIPTION_MUTATION='mutation ExactSyntheticDescription($project:ID!,$description:String!){updateProjectV2(input:{projectId:$project,shortDescription:$description}){projectV2{id shortDescription}}}';
export const REPOSITORY_LINK_MUTATION='mutation ExactSyntheticRepoLink($project:ID!,$repository:ID!){linkProjectV2ToRepository(input:{projectId:$project,repositoryId:$repository}){repository{id}}}';
function fixedShape(v){
 const base=['operation','owner','number','projectId','baselineDigest'],edit=v?.operation===EDIT,link=v?.operation===LINK;
 if(!edit&&!link||!keys(v,[...base,...(edit?['oldDescription','newDescription']:['repositoryId','repo'])])||
    v.owner!=='SYNTHETIC'||!Number.isSafeInteger(v.number)||v.number<1||!fixture(v.projectId,'PVT')||!sha(v.baselineDigest))deny('opaque synthetic-only exact scope required');
 if(edit&&(!str(v.oldDescription)||!str(v.newDescription)||v.oldDescription.length>255||v.newDescription.length>255||v.newDescription===v.oldDescription))deny('one exact changed short description required');
 if(link&&(!fixture(v.repositoryId,'R')||!/^SYNTHETIC\/fixture-[A-Za-z0-9_-]+$/.test(v.repo)))deny('one private same-owner fixture repository required');
 return freeze(structuredClone(v));
}
function checked(now){const v=now();if(!Number.isSafeInteger(v)||v<0)deny('invalid trusted time');return v;}
// Follow the existing issue-create anchored clock: any invalid sample or
// rollback permanently invalidates this fixture, and a forward wall jump
// reanchors monotonic elapsed time so a subsequent wall stall cannot extend it.
function clockFor(now,monotonicNow){
 let wall=checked(now),mono=checked(monotonicNow),anchorWall=wall,anchorMono=mono,failed=false;
 return ()=>{
  if(failed)deny('trusted fixture clock invalidated');
  try{
   const nextWall=checked(now),nextMono=checked(monotonicNow);
   if(nextWall<wall||nextMono<mono)deny('trusted time moved backwards');
   const projected=anchorWall+(nextMono-anchorMono);
   if(!Number.isSafeInteger(projected))deny('trusted fixture clock overflow');
   wall=nextWall;mono=nextMono;
   if(nextWall>projected){anchorWall=nextWall;anchorMono=nextMono;return nextWall;}
   return projected;
  }catch(error){failed=true;throw error;}
 };
}
function fresh(scope,margin=0){if(scope.expiresAt-scope.clock()<=margin)deny('audit expired or insufficient review window');}
function operationArgs(t){return freeze(t.operation===EDIT?{owner:t.owner,number:t.number,description:t.newDescription}:{owner:t.owner,number:t.number,repo:t.repo});}
function mutation(t){return t.operation===EDIT?{doc:DESCRIPTION_MUTATION,flags:['-f','project='+t.projectId,'-f','description='+t.newDescription]}:{doc:REPOSITORY_LINK_MUTATION,flags:['-f','project='+t.projectId,'-f','repository='+t.repositoryId]};}
function receiptKey(t){return hash(['synthetic-project-metadata-link-v1',t]);}
export function syntheticProjectInventoryDigest(v){return hash(v);}
export async function mintSyntheticProjectMetadataScope({fixedScope,verifyScope,now=Date.now,monotonicNow=()=>Math.floor(performance.now())}={}){
 const fixed=fixedShape(fixedScope);
 if(typeof verifyScope!=='function'||typeof now!=='function'||typeof monotonicNow!=='function')deny('trusted synthetic audit and clock required');
 const clock=clockFor(now,monotonicNow),fingerprint=hash(['synthetic-project-metadata-link-scope-v1',fixed]);
 const p=await verifyScope(structuredClone(fixed),fingerprint),t=clock();
 if(p?.verified!==true||p.syntheticOnly!==true||p.qualificationOnly!==true||p.productionExcluded!==true||!eq(p.fixedScope,fixed)||p.scopeFingerprint!==fingerprint||!sha(p.auditId)||!Number.isSafeInteger(p.expiresAt)||p.expiresAt-t<300000||p.expiresAt-t>1200000)deny('fresh independent synthetic audit required');
 const cap=Object.freeze({kind:'synthetic-project-metadata-link-v1'});
 scopes.set(cap,{fixed,fingerprint,auditId:p.auditId,expiresAt:p.expiresAt,clock});
 return cap;
}
export function createSyntheticProjectMetadataNativeTransport({trustedScope,dispatch,journal}={}){
 const scope=scopes.get(trustedScope);
 if(!scope||typeof dispatch!=='function'||typeof journal?.state!=='function')deny('branded synthetic native transport required');
 const {doc,flags}=mutation(scope.fixed),intentKey=receiptKey(scope.fixed);let consumed=false;
 const transport=Object.freeze({async gqlWithApprovalDeadline(actualDocument,actualFlags,deadline){
  assertApprovalDeadline(deadline);
  if(consumed||actualDocument!==doc||!eq(actualFlags,flags)||await journal.state(intentKey)!=='claimed')deny('native dispatch outside exact durable claim');
  if(consumed)deny('native dispatch consumed');
  fresh(scope);assertApprovalDeadline(deadline);consumed=true;
  // The injected synthetic dispatcher must validate the original host deadline
  // at its exact fake dispatch. No ordinary gql/CLI or network fallback.
  return dispatch(doc,[...flags],deadline);
 }});
 transports.set(transport,{trustedScope,journal});return transport;
}
function collection(v,label,max=50){
 if(!keys(v,['totalCount','pageInfo','nodes'])||!keys(v.pageInfo,['hasNextPage','endCursor'])||v.pageInfo.hasNextPage!==false||v.pageInfo.endCursor!==null||!Array.isArray(v.nodes)||v.nodes.length>=max||v.totalCount!==v.nodes.length||!v.nodes.every(x=>obj(x)&&str(x.id))||new Set(v.nodes.map(x=>x.id)).size!==v.nodes.length)deny('incomplete bounded '+label+' inventory');
 canonical(v);return v.nodes;
}
function readInventory(s,t){
 if(!keys(s,['complete','syntheticOnly','project','targetRepository',...collectionNames])||s.complete!==true||s.syntheticOnly!==true)deny('complete synthetic inventory required');
 const p=s.project;
 if(!keys(p,['id','owner','ownerType','number','visibility','closed','isTemplate','title','shortDescription','readme','updatedAt'])||p.id!==t.projectId||p.owner!==t.owner||p.ownerType!=='Organization'||p.number!==t.number||p.visibility!=='PRIVATE'||p.closed!==false||p.isTemplate!==false||!str(p.title)||typeof p.shortDescription!=='string'||typeof p.readme!=='string'||!Number.isSafeInteger(Date.parse(p.updatedAt)))deny('exact private fixture project metadata required');
 for(const n of collectionNames)collection(s[n],n);
 if(!s.repositories.nodes.every(x=>keys(x,['id','nameWithOwner','visibility','archived'])&&fixture(x.id,'R')&&/^SYNTHETIC\/fixture-[A-Za-z0-9_-]+$/.test(x.nameWithOwner)&&x.visibility==='PRIVATE'&&x.archived===false)||new Set(s.repositories.nodes.map(x=>x.nameWithOwner)).size!==s.repositories.nodes.length)deny('complete same-owner private repository links required');
 if(!s.items.nodes.every(x=>fixture(x.id,'PVTI')&&typeof x.archived==='boolean'&&str(x.content?.id)&&collection(x.fieldValues,'item field values').every(y=>str(y.id))))deny('item content or field values incomplete');
 if(s.controls.nodes.length===0||!s.controls.nodes.every(x=>str(x.id)&&x.complete===true))deny('independent unchanged control evidence required');
 if(!s.workflows.nodes.every(x=>str(x.name)&&typeof x.enabled==='boolean')||s.workflows.nodes.some(x=>x.enabled&&/auto[- ]?add/i.test(x.name)))deny('enabled auto-add or incomplete workflow evidence');
 if(t.operation===LINK){
  const r=s.targetRepository;if(!keys(r,['id','nameWithOwner','visibility','archived'])||r.id!==t.repositoryId||r.nameWithOwner!==t.repo||r.visibility!=='PRIVATE'||r.archived!==false)deny('exact private target repository absent or changed');
 }else if(s.targetRepository!==null)deny('metadata edit cannot include a repository target');
 canonical(s);return structuredClone(s);
}
function normalize(s){
 const v=structuredClone(s);v.repositories.nodes.sort((a,b)=>a.id.localeCompare(b.id));return v;
}
function stableProjectTimestamp(s){const v=normalize(s);delete v.project.updatedAt;return v;}
function expectedAfter(base,t){
 const n=structuredClone(base);
 if(t.operation===EDIT){if(base.project.shortDescription!==t.oldDescription)deny('old description differs');n.project.shortDescription=t.newDescription;}
 else{
  if(base.repositories.nodes.some(x=>x.id===t.repositoryId||x.nameWithOwner===t.repo))deny('target repository already linked');
  n.repositories.nodes.push(structuredClone(n.targetRepository));n.repositories.totalCount++;
 }
 return stableProjectTimestamp(n);
}
function verifyAck(r,t){
 if(!obj(r)||!obj(r.data)||Object.hasOwn(r,'errors')&&(!Array.isArray(r.errors)||r.errors.length))deny('malformed or failed native acknowledgement');
 if(t.operation===EDIT){
  const p=r.data.updateProjectV2?.projectV2;
  if(p?.id!==t.projectId||p.shortDescription!==t.newDescription)deny('exact metadata acknowledgement differs');
 }else if(r.data.linkProjectV2ToRepository?.repository?.id!==t.repositoryId)deny('exact link acknowledgement differs');
 return {ok:true};
}
export async function prepareSyntheticProjectMetadataPlan({trustedScope,target,readState,verifyAudit,backend,journal}={}){
 const scope=scopes.get(trustedScope),t=fixedShape(target),binding=transports.get(backend);
 if(!scope||!eq(scope.fixed,t)||binding?.trustedScope!==trustedScope||binding?.journal!==journal||![readState,verifyAudit,backend?.gqlWithApprovalDeadline,journal?.state,journal?.claim,journal?.finish].every(f=>typeof f==='function'))deny('trusted synthetic scope, audit, reader, transport and durable journal required');
 fresh(scope,299999);
 async function capture(){
  fresh(scope);const first=normalize(readInventory(await readState(),t)),second=normalize(readInventory(await readState(),t));
  if(!eq(first,second))deny('unstable independent inventory');
  const a=await verifyAudit({target:structuredClone(t),scopeFingerprint:scope.fingerprint,inventoryDigest:hash(first)});
  if(a?.verified!==true||a.syntheticOnly!==true||a.productionExcluded!==true||a.scopeFingerprint!==scope.fingerprint||a.auditId!==scope.auditId||a.operation!==t.operation||a.inventoryDigest!==hash(first)||a.workflowTriggersVerified!==true||a.noExternalReceivers!==true||a.pollingReviewed!==true||a.noAccessChange!==true||!Number.isSafeInteger(a.expiresAt)||a.expiresAt!==scope.expiresAt)deny('operation-specific fresh independent audit differs');
  fresh(scope);return first;
 }
 const base=await capture();
 if(hash(base)!==t.baselineDigest)deny('independently pinned exact baseline differs');
 const expected=expectedAfter(base,t),intentKey=receiptKey(t),args=operationArgs(t),fingerprint=hash([scope.fingerprint,scope.auditId,base]);
 if(await journal.state(intentKey)!==null)deny('existing intent must not be reused');
 const plan=Object.freeze({operation:t.operation,intentKey,display:freeze({operation:t.operation,owner:t.owner,number:t.number,projectId:t.projectId,...(t.operation===EDIT?{oldDescription:t.oldDescription,newDescription:t.newDescription}:{repository:t.repo,repositoryId:t.repositoryId})}),
  validate(n,a){if(n!==t.operation||!eq(a,args))deny('exact action or arguments changed');return args;},
  assertPreparationWindow(){fresh(scope,299999);},
  async read(){const s=await capture();return{before:eq(s,base),after:Date.parse(s.project.updatedAt)>=Date.parse(base.project.updatedAt)&&eq(stableProjectTimestamp(s),expected),fingerprint};}
 });
 let attempted=false;
 const writeOnce=async(n,a,deadline)=>{
  plan.validate(n,a);assertApprovalDeadline(deadline);if(attempted||await journal.state(intentKey)!=='claimed')deny('exact durable claim required');
  if(!(await plan.read()).before)deny('native precondition changed after claim');
  if(attempted||await journal.state(intentKey)!=='claimed')deny('durable claim changed after read');
  fresh(scope);assertApprovalDeadline(deadline);if(attempted)deny('attempt consumed');attempted=true;
  const {doc,flags}=mutation(t),ack=await backend.gqlWithApprovalDeadline(doc,flags,deadline);
  return verifyAck(ack,t);
 };
 plans.set(plan,{writeOnce,journal,scope:trustedScope,clock:scope.clock});
 return Object.freeze({plan,writeOnce,synthesizedOnly:true});
}
export function isSyntheticProjectMetadataBinding(plan,writeOnce,journal,scope){const b=plans.get(plan);return !!b&&b.writeOnce===writeOnce&&b.journal===journal&&b.scope===scope;}
// Host-only test approval clock. A verified decision and its original deadline
// must use this exact scope clock, not a detached wall-clock callback.
export function syntheticProjectMetadataApprovalClock(plan,writeOnce,journal,scope){
 if(!isSyntheticProjectMetadataBinding(plan,writeOnce,journal,scope))deny('exact synthetic approval clock binding required');
 return plans.get(plan).clock;
}
