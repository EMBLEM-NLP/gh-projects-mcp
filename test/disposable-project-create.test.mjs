import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { disposableReview } from './fixtures/disposable-project-create.mjs';

const owner = {id:'ORG_FIXTURE',login:'isolated-fixture',type:'Organization'};
const principal = 'SOLE_FIXTURE_OWNER';
const title = 'Disposable qualification project';
function setup(t) {
  const directory = mkdtempSync(join(tmpdir(),'disposable-fixture-'));
  t.after(()=>rmSync(directory,{recursive:true,force:true}));
  const approvals = new WeakMap();
  const admissions = new Map();
  const {dev,ino} = fs.lstatSync(directory);
  const f = {directory,pinnedDirectory:[dev,ino],clock:100,rows:[],events:[],public:false,
    now:()=>f.clock,
    readPolicy:()=>({organization:owner,complete:true,isolated:true,
      credentialOrganizations:[owner.id],projectCreationAllowed:true,basePermission:'NONE'}),
    readOrgAccess:()=>({organization:owner,complete:true,owners:[principal],members:[principal],
      outsideCollaborators:[],teamGrants:[],inherited:[]}),
    reviewedScope:scope=>{
      const auditId = 'audit-'+scope.challenge;
      admissions.set(auditId,scope.challenge);
      return {...scope,auditId,approvedScope:true,issued:f.clock,expires:f.clock+60000};
    },
    consumeProjectAdmission:review=>admissions.get(review.auditId)===review.challenge &&
      admissions.delete(review.auditId),
    listAll:()=>({owner,complete:true,total:f.rows.length,projects:structuredClone(f.rows)}),
    verifyOwner:(receipt,review)=>{
      const approved = approvals.get(receipt);
      return approved?.review === review ? approved.payload : null;
    },
    approve:(review,delta={})=>{
      const receipt = Object.freeze({});
      approvals.set(receipt,{review,payload:{operation:review.operation,purpose:review.purpose,principal,auditId:review.auditId,
        challenge:review.challenge,ownerId:owner.id,
        approveOneCreate:true,acceptPublicExposure:true,...delta}});
      return receipt;
    },
    simulateCreate:args=>{
      f.events.push(['create',args]);
      f.rows.push({id:'P1',ownerId:owner.id,title});
      return {id:'P1'};
    },
    readProject:id=>{
      f.events.push(['project',id]);
      return {id,owner,title,public:f.public,closed:false,items:[],repositories:[],teams:[],
        readme:null,shortDescription:null,complete:true};
    },
    readAccess:id=>{
      f.events.push(['access',id]);
      return {id,ownerId:owner.id,complete:true,teams:[],collaborators:[],inherited:[],admins:[principal],basePermission:'NONE',anonymousRead:f.public};
    },
    begin:()=>disposableReview({owner},f)
  };
  return f;
}

for (const visible of [false,true]) test('exact one empty creation with public = '+visible,t=>{
  const f = setup(t);
  f.public = visible;
  const c = f.begin();
  assert.match(c.review.warning,/visible to everyone indefinitely/);
  assert.equal(c.review.title,title);
  assert.deepEqual(c.execute(f.approve(c.review)),{synthetic:true,
    state:visible?'PUBLIC_EXPOSED':'PRIVATE_OBSERVED',allowData:false,allowRetry:false});
  assert.deepEqual(f.events,[['create',{ownerId:'ORG_FIXTURE',title}],['project','P1'],['access','P1']]);
  assert.throws(()=>c.execute(f.approve(c.review)));
  assert.throws(()=>f.begin());
});

test('reject extra arguments, personal account, incomplete or duplicate inventory',t=>{
  const f = setup(t);
  for (const changes of [{owner:{...owner,type:'User'}},{title:'Roadmap'},{repositoryId:'R1'},
    {teamId:'T1'},{items:[]},{visibility:'PRIVATE'},{acceptPublicExposure:true}]) {
    assert.throws(()=>disposableReview({owner,...changes},f));
  }
  f.rows.push({id:'P0',ownerId:'ORG_FIXTURE',title:'  DISPOSABLE  qualification project '});
  assert.throws(()=>f.begin());
  f.listAll = ()=>({owner,complete:false,total:0,projects:[]});
  assert.throws(()=>f.begin());
  assert.deepEqual(f.events,[]);
});

test('missing, forged, denied, swapped or exposure-blind receipts fail and consume review',t=>{
  const f = setup(t);
  for (const delta of [{acceptPublicExposure:false},{approveOneCreate:false},{ownerId:'U2'},{challenge:'other'}]) {
    const c = f.begin();
    assert.throws(()=>c.execute(f.approve(c.review,delta)));
    assert.throws(()=>c.execute(f.approve(c.review)));
  }
  for (const invalid of [null,true,{approveOneCreate:true,acceptPublicExposure:true},f.approve(f.begin().review)]) {
    assert.throws(()=>f.begin().execute(invalid));
  }
  assert.deepEqual(f.events,[]);
});

test('expiry and changed inventory before or after claim prevent dispatch',t=>{
  for (const kind of ['expired','changed','after']) {
    const f = setup(t);
    const c = f.begin();
    if (kind==='expired') f.clock += 60000;
    if (kind==='changed') f.rows.push({id:'P0',title:'Other',ownerId:'ORG_FIXTURE'});
    if (kind==='after') {
      f.now = ()=>readdirSync(f.directory).length ? 60100 : 100;
      assert.equal(c.execute(f.approve(c.review)).state,'QUARANTINED');
    } else assert.throws(()=>c.execute(f.approve(c.review)));
    assert.deepEqual(f.events,[]);
  }
});

test('two pending reviews and a fresh host with stale inventory cannot duplicate creation',t=>{
  const f = setup(t);
  const first = f.begin(), second = f.begin();
  first.execute(f.approve(first.review));
  f.rows = [];
  for (const c of [second,disposableReview({owner},{...f})]) {
    assert.throws(()=>c.execute(f.approve(c.review)),/EEXIST/);
  }
  assert.equal(f.events.length,3);
});

for (const defect of ['lost ack','wrong ack','ambiguous','items','repositories','teams','readme','owner',
  'title','unknown visibility','access unavailable','collaborators','inherited','team grant','public mismatch']) {
  test('quarantine without correction, deletion or retry on '+defect,t=>{
    const f = setup(t);
    const create = f.simulateCreate, project = f.readProject, access = f.readAccess;
    f.simulateCreate = args=>{
      const ack = create(args);
      if (defect==='lost ack') throw Error('lost');
      if (defect==='wrong ack') return {id:'P2'};
      if (defect==='ambiguous') f.rows.push({...f.rows[0],id:'P2'});
      return ack;
    };
    f.readProject = id=>({...project(id),...({
      items:{items:['I1']},repositories:{repositories:['R1']},teams:{teams:['T']},readme:{readme:'text'},
      owner:{owner:{...owner,id:'U2'}},title:{title:'other'},'unknown visibility':{public:null}
    }[defect])});
    f.readAccess = id=>({...access(id),...({
      'access unavailable':{complete:false},collaborators:{collaborators:['U2']},inherited:{inherited:['org']},
      'team grant':{teams:['T']},'public mismatch':{anonymousRead:true}
    }[defect])});
    const c = f.begin();
    assert.deepEqual(c.execute(f.approve(c.review)),{synthetic:true,state:'QUARANTINED',allowData:false,allowRetry:false});
    assert.deepEqual(f.events.slice(1),[['project','P1'],['access','P1']]);
    f.rows = [];
    const next = f.begin();
    assert.throws(()=>next.execute(f.approve(next.review)),/EEXIST/);
    assert.equal(f.events.filter(([name])=>name==='create').length,1);
  });
}

for (const fault of ['listAll','readProject','readAccess']) {
  test('preserve available exposure evidence when '+fault+' fails',t=>{
    const f = setup(t);
    f.public = true;
    const create = f.simulateCreate;
    f.simulateCreate = args=>{
      const ack = create(args);
      f[fault] = ()=>{throw Error('unavailable');};
      return ack;
    };
    const c = f.begin();
    assert.equal(c.execute(f.approve(c.review)).state,'QUARANTINED');
    const file = readdirSync(f.directory).find(name=>name.endsWith('.result'));
    const {observations} = JSON.parse(readFileSync(join(f.directory,file),'utf8'));
    assert.deepEqual(observations,{visibility:fault==='readProject'?'unknown':'public',
      anonymousRead:fault==='readAccess'?null:true});
  });
}

for (const event of ['simulateCreate','readProject','readAccess']) {
  for (const clock of [99,60100]) test('clock '+clock+' at '+event+' retains exposure evidence only',t=>{
    const f = setup(t);
    f.public = true;
    const original = f[event];
    f[event] = args=>{
      const result = original(args);
      f.clock = clock;
      return result;
    };
    const c = f.begin();
    assert.equal(c.execute(f.approve(c.review)).state,'QUARANTINED');
    assert.deepEqual(f.events.slice(1),[['project','P1'],['access','P1']]);
    const file = readdirSync(f.directory).find(name=>name.endsWith('.result'));
    assert.equal(JSON.parse(readFileSync(join(f.directory,file),'utf8')).observations.visibility,'public');
  });
}

test('reject production, personal, mismatched or broader organization scope',t=>{
  const f = setup(t);
  for (const change of [{id:'OTHER'},{login:'other'},{type:'User'}]) {
    assert.throws(()=>disposableReview({owner:{...owner,...change}},f));
  }
  for (const delta of [{complete:false},{isolated:false},{credentialOrganizations:[owner.id,'other']},
    {projectCreationAllowed:false},{basePermission:'READ'}]) {
    assert.throws(()=>disposableReview({owner},{...f,readPolicy:()=>({...f.readPolicy(),...delta})}));
  }
  for (const delta of [{owners:['other']},{owners:[principal,'other']},{members:[principal,'other']},
    {outsideCollaborators:['other']},{teamGrants:['t']},{inherited:['x']},{complete:false}]) {
    assert.throws(()=>disposableReview({owner},{...f,readOrgAccess:()=>({...f.readOrgAccess(),...delta})}));
  }
  assert.deepEqual(f.events,[]);
});

test('recovery, issue admission and stale owner decisions never authorize project creation',t=>{
  const f = setup(t);
  for (const delta of [{operation:'gh_issue_create'},{purpose:'recovery'},{principal:'other'},
    {challenge:'prior'},{expires:100}]) {
    assert.throws(()=>disposableReview({owner},{...f,
      reviewedScope:scope=>({...f.reviewedScope(scope),...delta})}));
  }
  for (const delta of [{operation:'gh_issue_create'},{purpose:'recovery'},
    {principal:'other'},{auditId:'previous'}]) {
    const c = f.begin();
    assert.throws(()=>c.execute(f.approve(c.review,delta)));
  }
  const c = f.begin();
  assert.equal(f.consumeProjectAdmission(c.review),true);
  assert.throws(()=>c.execute(f.approve(c.review)));
  assert.deepEqual(f.events,[]);
});

test('policy drift during admission or after creation never qualifies',t=>{
  for (const phase of ['admission','create']) {
    const f = setup(t);
    const c = f.begin();
    const action = phase==='admission'?'consumeProjectAdmission':'simulateCreate';
    const original = f[action];
    f[action] = arg=>{
      const out = original(arg);
      f.readPolicy = ()=>({complete:false});
      return out;
    };
    assert.equal(c.execute(f.approve(c.review)).state,'QUARANTINED');
    assert.equal(f.events.length,phase==='admission'?0:3);
  }
});

test('effective project admins and base permission must match independently',t=>{
  for (const delta of [{admins:[principal,'second']},{admins:[]},{basePermission:'READ'}]) {
    const f = setup(t), read = f.readAccess;
    f.readAccess = id=>({...read(id),...delta});
    const c = f.begin();
    assert.equal(c.execute(f.approve(c.review)).state,'QUARANTINED');
  }
});

for (const fault of ['claim file','claim directory','result file','result directory','late result','rollback']) {
  test('journal boundary '+fault,t=>{
    const f = setup(t), c = f.begin();
    const sync = fs.fsyncSync;
    let n = 0;
    fs.fsyncSync = fd=>{
      sync(fd);
      n++;
      if ((fault==='claim file' && n===1) || (fault==='result file' && n===3)) {
        fs.fchmodSync(fd,0o644);
      }
      if ((fault==='claim directory' && n===2) || (fault==='result directory' && n===4)) {
        const old = f.directory+'-old';
        fs.renameSync(f.directory,old);
        t.after(()=>rmSync(old,{recursive:true,force:true}));
        fs.mkdirSync(f.directory,{mode:0o700});
      }
      if (n===4 && fault==='late result') f.clock = 60100;
      if (n===4 && fault==='rollback') f.clock = 99;
    };
    syncBuiltinESMExports();
    try {
      const run = ()=>c.execute(f.approve(c.review));
      if (fault==='late result'||fault==='rollback') assert.equal(run().state,'QUARANTINED');
      else assert.throws(run);
      assert.equal(f.events.length,fault.startsWith('claim')?0:3);
      assert.throws(run);
      if (fault.endsWith('directory')) {
        f.rows = [];
        assert.throws(()=>f.begin());
      }
    } finally {
      fs.fsyncSync = sync;
      syncBuiltinESMExports();
    }
  });
}

for (const phase of ['claim','result']) test('last clock callback swaps '+phase+' entry',t=>{
  const f = setup(t);
  const c = f.begin();
  f.now = ()=>{
    const names = readdirSync(f.directory);
    if (names.length===(phase==='claim'?1:2)) {
      const file = join(f.directory,names.find(name=>name.endsWith('.result')===(phase==='result')));
      fs.renameSync(file,file+'.old');
      fs.writeFileSync(file,'{}',{mode:0o600});
    }
    return f.clock;
  };
  assert.throws(()=>c.execute(f.approve(c.review)));
  assert.equal(f.events.length,phase==='claim'?0:3);
});

for (const phase of ['claim','final claim','result']) {
  for (const mutation of ['{}','same size','oversize','append']) {
    test('same-inode '+phase+' overwrite '+mutation+' fails closed',t=>{
      const f = setup(t);
      f.public = mutation==='same size';
      const c = f.begin();
      let mutated = false;
      f.now = ()=>{
        const names = readdirSync(f.directory);
        if (!mutated && names.length===(phase==='claim'?1:2)) {
          const file = join(f.directory,names.find(name=>name.endsWith('.result')===(phase==='result')));
          const {ino,mode,size} = fs.lstatSync(file);
          if (mutation==='append') fs.appendFileSync(file,' ');
          else fs.writeFileSync(file,mutation==='{}'?'{}':Buffer.alloc(mutation==='oversize'?8192:size,65));
          const after = fs.lstatSync(file);
          assert.equal(ino,after.ino);
          assert.equal(mode,after.mode);
          mutated = true;
        }
        return f.clock;
      };
      assert.throws(()=>c.execute(f.approve(c.review)),/disposable creation refused/);
      assert.equal(mutated,true);
      assert.equal(f.events.length,phase==='claim'?0:3);
      f.rows = [];
      const retry = f.begin();
      assert.throws(()=>retry.execute(f.approve(retry.review)),/EEXIST/);
      assert.equal(f.events.length,phase==='claim'?0:3);
    });
  }
}
