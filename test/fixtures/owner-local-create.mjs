// Offline owner-local candidate only. No transport, credential source, route,
// production identities or signer. Never grant via a recovery or issue session.
import { createHash, createPublicKey, randomUUID } from 'node:crypto';
import { isDeepStrictEqual as equal } from 'node:util';
import { createOperatorDecisionVerifier } from '../../lib/operator-decision-verifier.mjs';
import { disposableReview } from './disposable-project-create.mjs';

const org = Object.freeze({id:'ORG_FIXTURE',login:'isolated-fixture',type:'Organization'});
const principal = 'SOLE_FIXTURE_OWNER';
const title = 'Disposable qualification project';
const purpose = 'isolated-org-empty-project-v1';
const operation = 'gh_project_create';
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
function check(ok) { if (!ok) throw Error('project evidence refused'); }
export function liveAdapter() { throw Error('locked: no reviewed live effective-access source'); }

export const documents = Object.freeze({
  create:'mutation EmptyProject($input:CreateProjectV2Input!){createProjectV2(input:$input){projectV2{id}}}',
  list:'query OwnerInventory($id:ID!){node(id:$id){... on Organization{id login projectsV2(first:100){totalCount pageInfo{hasNextPage} nodes{id title}}}}}',
  read:`query EmptyRead($id:ID!){node(id:$id){... on ProjectV2{
    id title owner{... on Organization{id login}} public closed readme shortDescription
    items(first:1 archivedStates:[ARCHIVED,NOT_ARCHIVED]){totalCount nodes{id} pageInfo{hasNextPage}}
    repositories(first:1){totalCount nodes{id} pageInfo{hasNextPage}}
    teams(first:1){totalCount nodes{id} pageInfo{hasNextPage}}
  }}}`
});
const variables = Object.freeze({input:Object.freeze({ownerId:org.id,title})});
const empty = {totalCount:0,nodes:[],pageInfo:{hasNextPage:false}};

// All responses are normalized synchronous fake data. Partial GraphQL errors,
// pagination and redacted rows fail closed. No automatic pagination or retries.
function inventory(response) {
  const {nodes} = response.data.node.projectsV2;
  check(Array.isArray(nodes) && nodes.length<=100 && equal(response,{data:{node:{
    id:org.id,login:org.login,projectsV2:{totalCount:nodes.length,pageInfo:{hasNextPage:false},nodes}
  }}}));
  const projects = nodes.map(row=>{
    const {id,title} = row;
    check(equal(row,{id,title}));
    return {id,title,ownerId:org.id};
  });
  return {owner:org,complete:true,total:projects.length,projects};
}

function readProject(response,id) {
  const node = response.data.node;
  const owner = {id:org.id,login:org.login};
  const visible = node.public;
  check(node.id===id && node.title===title && equal(node.owner,owner) &&
    typeof visible==='boolean');
  const complete = equal(response,{data:{node:{id,title,owner,public:visible,
    closed:false,readme:null,shortDescription:null,items:empty,repositories:empty,teams:empty}}});
  // Preserve an attributable public observation even if collateral checks fail.
  // Incomplete evidence cannot prove privacy or satisfy the exact empty shape.
  if (!complete) {
    check(visible===true);
    return {id,title,owner:org,public:true,complete:false};
  }
  return {id,title,owner:org,public:visible,closed:false,readme:null,
    shortDescription:null,items:[],repositories:[],teams:[],complete:true};
}

// Independently provisioned synthetic audit and decision verifiers. The host
// must observe evidence itself. Signing an echoed expectation is insufficient.
export function prepareSyntheticAdapter(host) {
  const instance = randomUUID();
  const {now, directory, pinnedDirectory, auditKey, ownerKey, observe, read, simulate, consume} = host;
  const keyBytes = pem=>createPublicKey(pem).export({format:'der',type:'spki'});
  check(!keyBytes(auditKey).equals(keyBytes(ownerKey)));
  const issuedAt = now();
  let expiresAt = issuedAt+60000;
  let start;
  let last = issuedAt;
  function clock() {
    const time = now();
    check(Number.isSafeInteger(time) && time>=last);
    last=time;
    return time;
  }
  const verifier = (publicKey,audience,keyId)=>createOperatorDecisionVerifier({
    trustedKeys:[{keyId,publicKey,principal,audience}], now:clock
  });
  const auditAudience = purpose+'/observation';
  const approveAudience = purpose+'/owner';
  const verifyEvidence = verifier(auditKey,auditAudience,'audit');
  const verifyDecision = verifier(ownerKey,approveAudience,'owner');
  const scope = Object.freeze({org,principal,operation,purpose,title,instance});
  const manifest = hash([scope,documents,variables]);
  function evidence(kind,subject) {
    const request = Object.freeze({kind,subject,instance,manifest,id:randomUUID(),reviewStart:start??null,
      issuedAt:clock(),expiresAt,principal,audience:auditAudience});
    const {value,receipt} = structuredClone(observe(request));
    const digest = hash([request,value]);
    check(verifyEvidence(receipt,{...request,digest}) && last-receipt.decidedAt<=5000);
    return value;
  }
  let decision;
  let preparedAt;
  const adapter = {
    now:()=>{
      const t = clock();
      if (start===undefined) {
        check(t-issuedAt<=5000);
        start=t;
        expiresAt=t+60000;
      }
      return t;
    },directory,pinnedDirectory,
    readPolicy(){
      const {policy,...facts} = evidence('organization-policy',org.id);
      check(equal(facts,{projectsWrite:true,grantActive:true,noPendingInvitations:true,
        noPendingCollaborators:true,allProjectsVisible:true,accessObserverAvailable:true}));
      return policy;
    },
    readOrgAccess:()=>evidence('membership',org.id),
    listAll:()=>inventory(structuredClone(read(documents.list,{id:org.id}))),
    reviewedScope(target) {
      const approval = evidence('fresh-project-admission',target);
      check(approval.auditId===instance && approval.issued===start && approval.expires===expiresAt);
      return approval;
    },
    verifyOwner(receipt,review) {
      check(decision && verifyDecision(structuredClone(receipt),decision));
      return {operation,purpose,principal,auditId:instance,challenge:review.challenge,
        ownerId:org.id,approveOneCreate:true,acceptPublicExposure:true};
    },
    consumeProjectAdmission:review=>consume(instance,review.challenge,decision.digest)===true,
    simulateCreate(args) {
      check(equal(args,variables.input));
      const response = structuredClone(simulate(documents.create,variables));
      const {id} = response.data.createProjectV2.projectV2;
      check(equal(response,{data:{createProjectV2:{projectV2:{id}}}}));
      return {id};
    },
    readProject:id=>readProject(structuredClone(read(documents.read,{id})),id),
    // No GraphQL fallback. Requires a separate, project-specific observation.
    readAccess:id=>evidence('effective-project-access',id)
  };
  const {review,execute} = disposableReview({owner:org},adapter);
  check(review.issued===start && review.expires===expiresAt);
  const display = Object.freeze({review,manifest,acceptPublicExposure:true,approveOneCreate:true});
  preparedAt=clock();
  check(preparedAt<expiresAt);
  decision = Object.freeze({id:review.challenge,instance,principal,audience:approveAudience,
    issuedAt:preparedAt,expiresAt,digest:hash(display)});
  return Object.freeze({display,decision,execute});
}
