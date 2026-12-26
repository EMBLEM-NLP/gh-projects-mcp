// Synthetic-only exact-action fixture; not registered with runtime or native transport.
import {createHash,createPublicKey,verify,randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync,chmodSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {assertApprovalDeadline,mintApprovalDeadline} from '../../lib/approval-deadline.mjs';
const op='gh_project_field_option_update',refuse=r=>{throw Error('Synthetic field option refused: '+r)};
const obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
function canon(v){if(v===null||typeof v==='string'||typeof v==='boolean'||typeof v==='number'&&Number.isFinite(v))return JSON.stringify(v);if(Array.isArray(v))return '['+v.map(canon).join(',')+']';if(obj(v))return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canon(v[k])).join(',')+'}';refuse('complete JSON required')}
const eq=(a,b)=>canon(a)===canon(b),hash=v=>createHash('sha256').update(canon(v)).digest('hex');
const keys=(v,k)=>obj(v)&&eq(Object.keys(v).sort(),k.slice().sort()),fid=(v,p)=>typeof v==='string'&&new RegExp('^'+p+'_FIXTURE_[A-Za-z0-9_-]+$').test(v),sha=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const deepFreeze=v=>{if(v&&typeof v==='object'){Object.values(v).forEach(deepFreeze);Object.freeze(v)}return v};
const scopes=new WeakMap(),bindings=new WeakMap(),plans=new WeakMap();
export function syntheticFieldInventoryDigest(v){return hash(v)}
function clockFor(now,monotonicNow){const sample=f=>{const t=f();if(!Number.isSafeInteger(t)||t<0)refuse('invalid clock');return t};let wall=sample(now),mono=sample(monotonicNow),anchorWall=wall,anchorMono=mono,failed=false;return ()=>{if(failed)refuse('clock invalidated');try{const w=sample(now),m=sample(monotonicNow);if(w<wall||m<mono)refuse('clock rollback');const projected=anchorWall+m-anchorMono;if(!Number.isSafeInteger(projected))refuse('clock overflow');wall=w;mono=m;if(w>projected){anchorWall=w;anchorMono=m;return w}return projected}catch(e){failed=true;throw e}}}
const fresh=(s,margin=0)=>{if(s.expiresAt-s.clock()<=margin)refuse('audit expired or insufficient window')};
function fixed(t){if(!keys(t,['operation','owner','projectId','number','fieldId','optionId','newName','baselineDigest','dateIds'])||t.operation!==op||t.owner!=='SYNTHETIC'||!fid(t.projectId,'PVT')||t.number!==1||!fid(t.fieldId,'FIELD')||!fid(t.optionId,'OPT')||!/^Fixture [A-Za-z0-9 -]{1,40}$/.test(t.newName)||!sha(t.baselineDigest)||!Array.isArray(t.dateIds)||t.dateIds.length!==2||!t.dateIds.every(x=>fid(x,'FIELD'))||new Set(t.dateIds).size!==2||t.dateIds.includes(t.fieldId))refuse('exact synthetic field scope required');return deepFreeze(structuredClone(t))}
function collection(c,kind){if(!keys(c,['totalCount','pageInfo','nodes'])||!eq(c.pageInfo,{hasNextPage:false,endCursor:null})||!Array.isArray(c.nodes)||c.nodes.length>=50||c.nodes.length!==c.totalCount||!c.nodes.every(x=>obj(x)&&typeof x.id==='string'&&x.id.length>0)||new Set(c.nodes.map(x=>x.id)).size!==c.nodes.length)refuse('incomplete '+kind);return c.nodes}
const fields=['fields','items','views','workflows','repositories','statusUpdates','collaborators','controls','issueFields'];
const colors=['GRAY','BLUE','GREEN','YELLOW','ORANGE','RED','PINK','PURPLE'];
function option(o){return keys(o,['id','name','color','description'])&&fid(o.id,'OPT')&&typeof o.name==='string'&&o.name.length>0&&colors.includes(o.color)&&typeof o.description==='string'}
function readInventory(raw,t){
 if(!keys(raw,['complete','syntheticOnly','project',...fields])||raw.complete!==true||raw.syntheticOnly!==true)refuse('complete fixture inventory required');
 const p=raw.project;if(!keys(p,['id','owner','number','visibility','closed','updatedAt'])||p.id!==t.projectId||p.owner!==t.owner||p.number!==1||p.visibility!=='PRIVATE'||p.closed!==false||!Number.isSafeInteger(Date.parse(p.updatedAt)))refuse('private fixture project identity differs');
 for(const n of fields)collection(raw[n],n);
 const all=raw.fields.nodes,select=all.find(x=>x.id===t.fieldId);
 if(!select||!keys(select,['id','name','dataType','options','custom'])||select.custom!==true||select.name!=='Fixture Select'||select.dataType!=='SINGLE_SELECT'||!Array.isArray(select.options)||select.options.length<2||select.options.length>=50||!select.options.every(option)||new Set(select.options.map(x=>x.id)).size!==select.options.length||new Set(select.options.map(x=>x.name.toLowerCase())).size!==select.options.length||!select.options.some(x=>x.id===t.optionId))refuse('exact custom single-select field and ordered option identities required');
 for(let i=0;i<2;i++){const d=all.find(x=>x.id===t.dateIds[i]);if(!d||d.dataType!=='DATE'||d.name!==['Implemented','Completed'][i])refuse('date field control differs')}
 if(!raw.items.nodes.length||!raw.items.nodes.every(x=>fid(x.id,'ITEM')&&typeof x.archived==='boolean'&&fid(x.content?.id,'ISSUE')&&collection(x.fieldValues,'item values').every(v=>typeof v.fieldId==='string'&&all.some(f=>f.id===v.fieldId))&&new Set(x.fieldValues.nodes.map(v=>v.fieldId)).size===x.fieldValues.nodes.length))refuse('complete ordered item values required');
 for(const i of raw.items.nodes)for(const v of i.fieldValues.nodes){if(t.dateIds.includes(v.fieldId))refuse('date values must remain absent');if(v.fieldId===t.fieldId&&(!keys(v,['id','fieldId','optionId'])||!select.options.some(o=>o.id===v.optionId)||v.optionId===t.optionId))refuse('target option must be unassigned')}
 if(!raw.controls.nodes.length||!raw.controls.nodes.every(x=>x.complete===true)||!raw.workflows.nodes.every(x=>typeof x.enabled==='boolean'&&typeof x.name==='string')||raw.workflows.nodes.some(x=>x.enabled))refuse('independent controls and disabled workflows required');
 // Exact fixture has no view filters/grouping/sort references to the renamed option.
 if(!raw.views.nodes.every(x=>keys(x,['id','name','layout','filter','groupBy','sortBy','visibleFieldIds'])&&x.filter===''&&x.groupBy===null&&Array.isArray(x.sortBy)&&x.sortBy.length===0&&Array.isArray(x.visibleFieldIds)&&x.visibleFieldIds.every(id=>all.some(f=>f.id===id))))refuse('unreviewed view dependency');
 canon(raw);return structuredClone(raw)
}
function expected(base,t){const n=structuredClone(base),f=n.fields.nodes.find(x=>x.id===t.fieldId),target=f.options.find(x=>x.id===t.optionId);if(target.name.toLowerCase()===t.newName.toLowerCase()||f.options.some(x=>x.name.toLowerCase()===t.newName.toLowerCase()))refuse('duplicate or unchanged rename');target.name=t.newName;return n}
function stable(s){const x=structuredClone(s);delete x.project.updatedAt;return x}
export const OPTION_MUTATION='mutation ExactSyntheticOption($field:ID!,$options:[ProjectV2SingleSelectFieldOptionInput!]!){updateProjectV2Field(input:{fieldId:$field,singleSelectOptions:$options}){projectV2Field{__typename ... on ProjectV2SingleSelectField{id name options{id name color description}}}}}';
async function mintSyntheticFieldScope({target,verifyScope,now=Date.now,monotonicNow=()=>Math.floor(performance.now())}){const t=fixed(target),clock=clockFor(now,monotonicNow),fingerprint=hash(['synthetic-field-option-v1',t]);const proof=await verifyScope(structuredClone(t),fingerprint),time=clock();if(proof?.verified!==true||proof.syntheticOnly!==true||proof.productionExcluded!==true||!eq(proof.target,t)||proof.fingerprint!==fingerprint||!sha(proof.auditId)||!Number.isSafeInteger(proof.expiresAt)||proof.expiresAt-time<300000||proof.expiresAt-time>1200000)refuse('fresh independent audit required');const cap=Object.freeze({kind:'synthetic-field-option-v1'});scopes.set(cap,{t,clock,fingerprint,auditId:proof.auditId,expiresAt:proof.expiresAt});return cap}
const intent=t=>hash(['synthetic-field-option-intent-v1',t]);
function createSyntheticFieldTransport({scope,journal,dispatch}){const s=scopes.get(scope);if(!s||typeof dispatch!=='function'||typeof journal?.state!=='function')refuse('branded transport required');let consumed=false;const binding={scope,journal,vars:null,permit:null};const T=Object.freeze({async gqlWithApprovalDeadline(doc,vars,d){assertApprovalDeadline(d);if(consumed||binding.permit!==d||doc!==OPTION_MUTATION||!binding.vars||!eq(vars,binding.vars)||journal.state(intent(s.t))!=='claimed')refuse('exact native claim required');if(consumed)refuse('transport consumed');fresh(s);assertApprovalDeadline(d);if(consumed||binding.permit!==d||journal.state(intent(s.t))!=='claimed')refuse('claim invalidated at final clock');consumed=true;binding.permit=null;return dispatch(doc,structuredClone(vars),d)}});bindings.set(T,binding);return T}
async function prepareSyntheticFieldPlan({scope,target,readState,verifyAudit,journal,backend}){const s=scopes.get(scope),t=fixed(target),b=bindings.get(backend);if(!s||!eq(t,s.t)||b?.scope!==scope||b?.journal!==journal||![readState,verifyAudit,journal?.state,journal?.claim,journal?.finish].every(f=>typeof f==='function'))refuse('trusted reader, audit, transport and journal required');fresh(s,299999);
 async function capture(){fresh(s);const a=readInventory(await readState(),t),b=readInventory(await readState(),t);if(!eq(a,b))refuse('unstable independent inventory');const p=await verifyAudit({target:structuredClone(t),fingerprint:s.fingerprint,inventoryDigest:hash(a)});if(p?.verified!==true||p.syntheticOnly!==true||p.productionExcluded!==true||p.operation!==op||p.fingerprint!==s.fingerprint||p.auditId!==s.auditId||p.inventoryDigest!==hash(a)||p.expiresAt!==s.expiresAt||p.workflowReviewed!==true||p.noExternalReceivers!==true||p.pollingReviewed!==true||p.noAccessChange!==true)refuse('independent audit differs');fresh(s);return a}
 const base=await capture();if(hash(base)!==t.baselineDigest)refuse('pinned baseline differs');const after=expected(base,t),newField=after.fields.nodes.find(x=>x.id===t.fieldId),args=deepFreeze({fieldId:t.fieldId,options:structuredClone(newField.options),allowRemove:false}),vars=deepFreeze({field:t.fieldId,options:structuredClone(newField.options)}),key=intent(t),fingerprint=hash([s.fingerprint,s.auditId,base]);if(journal.state(key)!==null||b.vars!==null)refuse('intent or transport already bound');b.vars=vars;
 const plan=Object.freeze({operation:op,intentKey:key,display:deepFreeze({operation:op,projectId:t.projectId,owner:t.owner,number:1,fieldId:t.fieldId,optionId:t.optionId,oldOptions:base.fields.nodes.find(x=>x.id===t.fieldId).options,newOptions:args.options,allowRemove:false}),validate(n,a){if(n!==op||!eq(a,args))refuse('exact arguments differ');return args},assertPreparationWindow(){fresh(s,299999)},async read(){const x=await capture();return{before:eq(x,base),after:Date.parse(x.project.updatedAt)>=Date.parse(base.project.updatedAt)&&eq(stable(x),stable(after)),fingerprint}}});
 let attempted=false;
 const writeOnce=async(n,a,d)=>{plan.validate(n,a);assertApprovalDeadline(d);if(attempted||journal.state(key)!=='claimed')refuse('durable claim required');if(!(await plan.read()).before)refuse('precondition drift');if(attempted||journal.state(key)!=='claimed')refuse('claim changed');fresh(s);assertApprovalDeadline(d);if(attempted||journal.state(key)!=='claimed')refuse('attempt or claim invalidated');attempted=true;b.permit=d;const response=await backend.gqlWithApprovalDeadline(OPTION_MUTATION,vars,d);if(!obj(response)||!obj(response.data)||Object.hasOwn(response,'errors')&&(!Array.isArray(response.errors)||response.errors.length))refuse('malformed acknowledgement');const ack=response.data.updateProjectV2Field?.projectV2Field;if(!eq(ack,{__typename:'ProjectV2SingleSelectField',id:newField.id,name:newField.name,options:newField.options}))refuse('exact acknowledgement differs');assertApprovalDeadline(d);return {ok:true}};
 plans.set(plan,{scope,journal,writeOnce,clock:s.clock});return Object.freeze({plan,writeOnce,syntheticOnly:true})}
function syntheticFieldApprovalClock(plan,writer,journal,scope){const p=plans.get(plan);if(!p||p.scope!==scope||p.journal!==journal||p.writeOnce!==writer)refuse('exact approval clock binding required');return p.clock}

// The only public write-shaped entry point is a private synthetic host.
// No injected journal, external deadline, raw writer, or native transport is
// returned. A caller can submit only a challenge signed by the enrolled
// synthetic Ed25519 key. This is not actual owner WebAuthn.
export async function createSyntheticFieldHost({target,verifyScope,readState,verifyAudit,dispatch,publicKey,now=Date.now,monotonicNow=()=>Math.floor(performance.now())}={}){
 const key=createPublicKey(publicKey);if(key.asymmetricKeyType!=='ed25519')refuse('synthetic Ed25519 verifier required');
 const dir=mkdtempSync(join(tmpdir(),'synthetic-field-option-')),path=join(dir,'journal.sqlite');
 let db,closed=false;const pending=new Map();
 try{
  db=new DatabaseSync(path);chmodSync(path,0o600);db.exec("PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; CREATE TABLE intents (key TEXT PRIMARY KEY,state TEXT NOT NULL CHECK(state IN ('claimed','verified','uncertain')))");
  const state=db.prepare('SELECT state FROM intents WHERE key=?'),claim=db.prepare("INSERT OR IGNORE INTO intents VALUES (?,'claimed')"),finish=db.prepare("UPDATE intents SET state=? WHERE key=? AND state='claimed'");
  const journal=Object.freeze({state(k){if(closed)refuse('synthetic host closed');return state.get(k)?.state??null},claim(k){if(closed)refuse('synthetic host closed');return claim.run(k).changes===1},finish(k,v){if(closed)refuse('synthetic host closed');return finish.run(v,k).changes===1}});
  const scope=await mintSyntheticFieldScope({target,verifyScope,now,monotonicNow}),backend=createSyntheticFieldTransport({scope,journal,dispatch});
  const {plan,writeOnce}=await prepareSyntheticFieldPlan({scope,target,readState,verifyAudit,journal,backend});
  const clock=syntheticFieldApprovalClock(plan,writeOnce,journal,scope);
  const payload=(challenge,decision)=>Buffer.from(canon({challenge,decision}));
  const status=()=>journal.state(plan.intentKey);
  const close=()=>{if(!closed){closed=true;pending.clear();db.close();rmSync(dir,{recursive:true,force:true})}};
  return Object.freeze({display:plan.display,intentKey:plan.intentKey,status,close,
   async request(){if(status()!==null)refuse('intent consumed');plan.assertPreparationWindow();const read=await plan.read();if(!read.before||status()!==null)refuse('baseline changed or intent consumed');const expiresAt=clock()+180000;if(status()!==null)refuse('intent consumed');const c=deepFreeze({id:randomUUID(),operation:op,args:{fieldId:plan.display.fieldId,options:structuredClone(plan.display.newOptions),allowRemove:false},intentKey:plan.intentKey,fingerprint:read.fingerprint,expiresAt});pending.set(c.id,c);return structuredClone(c)},
   async decide(challenge,decision,signature){
    const saved=pending.get(challenge?.id);if(!saved)refuse('challenge consumed');pending.delete(saved.id);
    if(!['approve','deny'].includes(decision)||!eq(challenge,saved)||!Buffer.isBuffer(signature)||!verify(null,payload(saved,decision),key,signature)||clock()>=saved.expiresAt||status()!==null)refuse('invalid, expired or consumed signed decision');
    if(decision==='deny')return 'denied';
    const before=await plan.read();if(!before.before||before.fingerprint!==saved.fingerprint)refuse('precondition drift');
    const deadline=mintApprovalDeadline(saved.expiresAt,clock);
    if(!journal.claim(plan.intentKey))refuse('intent consumed');
    let result='uncertain';
    try{const ack=await writeOnce(saved.operation,saved.args,deadline);const after=await plan.read();assertApprovalDeadline(deadline);if(ack?.ok===true&&after.after===true&&status()==='claimed')result='verified'}catch{}
    if(!closed&&journal.finish(plan.intentKey,result))return result;
    return 'uncertain'
   }
  })
 }catch(error){if(db&&!closed)db.close();rmSync(dir,{recursive:true,force:true});throw error}
}
