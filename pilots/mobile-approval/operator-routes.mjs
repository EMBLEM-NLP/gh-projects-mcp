// Candidate route adapter. The deployment must supply real authenticated owner
// sessions, a private HTTPS listener, and a secure enrollment process.
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
const ui=readFileSync(new URL('./review.html',import.meta.url),'utf8');
const script=ui.match(/<script type="module">([\s\S]*?)<\/script>/)?.[1];
const style=ui.match(/<style>([\s\S]*?)<\/style>/)?.[1];
const sha=s=>createHash('sha256').update(s).digest('base64');
const csp="default-src 'none'; connect-src 'self'; script-src 'sha256-"+sha(script)+"'; style-src 'sha256-"+sha(style)+"'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
const idRE='([a-f0-9-]{36})';
const pageRE=new RegExp('^/approval/'+idRE+'$','i');
const apiRE=new RegExp('^/api/operator/review/'+idRE+'(/decision|/progress)?$','i');
function headers(res){
 for(const [k,v] of Object.entries({'Cache-Control':'no-store','Content-Security-Policy':csp,'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Permissions-Policy':'publickey-credentials-get=(self)'}))res.setHeader(k,v);
}
function reply(res,n,p,html=false){res.statusCode=n;res.setHeader('Content-Type',html?'text/html; charset=utf-8':'application/json; charset=utf-8');res.end(html?p:JSON.stringify(p))}
async function readBody(req){
 let size=0,parts=[];
 for await(const b of req){size+=Buffer.byteLength(b);if(size>32768)throw Error('body too large');parts.push(Buffer.from(b))}
 const v=JSON.parse(Buffer.concat(parts).toString('utf8'));
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!['decision','assertion'].includes(k)))throw Error('invalid body');
 return v;
}
export function createOperatorReviewHandler({origin,workflow,authenticateOperator,onDiagnostic=()=>{},reviewProgress}={}){
 const u=new URL(origin);
 if(reviewProgress!==undefined&&typeof reviewProgress.get!=='function')throw Error('trusted review progress observer required');
 if(u.protocol!=='https:'||u.origin!==origin||typeof authenticateOperator!=='function'||typeof workflow?.review!=='function'||typeof workflow?.decide!=='function')throw Error('HTTPS and trusted operator session integration required');
 return async(req,res)=>{
  headers(res);
  let authenticatedDecisionRequest=false,authenticatedReadRequest=false;
  try{
   if(req.headers.host!==u.host)return reply(res,421,{error:'Wrong host'});
   if(req.url?.includes('?'))return reply(res,404,{error:'Not found'});
   const pathname=new URL(req.url,origin).pathname;
   const page=pathname.match(pageRE),api=pathname.match(apiRE);
   if(!page&&!api)return reply(res,404,{error:'Not found'});
   const context=await authenticateOperator(req); // trusted callback; never request body
   if(!context?.principal||!context?.audience)return reply(res,401,{error:'Authentication required'});
   if(page&&req.method==='GET'){authenticatedReadRequest=true;await workflow.review(context,page[1]);return reply(res,200,ui,true)}
   if(api&&!api[2]&&req.method==='GET'){authenticatedReadRequest=true;const v=await workflow.review(context,api[1]);return reply(res,200,v);}
   if(api?.[2]==='/progress'&&req.method==='GET'){
    if(!reviewProgress)return reply(res,404,{error:'Progress unavailable'});
    if((req.headers.origin&&req.headers.origin!==origin)||(req.headers['sec-fetch-site']&&!['same-origin','none'].includes(req.headers['sec-fetch-site'])))return reply(res,403,{error:'Invalid origin'});
    let r;try{r=reviewProgress.get(context,api[1]);}catch{}if(!r)return reply(res,409,{error:'Exact review progress unavailable. No decision inferred.'});
    return reply(res,200,r);
   }
   if(api?.[2]==='/decision'&&req.method==='POST'){
    if(req.headers.origin!==origin||req.headers['sec-fetch-site']==='cross-site'||req.headers['content-type']?.split(';')[0].trim()!=='application/json')return reply(res,403,{error:'Invalid origin or request type'});
    authenticatedDecisionRequest=true;
    const body=await readBody(req);onDiagnostic(body.decision==='deny'?'DECISION_DENY_RECEIVED':body.decision==='approve'?'DECISION_APPROVE_RECEIVED':'DECISION_INVALID');
    const receipt=await workflow.decide(context,api[1],body);onDiagnostic(receipt.status==='denied'?'DECISION_DENIED':receipt.status==='executed'?'DECISION_EXECUTED':receipt.status==='uncertain'?'DECISION_UNCERTAIN':'DECISION_UNKNOWN');
    // Never expose raw backend data, credentials, or arbitrary HTML.
    return reply(res,200,{status:receipt.status});
   }
   return reply(res,405,{error:'Method not allowed'});
  }catch{
   // Read-only review navigation is not an approval attempt. A stale bookmark,
   // expired review, or concurrent GET may fail but must never replace the
   // authoritative prepare/decision diagnostic (especially an uncertain POST).
   if(authenticatedReadRequest)return reply(res,409,{error:'Review unavailable or expired. This read-only request submitted no decision.',diagnostic:'REVIEW_READ_UNAVAILABLE'});
   if(authenticatedDecisionRequest){onDiagnostic('REVIEW_OR_DECISION_NOT_CONFIRMED');return reply(res,409,{error:'Decision not confirmed. Do not retry.',diagnostic:'REVIEW_OR_DECISION_NOT_CONFIRMED'});}
   return reply(res,409,{error:'Request not confirmed. No decision submitted by this route.'});
  }
 };
}
