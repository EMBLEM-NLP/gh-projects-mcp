// One-shot canary mutation journal. No automatic reset, retry, or live backend.
// A claimed intent survives a crash and blocks every later approval of the same
// transition until an independent, explicitly authorized recovery process exists.
import {DatabaseSync} from 'node:sqlite';
import {lstatSync,openSync,closeSync,constants} from 'node:fs';
import {join} from 'node:path';
const deny=m=>{throw Error('Canary journal refused: '+m)};
const key=k=>typeof k==='string'&&/^[a-f0-9]{64}$/.test(k);
const owned=(s,isDir)=>(isDir?s.isDirectory():s.isFile())&&!s.isSymbolicLink()&&(s.mode&0o077)===0&&s.uid===process.getuid();
export function openCanaryJournal(directory){
 if(typeof process.getuid!=='function'||!owned(lstatSync(directory),true))deny('owner-only directory required');
 const path=join(directory,'canary-intents.sqlite');
 try{const fd=openSync(path,constants.O_CREAT|constants.O_EXCL|constants.O_WRONLY|constants.O_NOFOLLOW,0o600);closeSync(fd);}catch(e){if(e.code!=='EEXIST')throw e;}
 if(!owned(lstatSync(path),false))deny('owner-only journal required');
 const db=new DatabaseSync(path);
 db.exec("PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS intents (key TEXT PRIMARY KEY, state TEXT NOT NULL CHECK(state IN ('claimed','verified','uncertain')), claimed_at INTEGER NOT NULL, finished_at INTEGER)");
 const c=db.prepare("INSERT OR IGNORE INTO intents(key,state,claimed_at) VALUES(?,'claimed',?)");
 const f=db.prepare("UPDATE intents SET state=?,finished_at=? WHERE key=? AND state='claimed'");
 const r=db.prepare("SELECT state FROM intents WHERE key=?");
 return Object.freeze({
  async claim(k){if(!key(k))return false;return c.run(k,Date.now()).changes===1;},
  async finish(k,state){if(!key(k)||!['verified','uncertain'].includes(state))return false;return f.run(state,Date.now(),k).changes===1;},
  async state(k){if(!key(k))return null;return r.get(k)?.state??null;},
  close(){db.close();}
 });
}
