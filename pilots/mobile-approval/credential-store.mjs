// Local public-key-only credential store for a separately enrolled operator.
// Requires Node 22.13+ with SQLite. Never store a private passkey, enrollment
// grant, GitHub credential, or signed assertion here. Trust the host account.
import {DatabaseSync} from 'node:sqlite';
import {lstatSync,openSync,closeSync,constants} from 'node:fs';
import {join} from 'node:path';
const deny=m=>{throw Error('Credential store refused: '+m)};
const valid=s=>typeof s==='string'&&s.length>0&&s.length<=1024;
const counter=n=>Number.isSafeInteger(n)&&n>=0&&n<=0xffffffff;
const ctx=c=>valid(c?.principal)&&valid(c?.audience);
const b64=s=>valid(s)&&/^[A-Za-z0-9_-]+$/.test(s)&&Buffer.from(s,'base64url').toString('base64url')===s;
const owned=(s,isDir)=> (isDir?s.isDirectory():s.isFile())&&!s.isSymbolicLink()&&(s.mode&0o077)===0&&s.uid===process.getuid();
export function openCredentialStore(directory){
 if(typeof process.getuid!=='function'||!owned(lstatSync(directory),true))deny('owner-only directory required');
 const path=join(directory,'operator-credentials.sqlite');
 try{const fd=openSync(path,constants.O_CREAT|constants.O_EXCL|constants.O_WRONLY|constants.O_NOFOLLOW,0o600);closeSync(fd);}catch(e){if(e.code!=='EEXIST')throw e;}
 if(!owned(lstatSync(path),false))deny('owner-only regular database required');
 // SQLite's transactions enforce the no-overwrite rule and counter CAS
 // across separate processes. No hidden replacement or reset API exists.
 const db=new DatabaseSync(path);
 db.exec('PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS credentials (principal TEXT NOT NULL, audience TEXT NOT NULL, id TEXT NOT NULL, public_key BLOB NOT NULL, counter INTEGER NOT NULL CHECK(counter>=0), transports TEXT NOT NULL, PRIMARY KEY(principal,audience))');
 const get=db.prepare('SELECT id, public_key, counter, transports FROM credentials WHERE principal=? AND audience=?');
 const add=db.prepare('INSERT OR IGNORE INTO credentials(principal,audience,id,public_key,counter,transports) VALUES(?,?,?,?,?,?)');
 const cas=db.prepare('UPDATE credentials SET counter=? WHERE principal=? AND audience=? AND id=? AND counter=?');
 return Object.freeze({
  async getCredential(c){if(!ctx(c))return null;const r=get.get(c.principal,c.audience);return r?{id:r.id,publicKey:new Uint8Array(r.public_key),counter:r.counter,transports:JSON.parse(r.transports)}:null;},
  async storeCredential(c,v){if(!ctx(c)||!b64(v?.id)||!(v.publicKey instanceof Uint8Array)||v.publicKey.length<1||v.publicKey.length>4096||!counter(v.counter)||!Array.isArray(v.transports??[])||(v.transports??[]).some(x=>!valid(x)||x.length>24))return false;return add.run(c.principal,c.audience,v.id,v.publicKey,v.counter,JSON.stringify(v.transports??[])).changes===1;},
  async commitCounter(c,id,old,next){if(!ctx(c)||!b64(id)||!counter(old)||!counter(next)||next<old||(next===old&&next!==0))return false;return cas.run(next,c.principal,c.audience,id,old).changes===1;},
  close(){db.close();}
 });
}
