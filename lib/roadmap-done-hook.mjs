// Source-only Roadmap #1 status-to-Done date proposal hook.
// No listener, automatic write, dispatcher registration, or production enablement.
import {createHash,createHmac,timingSafeEqual} from 'node:crypto';
import {prepareProjectOperation} from './project-operation-policy.mjs';
const fail=m=>{throw Error('Roadmap Done hook refused: '+m);};
const hash=s=>createHash('sha256').update(JSON.stringify(s)).digest('hex');
const uuid=s=>typeof s==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(s);
const node=(s,p)=>typeof s==='string'&&new RegExp('^'+p+'_[A-Za-z0-9_-]{1,200}$').test(s);
const text=s=>typeof s==='string'&&s.length>0&&s.length<=256;
const date=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(Date.parse(s+'T00:00:00Z')).toISOString().slice(0,10)===s;
const time=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(s)?Date.parse(s):NaN;
function scoped(c){
 if(c?.owner!=='EMBLEM-NLP'||c.number!==1||!text(c.title)||!node(c.projectId,'PVT')||!node(c.statusFieldId,'PVTSSF')||!text(c.doneOptionId)||
 !Object.hasOwn(c,'implementedFieldId')||!Object.hasOwn(c,'completedFieldId')||!node(c.implementedFieldId,'PVTF')||!node(c.completedFieldId,'PVTF')||
 new Set([c.statusFieldId,c.implementedFieldId,c.completedFieldId]).size!==3||!text(c.timeZone))fail('exact Roadmap project and field IDs required');
 try{new Intl.DateTimeFormat('en-CA',{timeZone:c.timeZone});}catch{fail('configured project timezone required');}
 return Object.freeze({...c});
}
function day(ms,zone){const p=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(ms);return ['year','month','day'].map(k=>p.find(x=>x.type===k)?.value).join('-');}
function sourceUrl(s){try{const u=new URL(s);return u.origin==='https://github.com'&&!u.username&&!u.password&&!u.hash&&!u.search&&/^\/EMBLEM-NLP\/gh-projects-mcp\/(?:commit\/[a-f0-9]{40}|(?:issues|pull)\/[1-9]\d*|actions\/runs\/[1-9]\d*(?:\/job\/[1-9]\d*)?)$/i.test(u.pathname);}catch{return false;}}
function signValid(raw,signature,secret){
 if(!Buffer.isBuffer(raw)||raw.length<2||raw.length>262144||typeof signature!=='string'||!/^sha256=[a-f0-9]{64}$/.test(signature))return false;
 return timingSafeEqual(Buffer.from(signature.slice(7),'hex'),createHmac('sha256',secret).update(raw).digest());
}
function header(headers,name){const matches=Object.entries(headers??{}).filter(([k])=>k.toLowerCase()===name);return matches.length===1&&typeof matches[0][1]==='string'?matches[0][1]:null;}
function parseEvent(raw,scope){
 let p;try{p=JSON.parse(raw.toString('utf8'));}catch{fail('invalid JSON body');}
 if(p?.action!=='edited')return null;
 const f=p?.changes?.field_value,i=p?.projects_v2_item;
 if(p.organization?.login!==scope.owner||i?.project_node_id!==scope.projectId||f?.project_number!==scope.number||
 f.field_node_id!==scope.statusFieldId||f.field_type!=='single_select'||f.field_name!=='Status'||f.to?.id!==scope.doneOptionId||f.to?.name!=='Done')return null;
 if(!Object.hasOwn(f,'from')||(f.from!==null&&(!text(f.from?.id)||!text(f.from.name)||f.from.id===scope.doneOptionId||f.from.name==='Done'))||!node(i.node_id,'PVTI')||typeof i.content_node_id!=='string'||!i.content_node_id.length||!Number.isFinite(time(i.updated_at)))fail('ambiguous Done transition');
 return Object.freeze({itemId:i.node_id,contentId:i.content_node_id,eventAt:i.updated_at,from:f.from===null?null:{id:f.from.id,name:f.from.name}});
}
function validateContext(r,c,e,clock){
 const p=r?.project,i=r?.item,fs=r?.fields,t=time(r?.observedAt),when=time(e.eventAt);
 if(r?.complete!==true||!Number.isFinite(t)||t<when||t>clock||clock-t>60000||when>clock||clock-when>86400000||
 p?.id!==c.projectId||p.owner!==c.owner||p.number!==c.number||p.title!==c.title||p.closed!==false||
 !Array.isArray(fs)||new Set(fs.map(f=>f.id)).size!==fs.length||new Set(fs.map(f=>f.name)).size!==fs.length||
 i?.id!==e.itemId||i.contentId!==e.contentId||i.archived!==false||i.fieldsComplete!==true||!['ISSUE','PULL_REQUEST','DRAFT_ISSUE'].includes(i.type)||
 i.status?.fieldId!==c.statusFieldId||i.status.optionId!==c.doneOptionId||i.status.name!=='Done'||time(i.status.updatedAt)!==when)fail('scope, current Done transition, or readback incomplete');
 const status=fs.find(f=>f.id===c.statusFieldId),implemented=fs.find(f=>f.id===c.implementedFieldId),completed=fs.find(f=>f.id===c.completedFieldId);
 if(status?.name!=='Status'||status.dataType!=='SINGLE_SELECT'||!Array.isArray(status.options)||new Set(status.options.map(o=>o.id)).size!==status.options.length||new Set(status.options.map(o=>o.name)).size!==status.options.length||!status.options.some(o=>o.id===c.doneOptionId&&o.name==='Done')||
 (e.from!==null&&!status.options.some(o=>o.id===e.from.id&&o.name===e.from.name))||implemented?.name!=='Implemented'||implemented.dataType!=='DATE'||completed?.name!=='Completed'||completed.dataType!=='DATE')fail('exact custom field schema differs');
 if(i.type!=='DRAFT_ISSUE'&&i.repository!=='EMBLEM-NLP/gh-projects-mcp')fail('repository outside Roadmap scope');
 if(i.type==='ISSUE'&&(!['OPEN','CLOSED'].includes(i.contentState)||(i.contentState==='CLOSED'&&!['COMPLETED','NOT_PLANNED'].includes(i.stateReason))))fail('issue lifecycle incomplete');
 if(i.type==='PULL_REQUEST'&&(!['OPEN','CLOSED','MERGED'].includes(i.contentState)||typeof i.merged!=='boolean'||(i.contentState==='MERGED')!==i.merged))fail('pull request lifecycle incomplete');
 if(!i.dates||![c.implementedFieldId,c.completedFieldId].every(k=>Object.hasOwn(i.dates,k)&&(i.dates[k]===null||date(i.dates[k]))))fail('date values incomplete');
 return i;
}
function evidence(x,c,i,eventAt,kinds){
 const ms=time(x?.occurredAt);
 if(x?.verified!==true||x.projectId!==c.projectId||x.itemId!==i.id||x.contentId!==i.contentId||!kinds.includes(x.kind)||!text(x.acceptedScope)||!sourceUrl(x.sourceUrl)||!Number.isFinite(ms)||ms>eventAt)return null;
 if(['source-merge','verified-cutover','explicit-integration','verified-deployment'].includes(x.kind)&&(!/^[a-f0-9]{40}$/.test(x.commitOid??'')||x.commitOid!==x.verifiedCommitOid))return null;
 if(x.kind==='source-merge'&&x.integrationVerified!==true)return null;
 if(x.kind==='verified-cutover'&&x.cutoverVerified!==true)return null;
 if(x.kind==='verified-deployment'&&(x.deploymentVerified!==true||x.deploymentState!=='success'))return null;
 if(x.kind==='explicit-integration'&&x.ownerAccepted!==true)return null;
 if(x.kind==='synthetic-acceptance'&&(x.ownerAccepted!==true||x.syntheticScope!==true))return null;
 if(x.kind==='accepted-deliverable'&&x.ownerAccepted!==true)return null;
 return {ms,kind:x.kind,sourceUrl:x.sourceUrl,acceptedScope:x.acceptedScope};
}
function proposalsFor(r,c,e,clock){
 const i=validateContext(r,c,e,clock),at=time(e.eventAt),v=r.evidence??{},result=[];
 const implementation=evidence(v.implementation,c,i,at,['source-merge','verified-cutover','explicit-integration']);
 let completion=evidence(v.completion,c,i,at,['accepted-deliverable','verified-deployment','explicit-integration','synthetic-acceptance']);
 if(i.type==='ISSUE'&&i.contentState==='CLOSED'&&i.stateReason==='NOT_PLANNED')return {reason:'not-planned-excluded',proposals:[]};
 if(i.type==='PULL_REQUEST'&&i.contentState==='CLOSED'&&i.merged===false&&completion?.kind!=='explicit-integration')return {reason:'unmerged-closed-excluded',proposals:[]};
 if(i.type==='DRAFT_ISSUE'&&completion?.kind!=='synthetic-acceptance')return {reason:'draft-without-explicit-synthetic-acceptance',proposals:[]};
 if(!['code-only','deployment-required','synthetic'].includes(v.completionRequirement))completion=null;
 else if(v.completionRequirement==='deployment-required'&&completion?.kind!=='verified-deployment')completion=null;
 else if(v.completionRequirement==='synthetic'&&completion?.kind!=='synthetic-acceptance')completion=null;
 else if(v.completionRequirement!=='synthetic'&&completion?.kind==='synthetic-acceptance')completion=null;
 if(implementation&&completion&&completion.ms<implementation.ms)completion=null;
 for(const [fieldId,proof] of [[c.implementedFieldId,i.type==='DRAFT_ISSUE'?null:implementation],[c.completedFieldId,completion]]){
  if(!proof||i.dates[fieldId]!==null)continue;
  const operation='gh_project_item_edit',args=Object.freeze({projectId:c.projectId,itemId:i.id,fieldId,valueType:'date',value:day(proof.ms,c.timeZone)});
  prepareProjectOperation(operation,args);
  result.push(Object.freeze({intentKey:hash(['roadmap-done-date-v1',c.projectId,i.id,fieldId]),operation,arguments:args,expectedBefore:null,proof:Object.freeze({kind:proof.kind,sourceUrl:proof.sourceUrl,acceptedScope:proof.acceptedScope,occurredAt:new Date(proof.ms).toISOString()}),requiresIndependentOwnerApproval:true,eligibleForDispatch:false,mutated:false}));
 }
 return {reason:result.length?'proposals-only':'dates-set-or-evidence-missing',proposals:result};
}
// The worker is never an HTTP listener; the host must validate/queue the raw
// delivery durably before acknowledging. Dry-run returns plans, no queue writes.
export function createRoadmapDoneHook({scope,secret,readContext,ledger,mode='dry-run',now=Date.now}={}){
 const c=scoped(scope);if(!(typeof secret==='string'||Buffer.isBuffer(secret))||Buffer.byteLength(secret)<32||typeof readContext!=='function'||typeof now!=='function'||!['dry-run','proposal-only'].includes(mode)||(mode==='proposal-only'&&typeof ledger?.recordBatch!=='function'))fail('trusted read-only source/ledger configuration required');
 return Object.freeze({mode,incidentHold:true,async handle({headers,raw}={}){
  if(!signValid(raw,header(headers,'x-hub-signature-256'),secret))fail('invalid signature');
  const deliveryId=header(headers,'x-github-delivery');if(!uuid(deliveryId))fail('invalid delivery ID');
  if(header(headers,'x-github-event')!=='projects_v2_item')return {state:'ignored',reason:'wrong-event',proposals:[],mutated:false};
  const event=parseEvent(raw,c);if(!event)return {state:'ignored',reason:'not-exact-done-transition',proposals:[],mutated:false};
  if(mode==='proposal-only'&&typeof ledger.hasDelivery==='function'&&await ledger.hasDelivery(deliveryId))return {state:'duplicate',proposals:[],mutated:false};
  const clock=now();if(!Number.isSafeInteger(clock)||clock<0)fail('clock unavailable');
  const current=await readContext({owner:c.owner,number:c.number,projectId:c.projectId,itemId:event.itemId,contentId:event.contentId,eventAt:event.eventAt});
  const observedClock=now();if(!Number.isSafeInteger(observedClock)||observedClock<clock)fail('clock unavailable');
  const plan=proposalsFor(current,c,event,observedClock);
  if(mode==='dry-run')return {state:'dry-run',...plan,mutated:false,incidentHold:true};
  const recorded=await ledger.recordBatch({deliveryId,proposals:plan.proposals});
  if(recorded?.duplicate!==true&&recorded?.duplicate!==false||!Array.isArray(recorded.inserted)||new Set(recorded.inserted).size!==recorded.inserted.length||(recorded.duplicate&&recorded.inserted.length)||recorded.inserted.some(k=>!plan.proposals.some(p=>p.intentKey===k)))fail('proposal ledger confirmation unavailable');
  return {state:recorded.duplicate?'duplicate':'queued-proposal-only',reason:plan.reason,proposals:plan.proposals.filter(p=>recorded.inserted.includes(p.intentKey)),mutated:false,incidentHold:true};
 }});
}
