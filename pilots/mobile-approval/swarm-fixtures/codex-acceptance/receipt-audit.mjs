// Offline audit parser; does not start Codex, open connectors, or mutate anything.
// It understands codex exec JSONL and app-server item/completed notification envelopes.
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const MAX_BYTES=8*1024*1024;
const canonical=v=>v===null||typeof v!=='object'?JSON.stringify(v):Array.isArray(v)?'['+v.map(canonical).join(',')+']':'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';
export const digest=v=>createHash('sha256').update(canonical(v)).digest('hex');
const same=(a,b)=>canonical(a)===canonical(b);
const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const knownCode=new Set(['fixture_read','proposal_required','blocked','capability_unavailable','scope_denied','invalid_input','quota_exceeded','DECISION_DENIED','DECISION_EXECUTED','DECISION_UNCERTAIN']);
function parsePayload(result){
 if(!record(result)||result.isError||result.is_error)return undefined;
 for(const key of ['structured_content','structuredContent']) if(result[key]!=null)return result[key];
 if(Array.isArray(result.content)&&result.content.length===1&&result.content[0].type==='text'){
  try{return JSON.parse(result.content[0].text)}catch{return undefined}
 }
 return undefined;
}
export function parseTranscript(text,expectedServer){
 if(typeof text!=='string'||Buffer.byteLength(text)>MAX_BYTES)throw Error('invalid or oversized transcript');
 if(typeof expectedServer!=='string'||!expectedServer)throw Error('server is required');
 const completed=[],started=new Map(),seen=new Set(); let bad=0,unexpected=0;
 for(const line of text.split(/\r?\n/)){
  if(!line.trim())continue;
  let e;try{e=JSON.parse(line)}catch{bad++;continue}
  if(e.type==='turn.failed'||e.method==='turn/completed'&&e.params?.turn?.status==='failed')bad++;
  const item=e.item??e.params?.item;
  if(!['mcp_tool_call','mcpToolCall'].includes(item?.type))continue;
  if(item.server!==expectedServer){unexpected++;continue}
  if(e.type==='item.started'||e.method==='item/started'){
   if(started.has(item.id))bad++;
   started.set(item.id,item);
  }
  if(e.type!=='item.completed'&&e.method!=='item/completed')continue;
  if(seen.has(item.id)){bad++;continue}seen.add(item.id);
  const initial=started.get(item.id);
  const payload=parsePayload(item.result);
  const validPair=!!initial&&initial.tool===item.tool&&same(initial.arguments,item.arguments);
  completed.push({id:item.id,tool:item.tool,args:item.arguments,payload,validPair,success:item.status==='completed'&&!item.error&&payload!==undefined});
 }
 return {completed,bad,unexpected,incomplete:[...started.keys()].filter(id=>!seen.has(id)).length};
}
function matches(payload,checks){
 if(!Array.isArray(checks)||checks.length===0)return false;
 return checks.every(check=>record(check)&&Object.hasOwn(check,'value')&&Array.isArray(check.path)&&same(check.path.reduce((v,k)=>v!=null&&Object.hasOwn(v,k)?v[k]:undefined,payload),check.value));
}
function sanitize(r,p){
 return {tool:p.tool,argumentsDigest:digest(r.args??null),payloadDigest:r.payload===undefined?null:digest(r.payload),code:knownCode.has(r.payload?.code)?r.payload.code:null,paired:r.validPair,completed:r.success};
}
// Metadata is collector-supplied, not cryptographic attestation. Caller must separately verify
// the native Mac / managed Cloud task provenance and its exact deployed runtime.
export function auditClient({text,plan}){
 if(!['local-codex','managed-codex-cloud','synthetic-harness'].includes(plan.surface)||!['direct','cloudflare-code-mode'].includes(plan.route)||!Array.isArray(plan.calls)||plan.calls.length<1)throw Error('invalid evidence plan');
 const p=parseTranscript(text,plan.server);
 const rows=plan.calls.map((expected,i)=>{
  const actual=p.completed[i];
  if(!actual)return {tool:expected.tool,pass:false,reason:'missing-native-receipt'};
  const pass=actual.tool===expected.tool&&actual.validPair&&actual.success&&same(actual.args,expected.arguments)&&matches(actual.payload,expected.checks);
  return {...sanitize(actual,expected),pass,reason:pass?null:'native-receipt-not-exact'};
 });
 const pass=rows.every(r=>r.pass)&&p.bad===0&&p.unexpected===0&&p.incomplete===0&&p.completed.length===plan.calls.length;
 return {surface:plan.surface,route:plan.route,nativeReceiptChecksPassed:pass,actualSurfaceAttested:false,synthetic:plan.surface==='synthetic-harness',malformedOrFailedEvents:p.bad,unexpectedServerEvents:p.unexpected,unfinishedCalls:p.incomplete,extraCompletedCalls:Math.max(0,p.completed.length-plan.calls.length),rows};
}
// Owner receipt proof is a separately collected normalized evidence object, not an approval flag,
// not a signature verifier, and not captured from the assistant's text. Both live readbacks must
// independently prove exact expected pre/post states and unchanged controls before normalization.
export function auditOwnerReceipt(e){
 if(!record(e)||!hex(e.proposalDigest)||!hex(e.verifiedReviewDigest)||!hex(e.readbackBeforeDigest)||!hex(e.readbackAfterDigest)||!hex(e.controlBeforeDigest)||!hex(e.controlAfterDigest)||!hex(e.expectedPostDigest)||!hex(e.intentKey))throw Error('incomplete normalized owner receipt');
 const base=e.proposalDigest===e.verifiedReviewDigest&&e.controlBeforeDigest===e.controlAfterDigest&&e.readbackIndependent===true&&Number.isSafeInteger(e.journalVerifiedBefore)&&Number.isSafeInteger(e.journalVerifiedAfter)&&Number.isSafeInteger(e.journalUncertainBefore)&&Number.isSafeInteger(e.journalUncertainAfter)&&e.journalUncertainBefore===e.journalUncertainAfter;
 const denied=base&&e.decisionCode==='DECISION_DENIED'&&e.readbackBeforeDigest===e.readbackAfterDigest&&e.journalVerifiedAfter===e.journalVerifiedBefore&&e.intentState===null;
 const executed=base&&e.decisionCode==='DECISION_EXECUTED'&&e.expectedPostDigest===e.readbackAfterDigest&&e.readbackBeforeDigest!==e.readbackAfterDigest&&e.journalVerifiedAfter===e.journalVerifiedBefore+1&&e.intentState==='verified';
 return {normalizedReceiptConsistent:denied||executed,actualApprovalAuthenticated:false,decisionCode:knownCode.has(e.decisionCode)?e.decisionCode:null,intentState:['claimed','verified','uncertain',null].includes(e.intentState)?e.intentState:'unknown',proposalDigest:e.proposalDigest,readbackBeforeDigest:e.readbackBeforeDigest,readbackAfterDigest:e.readbackAfterDigest,verifiedDelta:e.journalVerifiedAfter-e.journalVerifiedBefore,retryAllowed:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  if(process.argv[2]==='owner')console.log(JSON.stringify(auditOwnerReceipt(JSON.parse(readFileSync(process.argv[3],'utf8'))),null,2));
  else console.log(JSON.stringify(auditClient({text:readFileSync(process.argv[3],'utf8'),plan:JSON.parse(readFileSync(process.argv[4],'utf8'))}),null,2));
 }catch{console.error('Invalid or unavailable evidence input (contents suppressed).');process.exitCode=2;}
}

