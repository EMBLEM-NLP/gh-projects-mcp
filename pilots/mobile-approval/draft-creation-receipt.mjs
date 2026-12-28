// Verify a single native draft creation acknowledgment. Never retry a mutation;
// delayed status automation / consistency is handled by bounded read-only polling.
const validId=v=>typeof v==='string'&&/^PVTI_[A-Za-z0-9_-]+$/.test(v);
export function decodeDraftCreationAcknowledgement(response){
 if(response?.isError||response?.content?.length!==1||response.content[0]?.type!=='text'||typeof response.content[0].text!=='string'||Buffer.byteLength(response.content[0].text)>131072)return{ok:false};
 try{const v=JSON.parse(response.content[0].text);return validId(v?.id)?{ok:true,createdItemId:v.id}:{ok:false};}catch{return{ok:false};}
}
export async function confirmDraftCreationAcknowledgement({ack,read,delay=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
 if(ack?.ok!==true||!validId(ack.createdItemId)||typeof read!=='function'||typeof delay!=='function')return{verified:false,reason:'ACK_MISSING_OR_INVALID',attempts:0};
 const delays=[0,1000,2500,5000];
 let attempts=0;
 for(const ms of delays){
  if(ms)await delay(ms);
  attempts++;
  let observed;try{observed=await read();}catch{continue;}
  if(observed?.after===true){
   if(observed.createdItemId!==ack.createdItemId)return{verified:false,reason:'ACK_ITEM_ID_MISMATCH',attempts};
   return{verified:true,reason:'EXACT_READBACK',attempts};
  }
 }
 return{verified:false,reason:'READBACK_UNCONFIRMED',attempts};
}
