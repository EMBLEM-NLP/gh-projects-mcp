// Host-only input hygiene. These checks never authenticate a principal.
import {types} from 'node:util';
export function snapshotData(input,names,exact=false){
  if(!input||typeof input!=='object'||types.isProxy(input)||
     ![Object.prototype,null].includes(Object.getPrototypeOf(input))||
     (exact&&Reflect.ownKeys(input).length!==names.length))return null;
  const copy={};
  for(const name of names){
    const d=Object.getOwnPropertyDescriptor(input,name);
    if(!d?.enumerable||!Object.hasOwn(d,'value'))return null;
    copy[name]=d.value;
  }
  return Object.freeze(copy);
}
export const hostString=v=>typeof v==='string'&&v.length>0&&v.length<=1024&&
  v.trim()===v&&!/[\p{Cc}\p{Cf}\p{Cs}]/u.test(v);
export function callerSnapshot(input){
  const caller=snapshotData(input,['principal','audience']);
  if(!caller||!hostString(caller.principal)||!hostString(caller.audience))return null;
  // A negative transport indication is final. A positive flag grants nothing.
  if('identityVerified' in input&&Object.getOwnPropertyDescriptor(input,'identityVerified')?.value!==true)return null;
  return caller;
}
