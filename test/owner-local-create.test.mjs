import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync, lstatSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildSchema,parse,validate } from 'graphql';
import { operatorDecisionBytes } from '../lib/operator-decision-verifier.mjs';
import { documents, liveAdapter, prepareSyntheticAdapter } from './fixtures/owner-local-create.mjs';

const org = {id:'ORG_FIXTURE',login:'isolated-fixture',type:'Organization'};
const principal = 'SOLE_FIXTURE_OWNER';
const title = 'Disposable qualification project';
const empty = {totalCount:0,pageInfo:{hasNextPage:false},nodes:[]};
const hash = v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
// Ephemeral, process-only fixture keys. No deployed key access.
const audit = generateKeyPairSync('ed25519');
const owner = generateKeyPairSync('ed25519');
const pub = pair=>pair.publicKey.export({type:'spki',format:'pem'});
function signed(key,keyId,c,time,delta={}) {
  const r = {version:1,keyId,decision:'approve',principal,audience:c.audience,challengeId:c.id,
    instance:c.instance,digest:c.digest,decidedAt:time,expiresAt:c.expiresAt,...delta};
  return {...r,signature:sign(null,operatorDecisionBytes(r),key.privateKey).toString('base64url')};
}
function setup(t) {
  const directory=mkdtempSync(join(tmpdir(),'org-owner-adapter-'));
  t.after(()=>rmSync(directory,{recursive:true,force:true}));
  const {dev,ino}=lstatSync(directory);
  const f={time:100,rows:[],writes:[],reads:[],visible:false,used:false,accessReads:0};
  const h={directory,pinnedDirectory:[dev,ino],auditKey:pub(audit),ownerKey:pub(owner),
    now:()=>f.time,
    observe:r=>{
      let value;
      if(r.kind==='organization-policy') value={
        projectsWrite:true,grantActive:true,noPendingInvitations:true,noPendingCollaborators:true,
        allProjectsVisible:true,accessObserverAvailable:true,policy:{organization:org,complete:true,
          isolated:true,credentialOrganizations:[org.id],projectCreationAllowed:true,basePermission:'NONE'}};
      if(r.kind==='membership') value={organization:org,complete:true,owners:[principal],members:[principal],
        outsideCollaborators:[],teamGrants:[],inherited:[]};
      if(r.kind==='fresh-project-admission') value={...r.subject,auditId:r.instance,
        approvedScope:true,issued:r.reviewStart,expires:r.expiresAt};
      if(r.kind==='effective-project-access') {
        f.accessReads++;
        value={id:r.subject,complete:true,ownerId:org.id,teams:[],collaborators:[],inherited:[],
          basePermission:'NONE',admins:[principal],anonymousRead:f.visible};
      }
      f.change?.(r.kind,value);
      const receipt=signed(audit,'audit',{...r,digest:hash([r,value])},f.time);
      return {value,receipt};
    },
    consume:()=>{if(f.used)return false;f.used=true;return true;},
    read:(doc,{id})=>{
      f.reads.push(doc);
      if(doc===documents.list) {
        assert.equal(id,org.id);
        return {data:{node:{id,login:org.login,projectsV2:{nodes:f.rows,
          totalCount:f.rows.length,pageInfo:{hasNextPage:!!f.partial}}}}};
      }
      assert.equal(doc,documents.read);
      return {data:{node:{id,owner:{id:org.id,login:org.login},title,public:f.visible,closed:false,
        readme:null,shortDescription:null,teams:empty,repositories:empty,items:empty,...f.override}}};
    },
    simulate:(doc,vars)=>{
      f.writes.push([doc,vars]);
      f.rows.push({id:'P1',title});
      return {data:{createProjectV2:{projectV2:{id:'P1'}}}};
    }
  };
  f.host=h;
  f.prepare=()=>prepareSyntheticAdapter(h);
  f.approve=(c,delta)=>signed(owner,'owner',c.decision,f.time,delta);
  return f;
}

test('native documents validate against the pinned schema and live adapter stays locked',()=>{
  const schema=buildSchema(readFileSync('node_modules/@octokit/graphql-schema/schema.graphql','utf8'));
  for (const doc of Object.values(documents)) assert.deepEqual(validate(schema,parse(doc)),[]);
  assert.deepEqual(parse(documents.create).definitions.map(d=>d.selectionSet.selections.map(s=>s.name.value)),
    [['createProjectV2']]);
  assert.match(documents.read,/ARCHIVED,NOT_ARCHIVED/);
  assert.throws(liveAdapter,/locked/);
});
for(const visible of [false,true]) test('one approved empty creation and independent access read, public='+visible,t=>{
  const f=setup(t);
  f.visible=visible;
  const c=f.prepare();
  assert.match(c.display.review.warning,/visible to everyone indefinitely/);
  const r=f.approve(c);
  assert.deepEqual(c.execute(r),{synthetic:true,state:visible?'PUBLIC_EXPOSED':'PRIVATE_OBSERVED',
    allowData:false,allowRetry:false});
  assert.throws(()=>c.execute(r));
  assert.deepEqual(f.writes,[[documents.create,{input:{ownerId:org.id,title}}]]);
  assert.equal(f.accessReads,1);
  assert.ok(f.reads.includes(documents.read));
});
for(const kind of ['deny','wrong signer','expired','issue','recovery','swapped','warning','used','rollback']) {
  test('no dispatch on '+kind,t=>{
    const f=setup(t),c=f.prepare();
    const r=kind==='wrong signer'?signed(audit,'owner',c.decision,f.time):
      kind==='swapped'?f.approve(f.prepare()):f.approve(c,({
        deny:{decision:'deny'},issue:{audience:'gh_issue_create'},recovery:{instance:'recovery'},
        warning:{digest:hash({...c.display,acceptPublicExposure:false})}
      })[kind]);
    if(kind==='expired')f.time+=60000;
    if(kind==='rollback')f.time--;
    if(kind==='used')f.used=true;
    assert.throws(()=>c.execute(r));
    assert.throws(()=>c.execute(f.approve(c)));
    assert.equal(f.writes.length,0);
  });
}
for(const kind of ['WRITE','unobserved','grant','member','duplicate','partial','unsigned','other scope']) {
  test('precondition failure '+kind,t=>{
    const f=setup(t);
    if(kind==='partial')f.partial=true;
    if(kind==='duplicate')f.rows.push({id:'P0',title:title.toUpperCase()});
    if(kind==='unsigned')f.host.observe=()=>({value:{},receipt:null});
    f.change=(name,v)=>{
      if(name==='organization-policy'){
        if(kind==='WRITE')v.policy.basePermission='WRITE';
        if(kind==='unobserved')v.accessObserverAvailable=false;
        if(kind==='grant')v.projectsWrite=false;
      }
      if(name==='membership' && kind==='member')v.members.push('another');
      if(name==='fresh-project-admission' && kind==='other scope')v.operation='gh_issue_create';
    };
    assert.throws(f.prepare);
    assert.equal(f.writes.length,0);
  });
}
for(const kind of ['late','lost','errors','wrong id','access','base','unknown','items','links','visibility']) {
  test('quarantine with no follow-up write on '+kind,t=>{
    const f=setup(t), simulate=f.host.simulate;
    f.host.simulate=(...args)=>{
      const ack=simulate(...args);
      if(kind==='late')f.time+=60001;
      if(kind==='lost')throw Error('lost');
      if(kind==='errors')ack.errors=[{message:'partial'}];
      if(kind==='wrong id')ack.data.createProjectV2.projectV2.id='other';
      return ack;
    };
    f.change=(name,v)=>{
      if(name!=='effective-project-access')return;
      if(kind==='access')v.teams=['unexpected'];
      if(kind==='base')v.basePermission='WRITE';
      if(kind==='unknown')throw Error('unknown');
      if(kind==='visibility')v.anonymousRead=true;
    };
    if(kind==='items')f.override={items:{...empty,totalCount:1}};
    if(kind==='links')f.override={repositories:{...empty,totalCount:1}};
    const c=f.prepare();
    assert.deepEqual(c.execute(f.approve(c)),{synthetic:true,state:'QUARANTINED',allowData:false,allowRetry:false});
    assert.equal(f.writes.length,1);
    assert.equal(f.accessReads,1);
    assert.ok(f.reads.includes(documents.read));
  });
}

test('owner and observer cannot share the same key under alternate PEM formatting',t=>{
  const f=setup(t);
  f.host.auditKey=f.host.ownerKey+'\n';
  assert.throws(f.prepare);
});
for(const kind of ['stale','replay','modified','policy drift','consumption drift','review expired']) {
  test('signed audit boundary '+kind,t=>{
    const f=setup(t),observe=f.host.observe;
    let initial;
    f.host.observe=r=>{
      const signedResult=observe(r);
      if(kind==='stale')f.time+=5001;
      if(kind==='modified')signedResult.value.extra=true;
      if(kind==='review expired' && r.kind==='fresh-project-admission')f.time+=60000;
      if(r.kind==='organization-policy'){
        if(kind==='replay' && initial)return initial;
        initial=signedResult;
      }
      return signedResult;
    };
    if(['stale','modified','review expired'].includes(kind))assert.throws(f.prepare);
    else {
      const c=f.prepare();
      f.change=(name,value)=>{
        if(name==='organization-policy' && (kind==='policy drift'||f.used))value.policy.basePermission='WRITE';
      };
      if(kind==='consumption drift')assert.equal(c.execute(f.approve(c)).state,'QUARANTINED');
      else assert.throws(()=>c.execute(f.approve(c)));
    }
    assert.equal(f.writes.length,0);
  });
}
test('signed host handles nonconstant clocks without reusing previous observations',t=>{
  const f=setup(t);
  f.host.now=()=>++f.time;
  const c=f.prepare();
  assert.equal(c.execute(f.approve(c)).state,'PRIVATE_OBSERVED');
  assert.equal(f.writes.length,1);
});
test('a fresh session cannot repeat an uncertain durable intent with stale inventory',t=>{
  const f=setup(t),simulate=f.host.simulate;
  f.host.simulate=(...args)=>{simulate(...args);throw Error('lost');};
  const first=f.prepare();
  assert.equal(first.execute(f.approve(first)).state,'QUARANTINED');
  f.rows=[];
  f.used=false;
  const next=f.prepare();
  assert.throws(()=>next.execute(f.approve(next)),/EEXIST/);
  assert.equal(f.writes.length,1);
});

for (const [fault,override] of Object.entries({
  item:{items:{...empty,totalCount:1}}, team:{teams:{...empty,totalCount:1}},
  repository:{repositories:{...empty,totalCount:1}}, description:{shortDescription:'unrelated'},
  readme:{readme:'unrelated'}, closed:{closed:true}, partial:{items:null}
})) {
  for (const unavailable of [true,false]) test('retain public exposure on '+fault+' drift, access unavailable='+unavailable,t=>{
    const f=setup(t);
    f.visible=true;
    f.override=override;
    f.change=kind=>{
      if (unavailable && kind==='effective-project-access') throw Error('unknown');
    };
    const c=f.prepare();
    assert.deepEqual(c.execute(f.approve(c)),{synthetic:true,state:'QUARANTINED',allowData:false,allowRetry:false});
    const file=readdirSync(f.host.directory).find(name=>name.endsWith('.result'));
    const journal=JSON.parse(readFileSync(join(f.host.directory,file),'utf8'));
    assert.deepEqual(journal.observations,{visibility:'public',anonymousRead:unavailable?null:true});
    assert.equal(f.accessReads,1);
    assert.equal(f.writes.length,1);
    assert.throws(()=>c.execute(f.approve(c)));
  });
}

for (const [fault,override] of Object.entries({
  id:{id:'other'}, title:{title:'other'}, ownerId:{owner:{id:'other',login:org.login}},
  ownerLogin:{owner:{id:org.id,login:'other'}}, visibility:{public:'true'}
})) test('unbound project cannot supply visibility on '+fault,t=>{
  const f=setup(t);
  f.visible=true;
  f.override=override;
  f.change=kind=>{if(kind==='effective-project-access')throw Error('unknown');};
  const c=f.prepare();
  assert.equal(c.execute(f.approve(c)).state,'QUARANTINED');
  const file=readdirSync(f.host.directory).find(name=>name.endsWith('.result'));
  const journal=JSON.parse(readFileSync(join(f.host.directory,file),'utf8'));
  assert.deepEqual(journal.observations,{visibility:'unknown',anonymousRead:null});
});

for (const visible of [true,false]) test('partial GraphQL response cannot qualify, public='+visible,t=>{
  const f=setup(t);
  f.visible=visible;
  const read=f.host.read;
  f.host.read=(doc,args)=>{
    const response=read(doc,args);
    if(doc===documents.read)response.errors=[{message:'partial',path:['node','items']}];
    return response;
  };
  f.change=kind=>{if(kind==='effective-project-access')throw Error('unknown');};
  const c=f.prepare();
  assert.equal(c.execute(f.approve(c)).state,'QUARANTINED');
  const file=readdirSync(f.host.directory).find(name=>name.endsWith('.result'));
  const journal=JSON.parse(readFileSync(join(f.host.directory,file),'utf8'));
  assert.deepEqual(journal.observations,{visibility:visible?'public':'unknown',anonymousRead:null});
  assert.equal(f.writes.length,1);
});
