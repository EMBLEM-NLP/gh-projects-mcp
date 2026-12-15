import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createCommercialPreview} from '../scripts/preview-commercial.mjs';
test('preview serves only the static proposal and shared pricing engine, never secret files or writes',async()=>{
 const s=createCommercialPreview();await new Promise(resolve=>s.listen(0,'127.0.0.1',resolve));const url=`http://127.0.0.1:${s.address().port}`;
 try{for(const path of ['/','/preview.css','/preview.mjs','/pricing.mjs']){const r=await fetch(url+path);assert.equal(r.status,200);assert.match(r.headers.get('content-security-policy'),/default-src 'none'/);assert.equal(r.headers.get('cache-control'),'no-store');await r.text()}
 for(const path of ['/.env','/package.json','/lib/client.mjs','/?token=x'])assert.equal((await fetch(url+path)).status,404);
 assert.equal((await fetch(url+'/',{method:'POST'})).status,405);
 }finally{await new Promise(resolve=>s.close(resolve))}
});
