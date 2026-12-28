import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { unsignedReleaseEvidence as generate } from '../scripts/unsigned-release-evidence.mjs';

const sha = bytes => createHash('sha256').update(new Uint8Array(bytes)).digest('hex');
function file(label) {
  const bytes = new TextEncoder().encode('fake-' + label).buffer;
  return { bytes, expectedSha256: sha(bytes) };
}
const group = names => Object.fromEntries(names.split(' ').map(k => [k, file(k)]));
function fixture() {
  const candidate = {
    commit: 'a'.repeat(40), tree: 'b'.repeat(40), node: '24.24.0', npm: '11.1.2',
    platform: 'linux/amd64', baseImageDigest: 'sha256:' + 'c'.repeat(64),
    actions: { 'actions/checkout': 'd'.repeat(40), 'actions/setup-node': 'e'.repeat(40),
      'actions/upload-artifact': 'f'.repeat(40) },
  };
  const artifacts = {
    source: group('archive inventory toolContract packageJson'),
    lockProjections: group('rootLock rootFullSbom rootProductionSbom mobileLock mobileSbom codeModeLock codeModeSbom'),
    shippedNpm: group('tarball inventory sbom'),
    shippedOci: group('platformManifest inventory applicationSbom osSbom'),
  };
  const subject = {
    commit: candidate.commit, tree: candidate.tree, platform: candidate.platform,
    sourceSha256: sha(artifacts.source.archive.bytes), npmSha256: sha(artifacts.shippedNpm.tarball.bytes),
    ociSha256: sha(artifacts.shippedOci.platformManifest.bytes),
  };
  const receipts = {};
  for (const kind of ['independentNegativeTests', 'reproducibleBuild', 'reviewerAuthority',
    'distributorAuthority', 'ownerAuthority', 'drift', 'revocation', 'rollback',
    'localCodex', 'managedCodexCloud', 'iosSafari', 'windowsEdge']) {
    receipts[kind] = { kind, subject: { ...subject }, evidence: file(kind) };
  }
  return { candidate, artifacts, receipts };
}
function parse(x) {
  const out = JSON.parse(generate(x));
  assert.equal(out.disposition, 'HOLD');
  assert.equal(out.signature, 'UNSIGNED');
  assert.equal(out.authorization, 'NONE');
  assert.equal(out.evidenceAuthentication, 'UNKNOWN');
  assert.equal(out.candidateAuthentication, 'UNKNOWN');
  return out;
}

test('all declared matches still hold, sorted recursively and independent of insertion order', () => {
  const x = fixture();
  const out = parse(x);
  assert.equal(out.receipts.ownerAuthority.evidence.reference, 'DECLARED_MATCH');
  assert.equal(out.artifacts.source.archive.reference, 'DECLARED_MATCH');
  assert.equal(JSON.stringify(out), generate(x));
  const reverse = o => Object.fromEntries(Object.entries(o).reverse());
  x.receipts = reverse(x.receipts);
  x.candidate.actions = reverse(x.candidate.actions);
  assert.equal(generate(reverse(x)), JSON.stringify(out));
  assert.ok(!generate(x).includes('fake-'));
});

test('bytes are hashed verbatim, stale and unknown references remain visible', () => {
  const x = fixture();
  x.artifacts.source.inventory.bytes = Uint8Array.of(0, 255, 13, 10).buffer;
  x.receipts.iosSafari.evidence.expectedSha256 = null;
  x.receipts.rollback.evidence.expectedSha256 = '0'.repeat(63) + '1';
  const out = parse(x);
  assert.equal(out.artifacts.source.inventory.sha256,
    createHash('sha256').update(Buffer.from('00ff0d0a', 'hex')).digest('hex'));
  assert.equal(out.artifacts.source.inventory.reference, 'STALE');
  assert.equal(out.receipts.iosSafari.evidence.reference, 'UNKNOWN');
  assert.equal(out.receipts.rollback.evidence.reference, 'STALE');
});

test('every slot is mandatory, including independent platform and OS evidence', () => {
  for (const [section, entries] of Object.entries(fixture().artifacts)) {
    for (const k of Object.keys(entries)) {
      const x = fixture();
      delete x.artifacts[section][k];
      assert.throws(() => generate(x), TypeError);
    }
  }
  for (const k of Object.keys(fixture().receipts)) {
    const x = fixture();
    delete x.receipts[k];
    assert.throws(() => generate(x), TypeError);
  }
});

for (const key of Object.keys(fixture().receipts.rollback.subject)) {
  test('reject wrong single receipt ' + key, () => {
    const x = fixture();
    x.receipts.rollback.subject[key] = '1'.repeat(x.receipts.rollback.subject[key].length);
    assert.throws(() => generate(x), TypeError);
  });
}
for (const [name, mutate] of Object.entries({
  override: x => { x.authorization = 'ALLOW'; },
  platform: x => { x.candidate.platform = 'linux/unknown'; },
  tag: x => { x.candidate.actions['actions/checkout'] = 'v4'; },
  short: x => { x.candidate.commit = '123abcd'; },
  mutableBase: x => { x.candidate.baseImageDigest = 'node:24'; },
  range: x => { x.candidate.node = '>=22'; },
  missingVersion: x => { x.candidate.npm = ''; },
  hidden: x => Object.defineProperty(x.receipts, 'extra', { value: true }),
  extraSymbol: x => { x.artifacts.source[Symbol()] = 1; },
  wrongRole: x => { x.receipts.ownerAuthority = x.receipts.distributorAuthority; },
  swappedArchive: x => { x.artifacts.source.archive = file('replacement'); },
  badHash: x => { x.artifacts.source.archive.expectedSha256 = 'unknown'; },
  empty: x => { x.artifacts.source.archive.bytes = new ArrayBuffer(0); },
  text: x => { x.artifacts.source.archive.bytes = 'fake'; },
  shared: x => { x.artifacts.source.archive.bytes = new SharedArrayBuffer(8); },
  inherited: x => { x.candidate = Object.create(x.candidate); },
})) {
  test('reject ' + name, () => {
    const x = fixture();
    mutate(x);
    assert.throws(() => generate(x), TypeError);
  });
}

test('no getter, proxy or coercion executes', () => {
  let touches = 0;
  const trip = () => { touches++; return 'bad'; };
  for (const mutate of [
    x => Object.defineProperty(x.candidate, 'node', { get: trip }),
    x => Object.defineProperty(x.artifacts.source.archive.bytes, 'byteLength', { get: trip }),
    x => { x.receipts = new Proxy(x.receipts, { ownKeys: trip }); },
    x => { x.candidate.tree = { toString: trip }; },
  ]) {
    const x = fixture();
    mutate(x);
    assert.throws(() => generate(x), TypeError);
  }
  assert.equal(touches, 0);
});
