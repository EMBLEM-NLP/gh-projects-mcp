// Synthetic only. No GitHub transport, production registration, or data writer.
// The fixture host is synchronous. A live host would require separate review.
import { randomUUID, createHash } from 'node:crypto';
import { readSync, constants, fstatSync, lstatSync, openSync, fsyncSync, closeSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual as equal } from 'node:util';

// Literal fake identities only. No fallback to a viewer, personal account,
// production organization or an owner supplied by a client.
const owner = Object.freeze({id:'ORG_FIXTURE',login:'isolated-fixture',type:'Organization'});
const principal = 'SOLE_FIXTURE_OWNER';
const purpose = 'isolated-org-empty-project-v1';
const operation = 'gh_project_create';
const title = 'Disposable qualification project';
const fold = s => s.normalize('NFKC').trim().replace(/\s+/gu, ' ').toUpperCase();
const digest = v => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const valid = id => typeof id === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(id);
function check(ok) {
  if (!ok) throw Error('disposable creation refused');
}

// Persist before dispatch. A partial claim, crash or missing terminal record
// leaves this same owner/title permanently spent across reviews and processes.
function privateDirectory(directory) {
  const stat = lstatSync(directory);
  check(resolve(directory) === directory && stat.isDirectory() && stat.uid === process.geteuid() &&
    (stat.mode & 0o7777) === 0o700);
  return [stat.dev,stat.ino];
}
const maxBytes = 1024;
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

// Trusted private ancestors and same-UID processes are assumed. These checks
// detect observable substitutions, not an adversary swapping paths in and out
// between checks or concurrent same-UID writes after the last read.
// No filesystem clock atomicity or power-loss guarantee.
function append(directory, identity, name, body) {
  const expected = JSON.stringify(body);
  const bytes = Buffer.from(expected);
  check(bytes.length > 0 && bytes.length <= maxBytes);
  const hash = sha256(bytes);
  const path = join(directory,name);
  check(equal(privateDirectory(directory),identity));
  const parent = openSync(directory, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
  function verifyParent() {
    const stat = fstatSync(parent);
    check(stat.isDirectory() && stat.uid === process.geteuid() && (stat.mode & 0o7777) === 0o700 &&
      equal([stat.dev,stat.ino],identity) && equal(privateDirectory(directory),identity));
  }
  try {
    verifyParent();
    const file = openSync(path,'wx',0o600);
    try {
      function verifyEntry() {
        verifyParent();
        const stat = fstatSync(file);
        const entry = lstatSync(path);
        check(stat.isFile() && entry.isFile() && stat.uid === process.geteuid() &&
          stat.nlink === 1 && (stat.mode & 0o7777) === 0o600 &&
          stat.dev === entry.dev && stat.ino === entry.ino);
      }
      verifyEntry();
      writeFileSync(file,expected);
      fsyncSync(file);
      verifyEntry();
      fsyncSync(parent);
      verifyEntry();
      const {dev,ino} = fstatSync(file);
      const record = Object.freeze({path,dev,ino,expected,hash});
      confirmEntry(directory,identity,record);
      return record;
    } finally { closeSync(file); }
  } finally { closeSync(parent); }
}

// Only compare with the pre-write in-memory commitment. Never parse, trust
// or rewrite a damaged record. Read at most the expected size plus one byte.
function confirmEntry(directory,identity,record) {
  const expected = Buffer.from(record.expected);
  check(expected.length > 0 && expected.length <= maxBytes);
  function confirmStat(stat) {
    check(stat.isFile() && stat.nlink === 1 && stat.uid === process.geteuid() &&
      (stat.mode & 0o7777) === 0o600 && stat.dev === record.dev &&
      stat.ino === record.ino && stat.size === expected.length);
  }
  function confirmPath() {
    check(equal(privateDirectory(directory),identity));
    confirmStat(lstatSync(record.path));
  }
  confirmPath();
  const file = openSync(record.path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    confirmStat(fstatSync(file));
    const actual = Buffer.alloc(expected.length + 1);
    const count = readSync(file,actual,0,actual.length,0);
    check(count === expected.length);
    const content = actual.subarray(0,count);
    check(sha256(content) === record.hash && content.equals(expected));
    confirmStat(fstatSync(file));
    confirmPath();
  } finally { closeSync(file); }
}

function inventory(raw, owner) {
  const {projects} = raw;
  check(Array.isArray(projects) && equal(raw, {owner, complete:true, total:projects.length, projects}));
  const ids = new Set();
  for (const row of projects) {
    check(valid(row.id) && !ids.has(row.id) && typeof row.title === 'string' &&
      fold(row.title) && equal(row, {id:row.id, title:row.title, ownerId:owner.id}));
    ids.add(row.id);
  }
  return structuredClone(projects);
}

// Trusted, independent fixture sources. The policy and access records are
// exact normalized evidence, not GitHub API field names or inferred defaults.
function verifyOrganization(host) {
  check(equal(host.readPolicy(),{organization:owner, complete:true, isolated:true,
    credentialOrganizations:[owner.id], projectCreationAllowed:true, basePermission:'NONE'}));
  check(equal(host.readOrgAccess(),{organization:owner, complete:true, owners:[principal],
    members:[principal], outsideCollaborators:[], teamGrants:[], inherited:[]}));
}

// Always reconcile via independent inventory even on lost or malformed ack.
// Neither read ever grants authority for another write.
function reconcile(host, owner, before, ack, observations, sample) {
  // Prefer a unique new inventory match. If inventory fails, a new ack ID
  // supports observation only, never qualification by itself.
  let after, matches;
  try {
    after = inventory(host.listAll(), owner);
    sample();
    matches = after.filter(row => fold(row.title) === fold(title));
  } catch { /* keep incomplete inventory unqualified */ }
  const id = matches?.length === 1 ? matches[0].id : ack?.id;
  check(valid(id) && !before.some(row => row.id === id));
  let project, access;
  try {
    project = host.readProject(id);
    sample();
    if (project.id === id && equal(project.owner,owner) && project.title === title &&
        typeof project.public === 'boolean') observations.visibility = project.public ? 'public' : 'private';
  } catch { /* still attempt separate access read */ }
  try {
    access = host.readAccess(id);
    sample();
    if (access.id === id && access.ownerId === owner.id && typeof access.anonymousRead === 'boolean') {
      observations.anonymousRead = access.anonymousRead;
    }
  } catch { /* access remains unknown */ }
  check(matches?.length === 1 && equal(ack,{id}) && matches[0].title === title &&
    equal(after.filter(row => row.id !== id),before));
  check(typeof project.public === 'boolean' && equal(project, {
    id, owner, title, public:project.public, closed:false, items:[], repositories:[],
    teams:[], readme:null, shortDescription:null, complete:true
  }));
  check(equal(access,{id, complete:true, ownerId:owner.id, collaborators:[],
    teams:[], inherited:[], basePermission:'NONE', admins:[principal], anonymousRead:project.public}));
  return project.public ? 'PUBLIC_EXPOSED' : 'PRIVATE_OBSERVED';
}

export function disposableReview(request, host) {
  check(equal(request,{owner}));
  const {id} = owner;
  const challenge = randomUUID();
  const scope = Object.freeze({operation,purpose,challenge,owner,principal,title});
  verifyOrganization(host);
  const before = inventory(host.listAll(),owner);
  check(!before.some(row => fold(row.title) === fold(title)));
  const issued = host.now();
  check(Number.isSafeInteger(issued) && issued >= 0 && Number.isSafeInteger(issued+60000));
  const admission = host.reviewedScope(scope);
  check(valid(admission.auditId) && equal(admission, {...scope, auditId:admission.auditId,
    approvedScope:true, issued, expires:issued+60000}));
  const review = Object.freeze({
    ...scope, synthetic:true, auditId:admission.auditId,
    count:1, baseline:digest(before), issued, expires:issued+60000,
    warning:'The organization, title and empty project may be visible to everyone indefinitely. No cleanup is included.',
    restrictions:'No repository, items, team grants, data additions, visibility edits, deletion or retry.'
  });
  const key = digest(['disposable-v1',id,fold(title)]);
  const directory = host.directory;
  const identity = privateDirectory(directory);
  // A trusted host must persist this pin separately and never automatically
  // enroll a replacement directory after an ambiguous outcome.
  check(equal(identity,host.pinnedDirectory));
  let used = false;
  let last = issued;
  // Read-only observations are still needed on late or rolled-back clocks.
  let timely = true;
  function sample() {
    try {
      const now = host.now();
      check(Number.isSafeInteger(now) && now >= last && now < review.expires);
      last = now;
    } catch { timely = false; }
  }
  function recheck() {
    verifyOrganization(host);
    check(equal(inventory(host.listAll(),owner),before));
    check(equal(privateDirectory(directory),identity));
    sample();
    check(timely);
  }
  function execute(decision) {
    check(!used);
    used = true;
    check(equal(host.verifyOwner(decision,review), {
      operation,purpose,principal,auditId:review.auditId,challenge,ownerId:id,
      approveOneCreate:true,acceptPublicExposure:true
    }));
    recheck();
    check(host.consumeProjectAdmission(review) === true);
    sample();
    check(timely);
    const claim = append(directory,identity,key,{review:digest(review),state:'CLAIMED'});
    let state = 'QUARANTINED';
    const observations = {visibility:'unknown',anonymousRead:null};
    try {
      const simulateCreate = host.simulateCreate.bind(host);
      recheck();
      check(equal(privateDirectory(directory),identity));
      confirmEntry(directory,identity,claim);
      let ack;
      try { ack = simulateCreate(Object.freeze({ownerId:id,title})); }
      catch { /* uncertain outcome requires read-only reconciliation */ }
      sample();
      const observed = reconcile(host,owner,before,ack,observations,sample);
      sample();
      verifyOrganization(host);
      sample();
      if (timely) state = observed;
    } catch { /* retain claim even if independent reads fail */ }
    // Observations alone never qualify the operation. Even a fully written
    // result is provisional until fsync, identity and deadline rechecks pass.
    // The synthetic return is the only decision. Files cannot authorize reuse.
    const resultEntry = append(directory,identity,key+'.result',{observations,review:digest(review)});
    sample();
    check(equal(privateDirectory(directory),identity));
    confirmEntry(directory,identity,claim);
    confirmEntry(directory,identity,resultEntry);
    if (!timely) state = 'QUARANTINED';
    return Object.freeze({synthetic:true,state,allowData:false,allowRetry:false});
  }
  return {review,execute};
}
