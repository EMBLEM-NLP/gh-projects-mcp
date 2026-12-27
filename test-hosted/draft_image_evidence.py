"""Read only a Docker save OCI layout and matching unstarted-container export.
Unsigned inventory, never a grant. No extraction, artifact execution or network.
"""
import hashlib
import json
import re
import sys
import tarfile
from pathlib import Path, PurePosixPath

COMMIT = '3721c6b65b91b50a4b49eddeaaad836924b22358'
TREE = 'b688dc7ac4b1edcbfc2600386bfb5fbe8b0975e8'
CONTRACT = 'fc80addf095b7bbaeb64d7e8eecdd01dd53e0f87520ecd57ace8fdebc5c77ca3'
INDEX = 'application/vnd.oci.image.index.v1+json'
MANIFEST = 'application/vnd.oci.image.manifest.v1+json'


def check(condition):
    if not condition:
        raise ValueError('Incomplete or inconsistent image evidence')


def sha(data):
    return hashlib.sha256(data).hexdigest()


def unique(items):
    result = dict(items)
    check(len(result) == len(items))
    return result


def manifest(archive, image):
    files = {}
    for member in archive:
        if member.isfile():
            name = str(PurePosixPath(member.name))
            check(name not in files)
            files[name] = member

    def read(name):
        member = files[name]
        check(member.size <= 16 * 1024 * 1024)
        return archive.extractfile(member).read()

    def blob(desc):
        check(type(desc['size']) is int and desc['size'] > 0)
        check('data' not in desc and 'urls' not in desc)
        digest = desc['digest']
        check(re.fullmatch(r'sha256:[0-9a-f]{64}', digest))
        member = files['blobs/sha256/' + digest[7:]]
        check(member.size == desc['size'])
        data = archive.extractfile(member).read()
        check(sha(data) == digest[7:])
        return data

    # This workflow builds one platform. The layout index.json is a transport
    # wrapper, not an image identity. Only follow verified content descriptors.
    platform = {'os': 'linux', 'architecture': 'amd64'}
    unknown = {'os': 'unknown', 'architecture': 'unknown'}
    check(re.fullmatch(r'sha256:[0-9a-f]{64}', image))

    descriptors = set()

    def select(index, index_id=None):
        check(index['schemaVersion'] == 2)
        check(index.get('mediaType', INDEX) == INDEX)
        check(isinstance(index['manifests'], list))
        images, attestations = [], []
        for desc in index['manifests']:
            check(desc['digest'] not in descriptors)
            descriptors.add(desc['digest'])
            data = blob(desc)
            obj = json.loads(data, object_pairs_hook=unique)
            check(desc['mediaType'] == obj['mediaType'] and obj['schemaVersion'] == 2)
            annotations = desc.get('annotations', {})
            if desc.get('platform') == unknown:
                # Never use provenance as identity or retain attestation content.
                check(desc['mediaType'] == MANIFEST)
                check(annotations.get('vnd.docker.reference.type') == 'attestation-manifest')
                attestations.append(annotations['vnd.docker.reference.digest'])
                continue
            check('vnd.docker.reference.type' not in annotations)
            check('vnd.docker.reference.digest' not in annotations)
            check(desc.get('platform', platform) == platform)
            images.append((desc, data, obj))
        check(len(images) == 1)
        desc, data, obj = images[0]
        if desc['mediaType'] == INDEX:
            check(not attestations and index_id is None)
            return select(obj, desc['digest'])
        check(desc['mediaType'] == MANIFEST)
        check(all(target == desc['digest'] for target in attestations))
        if index_id:
            check(desc.get('platform') == platform)
        return data, validate_platform(obj), index_id

    def validate_platform(obj):
        # Retain the raw manifest only when it contains digest metadata alone.
        # No inline data, URLs, annotations, subjects or extension payloads.
        check(set(obj) == {'schemaVersion', 'mediaType', 'config', 'layers'})
        check(obj['mediaType'] == MANIFEST)
        if not isinstance(obj['layers'], list) or not obj['layers']:
            raise ValueError('Empty or malformed platform layer list')
        check(obj['config']['mediaType'] == 'application/vnd.oci.image.config.v1+json')
        for descriptor in [obj['config'], *obj['layers']]:
            check(set(descriptor) == {'mediaType', 'digest', 'size'})
            check(type(descriptor['size']) is int and descriptor['size'] > 0)
        for layer in obj['layers']:
            check(layer['mediaType'] in {'application/vnd.oci.image.layer.v1.tar' + suffix
                                         for suffix in ('', '+gzip', '+zstd')})
        check(obj['config']['digest'] not in descriptors)
        config = json.loads(blob(obj['config']), object_pairs_hook=unique)
        check(config['os'] == 'linux' and config['architecture'] == 'amd64')
        check(config.get('variant', 'v1') == 'v1')
        rootfs = config['rootfs']
        check(rootfs['type'] == 'layers' and isinstance(rootfs['diff_ids'], list))
        check(len(rootfs['diff_ids']) == len(obj['layers']))
        for layer, diff_id in zip(obj['layers'], rootfs['diff_ids']):
            check(re.fullmatch(r'sha256:[0-9a-f]{64}', diff_id))
            blob(layer)
        return obj['config']['digest']

    check(json.loads(read('oci-layout'), object_pairs_hook=unique)['imageLayoutVersion'] == '1.0.0')
    root = json.loads(read('index.json'), object_pairs_hook=unique)
    raw, config_id, index_id = select(root)
    chain = {'config': config_id, 'manifest': 'sha256:' + sha(raw)}
    if index_id:
        chain['index'] = index_id
    kinds = [kind for kind, digest in chain.items() if image == digest]
    if len(kinds) != 1:
        raise ValueError('Inspected image ID does not identify the unique verified platform chain')
    return raw, chain, kinds[0]


def inventory(archive):
    rows, packages, debs = {}, [], []
    for entry in archive:
        path = str(PurePosixPath(entry.name))
        check(not path.startswith('/') and '..' not in path.split('/') and path not in rows)
        row = rows[path] = dict(mode=oct(entry.mode), size=entry.size,
                                kind=entry.type.decode('ascii'))
        if entry.issym() or entry.islnk():
            row['target'] = entry.linkname
        if not entry.isfile():
            continue
        data = archive.extractfile(entry).read()
        row['sha256'] = sha(data)
        if path == 'var/lib/dpkg/status':
            for section in data.decode().strip().split('\n\n'):
                values = dict(line.split(': ', 1) for line in section.splitlines()
                              if ': ' in line and not line.startswith(' '))
                if values.get('Status', '').endswith(' ok installed'):
                    debs.append({'type': 'library', 'name': values['Package'],
                                 'version': values['Version'],
                                 'bom-ref': 'deb:' + values['Package'] + ':' + values['Architecture']})
        if path == 'app/package.json' or re.fullmatch(
                r'app/(?:node_modules/(?:@[^/]+/)?[^/]+/)+package\.json', path):
            pkg = json.loads(data)
            check(pkg['name'] and pkg['version'])
            packages.append({'type': 'application' if path == 'app/package.json' else 'library',
                             'name': pkg['name'], 'version': pkg['version'], 'bom-ref': path})
    check(rows['app/contracts/tools.json']['sha256'] == CONTRACT)
    check(rows['app/server-http.mjs']['sha256'] and rows['usr/local/bin/node']['sha256'])
    by_path = {p['bom-ref']: p for p in packages}
    check(by_path['app/package.json']['name'] == 'gh-projects-mcp')
    check(by_path['app/node_modules/zod/package.json']['version'] == '4.6.7')
    check(by_path['app/node_modules/@modelcontextprotocol/sdk/package.json']['version'] == '1.32.3')
    check(debs and len({p['bom-ref'] for p in debs}) == len(debs))
    return rows, packages, debs


def collect(directory, out, collector):
    check(re.fullmatch('[0-9a-f]{40}', collector))
    image = (directory / 'id').read_text().strip()
    with tarfile.open(directory / 'image.tar') as archive:
        raw, chain, kind = manifest(archive, image)
    with tarfile.open(directory / 'rootfs.tar') as archive:
        rows, packages, debs = inventory(archive)
    out.mkdir(mode=0o700)
    (out / 'manifest.json').write_bytes(raw)

    def write(file, value):
        payload = (json.dumps(value, sort_keys=True, indent=2) + '\n').encode()
        (out / file).write_bytes(payload)
        return sha(payload)

    hashes = {'manifest.json': sha(raw), 'inventory.json': write('inventory.json', rows)}
    for file, components in [('application.cdx.json', packages), ('os.cdx.json', debs)]:
        hashes[file] = write(file, dict(bomFormat='CycloneDX', specVersion='1.5', version=1,
                                        components=sorted(components, key=lambda p: p['bom-ref'])))
    write('receipt.json', dict(disposition='HOLD', signature='UNSIGNED', authorization='NONE',
          evidenceAuthentication='UNKNOWN', commit=COMMIT, tree=TREE, collector=collector,
          platform='linux/amd64', config=chain['config'], sha256=hashes,
          inspectedDigest=image, inspectedKind=kind, verifiedDigests=chain,
          scope='Fresh build, Docker export files, app npm manifests and installed dpkg packages only. '
                'No dependency graph, global toolchain SBOM, attestation or original smoke image.'))


if __name__ == '__main__':
    collect(Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3])
    receipt = json.loads((Path(sys.argv[2]) / 'receipt.json').read_bytes())
    print('Verified image digest chain', receipt['inspectedKind'], receipt['verifiedDigests'])
