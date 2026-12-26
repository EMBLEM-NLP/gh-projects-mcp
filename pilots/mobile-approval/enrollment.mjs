// Enrollment candidate. The external admin authenticator must independently
// authorize an exact one-time enrollment, separate from ordinary tool access.
import {randomUUID, randomBytes} from 'node:crypto';
const deny=m=>{throw Error('Enrollment denied: '+m)};
export function createPasskeyEnrollment({origin,rpID,authorizeEnrollment,storeCredential,generateRegistrationOptions,verifyRegistrationResponse,now=Date.now}={}){
 const u=new URL(origin);
 if(u.protocol!=='https:'||u.origin!==origin||u.hostname!==rpID||![authorizeEnrollment,storeCredential,generateRegistrationOptions,verifyRegistrationResponse].every(f=>typeof f==='function'))deny('trusted HTTPS owner enrollment integration required');
 const pending=new Map();
 const valid=(context,grant)=>typeof context?.principal==='string'&&context.principal.length>0&&typeof context?.audience==='string'&&context.audience.length>0&&typeof grant==='string'&&grant.length>0;
 async function begin(context,grant){
  if(!valid(context,grant)||await authorizeEnrollment(context,grant,'begin')!==true)deny('owner enrollment not authorized');
  const t=now();for(const [id,p] of pending) if(p.expiresAt<=t)pending.delete(id);
  if(pending.size>=8||[...pending.values()].some(p=>p.grant===grant))deny('enrollment in progress');
  const id=randomUUID(),expiresAt=t+120000;
  const reservation={principal:context.principal,audience:context.audience,grant,expiresAt};
  pending.set(id,reservation);
  let options;
  try{options=await generateRegistrationOptions({rpName:'EMBLEM approval',rpID,userName:'operator',userID:randomBytes(32),attestationType:'none',authenticatorSelection:{residentKey:'preferred',userVerification:'required'},supportedAlgorithmIDs:[-7,-8],timeout:120000});}catch(e){pending.delete(id);throw e}
  if(now()>=expiresAt){pending.delete(id);deny('enrollment expired')}
  pending.set(id,{...reservation,challenge:options.challenge});
  return {id,options};
 }
 async function finish(context,id,response){
  const p=pending.get(id);if(!p||typeof p.challenge!=='string'||p.principal!==context?.principal||p.audience!==context?.audience)deny('unknown or wrong account');
  pending.delete(id);
  if(now()>=p.expiresAt||await authorizeEnrollment(context,p.grant,'consume')!==true)deny('expired or withdrawn enrollment grant');
  const r=await verifyRegistrationResponse({response,expectedChallenge:p.challenge,expectedOrigin:origin,expectedRPID:rpID,requireUserVerification:true});
  const cred=r.registrationInfo?.credential;
  if(!r.verified||r.registrationInfo.userVerified!==true||!cred||now()>=p.expiresAt)deny('credential not verified');
  // Store must independently ensure there is no unapproved credential overwrite
  // and bind the public key to the exact account. No private key is received.
  if(await storeCredential(context,cred)!==true)deny('credential store refused');
  return {status:'enrolled',credentialId:cred.id};
 }
 return Object.freeze({begin,finish});
}
