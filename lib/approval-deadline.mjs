// Host-only capability for a consumed, verified exact approval. The original
// gate clock and expiry remain private; no client-provided timestamp is used.
const deadlines=new WeakMap();
export function mintApprovalDeadline(expiresAt,now){
 if(!Number.isSafeInteger(expiresAt)||typeof now!=='function')throw Error('Approval deadline unavailable');
 const token=Object.freeze({expiresAt});deadlines.set(token,{expiresAt,now});assertApprovalDeadline(token);return token;
}
export function assertApprovalDeadline(token){
 const d=token&&deadlines.get(token),time=d?.now();
 if(!d||!Number.isSafeInteger(time)||time>=d.expiresAt)throw Error('Exact approval deadline expired or unavailable');
 return true;
}
