// Pure indexing only. No trust decision or artifact acquisition.
import { createHash } from 'node:crypto';
import { types } from 'node:util';

const files = {
  source: ['archive', 'inventory', 'toolContract', 'packageJson'],
  lockProjections: ['rootLock', 'rootFullSbom', 'rootProductionSbom',
    'mobileLock', 'mobileSbom', 'codeModeLock', 'codeModeSbom'],
  shippedNpm: ['tarball', 'inventory', 'sbom'],
  shippedOci: ['platformManifest', 'inventory', 'applicationSbom', 'osSbom'],
};
const checks = [
  'independentNegativeTests', 'reproducibleBuild', 'reviewerAuthority',
  'distributorAuthority', 'ownerAuthority', 'drift', 'revocation', 'rollback',
  'localCodex', 'managedCodexCloud', 'iosSafari', 'windowsEdge',
];
const actions = ['actions/checkout', 'actions/setup-node', 'actions/upload-artifact'];
const gitId = /^[a-f0-9]{40}$/;
const sha = /^[a-f0-9]{64}$/;
const version = /^(?:0|[1-9]\d{0,5})(?:\.(?:0|[1-9]\d{0,5})){2}$/;

function requireValue(ok) {
  if (!ok) throw new TypeError('Invalid or incomplete unsigned evidence');
}

// Copy only own enumerable data descriptors. Never invoke input methods.
function record(value, keys) {
  requireValue(value !== null && typeof value === 'object' && !types.isProxy(value));
  const proto = Object.getPrototypeOf(value);
  requireValue((proto === Object.prototype || proto === null) && Reflect.ownKeys(value).length === keys.length);
  return Object.fromEntries(keys.map(key => {
    const d = Object.getOwnPropertyDescriptor(value, key);
    requireValue(d?.enumerable && Object.hasOwn(d, 'value'));
    return [key, d.value];
  }));
}

function pin(value, pattern) {
  requireValue(typeof value === 'string' && pattern.test(value) && !/^0+$/.test(value));
  return value;
}

function digest(input) {
  const { bytes, expectedSha256 } = record(input, ['bytes', 'expectedSha256']);
  requireValue(!types.isProxy(bytes) && types.isArrayBuffer(bytes) &&
    Object.getPrototypeOf(bytes) === ArrayBuffer.prototype && Reflect.ownKeys(bytes).length === 0 &&
    !bytes.resizable && bytes.byteLength > 0);
  const sha256 = createHash('sha256').update(new Uint8Array(bytes)).digest('hex');
  const reference = expectedSha256 === null ? 'UNKNOWN' :
    pin(expectedSha256, sha) === sha256 ? 'DECLARED_MATCH' : 'STALE';
  return { byteLength: bytes.byteLength, sha256, expectedSha256, reference };
}

// Output contains only fixed ASCII keys, constrained strings, byte counts and null.
function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  return '{' + Object.keys(value).sort().map(key =>
    JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
}

export function unsignedReleaseEvidence(input) {
  const { candidate, artifacts, receipts } = record(input, ['candidate', 'artifacts', 'receipts']);
  const c = record(candidate, ['commit', 'tree', 'node', 'npm', 'platform', 'baseImageDigest', 'actions']);
  pin(c.commit, gitId);
  pin(c.tree, gitId);
  pin(c.node, version);
  pin(c.npm, version);
  requireValue(['linux/amd64', 'linux/arm64'].includes(c.platform));
  pin(c.baseImageDigest, /^sha256:(?!0{64}$)[a-f0-9]{64}$/);
  c.actions = record(c.actions, actions);
  for (const key of actions) pin(c.actions[key], gitId);

  const groups = record(artifacts, Object.keys(files));
  for (const [group, names] of Object.entries(files)) {
    const entries = record(groups[group], names);
    for (const name of names) entries[name] = digest(entries[name]);
    groups[group] = entries;
  }

  const subject = {
    commit: c.commit, tree: c.tree, platform: c.platform,
    sourceSha256: groups.source.archive.sha256,
    npmSha256: groups.shippedNpm.tarball.sha256,
    ociSha256: groups.shippedOci.platformManifest.sha256,
  };
  const indexed = record(receipts, checks);
  for (const key of checks) {
    const entry = record(indexed[key], ['kind', 'subject', 'evidence']);
    const declared = record(entry.subject, Object.keys(subject));
    requireValue(entry.kind === key && Object.keys(subject).every(k => declared[k] === subject[k]));
    indexed[key] = { kind: key, subject: declared, evidence: digest(entry.evidence) };
  }
  return canonical({
    schema: 'unsigned-release-evidence/v1', disposition: 'HOLD', signature: 'UNSIGNED',
    authorization: 'NONE', evidenceAuthentication: 'UNKNOWN', candidateAuthentication: 'UNKNOWN',
    declaredCandidate: c, artifacts: groups, receipts: indexed,
  });
}
