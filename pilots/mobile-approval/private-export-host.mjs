// Separately opt-in private owner export handler; no listener is started here.
// Never wire this route to the MCP proposal listener, browser or shared relay.
// The protected local operator process supplies a dedicated credential and trusted
// scope callback; the caller cannot claim its principal, audience or scope.
import {createHash,timingSafeEqual} from 'node:crypto';
import {createFixedPrivateExport} from './fixed-private-export.mjs';

const loopback=a=>['127.0.0.1','::1','::ffff:127.0.0.1'].includes(a);
const token=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{43}$/.test(s);
const hash=s=>createHash('sha256').update(s).digest();
const same=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.length===b.length&&timingSafeEqual(hash(a),hash(b));
const hostPattern=/^(127\.0\.0\.1|localhost|\[::1\]):([1-9][0-9]{0,4})$/;
const reply=(res,status,payload)=>{
 res.statusCode=status;
 for(const [k,v] of Object.entries({'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Pragma':'no-cache','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'","Referrer-Policy":"no-referrer"}))res.setHeader(k,v);
 return res.end(JSON.stringify(payload));
};
const denied=reason=>({ok:false,status:'DENIED',reason});
const exactHeader=(req,name)=>{
 // Real Node IncomingMessage preserves duplicate headers in rawHeaders.
 if(!Array.isArray(req.rawHeaders))return false;
 let n=0;
 for(let i=0;i<req.rawHeaders.length;i+=2)if(req.rawHeaders[i].toLowerCase()===name)n++;
 return n===1;
};
const browserOrForwarded=headers=>Object.keys(headers).some(k=>['origin','referer','cookie','forwarded'].includes(k)||k.startsWith('sec-fetch-')||k.startsWith('x-forwarded-')||k.startsWith('tailscale-'));
async function parseBody(req,maxBytes){
 const contentLength=req.headers['content-length'];
 if(contentLength!==undefined&&(!exactHeader(req,'content-length')||!/^\d+$/.test(contentLength)||Number(contentLength)>maxBytes))throw Error('INPUT_LIMIT');
 let n=0;const chunks=[];
 for await(const chunk of req){
  const buf=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);
  n+=buf.length;if(n>maxBytes)throw Error('INPUT_LIMIT');chunks.push(buf);
 }
 if(contentLength!==undefined&&Number(contentLength)!==n)throw Error('INVALID_INPUT');
 let raw;
 try{raw=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));}
 catch{throw Error('INVALID_INPUT');}
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('INVALID_INPUT');
 return raw;
}
export function createPrivateExportHost({enabled=false,host,dedicatedSecret,target,authorizeScope,backend,maxInputBytes=4096,limits={}}={}){
 if(enabled===false)return async(_req,res)=>reply(res,404,denied('ROUTE_DISABLED'));
 const hostMatch=typeof host==='string'&&hostPattern.exec(host);
 if(enabled!==true||!hostMatch||Number(hostMatch[2])>65535||!token(dedicatedSecret)||!Number.isSafeInteger(maxInputBytes)||maxInputBytes<128||maxInputBytes>16384||typeof authorizeScope!=='function')throw Error('Explicit dedicated private export host configuration required.');
 if(!limits||typeof limits!=='object'||Array.isArray(limits)||Object.keys(limits).some(k=>!['maxRows','maxPages','maxOutputBytes','maxResponseBytes','maxDurationMs'].includes(k)))throw Error('Explicit bounded export limits required.');
 const fixedTarget=structuredClone(target);
 const expectedAuth='Bearer '+dedicatedSecret;
 // The capability is bound to this dedicated handler, not a model-visible
 // argument and not an identity supplied by a remote caller. The trusted
 // scope callback independently verifies the owner-only audience and exact
 // project/repo allowlist, including after the complete read.
 const session=Object.freeze({});
 const actor=Object.freeze({principal:fixedTarget?.principal,audience:fixedTarget?.audience});
 const run=createFixedPrivateExport({...limits,target:fixedTarget,backend,
  authenticate:async s=>s===session?actor:null,
  authorizeScope});
 let inFlight=false;
 return async(req,res)=>{
  const h=req.headers??{};
  if(!loopback(req.socket?.remoteAddress)||h.host!==host||!exactHeader(req,'host')||
   !exactHeader(req,'authorization')||!same(h.authorization,expectedAuth)||browserOrForwarded(h))
   return reply(res,403,denied('SCOPE_DENIED'));
  if(req.method!=='POST'||req.url!=='/private/export')return reply(res,404,denied('ROUTE_NOT_FOUND'));
  if(!exactHeader(req,'content-type')||typeof h['content-type']!=='string'||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(h['content-type']))return reply(res,415,denied('INVALID_INPUT'));
  if(inFlight)return reply(res,429,denied('BUSY'));
  inFlight=true;
  try{
   const input=await parseBody(req,maxInputBytes);
   const result=await run(session,input);
   return reply(res,result.ok===true?200:result.reason==='SCOPE_DENIED'?403:409,result);
  }catch(e){
   const reason=['INPUT_LIMIT','INVALID_INPUT'].includes(e?.message)?e.message:'BACKEND_UNAVAILABLE';
   return reply(res,reason==='INPUT_LIMIT'?413:reason==='INVALID_INPUT'?400:409,denied(reason));
  }finally{inFlight=false;}
 };
}
