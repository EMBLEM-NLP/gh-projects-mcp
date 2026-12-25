// Synthetic mobile pilot runtime: loopback only, no GitHub client or credentials.
// Use only behind explicitly approved private Tailscale Serve; never Funnel.
import {createServer} from 'node:http';
import {createHash,randomBytes,timingSafeEqual} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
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
 let cred=null,consumed=false,attempts=0,mutations=0,status='Todo';
 const expected=digest(grant),deadline=now()+300000;
 const authenticateOperator=req=>loopback(req.socket?.remoteAddress)&&req.headers['tailscale-user-login']===ownerLogin&&req.headers.host===u.host?ctx:null;
 const workflow=createMobileApprovalWorkflow({origin,rpID:u.hostname,now,getCredential:async()=>cred,commitCounter:async(_c,id,old,next)=>{if(!cred||cred.id!==id||cred.counter!==old)return false;cred={...cred,counter:next};return true},generateAuthenticationOptions,verifyAuthenticationResponse,resolveScope:async()=>({allowed:true,fingerprint:'synthetic fixture only'}),invoke:async(name,a)=>{if(name!==operation||JSON.stringify(a)!==JSON.stringify(args)||mutations!==0)throw Error('Synthetic mutation refused');mutations++;status='In Progress';return {synthetic:true,status};}});
 const enrollment=createPasskeyEnrollment({origin,rpID:u.hostname,now,generateRegistrationOptions,verifyRegistrationResponse,authorizeEnrollment:async(_c,g,phase)=>{if(consumed||cred||now()>=deadline||typeof g!=='string'||g.length>128||!timingSafeEqual(digest(g),expected))return false;if(phase==='consume')consumed=true;return true;},storeCredential:async(_c,c)=>{if(cred)return false;cred=c;return true;}});
 const review=createOperatorReviewHandler({origin,workflow,authenticateOperator});
 function response(res,code,v,html=false){res.statusCode=code;res.setHeader('Content-Type',html?'text/html; charset=utf-8':'application/json; charset=utf-8');res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Content-Security-Policy',csp);res.setHeader('Permissions-Policy','publickey-credentials-create=(self), publickey-credentials-get=(self)');res.end(html?v:JSON.stringify(v));}
 return async(req,res)=>{
  if(!authenticateOperator(req))return response(res,403,{error:'Owner-only private service'});
  if(req.url==='/'){
   return req.method==='GET'?response(res,200,page,true):response(res,405,{error:'Method denied'});
  }
  if(req.url==='/api/pilot/status'&&req.method==='GET')return response(res,200,{synthetic:true,enrolled:!!cred,status,mutations});
  if(!req.url?.startsWith('/api/pilot/'))return review(req,res);
  if(req.method!=='POST'||req.headers.origin!==origin||req.headers['sec-fetch-site']==='cross-site'||req.headers['content-type']?.split(';')[0].trim()!=='application/json')return response(res,403,{error:'Origin or request type denied'});
  try{
   const v=await body(req);
   if(req.url==='/api/pilot/enroll/start'){
    if(++attempts>5||cred||now()>=deadline)throw Error('Enrollment not available');
    return response(res,200,await enrollment.begin(ctx,v.grant));
   }
   if(req.url==='/api/pilot/enroll/finish')return response(res,200,await enrollment.finish(ctx,v.id,v.response));
   if(req.url==='/api/pilot/prepare'){
    if(!cred||mutations!==0||Object.keys(v).length)throw Error('Fixture unavailable');
    return response(res,200,await workflow.submit(ctx,operation,args));
   }
  }catch{return response(res,409,{error:'Not verified. No automatic retry'});}
  return response(res,404,{error:'Not found'});
 };
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(!process.stdin.isTTY||!process.stdout.isTTY)throw Error('Run directly in the owner Terminal; never through an agent log or background task.');
 const grant=randomBytes(24).toString('base64url');
 const handler=createSyntheticPilot({origin:process.env.PILOT_ORIGIN,ownerLogin:process.env.PILOT_TAILSCALE_LOGIN,grant});
 const port=Number(process.env.PILOT_LOCAL_PORT||8768);
 if(!Number.isSafeInteger(port)||port<1024||port>65535)throw Error('Invalid local port');
 createServer(handler).listen(port,'127.0.0.1',()=>console.log('Synthetic pilot only. No live GitHub access.\nOne-time enrollment code (expires in 5 min): '+grant+'\nKeep this window open. Do not send the code to chat.'));
}
