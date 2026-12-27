// Optional operator-decision verifier. Provision public keys through an
// independent trusted administrative channel. It never signs decisions and
// must not infer human approval from model output or request metadata.
import {createPublicKey, verify} from 'node:crypto';
import {hostString as nonempty,snapshotData} from './host-evidence.mjs';
const fields=['version','keyId','decision','challengeId','instance','digest','principal','audience','decidedAt','expiresAt','signature'];
const challengeFields=['id','instance','digest','principal','audience','issuedAt','expiresAt'];
// Fixed positional encoding guarantees the verifier and independent issuer
// agree on the signed bytes without relying on JSON property order.
export function operatorDecisionBytes(r){
  return Buffer.from(JSON.stringify(['EMBLEM-exact-write-operator-decision-v1',r.version,r.keyId,r.decision,
    r.challengeId,r.instance,r.digest,r.principal,r.audience,r.decidedAt,r.expiresAt]),'utf8');
}
export function createOperatorDecisionVerifier({trustedKeys,now=Date.now}={}){
  if(!Array.isArray(trustedKeys)||!trustedKeys.length||trustedKeys.length>64)throw Error('Trusted operator keys required');
  const keys=new Map();
  for(const mapping of trustedKeys){
    const {keyId,publicKey,principal,audience}=snapshotData(mapping,['keyId','publicKey','principal','audience'])??{};
    if(!nonempty(keyId)||!nonempty(principal)||!nonempty(audience)||keys.has(keyId))throw Error('Invalid or duplicate operator key mapping');
    if(typeof publicKey!=='string'||!publicKey.startsWith('-----BEGIN PUBLIC KEY-----\n')||!publicKey.trimEnd().endsWith('-----END PUBLIC KEY-----'))throw Error('Expected public-only SPKI PEM');
    const k=createPublicKey(publicKey);
    if(k.asymmetricKeyType!=='ed25519')throw Error('Expected Ed25519 public key');
    keys.set(keyId,Object.freeze({k,principal,audience}));
  }
  return (receipt,challenge)=>{
    try{
      receipt=snapshotData(receipt,fields,true);
      challenge=snapshotData(challenge,challengeFields);
      if(!receipt||receipt.version!==1||receipt.decision!=='approve'||!challenge||
         !nonempty(challenge.id)||!nonempty(challenge.instance)||!nonempty(challenge.digest)||
         !Number.isSafeInteger(challenge.issuedAt)||challenge.issuedAt<0)return false;
      const key=keys.get(receipt.keyId); if(!key || key.principal!==challenge.principal || key.audience!==challenge.audience)return false;
      if(receipt.challengeId!==challenge.id||receipt.instance!==challenge.instance||receipt.digest!==challenge.digest||
         receipt.principal!==challenge.principal||receipt.audience!==challenge.audience||receipt.expiresAt!==challenge.expiresAt)return false;
      const t=now();
      if(!Number.isSafeInteger(t)||!Number.isSafeInteger(receipt.decidedAt)||!Number.isSafeInteger(receipt.expiresAt)||
         receipt.decidedAt<challenge.issuedAt||receipt.decidedAt>t||t>=receipt.expiresAt)return false;
      if(typeof receipt.signature!=='string'||!(/^[A-Za-z0-9_-]{86}$/).test(receipt.signature))return false;
      const signature=Buffer.from(receipt.signature,'base64url');
      if(signature.length!==64||signature.toString('base64url')!==receipt.signature)return false;
      return verify(null,operatorDecisionBytes(receipt),key.k,signature);
    }catch{return false;}
  };
}
