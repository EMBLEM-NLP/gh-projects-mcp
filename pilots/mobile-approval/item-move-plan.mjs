// Offline item-position candidate. This accepts only one explicitly fixed anchor
// on a bounded private Project. No arbitrary ordering, top moves, or deployment.
// Native order from the independent reader is never sorted or inferred.
import {createHash} from 'node:crypto';
import {prepareProjectOperation} from '../../lib/project-operation-policy.mjs';
const op='gh_project_item_move';
const deny=m=>{throw Error('Item move denied: '+m)};
const s=v=>typeof v==='string'&&v.length>0;
const id=(v,p)=>s(v)&&new RegExp('^'+p+'_[A-Za-z0-9_-]+$').test(v);
const canonical=v=>JSON.stringify(v,(_,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
const copy=v=>JSON.parse(canonical(v));
const equal=(a,b)=>canonical(a)===canonical(b);
const hash=v=>createHash('sha256').update(canonical(v)).digest('hex');
const unique=v=>Array.isArray(v)&&v.every(x=>s(x?.id))&&new Set(v.map(x=>x.id)).size===v.length;
const order=snapshot=>snapshot.items.map(x=>x.id);
function checked(v,t){
 const p=v?.project,r=v?.repository;
 if(v?.complete!==true||v.workflowScopeVerified!==true||p?.id!==t.projectId||p.owner!==t.owner||p.number!==t.number||p.visibility!=='PRIVATE'||p.closed!==false||r?.id!==t.repositoryId||r.owner!==t.repoOwner||r.name!==t.repo||r.visibility!=='PRIVATE'||r.archived!==false||r.hasIssuesEnabled!==true)deny('complete independently audited private scope required');
 if(!unique(v.items)||v.items.length<2||v.items.length>=50||!unique(v.repositoryRecords)||!unique(v.fields)||!unique(v.views)||!unique(v.workflows)||!v.items.every(i=>id(i.id,'PVTI')&&i.archived===false&&s(i.content?.id)&&s(i.content.title)&&typeof i.content.body==='string'&&Array.isArray(i.content.assignees)&&i.projectFieldValues&&typeof i.projectFieldValues==='object'&&!Array.isArray(i.projectFieldValues))||new Set(v.items.map(i=>i.content.id)).size!==v.items.length)deny('complete unique active item inventory required');
 return copy(v);
}
export function decodeItemMoveAcknowledgement(raw){
 if(raw?.isError||raw?.content?.length!==1||raw.content[0]?.type!=='text'||typeof raw.content[0].text!=='string'||Buffer.byteLength(raw.content[0].text)>131072)return{ok:false};
 try{
  const items=JSON.parse(raw.content[0].text);
  if(items?.pageInfo?.hasNextPage!==false||!unique(items.nodes)||!Number.isSafeInteger(items.totalCount)||items.totalCount<2||items.totalCount>=50||items.nodes.length!==items.totalCount||!items.nodes.every(x=>id(x.id,'PVTI')&&Object.keys(x).length===1))return{ok:false};
  return{ok:true,order:items.nodes.map(x=>x.id)};
 }catch{return{ok:false};}
}
export async function createItemMovePlan({target,readState}={}){
 target=copy(target??{});const {owner,number,projectId,itemId,afterItemId,repoOwner,repo,repositoryId}=target;
 if(typeof readState!=='function'||!s(owner)||owner!==repoOwner||!Number.isSafeInteger(number)||number<1||!s(repo)||!id(projectId,'PVT')||!id(repositoryId,'R')||!id(itemId,'PVTI')||!id(afterItemId,'PVTI')||itemId===afterItemId)deny('fixed target and distinct anchor required');
 const exact=prepareProjectOperation(op,{projectId,itemId,afterItemId}).arguments;
 const load=async()=>checked(await readState(),target);
 const baseline=await load(),moved=baseline.items.find(x=>x.id===itemId),anchor=baseline.items.find(x=>x.id===afterItemId);
 if(!moved||!anchor)deny('target or anchor not in complete membership');
 const next=baseline.items.filter(x=>x.id!==itemId);next.splice(next.findIndex(x=>x.id===afterItemId)+1,0,moved);
 const after={...baseline,items:next};
 if(equal(baseline,after))deny('position already matches');
 const expectedOrder=order(after);
 // Stable across process restart and baseline drift; no second attempt at this exact move.
 const intentKey=hash(['item-move-v1',owner,projectId,itemId,afterItemId]),fingerprint=hash([intentKey,baseline,after]);
 const display=Object.freeze({operation:op,owner,projectNumber:number,projectId,itemId,itemTitle:moved.content.title,afterItemId,anchorTitle:anchor.content.title,beforeOrder:Object.freeze(order(baseline)),afterOrder:Object.freeze(expectedOrder.slice())});
 function validate(name,args){
  if(name!==op||!equal(prepareProjectOperation(name,args).arguments,exact))deny('different exact operation or anchor');
  return exact;
 }
 async function read(){const actual=await load();return{before:equal(actual,baseline),after:equal(actual,after),fingerprint,order:order(actual)};}
 async function confirmAcknowledgement({ack,read:verify=read,delay=ms=>new Promise(r=>setTimeout(r,ms))}={}){
  if(ack?.ok!==true||!equal(ack.order,expectedOrder)||typeof verify!=='function'||typeof delay!=='function')return{verified:false,reason:'ACK_ORDER_MISSING_OR_MISMATCH'};
  for(const ms of [0,1000,2500,5000]){if(ms)await delay(ms);let proof;try{proof=await verify();}catch{continue;}
   if(proof?.after===true)return equal(proof.order,expectedOrder)?{verified:true,reason:'EXACT_ORDER_READBACK'}:{verified:false,reason:'READBACK_ORDER_MISMATCH'};
  }
  return{verified:false,reason:'READBACK_UNCONFIRMED'};
 }
 return Object.freeze({operation:op,intentKey,display,validate,read,decodeAcknowledgement:decodeItemMoveAcknowledgement,confirmAcknowledgement});
}
