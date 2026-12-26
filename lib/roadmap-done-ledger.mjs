// Owner-private, local proposal outbox. No network or write dispatcher.
// Atomic transaction under an exclusive lock; a crashed lock deliberately
// requires operator reconciliation rather than automatic deletion/replay.
import {constants,closeSync,existsSync,fstatSync,fsyncSync,lstatSync,openSync,readFileSync,realpathSync,renameSync,unlinkSync,writeFileSync} from 'node:fs';
import {dirname,isAbsolute,join} from 'node:path';
import {randomUUID} from 'node:crypto';
const fail=m=>{throw Error('Roadmap proposal ledger refused: '+m);};
const uuid=s=>typeof s==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(s);
const key=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const owned=(s,dir=false)=>s.uid===process.getuid()&&(s.mode&0o077)===0&&(dir?s.isDirectory():s.isFile())&&!s.isSymbolicLink();
const empty=()=>({schema:'roadmap-done-proposal-outbox-v1',deliveries:[],proposals:{}});
export function openRoadmapProposalLedger(directory){
 if(typeof process.getuid!=='function'||typeof directory!=='string'||!isAbsolute(directory)||realpathSync(directory)!==directory||!owned(lstatSync(directory),true))fail('owner-only directory required');
 const file=join(directory,'roadmap-done-proposals.json'),lock=file+'.lock';
 function read(){
  if(!existsSync(file))return empty();
  const fd=openSync(file,constants.O_RDONLY|constants.O_NOFOLLOW);
  try{const stat=fstatSync(fd);if(!owned(stat)||stat.nlink!==1||stat.size>4194304)fail('unsafe ledger file');
   const x=JSON.parse(readFileSync(fd,'utf8'));
   if(x?.schema!=='roadmap-done-proposal-outbox-v1'||!Array.isArray(x.deliveries)||x.deliveries.length>10000||!x.deliveries.every(uuid)||new Set(x.deliveries).size!==x.deliveries.length||
    !x.proposals||Array.isArray(x.proposals)||Object.keys(x.proposals).length>1000||Object.entries(x.proposals).some(([k,v])=>!key(k)||v?.intentKey!==k||v.mutated!==false||v.eligibleForDispatch!==false))fail('invalid ledger contents');
   return x;
  }finally{closeSync(fd);}
 }
 function transaction(fn){
  if(realpathSync(directory)!==directory||!owned(lstatSync(directory),true)||dirname(file)!==directory)fail('unsafe ledger directory');
  let fd;try{fd=openSync(lock,'wx',0o600);}catch{fail('ledger locked; reconcile, do not retry blindly');}
  let temp=null;
  try{
   const x=read(),result=fn(x);if(result.duplicate)return result;
   if(x.deliveries.length>10000||Object.keys(x.proposals).length>1000)fail('ledger capacity; preserve history');
   const bytes=Buffer.from(JSON.stringify(x));if(bytes.length>4194304)fail('ledger size limit');
   temp=join(directory,'.proposal-'+randomUUID()+'.tmp');
   const out=openSync(temp,'wx',0o600);try{writeFileSync(out,bytes);fsyncSync(out);}finally{closeSync(out);}
   renameSync(temp,file);temp=null;
   const d=openSync(directory,constants.O_RDONLY);try{fsyncSync(d);}finally{closeSync(d);}
   return result;
  }finally{if(temp)try{unlinkSync(temp);}catch{}closeSync(fd);unlinkSync(lock);}
 }
 return Object.freeze({
  hasDelivery(id){if(!uuid(id))fail('delivery identity');if(existsSync(lock))fail('ledger locked');return read().deliveries.includes(id);},
  recordBatch({deliveryId,proposals}){
   if(!uuid(deliveryId)||!Array.isArray(proposals)||proposals.length>2||new Set(proposals.map(p=>p.intentKey)).size!==proposals.length||proposals.some(p=>!key(p?.intentKey)||p.operation!=='gh_project_item_edit'||p.arguments?.valueType!=='date'||p.expectedBefore!==null||p.requiresIndependentOwnerApproval!==true||p.eligibleForDispatch!==false||p.mutated!==false))fail('unsafe proposal batch');
   return transaction(x=>{if(x.deliveries.includes(deliveryId))return {duplicate:true,inserted:[]};x.deliveries.push(deliveryId);const inserted=[];
    for(const p of proposals)if(!Object.hasOwn(x.proposals,p.intentKey)){x.proposals[p.intentKey]=p;inserted.push(p.intentKey);}
    return {duplicate:false,inserted};});
  }
 });
}
