import {test} from 'node:test';
import assert from 'node:assert/strict';
import {compareHostBindings} from './host-binding-evidence.mjs';
const fixture=Object.freeze({version:'host-binding-v1',issuer:'fixture',principal:'owner',
  audience:'test',clientId:'client',sessionDigest:'1'.repeat(64),releaseDigest:'2'.repeat(64),
  scopeDigest:'3'.repeat(64),actionDigest:'4'.repeat(64),issuedAt:1,expiresAt:11});
function check(other,comparison='UNKNOWN',now=5){
  assert.deepEqual(compareHostBindings(fixture,other,now),{comparison,authorization:'NONE',usableWrites:0});
}
test('identical data carries no authority',()=>check(Object.freeze({...fixture}),'EQUAL'));
for(const [key,value] of Object.entries(fixture)){
  test('missing or changed '+key,()=>{
    const o={...fixture};
    delete o[key];
    check(Object.freeze(o));
    const v=typeof value==='number'?value+1:key.endsWith('Digest')?'f'.repeat(64):value+'X';
    check(Object.freeze({...fixture,[key]:v}),key==='version'?'UNKNOWN':'DIFFERENT');
  });
}
test('reject malformed, extra, inherited, mutable, aliased, accessor and proxy inputs',()=>{
  let accessed=false;
  check(fixture);
  check({...fixture});
  check(Object.freeze(Object.create(fixture)));
  check(Object.freeze({...fixture,identityVerified:true}));
  check(Object.freeze({...fixture,get issuer(){accessed=true;return 'fixture';}}));
  check(new Proxy(fixture,{getPrototypeOf(){accessed=true;return Object.prototype;}}));
  for(const s of ['',' foo','x\n','x\u200b',false,null])check(Object.freeze({...fixture,principal:s}));
  check(Object.freeze({...fixture,scopeDigest:'abc'}));
  assert.equal(accessed,false);
});
test('expiry, future and invalid clock',()=>{
  for(const now of [0,11,NaN,Infinity,-1])check(Object.freeze({...fixture}),'UNKNOWN',now);
});
