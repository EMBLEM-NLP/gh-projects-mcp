// Source-only acceptance candidate. No listener, MCP registration or live scope.
import {createHash} from 'node:crypto';
import {constants,closeSync,fsyncSync,fstatSync,lstatSync,mkdirSync,openSync,readSync,realpathSync,unlinkSync,writeFileSync} from 'node:fs';
import {isAbsolute,join,resolve} from 'node:path';
import {Readable} from 'node:stream';
import {createPrivateExportHost} from './private-export-host.mjs';

const target=Object.freeze({principal:'fixture-owner',audience:'private-export-fixture',projectId:'PVT_SYNTHETIC_EXPORT_FIXTURE',owner:'SYNTHETIC_EXPORT_FIXTURE',number:9001,visibility:'PRIVATE',repositories:Object.freeze(['SYNTHETIC_EXPORT_FIXTURE/disposable']),archives:Object.freeze(['all']),statusField:'Status'});
const input=Object.freeze({owner:target.owner,number:target.number,archive:'all',pageSize:1,format:'json',statusField:'Status'});
const host='127.0.0.1:8765',secret='A'.repeat(43); // synthetic transport fixture, never a real credential
const slotName='synthetic-private-export-acceptance';
const files=Object.freeze({claim:'claim.json',artifact:'projection.json',receipt:'complete.json'});
const maxBytes=524288;
const digest=x=>createHash('sha256').update(x).digest('hex');
const same=(a,b)=>a===b;
const mode=x=>x.mode&0o777;
const denied=reason=>Object.freeze({ok:false,status:'DENIED',reason});
const failure=code=>{throw Error(code)};
const allowedReasons=new Set(['DESTINATION_DENIED','DUPLICATE_OR_UNCERTAIN','SCOPE_DENIED','PROJECTION_INCOMPLETE','ARTIFACT_UNCONFIRMED','PAGINATION_INCOMPLETE','CONTENT_UNAVAILABLE','OUTPUT_LIMIT','BACKEND_UNAVAILABLE','INVENTORY_CHANGED','TIME_LIMIT','UNSUPPORTED']);
const fixtureScope=Object.freeze({projectId:target.projectId,owner:target.owner,number:target.number,pageSize:input.pageSize,visibility:target.visibility,archive:input.archive,format:input.format,statusField:input.statusField,principal:target.principal,audience:target.audience,repositories:target.repositories,ownerOnly:true,syntheticOnly:true,destinationKind:'private-local-directory'});
const scopeFingerprint=digest(JSON.stringify(fixtureScope));
const collectionKeys=['fields','views','statusUpdates','items'];

function privateDir(path){
 if(typeof process.getuid!=='function'||!isAbsolute(path)||realpathSync(path)!==path)failure('DESTINATION_DENIED');
 const s=lstatSync(path);
 if(!s.isDirectory()||s.isSymbolicLink()||s.uid!==process.getuid()||mode(s)!==0o700)failure('DESTINATION_DENIED');
 return {dev:s.dev,ino:s.ino};
}
function assertDir(path,identity){
 const now=privateDir(path);if(now.dev!==identity.dev||now.ino!==identity.ino)failure('DESTINATION_DENIED');
}
function syncDir(path,identity){
 assertDir(path,identity);
 const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW);
 try{const opened=fstatSync(fd);if(!opened.isDirectory()||opened.uid!==process.getuid()||mode(opened)!==0o700||opened.dev!==identity.dev||opened.ino!==identity.ino)failure('DESTINATION_DENIED');fsyncSync(fd);}finally{closeSync(fd);}
}
function privateFile(stat){
 return stat.isFile()&&!stat.isSymbolicLink()&&stat.nlink===1&&stat.uid===process.getuid()&&mode(stat)===0o600;
}
function assertFileIdentity(path,identity){
 const current=lstatSync(path);
 if(!privateFile(current)||current.dev!==identity.dev||current.ino!==identity.ino)failure('ARTIFACT_UNCONFIRMED');
}
function exclusiveFile(path,bytes,onOpen=()=>{}){
 if(!Buffer.isBuffer(bytes)||bytes.length>maxBytes)failure('OUTPUT_LIMIT');
 const fd=openSync(path,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
 try{const opened=fstatSync(fd);if(!privateFile(opened))failure('ARTIFACT_UNCONFIRMED');onOpen({dev:opened.dev,ino:opened.ino});writeFileSync(fd,bytes);fsyncSync(fd);}finally{closeSync(fd);}
}
function readPrivate(path,limit=maxBytes){
 const before=lstatSync(path);
 if(!privateFile(before)||before.size>limit)failure('ARTIFACT_UNCONFIRMED');
 const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW);
 let result;
 try{
  const opened=fstatSync(fd);
  if(!privateFile(opened)||opened.dev!==before.dev||opened.ino!==before.ino||opened.size!==before.size)failure('ARTIFACT_UNCONFIRMED');
  const buffer=Buffer.alloc(limit+1);let n=0,read;
  while(n<buffer.length&&(read=readSync(fd,buffer,n,buffer.length-n,null))>0)n+=read;
  if(n>limit)failure('OUTPUT_LIMIT');result=buffer.subarray(0,n);
 }finally{closeSync(fd);}
 const after=lstatSync(path);
 if(!privateFile(after)||before.dev!==after.dev||before.ino!==after.ino||before.size!==result.length||after.size!==result.length)failure('ARTIFACT_UNCONFIRMED');
 return result;
}
function projection(bytes){
 if(!Buffer.isBuffer(bytes)||bytes.length<1||bytes.length>maxBytes)failure('OUTPUT_LIMIT');
 let p;
 try{p=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{failure('PROJECTION_INCOMPLETE');}
 if(!p||p.project?.id!==target.projectId||p.project?.owner!==target.owner||p.project?.number!==target.number||p.scope?.archive!==input.archive||p.scope?.statusField!==input.statusField||p.scope?.statusAvailable!==true||p.scope?.unavailableContent!==0)failure('PROJECTION_INCOMPLETE');
 const counts={};
 for(const key of collectionKeys){
  const c=p[key];if(c?.complete!==true||!Array.isArray(c.nodes)||!Number.isSafeInteger(c.totalCount)||c.totalCount!==c.nodes.length||new Set(c.nodes.map(n=>n?.id)).size!==c.nodes.length||c.nodes.some(n=>typeof n?.id!=='string'||!n.id))failure('PROJECTION_INCOMPLETE');
  counts[key]=c.totalCount;
 }
 return counts;
}
async function callExistingHost(handler){
 const h={host,authorization:'Bearer '+secret,'content-type':'application/json'};
 const req=Readable.from([Buffer.from(JSON.stringify(input))]);
 req.headers=h;req.rawHeaders=Object.entries(h).flatMap(([k,v])=>[k,v]);req.socket={remoteAddress:'127.0.0.1'};req.method='POST';req.url='/private/export';
 let response;const res={statusCode:0,setHeader(){},end(value){response={status:this.statusCode,body:JSON.parse(value)}}};
 await handler(req,res);return response;
}
function destinationFingerprint(root,identity){return digest(JSON.stringify({root,...identity}));}
function approval(session,authorizeDestination,root,destinationDigest){
 // The destination authorizer is trusted fixture code, never request input.
 const proof=authorizeDestination(session,Object.freeze({...fixtureScope,destination:root,scopeFingerprint,destinationFingerprint:destinationDigest}));
 if(proof?.allowed!==true||proof?.ownerOnly!==true||proof?.syntheticOnly!==true||proof?.destination!==root||proof?.scopeFingerprint!==scopeFingerprint||proof?.destinationFingerprint!==destinationDigest||proof?.principal!==target.principal||proof?.audience!==target.audience)failure('DESTINATION_DENIED');
}
export const SYNTHETIC_PRIVATE_EXPORT_TARGET=target;
export const SYNTHETIC_PRIVATE_EXPORT_INPUT=input;

// This acceptance entrypoint is intentionally pinned to the synthetic fixture
// identity; callers cannot choose a project, archive, format, path or credential.
// A separately reviewed real owner/session/audit/destination integration is required.
export function createSyntheticPrivateExportDelivery({syntheticOnly=false,privateDirectory,authorizeDestination,authorizeScope,backend,limits={}}={}){
 if(syntheticOnly!==true||typeof privateDirectory!=='string'||resolve(privateDirectory)!==privateDirectory||typeof authorizeDestination!=='function'||typeof authorizeScope!=='function'||typeof backend?.gql!=='function')throw Error('Explicit synthetic fixture and owner-only destination are required.');
 const rootIdentity=privateDir(privateDirectory),slot=join(privateDirectory,slotName),destinationDigest=destinationFingerprint(privateDirectory,rootIdentity);
 const handler=createPrivateExportHost({enabled:true,host,dedicatedSecret:secret,target,backend,authorizeScope,limits});
 let active=false;
 return async(session)=>{
  if(active)return denied('DUPLICATE_OR_UNCERTAIN');
  active=true;
  let created=false,artifactIdentity,slotIdentity;
  const assertDestination=()=>{assertDir(privateDirectory,rootIdentity);if(slotIdentity)assertDir(slot,slotIdentity);};
  try{
   assertDestination();approval(session,authorizeDestination,privateDirectory,destinationDigest);assertDestination();
   // Exclusive durable claim slot, consumed even if later checks fail. No retry,
   // overwrite or automatic recovery across calls or independent instances.
   try{mkdirSync(slot,{mode:0o700});}catch{failure('DUPLICATE_OR_UNCERTAIN');}
   created=true;slotIdentity=privateDir(slot);
   const claim=Buffer.from(JSON.stringify({schema:1,status:'CLAIMED',scopeFingerprint,destinationFingerprint:destinationDigest,syntheticOnly:true})+'\n');
   assertDestination();exclusiveFile(join(slot,files.claim),claim);assertDestination();syncDir(slot,slotIdentity);syncDir(privateDirectory,rootIdentity);
   const response=await callExistingHost(handler);
   if(response?.status!==200||response?.body?.ok!==true||response.body.status!=='COMPLETE'||response.body.projectionOnly!==true||response.body.format!=='json'||typeof response.body.content!=='string')failure(response?.body?.reason??'PROJECTION_INCOMPLETE');
   const bytes=Buffer.from(response.body.content),counts=projection(bytes),sha256=digest(bytes);
   assertDestination();approval(session,authorizeDestination,privateDirectory,destinationDigest);assertDestination();
   exclusiveFile(join(slot,files.artifact),bytes,identity=>{artifactIdentity=identity;});assertDestination();syncDir(slot,slotIdentity);
   const readback=readPrivate(join(slot,files.artifact));
   if(!same(digest(readback),sha256)||!readback.equals(bytes)||JSON.stringify(projection(readback))!==JSON.stringify(counts))failure('ARTIFACT_UNCONFIRMED');
   // Revalidate the same approved local destination immediately before finalizing.
   assertDestination();approval(session,authorizeDestination,privateDirectory,destinationDigest);assertDestination();
   const receipt={schema:1,status:'VERIFIED',scopeFingerprint,destinationFingerprint:destinationDigest,projectionOnly:true,syntheticOnly:true,format:'json',artifact:files.artifact,bytes:bytes.length,sha256,counts};
   const receiptBytes=Buffer.from(JSON.stringify(receipt)+'\n');
   assertFileIdentity(join(slot,files.artifact),artifactIdentity);
   if(!readPrivate(join(slot,files.claim)).equals(claim)||!readPrivate(join(slot,files.artifact)).equals(bytes))failure('ARTIFACT_UNCONFIRMED');
   assertDestination();exclusiveFile(join(slot,files.receipt),receiptBytes);assertDestination();syncDir(slot,slotIdentity);
   if(!readPrivate(join(slot,files.receipt)).equals(receiptBytes)||!readPrivate(join(slot,files.claim)).equals(claim)||!readPrivate(join(slot,files.artifact)).equals(bytes))failure('ARTIFACT_UNCONFIRMED');
   assertDestination();assertFileIdentity(join(slot,files.artifact),artifactIdentity);
   return Object.freeze({ok:true,status:'VERIFIED',receipt:Object.freeze(receipt)});
  }catch(e){
   // Do not remove or recreate the claim. If authorization or readback failed,
   // remove only this instance's own payload inside the still-verified private slot.
   if(created&&artifactIdentity){
    try{assertDestination();assertFileIdentity(join(slot,files.artifact),artifactIdentity);unlinkSync(join(slot,files.artifact));syncDir(slot,slotIdentity);}catch{/* marker remains; owner must inspect */}
   }
   return denied(allowedReasons.has(e?.message)?e.message:'ARTIFACT_UNCONFIRMED');
  }finally{active=false;}
 };
}


// Separate readback, no network/native calls and no file writes. The caller
// compares this to the previously observed receipt; it is not a signed receipt.
export function verifySyntheticPrivateExportReceipt({syntheticOnly=false,privateDirectory,authorizeDestination,session,expectedReceipt}={}){
 try{
  if(syntheticOnly!==true||typeof privateDirectory!=='string'||typeof authorizeDestination!=='function'||!expectedReceipt)failure('DESTINATION_DENIED');
  const root=privateDir(privateDirectory),slot=join(privateDirectory,slotName),identity=privateDir(slot),destinationDigest=destinationFingerprint(privateDirectory,root);
  const assertDestination=()=>{assertDir(privateDirectory,root);assertDir(slot,identity);};
  assertDestination();approval(session,authorizeDestination,privateDirectory,destinationDigest);assertDestination();
  const claimBytes=readPrivate(join(slot,files.claim)),receiptBytes=readPrivate(join(slot,files.receipt));
  const claim=JSON.parse(claimBytes);
  const receipt=JSON.parse(receiptBytes);
  if(claim.schema!==1||claim.status!=='CLAIMED'||claim.scopeFingerprint!==scopeFingerprint||claim.destinationFingerprint!==destinationDigest||claim.syntheticOnly!==true)failure('ARTIFACT_UNCONFIRMED');
  if(JSON.stringify(receipt)!==JSON.stringify(expectedReceipt)||receipt.schema!==1||receipt.status!=='VERIFIED'||receipt.scopeFingerprint!==scopeFingerprint||receipt.destinationFingerprint!==destinationDigest||receipt.syntheticOnly!==true||receipt.projectionOnly!==true||receipt.format!=='json'||receipt.artifact!==files.artifact)failure('ARTIFACT_UNCONFIRMED');
  const bytes=readPrivate(join(slot,files.artifact)),counts=projection(bytes);
  if(digest(bytes)!==receipt.sha256||bytes.length!==receipt.bytes||JSON.stringify(counts)!==JSON.stringify(receipt.counts))failure('ARTIFACT_UNCONFIRMED');
  assertDestination();approval(session,authorizeDestination,privateDirectory,destinationDigest);assertDestination();
  if(!readPrivate(join(slot,files.claim)).equals(claimBytes)||!readPrivate(join(slot,files.receipt)).equals(receiptBytes)||!readPrivate(join(slot,files.artifact)).equals(bytes))failure('ARTIFACT_UNCONFIRMED');
  assertDestination();
  return Object.freeze({ok:true,status:'VERIFIED',receipt:Object.freeze(receipt)});
 }catch(e){return denied(allowedReasons.has(e?.message)?e.message:'ARTIFACT_UNCONFIRMED');}
}
