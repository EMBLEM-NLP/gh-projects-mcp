// Inert host-side equality check only. The caller must independently obtain
// immutable verified snapshots. Matching input cannot authenticate a caller,
// validate a signature, grant access, or extend a session.
import {types} from 'node:util';
const names=['version','issuer','principal','audience','clientId','sessionDigest',
  'releaseDigest','scopeDigest','actionDigest','issuedAt','expiresAt'];
const unknown=Object.freeze({comparison:'UNKNOWN',authorization:'NONE',usableWrites:0});
const same=Object.freeze({...unknown,comparison:'EQUAL'});
const changed=Object.freeze({...unknown,comparison:'DIFFERENT'});
function snapshot(o,now){
  if(!o||types.isProxy(o)||Object.getPrototypeOf(o)!==Object.prototype||
     !Object.isFrozen(o)||Reflect.ownKeys(o).length!==names.length)return;
  const values=[];
  for(const n of names){
    const d=Object.getOwnPropertyDescriptor(o,n);
    if(!d?.enumerable||!Object.hasOwn(d,'value'))return;
    const x=d.value;
    if(n==='version'){if(x!=='host-binding-v1')return;}
    else if(n.endsWith('At')){if(!Number.isSafeInteger(x)||x<0)return;}
    else if(typeof x!=='string'||!x.length||x.length>1024||x!==x.trim()||
      /[\p{Cc}\p{Cf}\p{Cs}]/u.test(x)||(n.endsWith('Digest')&&!/^[a-f0-9]{64}$/.test(x)))return;
    values.push(x);
  }
  if(o.issuedAt<=now&&now<o.expiresAt)return values;
}
export function compareHostBindings(expected,current,now){
  if(expected===current||!Number.isSafeInteger(now)||now<0)return unknown;
  const a=snapshot(expected,now),b=snapshot(current,now);
  if(!a||!b)return unknown;
  return a.every((x,i)=>x===b[i])?same:changed;
}
