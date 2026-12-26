// Synthetic mobile pilot runtime: loopback only, no GitHub client or credentials.
// Use only behind explicitly approved private Tailscale Serve; never Funnel.
import {createServer} from 'node:http';
import {createHash,randomBytes,timingSafeEqual} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {pathToFileURL, fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {generateAuthenticationOptions,verifyAuthenticationResponse,generateRegistrationOptions,verifyRegistrationResponse} from '@simplewebauthn/server';
import {createMobileApprovalWorkflow} from './workflow.mjs';
import {createPasskeyEnrollment} from './enrollment.mjs';
import {createOperatorReviewHandler} from './operator-routes.mjs';
const page=readFileSync(new URL('./pilot-home.html',import.meta.url),'utf8');
const sha=s=>createHash('sha256').update(s).digest('base64');
const csp="default-src 'none'; connect-src 'self'; script-src 'sha256-"+sha(page.match(/<script type="module">([\s\S]*?)<\/script>/)[1])+"'; style-src 'sha256-"+sha(page.match(/<style>([\s\S]*?)<\/style>/)[1])+"'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
const digest=s=>createHash('sha256').update(s).digest();
const loopback=a=>['127.0.0.1','::1','::ffff:127.0.0.1'].includes(a);
const operation='gh_project_item_edit',args={projectId:'SYNTHETIC_PROJECT',itemId:'SYNTHETIC_ITEM',fieldId:'SYNTHETIC_STATUS',valueType:'single_select',value:'IN_PROGRESS'};
async function body(req){let n=0,parts=[];for await(const x of req){n+=Buffer.byteLength(x);if(n>32768)throw Error('large request');parts.push(Buffer.from(x))}const v=JSON.parse(Buffer.concat(parts).toString('utf8'));if(!v||typeof v!=='object'||Array.isArray(v))throw Error('bad request');return v;}
export function createSyntheticPilot({origin,ownerLogin,grant,now=Date.now}={}){
 const u=new URL(origin);
 if(u.protocol!=='https:'||u.origin!==origin||!u.hostname.endsWith('.ts.net')||typeof ownerLogin!=='string'||!ownerLogin||typeof grant!=='string'||grant.length<22)throw Error('Explicit owner-only Tailscale HTTPS and one-time grant required');
 const ctx=Object.freeze({principal:ownerLogin,audience:'synthetic-mobile-pilot'});
 let cred=null,consumed=false,attempts=0,mutations=0,status='Todo',diagnostic='NOT_STARTED';
 const events=[];const record=code=>{diagnostic=code;events.push(code);if(events.length>16)events.shift();};
 const classify=(e,stage)=>{const m=String(e?.message??''); if(e?.code==='UNEXPECTED_ORIGIN'||m.includes('Unexpected response origin'))return 'FINISH_ORIGIN_MISMATCH'; if(m.includes('response challenge'))return 'FINISH_CHALLENGE_MISMATCH'; if(m.includes('RP ID')||m.includes('RPID'))return 'FINISH_RP_ID_MISMATCH'; if(m.includes('User verification')||m.includes('user could not be verified'))return 'FINISH_USER_VERIFICATION_REQUIRED'; if(m.includes('User presence'))return 'FINISH_USER_PRESENCE_REQUIRED'; if(m.includes('Credential ID was not base64url-encoded')||m.includes('Missing credential ID'))return 'FINISH_CREDENTIAL_ID_INVALID'; if(m.includes('owner enrollment not authorized'))return diagnostic.startsWith('START_GRANT_')?diagnostic:'START_CODE_INVALID_OR_EXPIRED'; if(m.includes('enrollment in progress'))return 'START_ALREADY_PENDING'; if(m.includes('unknown or wrong account'))return 'FINISH_UNKNOWN_REQUEST'; if(m.includes('expired or withdrawn'))return 'FINISH_REQUEST_EXPIRED'; if(m.includes('credential not verified'))return 'FINISH_CREDENTIAL_NOT_VERIFIED'; if(m.includes('credential store refused'))return 'FINISH_STORE_REFUSED'; if(m.includes('Enrollment not available'))return 'START_EXPIRED_OR_ATTEMPT_LIMIT'; return stage==='start'?'START_REJECTED':stage==='finish'?'FINISH_ATTESTATION_REJECTED':'REQUEST_REJECTED';};
 const expected=digest(grant),deadline=now()+300000;
 const authenticateOperator=req=>loopback(req.socket?.remoteAddress)&&req.headers['tailscale-user-login']===ownerLogin&&req.headers.host===u.host?ctx:null;
 const workflow=createMobileApprovalWorkflow({origin,rpID:u.hostname,now,getCredential:async()=>cred,commitCounter:async(_c,id,old,next)=>{if(!cred||cred.id!==id||cred.counter!==old)return false;cred={...cred,counter:next};return true},generateAuthenticationOptions,verifyAuthenticationResponse:async opts=>{record('AUTH_ASSERTION_VERIFYING');try{const result=await verifyAuthenticationResponse(opts);record(result.verified&&result.authenticationInfo?.userVerified?'AUTH_ASSERTION_VERIFIED':'AUTH_ASSERTION_NOT_VERIFIED');return result;}catch(e){const m=String(e?.message??'');record(e?.code==='UNEXPECTED_ORIGIN'?'AUTH_ORIGIN_MISMATCH':m.includes('challenge')?'AUTH_CHALLENGE_MISMATCH':m.includes('RP ID')?'AUTH_RP_ID_MISMATCH':m.includes('User verification')?'AUTH_USER_VERIFICATION_REQUIRED':m.includes('counter')?'AUTH_COUNTER_REJECTED':'AUTH_ASSERTION_REJECTED');throw Error('Authentication assertion not verified');}},resolveScope:async()=>({allowed:true,fingerprint:'synthetic fixture only'}),invoke:async(name,a)=>{if(name!==operation||JSON.stringify(a)!==JSON.stringify(args)||mutations!==0)throw Error('Synthetic mutation refused');mutations++;status='In Progress';return {synthetic:true,status};}});
 const enrollment=createPasskeyEnrollment({origin,rpID:u.hostname,now,generateRegistrationOptions,verifyRegistrationResponse,authorizeEnrollment:async(_c,g,phase)=>{if(consumed||cred){record('START_GRANT_ALREADY_USED');return false;}if(now()>=deadline){record('START_GRANT_EXPIRED');return false;}if(typeof g!=='string'||g.length!==grant.length){record('START_GRANT_LENGTH_INVALID');return false;}if(!timingSafeEqual(digest(g),expected)){record('START_GRANT_MISMATCH');return false;}if(phase==='consume'){consumed=true;record('FINISH_GRANT_CONSUMED');}return true;},storeCredential:async(_c,c)=>{if(cred)return false;cred=c;return true;}});
 const review=createOperatorReviewHandler({origin,workflow,authenticateOperator,onDiagnostic:record});
 function response(res,code,v,html=false){res.statusCode=code;res.setHeader('Content-Type',html?'text/html; charset=utf-8':'application/json; charset=utf-8');res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Content-Security-Policy',csp);res.setHeader('Permissions-Policy','publickey-credentials-create=(self), publickey-credentials-get=(self)');res.end(html?v:JSON.stringify(v));}
 return async(req,res)=>{
  if(!authenticateOperator(req))return response(res,403,{error:'Owner-only private service'});
  if(req.url==='/'){
   return req.method==='GET'?response(res,200,page,true):response(res,405,{error:'Method denied'});
  }
  if(req.url==='/api/pilot/status'&&req.method==='GET')return response(res,200,{synthetic:true,enrolled:!!cred,status,mutations});
  if(req.url==='/api/pilot/diagnostics'&&req.method==='GET')return response(res,200,{synthetic:true,diagnostic,events:[...events]});
  if(!req.url?.startsWith('/api/pilot/'))return review(req,res);
  if(req.method!=='POST'||req.headers.origin!==origin||req.headers['sec-fetch-site']==='cross-site'||req.headers['content-type']?.split(';')[0].trim()!=='application/json'){if(req.url.startsWith('/api/pilot/enroll/'))record('REQUEST_ORIGIN_OR_TYPE_DENIED');return response(res,403,{error:'Origin or request type denied',diagnostic});}
  try{
   const v=await body(req);
   if(req.url==='/api/pilot/enroll/start'){
    record('START_RECEIVED');if(++attempts>5||cred||now()>=deadline)throw Error('Enrollment not available');
    const result=await enrollment.begin(ctx,v.grant);record('START_ACCEPTED_WAITING_FOR_PASSKEY');return response(res,200,result);
   }
   if(req.url==='/api/pilot/enroll/finish'){record('FINISH_RECEIVED');const result=await enrollment.finish(ctx,v.id,v.response);record('ENROLLMENT_VERIFIED');return response(res,200,result);}
   if(req.url==='/api/pilot/prepare'){
    if(!cred||mutations!==0||Object.keys(v).length)throw Error('Fixture unavailable');
    const result=await workflow.submit(ctx,operation,args);record('REVIEW_PREPARED');return response(res,200,result);
   }
  }catch(e){const stage=req.url==='/api/pilot/enroll/start'?'start':req.url==='/api/pilot/enroll/finish'?'finish':'other';if(stage!=='other'){record(classify(e,stage));return response(res,409,{error:'Enrollment not verified. No automatic retry',diagnostic});}return response(res,409,{error:'Not verified. No automatic retry'});}
  return response(res,404,{error:'Not found'});
 };
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(!process.stdin.isTTY||!process.stdout.isTTY)throw Error('Run directly in the owner Terminal; never through an agent log or background task.');
 const grant=randomBytes(24).toString('base64url');
 const handler=createSyntheticPilot({origin:process.env.PILOT_ORIGIN,ownerLogin:process.env.PILOT_TAILSCALE_LOGIN,grant});
 const port=Number(process.env.PILOT_LOCAL_PORT||8768);
 if(!Number.isSafeInteger(port)||port<1024||port>65535)throw Error('Invalid local port');
 createServer(handler).listen(port,'127.0.0.1',()=>{
  console.log('Synthetic pilot only. No live GitHub access.');
  const helper=fileURLToPath(new URL('./qr-enrollment',import.meta.url));
  const qr=spawnSync(helper,[],{input:process.env.PILOT_ORIGIN+'/#enroll='+grant+'\n',encoding:'utf8',timeout:10000,maxBuffer:512*1024});
  if(qr.status===0&&qr.stdout){console.log('Scan this PRIVATE enrollment QR with your iPhone Camera. Expires in 5 min.');process.stdout.write(qr.stdout);}
  else console.log('QR helper unavailable; use the manual code below.');
  console.log('One-time enrollment code (expires in 5 min): '+grant+'\nDo not photograph or share this QR or code. Keep this window open.');
 });
}
