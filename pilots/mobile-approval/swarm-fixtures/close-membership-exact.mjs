// Offline synthetic-only successor of verified create + membership receipts.
// No registration, authorized native reader, GitHub transport, or actual passkey.
import {createHash,createPublicKey,verify,randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {lstatSync,openSync,closeSync,constants} from 'node:fs';
import {join,resolve} from 'node:path';
import {isDeepStrictEqual as equal} from 'node:util';
import {CLOSE_ISSUE_MUTATION} from '../audited-disposable-issue-lifecycle.mjs';
import {mintApprovalDeadline,assertApprovalDeadline} from '../../../lib/approval-deadline.mjs';

const fail=()=>{throw Error('Synthetic close denied');};
const check=v=>{if(!v)fail();};
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const clone=x=>structuredClone(x);
const K=Object.freeze({operation:'gh_issue_close',owner:'SYNTHETIC-ORG',repo:'fixture-close',repositoryId:'R_FIXTURE_CLOSE',projectId:'PVT_FIXTURE_CLOSE',number:9003,issueId:'I_FIXTURE_DISPOSABLE',issueNumber:904,projectItemId:'PVTI_FIXTURE_MEMBER',statusFieldId:'FIELD_FIXTURE_STATUS',todoOptionId:'OPT_FIXTURE_TODO',doneOptionId:'OPT_FIXTURE_DONE',implementedFieldId:'FIELD_FIXTURE_IMPLEMENTED',completedFieldId:'FIELD_FIXTURE_COMPLETED',title:'Synthetic disposable close fixture',body:'Offline qualification only.'});
const status=(done=false)=>({type:'ProjectV2ItemFieldSingleSelectValue',name:done?'Done':'Todo',optionId:done?K.doneOptionId:K.todoOptionId,color:done?'GREEN':'GRAY'});
const placement=itemId=>({projectId:K.projectId,itemId,archived:false});
const issue=(id,number,title,body)=>({id,kind:'ISSUE',number,repositoryId:K.repositoryId,url:'https://github.com/'+K.owner+'/'+K.repo+'/issues/'+number,title,body,state:'OPEN',labels:[],assignees:[],milestone:null});
const row=(id,content)=>({id,archived:false,content:clone(content),projectFieldValues:{[K.statusFieldId]:status()}});
const fact=(r,id)=>({id:r.id,complete:true,state:'OPEN',stateReason:null,closedAt:null,placements:id?[placement(id)]:[],relationshipsEmpty:true});
const collections=['repositoryRecords','items','fields','views','workflows','issueFacts','labelCatalog','statusUpdates'];
export function syntheticCloseBaseline(){
 const r=[issue('I_FIXTURE_A',901,'Control A','A'),issue('I_FIXTURE_B',902,'Control B','B'),issue('I_FIXTURE_C',903,'Control C','C'),issue(K.issueId,K.issueNumber,K.title,K.body)];
 const x={syntheticOnly:true,complete:true,workflowScopeVerified:true,project:{id:K.projectId,owner:K.owner,number:K.number,visibility:'PRIVATE',closed:false},repository:{id:K.repositoryId,owner:K.owner,name:K.repo,visibility:'PRIVATE',archived:false,hasIssuesEnabled:true},repositoryRecords:r,items:[row('PVTI_FIXTURE_A',r[0]),row('PVTI_FIXTURE_C',r[2]),row(K.projectItemId,r[3])],fields:[{id:K.statusFieldId,name:'Status',dataType:'SINGLE_SELECT',isIssueField:false,options:[{id:K.todoOptionId,name:'Todo',color:'GRAY'},{id:K.doneOptionId,name:'Done',color:'GREEN'}]},{id:K.implementedFieldId,name:'Implemented',dataType:'DATE',isIssueField:false},{id:K.completedFieldId,name:'Completed',dataType:'DATE',isIssueField:false}],views:[{id:'VIEW_FIXTURE_A',name:'Table'},{id:'VIEW_FIXTURE_B',name:'Board'}],workflows:[{id:'WF_FIXTURE_CLOSE',event:'issues.closed',enabled:true,effect:'exact-target-Done'},{id:'WF_FIXTURE_ADDED',event:'item.added',enabled:true,effect:'exact-target-Todo'},{id:'WF_FIXTURE_AUTOADD',enabled:false},{id:'WF_FIXTURE_ARCHIVE',enabled:false},{id:'WF_FIXTURE_SYNC',enabled:false},{id:'WF_FIXTURE_AUTOCLOSE',enabled:false}],issueFacts:[fact(r[0],'PVTI_FIXTURE_A'),fact(r[1]),fact(r[2],'PVTI_FIXTURE_C'),fact(r[3],K.projectItemId)],labelCatalog:[{id:'LABEL_FIXTURE_A',name:'Control'}],statusUpdates:[],access:{complete:true,soleOwner:true,noReceivers:true},priorQuarantine:{preserved:true},pages:{}};
 for(const k of collections)x.pages[k]={total:x[k].length,hasNextPage:false,nextCursor:null};
 return x;
}
export function syntheticCloseExpected(closedAt){
 const x=syntheticCloseBaseline();x.repositoryRecords.at(-1).state='CLOSED';x.items.at(-1).content.state='CLOSED';x.items.at(-1).projectFieldValues[K.statusFieldId]=status(true);
 Object.assign(x.issueFacts.at(-1),{state:'CLOSED',stateReason:'COMPLETED',closedAt});return x;
}
const base=syntheticCloseBaseline(),baselineDigest=hash(base),titleBody=hash([K.title,K.body]);
const creationKey=hash(['gh_issue_create',K.repositoryId,K.title,K.body]),membershipKey=hash(['gh_project_item_add',K.projectId,K.issueId]),closeKey=hash([K.operation,K.repositoryId,K.issueId,'COMPLETED']);
export function syntheticCloseEvidence(issued,expires){
 const create={syntheticOnly:true,operation:'gh_issue_create',intentKey:creationKey,verified:true,repositoryId:K.repositoryId,issueId:K.issueId,issueNumber:K.issueNumber,titleBody,open:true,offProject:true};
 const membership={syntheticOnly:true,operation:'gh_project_item_add',intentKey:membershipKey,verified:true,repositoryId:K.repositoryId,projectId:K.projectId,issueId:K.issueId,issueNumber:K.issueNumber,projectItemId:K.projectItemId,titleBody,createReceiptDigest:hash(create),statusOptionId:K.todoOptionId,baselineDigest};
 const audit={syntheticOnly:true,operation:K.operation,qualificationOnly:true,productionExcluded:true,event:'issues.closed',noExternalReceivers:true,pollingReviewed:true,exactItemClosedDone:true,noExtraEffects:true,priorQuarantinePreserved:true,baselineDigest,createReceiptDigest:hash(create),membershipReceiptDigest:hash(membership),issued,expires};
 return {create,membership,audit};
}
export const syntheticCloseSignatureBytes=(kind,value)=>Buffer.from(JSON.stringify(['synthetic-close-v1',kind,value]));
function key(pem){const k=createPublicKey(pem);check(k.asymmetricKeyType==='ed25519');return k;}
function anchored(wall,mono){let w=wall(),m=mono(),aw=w,am=m,bad=false;check(Number.isSafeInteger(w)&&w>=0&&Number.isSafeInteger(m)&&m>=0);return ()=>{check(!bad);try{const nw=wall(),nm=mono();check(Number.isSafeInteger(nw)&&Number.isSafeInteger(nm)&&nw>=w&&nm>=m);let p=aw+nm-am;check(Number.isSafeInteger(p));w=nw;m=nm;if(w>p){aw=w;am=m;p=w;}return p;}catch(e){bad=true;throw e;}};}
function dirIdentity(path){const s=lstatSync(path);check(resolve(path)===path&&s.isDirectory()&&s.uid===process.getuid()&&(s.mode&0o7777)===0o700);return [s.dev,s.ino];}
function fileIdentity(path){const s=lstatSync(path);check(s.isFile()&&s.uid===process.getuid()&&(s.mode&0o7777)===0o600&&s.nlink===1);return [s.dev,s.ino];}

export async function prepareSyntheticCloseHost({directory,pinnedDirectory,receiptBundle,auditPublicKey,ownerPublicKey,readState,simulateDispatch,now,monotonicNow}={}){
 check(typeof readState==='function'&&typeof simulateDispatch==='function'&&typeof now==='function'&&typeof monotonicNow==='function');
 const auditKey=key(auditPublicKey),ownerKey=key(ownerPublicKey);
 check(!auditKey.export({format:'der',type:'spki'}).equals(ownerKey.export({format:'der',type:'spki'})));
 const clock=anchored(now,monotonicNow),bundle=clone(receiptBundle),a=bundle?.audit?.value;
 check(Number.isSafeInteger(a?.issued)&&Number.isSafeInteger(a?.expires)&&a.issued<=clock()&&a.expires-a.issued===600000);
 const expected=syntheticCloseEvidence(a.issued,a.expires);
 function proof(){
  check(clock()<a.expires);
  for(const k of ['create','membership','audit']){
   const r=bundle[k];check(equal(r?.value,expected[k])&&typeof r.signature==='string'&&verify(null,syntheticCloseSignatureBytes(k,r.value),auditKey,Buffer.from(r.signature,'base64url')));
  }
 }
 proof();check(equal(dirIdentity(directory),pinnedDirectory));
 const path=join(directory,'synthetic-close.sqlite');
 try{closeSync(openSync(path,constants.O_CREAT|constants.O_EXCL|constants.O_WRONLY|constants.O_NOFOLLOW,0o600));}catch(e){if(e.code!=='EEXIST')throw e;}
 const fileId=fileIdentity(path),db=new DatabaseSync(path);
 let closed=false,pending=null,consumed=false;
 const ensure=()=>{check(!closed&&equal(dirIdentity(directory),pinnedDirectory)&&equal(fileIdentity(path),fileId));};
 try{
 db.exec('PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000');
 const table="CREATE TABLE close_intents (key TEXT PRIMARY KEY NOT NULL, state TEXT NOT NULL CHECK(state IN ('claimed','verified','uncertain')))";
 const schema={close_intents:{type:'table',sql:table},
  close_intents_no_replace:{type:'trigger',sql:"CREATE TRIGGER close_intents_no_replace BEFORE INSERT ON close_intents WHEN EXISTS (SELECT 1 FROM close_intents WHERE key=NEW.key OR rowid=NEW.rowid) BEGIN SELECT RAISE(ABORT,'close claim already exists'); END"},
  close_intents_no_delete:{type:'trigger',sql:"CREATE TRIGGER close_intents_no_delete BEFORE DELETE ON close_intents BEGIN SELECT RAISE(ABORT,'close claim retained'); END"},
  close_intents_claim_only:{type:'trigger',sql:"CREATE TRIGGER close_intents_claim_only BEFORE INSERT ON close_intents WHEN NEW.state != 'claimed' BEGIN SELECT RAISE(ABORT,'only a new claim'); END"},
  close_intents_terminal_only:{type:'trigger',sql:"CREATE TRIGGER close_intents_terminal_only BEFORE UPDATE ON close_intents WHEN OLD.key != NEW.key OR OLD.rowid IS NOT NEW.rowid OR OLD.state != 'claimed' OR NEW.state NOT IN ('verified','uncertain') BEGIN SELECT RAISE(ABORT,'terminal close claim retained'); END"}};
 function checkSchema(create=false){
  ensure();const rows=db.prepare("SELECT name,type,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY name").all();
  if(create&&rows.length===0){for(const {sql} of Object.values(schema))db.exec(sql);}
  const actual=db.prepare("SELECT name,type,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY name").all();
  check(actual.length===Object.keys(schema).length&&actual.every(r=>schema[r.name]?.type===r.type&&schema[r.name].sql===r.sql));
 }
 db.exec('BEGIN IMMEDIATE');try{checkSchema(true);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}
 const get=db.prepare('SELECT state FROM close_intents WHERE key=?'),claim=db.prepare("INSERT OR IGNORE INTO close_intents VALUES(?,'claimed')"),finish=db.prepare("UPDATE close_intents SET state=? WHERE key=? AND state='claimed'");
 const state=()=>{checkSchema();return get.get(closeKey)?.state??null;};
 const preflight=async()=>{proof();const first=clone(await readState()),second=clone(await readState());proof();check(equal(first,base)&&equal(second,base));};
 await preflight();check(state()===null);
 const display=Object.freeze({...K,reason:'COMPLETED',expected:'Only exact member Todo to Done; both DATE values blank',baselineDigest,createReceiptDigest:hash(expected.create),membershipReceiptDigest:hash(expected.membership)});
 return Object.freeze({display,intentKey:closeKey,status:state,shutdown(){if(!closed){closed=true;pending=null;db.close();}},
 async request(){check(!consumed&&pending===null&&state()===null&&a.expires-clock()>300000);await preflight();
  const expiresAt=clock()+180000;check(!consumed&&pending===null&&state()===null&&a.expires-expiresAt>120000);
  pending={id:randomUUID(),operation:K.operation,intentKey:closeKey,display,expiresAt};return clone(pending);
 },
 async decide(proposal,decision,signature){
  const saved=pending;pending=null;consumed=true;
  check(saved&&equal(proposal,saved)&&['approve','deny'].includes(decision)&&Buffer.isBuffer(signature)&&verify(null,syntheticCloseSignatureBytes('decision',{proposal:saved,decision}),ownerKey,signature)&&clock()<saved.expiresAt&&state()===null);
  if(decision==='deny')return 'denied';
  await preflight();const d=mintApprovalDeadline(saved.expiresAt,clock);checkSchema();check(claim.run(closeKey).changes===1);
  let result='uncertain';
  try{
   await preflight();assertApprovalDeadline(d);const dispatchAt=clock();
   // No external callbacks between the final synchronous journal check and
   // the trusted fixed mock primitive. No actual GitHub transport exists.
   check(state()==='claimed');
   const raw=simulateDispatch(CLOSE_ISSUE_MUTATION,Object.freeze(['-f','issue='+K.issueId]));
   assertApprovalDeadline(d);const v=raw?.data?.closeIssue?.issue;
   const r=base.repositoryRecords.at(-1),closedAt=v?.closedAt;
   check(typeof closedAt==='string'&&new Date(closedAt).toISOString()===closedAt&&Date.parse(closedAt)>=dispatchAt&&Date.parse(closedAt)<=clock());
   check(equal(raw,{data:{closeIssue:{issue:{id:r.id,number:r.number,title:r.title,body:r.body,url:r.url,state:'CLOSED',stateReason:'COMPLETED',closedAt,repository:{id:K.repositoryId}}}}}));
   const target=syntheticCloseExpected(closedAt);
   for(let n=0;n<3;n++){proof();assertApprovalDeadline(d);const first=clone(await readState()),second=clone(await readState());proof();assertApprovalDeadline(d);if(equal(first,target)&&equal(second,target)){result='verified';break;}}
  }catch{}
  try{checkSchema();if(state()==='claimed'&&finish.run(result,closeKey).changes===1)return result;}catch{}
  return 'uncertain';
 }});
 }catch(e){if(!closed)db.close();throw e;}
}
