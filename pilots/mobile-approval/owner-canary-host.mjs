// Owner-operated live-canary host composition. No listener or credential is
// provisioned here. Callbacks are injected by a separately reviewed launcher.
// Browser and connector handlers must be bound to distinct local listeners.
import {createHash,timingSafeEqual} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {generateAuthenticationOptions,verifyAuthenticationResponse,generateRegistrationOptions,verifyRegistrationResponse} from '@simplewebauthn/server';
import {createPasskeyEnrollment} from './enrollment.mjs';
import {createStatusApprovalBridge} from './bridge-canary.mjs';
import {createPlannedApprovalBridge} from './draft-title-canary.mjs';
import {createCanaryStatusReader} from './canary-status-reader.mjs';
import {createApprovalDispatcher} from './approval-dispatcher.mjs';
import {createFixedOwnerPlanRegistry} from './fixed-owner-plan-registry.mjs';
import {createExclusiveDateOwnerEntry} from './date-owner-mode.mjs';
import {isAuditedDateBinding} from './audited-date-plan.mjs';
import {isAuditedDateFieldBinding} from './audited-date-field-create.mjs';
import {createExclusiveDateFieldOwnerEntry} from './date-field-owner-mode.mjs';
import {isAuditedViewCreateBinding} from './audited-view-create-host.mjs';
import {createExclusiveViewCreateOwnerAction} from './view-create-owner-mode.mjs';
import {isAuditedLabelAssignmentBinding} from './audited-label-assignment.mjs';
import {createExclusiveLabelAssignmentOwnerEntry} from './label-assignment-owner-mode.mjs';
import {createFixedViewRenameWriter} from './view-rename-plan.mjs';
import {isAuditedViewRenameCapability} from './audited-view-rename-host.mjs';
import {prepareProjectOperation} from '../../lib/project-operation-policy.mjs';
import {createOperatorReviewHandler} from './operator-routes.mjs';
import {createExactReviewProgress} from './exact-review-progress.mjs';
import {isAuditedLabelBinding} from './audited-label-host.mjs';
import {isAuditedIsolatedConversionBinding} from './audited-draft-conversion-host.mjs';
const page=readFileSync(new URL('./owner-canary.html',import.meta.url),'utf8');
const cspHash=s=>createHash('sha256').update(s).digest('base64');
const csp="default-src 'none'; connect-src 'self'; script-src 'sha256-"+cspHash(page.split('<script type="module">')[1].split('</script>')[0])+"'; style-src 'sha256-"+cspHash(page.split('<style>')[1].split('</style>')[0])+"'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
const hash=s=>createHash('sha256').update(s).digest();
const loopback=a=>['127.0.0.1','::1','::ffff:127.0.0.1'].includes(a);
const nonempty=s=>typeof s==='string'&&s.length>0&&s.length<=1024;
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.length===b.length&&timingSafeEqual(hash(a),hash(b));
async function body(req){let size=0,buf=[];for await(const x of req){size+=Buffer.byteLength(x);if(size>32768)throw Error('body too large');buf.push(Buffer.from(x));}const v=JSON.parse(Buffer.concat(buf).toString('utf8'));if(!v||typeof v!=='object'||Array.isArray(v))throw Error('bad body');return v;}
const json=(res,status,v)=>{res.statusCode=status;res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.end(JSON.stringify(v));};
export function createOwnerCanaryHost({origin,ownerLogin,principal,audience,connectorHost,connectorSecret,grant,target,draftCreationPlan,membershipAddPlan,isolatedConversionPlan,isolatedLabelPlan,viewRenamePlan,viewRenameTarget,viewRenameBackend,ownerLocalDatePlans,isolatedLabelAssignmentPlan,isolatedDateFieldPlan,isolatedViewCreatePlan,credentialStore,journal,callRead,writeOnce,now=Date.now,enableExactReviewProgress=false}={}){
 const u=new URL(origin);
 if(u.protocol!=='https:'||origin!==u.origin||!u.hostname.endsWith('.ts.net')||![ownerLogin,principal,audience,connectorHost,connectorSecret,grant].every(nonempty)||!(/^[A-Za-z0-9_-]{43}$/.test(connectorSecret))||!(/^[A-Za-z0-9_-]{32}$/.test(grant)))throw Error('explicit private connector and per-launch enrollment grant required');
 if(![credentialStore?.getCredential,credentialStore?.commitCounter,credentialStore?.storeCredential].every(x=>typeof x==='function'))throw Error('durable operator store required');
 const ctx=Object.freeze({principal,audience}),connectorSession=Object.freeze({});
 // A connector principal identifies the explicitly configured private service
 // instance, not the individual human or the remote ChatGPT/Codex client.
 const ownerRequest=req=>loopback(req.socket?.remoteAddress)&&req.headers.host===u.host&&req.headers['tailscale-user-login']===ownerLogin?ctx:null;
 const ownerLocalDateMode=ownerLocalDatePlans!==undefined,assignmentMode=isolatedLabelAssignmentPlan!==undefined;
 const dateFieldMode=isolatedDateFieldPlan!==undefined;
 const viewCreateMode=isolatedViewCreatePlan!==undefined;
 const ownerLocalMode=ownerLocalDateMode||assignmentMode||dateFieldMode||viewCreateMode;
 // Source-stage, owner-local only. No launcher enables this by default.
 if(typeof enableExactReviewProgress!=='boolean'||enableExactReviewProgress&&!(ownerLocalDateMode||assignmentMode||viewCreateMode))throw Error('exclusive owner-local progress prototype required');
 const reviewProgress=enableExactReviewProgress?createExactReviewProgress({now}):undefined;
 // Explicit, bounded, independent owner-local DATE pilot only. Do not combine
 // legacy connector-enabled canaries or expose generic connector proposals.
 if(ownerLocalDateMode&&(assignmentMode||dateFieldMode||viewCreateMode||!Array.isArray(ownerLocalDatePlans)||ownerLocalDatePlans.length<1||ownerLocalDatePlans.length>2||
   [target,draftCreationPlan,membershipAddPlan,isolatedConversionPlan,isolatedLabelPlan,viewRenamePlan,viewRenameTarget,viewRenameBackend,callRead,writeOnce].some(x=>x!==undefined)||
   !ownerLocalDatePlans.every(x=>x&&isAuditedDateBinding(x.datePlan,x.writeOnce,journal))||
   new Set(ownerLocalDatePlans.map(x=>x.datePlan.display.projectId)).size!==ownerLocalDatePlans.length))
  throw Error('exclusive bounded audited owner-local DATE scopes required');
 if(assignmentMode&&(ownerLocalDateMode||dateFieldMode||viewCreateMode||[target,draftCreationPlan,membershipAddPlan,isolatedConversionPlan,isolatedLabelPlan,viewRenamePlan,viewRenameTarget,viewRenameBackend,callRead].some(x=>x!==undefined)||!isAuditedLabelAssignmentBinding(isolatedLabelAssignmentPlan,writeOnce,journal)))
  throw Error('exclusive audited owner-local label assignment scope required');
 if(dateFieldMode&&(ownerLocalDateMode||assignmentMode||viewCreateMode||[target,draftCreationPlan,membershipAddPlan,isolatedConversionPlan,isolatedLabelPlan,viewRenamePlan,viewRenameTarget,viewRenameBackend,callRead].some(x=>x!==undefined)||!isAuditedDateFieldBinding(isolatedDateFieldPlan,writeOnce,journal)))
  throw Error('exclusive audited owner-local DATE field creation scope required');
 if(viewCreateMode&&(ownerLocalDateMode||assignmentMode||dateFieldMode||[target,draftCreationPlan,membershipAddPlan,isolatedConversionPlan,isolatedLabelPlan,viewRenamePlan,viewRenameTarget,viewRenameBackend,callRead].some(x=>x!==undefined)||!isAuditedViewCreateBinding(isolatedViewCreatePlan,writeOnce,journal)))throw Error('exclusive audited owner-local view creation scope required');
 const renameMode=[viewRenamePlan,viewRenameTarget,viewRenameBackend].some(x=>x!==undefined);
 const renameDisplay=viewRenamePlan?.display;
 const renameId=(x,p)=>typeof x==='string'&&new RegExp('^'+p+'_[A-Za-z0-9_-]+$').test(x);
 if(renameMode&&(!isAuditedViewRenameCapability(viewRenamePlan,viewRenameTarget,viewRenameBackend,journal)||target!==undefined||draftCreationPlan!==undefined||membershipAddPlan!==undefined||writeOnce!==undefined||
   viewRenamePlan.operation!=='gh_project_view_edit'||!(/^[a-f0-9]{64}$/.test(viewRenamePlan.intentKey))||
   ![viewRenamePlan.validate,viewRenamePlan.read,viewRenameBackend.gql].every(f=>typeof f==='function')||
   renameDisplay?.operation!=='gh_project_view_edit'||!renameId(renameDisplay.projectId,'PVT')||!renameId(renameDisplay.viewId,'PVTV')||!renameId(renameDisplay.controlViewId,'PVTV')||
   renameDisplay.viewId===renameDisplay.controlViewId||['owner','number','projectId','viewId','viewNumber','controlViewId','oldName','newName'].some(k=>viewRenameTarget[k]!==renameDisplay[k])||!nonempty(renameDisplay.owner)||!Number.isSafeInteger(renameDisplay.number)||renameDisplay.number<1||
   !Number.isSafeInteger(renameDisplay.viewNumber)||renameDisplay.viewNumber<=1||!nonempty(renameDisplay.oldName)||!nonempty(renameDisplay.newName)||
   renameDisplay.oldName.toLowerCase()===renameDisplay.newName.toLowerCase()))
  throw Error('exclusive fixed nondefault title-only view rename mode required');
 if(isolatedConversionPlan&&(!isAuditedIsolatedConversionBinding(isolatedConversionPlan,writeOnce,journal)||target||draftCreationPlan||membershipAddPlan||renameMode))throw Error('exclusive audited isolated conversion required');
 if(isolatedLabelPlan&&(!isAuditedLabelBinding(isolatedLabelPlan,writeOnce,journal)||target||draftCreationPlan||membershipAddPlan||renameMode||isolatedConversionPlan))throw Error('exclusive audited isolated label required');
 if((!target&&!draftCreationPlan&&!membershipAddPlan&&!renameMode&&!isolatedConversionPlan&&!isolatedLabelPlan&&!ownerLocalMode)||(draftCreationPlan&&draftCreationPlan.operation!=='gh_project_item_create'))throw Error('trusted fixed canary mode required');
 if(membershipAddPlan&&(membershipAddPlan.operation!=='gh_project_item_add'||!(/^[a-f0-9]{64}$/.test(membershipAddPlan.intentKey))||![membershipAddPlan.validate,membershipAddPlan.read,membershipAddPlan.decodeAcknowledgement,membershipAddPlan.confirmAcknowledgement].every(f=>typeof f==='function')))throw Error('trusted fixed membership plan required');
 const bridgeConfig={origin,rpID:u.hostname,principal,audience,journal,now,ttlMs:180000,reviewProgress,
  authenticateCaller:async s=>s===connectorSession?ctx:null,authenticateOperator:async s=>s===ctx?ctx:null,
  getCredential:c=>credentialStore.getCredential(c),commitCounter:(c,id,old,next)=>credentialStore.commitCounter(c,id,old,next),
  generateAuthenticationOptions,verifyAuthenticationResponse,writeOnce:renameMode?createFixedViewRenameWriter({plan:viewRenamePlan,target:viewRenameTarget,backend:viewRenameBackend}):writeOnce};
 const entries=[];
 if(target){
  const exact=Object.freeze({projectId:target.projectId,itemId:target.itemId,fieldId:target.fieldId,valueType:'single_select',value:target.to});
  entries.push({operation:'gh_project_item_edit',validate:(name,raw)=>{
   const a=prepareProjectOperation(name,raw).arguments;
   if(Object.keys(a).length!==Object.keys(exact).length||Object.keys(exact).some(k=>a[k]!==exact[k]))throw Error('fixed status scope required');
   return exact;
  },bridge:createStatusApprovalBridge({...bridgeConfig,target,readCurrent:createCanaryStatusReader({target,callRead})})});
 }
 if(draftCreationPlan)entries.push({operation:'gh_project_item_create',validate:(name,raw)=>draftCreationPlan.validate(name,raw),bridge:createPlannedApprovalBridge({...bridgeConfig,plan:draftCreationPlan})});
 if(isolatedLabelPlan)entries.push({operation:'gh_label_ensure',validate:(name,raw)=>isolatedLabelPlan.validate(name,raw),bridge:createPlannedApprovalBridge({...bridgeConfig,plan:isolatedLabelPlan,enableIsolatedLabel:true})});
 if(isolatedConversionPlan)entries.push({operation:'gh_project_draft_convert',validate:(name,raw)=>isolatedConversionPlan.validate(name,raw),bridge:createPlannedApprovalBridge({...bridgeConfig,plan:isolatedConversionPlan,enableIsolatedConversion:true})});
 if(membershipAddPlan)entries.push({operation:'gh_project_item_add',validate:(name,raw)=>membershipAddPlan.validate(name,raw),bridge:createPlannedApprovalBridge({...bridgeConfig,plan:membershipAddPlan})});
 if(renameMode){
  const exact=Object.freeze({owner:renameDisplay.owner,number:renameDisplay.number,viewName:renameDisplay.oldName,name:renameDisplay.newName});
  const validate=(name,raw)=>{
   if(name!=='gh_project_view_edit'||!raw||typeof raw!=='object'||Array.isArray(raw)||
      Object.keys(raw).length!==Object.keys(exact).length||Object.keys(exact).some(k=>!Object.hasOwn(raw,k)||raw[k]!==exact[k]))
     throw Error('fixed title-only view rename scope required');
   viewRenamePlan.validate(name,raw);
   return exact;
  };
  // The planned bridge validates again, then claims the durable intent before
  // invoking the single fixed native writer, which independently re-reads.
  entries.push({operation:'gh_project_view_edit',validate,bridge:createPlannedApprovalBridge({...bridgeConfig,plan:viewRenamePlan})});
 }
 const ownerActions=ownerLocalDateMode?ownerLocalDatePlans.map(({datePlan,writeOnce},i)=>{
  const d=datePlan.display,expectedArguments=Object.freeze({owner:d.owner,number:d.number,projectId:d.projectId,itemId:d.itemId,fieldId:d.dateFieldId,valueType:'date',value:d.newDate});
  const entry=createExclusiveDateOwnerEntry({...bridgeConfig,datePlan,writeOnce,authenticateCaller:async s=>s===ctx?ctx:null});
  return Object.freeze({id:'date-'+(i+1),description:Object.freeze({id:'date-'+(i+1),title:d.title,field:d.dateFieldName,date:d.newDate}),entry,expectedArguments,intentKey:datePlan.intentKey});
 }):assignmentMode?(()=>{
  const plan=isolatedLabelAssignmentPlan,d=plan.display;
  const expectedArguments=plan.validate('gh_issue_edit',{owner:d.owner,repo:d.repository.split('/')[1],number:d.issueNumber,labels:[d.label.name]});
  const entry=createExclusiveLabelAssignmentOwnerEntry({...bridgeConfig,assignmentPlan:plan,writeOnce,authenticateCaller:async s=>s===ctx?ctx:null});
  return [Object.freeze({id:'label-assignment',description:Object.freeze({id:'label-assignment',title:d.issueTitle,issueNumber:d.issueNumber,labelName:d.label.name}),entry,expectedArguments,intentKey:plan.intentKey})];
 })():dateFieldMode?(()=>{
  const plan=isolatedDateFieldPlan,d=plan.display;
  const expectedArguments=plan.validate('gh_project_field_create',{owner:d.owner,number:d.number,name:d.name,dataType:'DATE'});
  const entry=createExclusiveDateFieldOwnerEntry({...bridgeConfig,dateFieldPlan:plan,writeOnce,authenticateCaller:async s=>s===ctx?ctx:null});
  return [Object.freeze({id:'date-field-create',description:Object.freeze({id:'date-field-create',title:'Create custom DATE field',fieldName:d.name,dataType:'DATE'}),entry,expectedArguments,intentKey:plan.intentKey})];
 })():viewCreateMode?[createExclusiveViewCreateOwnerAction({...bridgeConfig,plan:isolatedViewCreatePlan,writer:writeOnce,authenticateCaller:async s=>s===ctx?ctx:null})]:[];
 const quarantineKey=createHash('sha256').update(JSON.stringify(['owner-local-proposal-quarantine-v1',origin,principal,audience])).digest('hex');
 const proposalQuarantine={state:async()=>await journal.state(quarantineKey)!==null,mark:async()=>{if(await journal.state(quarantineKey)===null&&await journal.claim(quarantineKey)!==true)throw Error('quarantine claim unavailable');}};
 const bridge=ownerLocalMode?createFixedOwnerPlanRegistry({plans:ownerActions,origin,now,proposalQuarantine}):createApprovalDispatcher({entries,origin,now,maxPending:1});
 const scope=viewCreateMode?'one exact audited owner-local TABLE view creation, one pending review at a time':dateFieldMode?'one exact audited owner-local DATE field creation, one pending review at a time':assignmentMode?'one exact audited owner-local issue label assignment, one pending review at a time':ownerLocalDateMode?ownerActions.length+' explicitly configured owner-local DATE actions, one pending review at a time':isolatedLabelPlan?'one exact isolated unassigned repository label creation':isolatedConversionPlan?'one exact isolated draft issue conversion':renameMode?'one fixed exact nondefault Project view title rename':membershipAddPlan?(entries.length===1?'one fixed exact project membership addition':entries.length+' fixed canaries, one pending review at a time'):target&&draftCreationPlan?'two fixed canaries, one pending review at a time':draftCreationPlan?'one fixed exact draft issue creation':'one fixed disposable status transition';
 let consumed=false,attempts=0,latest=null,diagnostic='NOT_STARTED',assignmentPrepareConsumed=false,dateFieldPrepareConsumed=false,viewCreatePrepareConsumed=false,dateFieldDecisionRequestObserved=false;const expiry=now()+300000;
 const enrollment=createPasskeyEnrollment({origin,rpID:u.hostname,now,generateRegistrationOptions,verifyRegistrationResponse,
  authorizeEnrollment:async(c,g,phase)=>{if(c!==ctx||consumed||now()>=expiry||!equal(g,grant)||await credentialStore.getCredential(c))return false;if(phase==='consume')consumed=true;return true;},
  storeCredential:(c,v)=>credentialStore.storeCredential(c,v)});
 const review=createOperatorReviewHandler({origin,workflow:bridge,reviewProgress,authenticateOperator:async req=>ownerRequest(req),onDiagnostic:code=>{diagnostic=code;}});
 const operator=async(req,res)=>{
  if(!ownerRequest(req))return json(res,403,{error:'Owner-only private service'});
  if(req.method==='GET'&&req.url==='/'){res.statusCode=200;for(const [k,v] of Object.entries({'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':csp,'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Permissions-Policy':'publickey-credentials-create=(self), publickey-credentials-get=(self)'}))res.setHeader(k,v);return res.end(page);}
  if(req.method==='GET'&&req.url==='/api/canary/status'){let pending=null,pendingExpiresAt=null;const candidate=latest;if(candidate)try{const v=await bridge.review(ctx,candidate.id);if(latest===candidate&&v.id===candidate.id&&Number.isSafeInteger(v.expiresAt)&&v.expiresAt>now()){pending=candidate.approvalUrl;pendingExpiresAt=v.expiresAt;}}catch{}const configuredActions=[];let dateFieldIntentUnclaimed=false;for(const a of ownerActions){let intentState='unavailable';try{intentState=await journal.state(a.intentKey);if(dateFieldMode)dateFieldIntentUnclaimed=intentState===null;if(intentState!==null&&!['claimed','uncertain','verified'].includes(intentState))intentState='unavailable';if((assignmentMode&&assignmentPrepareConsumed||dateFieldMode&&dateFieldPrepareConsumed||viewCreateMode&&viewCreatePrepareConsumed)&&intentState===null&&pending===null)intentState='unavailable';}catch{}configuredActions.push({...a.description,intentState,requiresFreshPreflight:true});}
   const enrolled=!!await credentialStore.getCredential(ctx),proposalQuarantined=ownerLocalMode?await bridge.isQuarantined():false;
   // Advisory only: keep the one-shot session consumed, even on clean expiry.
   // Set only after all asynchronous reads; a concurrent POST marks observation
   // synchronously before parsing/authentication can reach the trusted decision.
   const reviewExpiredUnclaimed=dateFieldMode&&dateFieldPrepareConsumed&&pending===null&&candidate!==null&&latest===candidate&&Number.isSafeInteger(candidate.expiresAt)&&now()>=candidate.expiresAt&&diagnostic==='REVIEW_PREPARED'&&dateFieldIntentUnclaimed&&!dateFieldDecisionRequestObserved&&!proposalQuarantined;
   return json(res,200,{enrolled,pending,pendingExpiresAt,diagnostic,scope,...(ownerLocalMode?{configuredActions,proposalQuarantined}: {}),...(dateFieldMode?{reviewExpiredUnclaimed}: {})});}
  if(req.url?.startsWith('/approval/')||req.url?.startsWith('/api/operator/review/')){
   // Even an invalid/malformed/stale decision POST suppresses the expiry
   // advisory. Read-only navigation does not. This never authorizes retries.
   if(dateFieldMode&&req.method==='POST'&&req.url.startsWith('/api/operator/review/'))dateFieldDecisionRequestObserved=true;
   return review(req,res);
  }
  if(req.method!=='POST'||req.headers.origin!==origin||req.headers['sec-fetch-site']==='cross-site'||req.headers['content-type']?.split(';')[0].trim()!=='application/json')return json(res,403,{error:'Not an authorized operator request'});
  if(req.url==='/api/canary/prepare'){
   if(!ownerLocalMode)return json(res,404,{error:'Not found'});
   try{const v=await body(req);if(Object.keys(v).length!==1||typeof v.action!=='string')throw Error('fixed action required');
    const a=ownerActions.find(x=>x.id===v.action);if(!a||await journal.state(a.intentKey)!==null||assignmentMode&&assignmentPrepareConsumed||dateFieldMode&&dateFieldPrepareConsumed||viewCreateMode&&viewCreatePrepareConsumed)throw Error('unknown, consumed or claimed fixed action');
    if(assignmentMode){assignmentPrepareConsumed=true;isolatedLabelAssignmentPlan.assertPreparationWindow();}
    if(dateFieldMode){dateFieldPrepareConsumed=true;isolatedDateFieldPlan.assertPreparationWindow();}
    if(viewCreateMode){viewCreatePrepareConsumed=true;isolatedViewCreatePlan.assertPreparationWindow();}
    latest=await bridge.request(ctx,a.entry.operation,a.expectedArguments);diagnostic='REVIEW_PREPARED';return json(res,200,latest);
   }catch{return json(res,409,{error:'Review unavailable. No write requested. No automatic retry.'});}
  }
  try{const v=await body(req);
   if(req.url==='/api/canary/enroll/start'){if(++attempts>5||Object.keys(v).some(k=>k!=='grant'))throw Error('grant unavailable');return json(res,200,await enrollment.begin(ctx,v.grant));}
   if(req.url==='/api/canary/enroll/finish'){if(Object.keys(v).some(k=>!['id','response'].includes(k)))throw Error('bad enrollment');const r=await enrollment.finish(ctx,v.id,v.response);diagnostic='ENROLLMENT_VERIFIED';return json(res,200,r);}
  }catch{return json(res,409,{error:'Enrollment not confirmed. No automatic retry.'});}
  return json(res,404,{error:'Not found'});
 };
 const connector=async(req,res)=>{
  // The actual launcher must bind this endpoint to loopback, never Serve or
  // expose its independently generated credential to model arguments.
  if(!loopback(req.socket?.remoteAddress)||req.headers.host!==connectorHost||!equal(req.headers.authorization,'Bearer '+connectorSecret))return json(res,403,{error:'Connector authentication required'});
  if(ownerLocalMode)return json(res,404,{error:'Owner-local mode; no connector proposal route'});
  if(req.method!=='POST'||req.url!=='/proposal'||req.headers['content-type']?.split(';')[0].trim()!=='application/json')return json(res,404,{error:'Proposal-only route'});
  try{const v=await body(req);if(Object.keys(v).length!==2||!Object.hasOwn(v,'name')||!Object.hasOwn(v,'arguments'))throw Error('bad proposal');latest=await bridge.request(connectorSession,v.name,v.arguments);diagnostic='REVIEW_PREPARED';return json(res,200,latest);}
  catch{return json(res,409,{error:'Review unavailable. No write requested.'});}
 };
 return Object.freeze({operator,connector});
}

