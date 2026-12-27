"""Read only a Docker save OCI layout and matching unstarted-container export.
Unsigned inventory, never a grant. No extraction, artifact execution or network.
"""
import hashlib
import json
import re
import sys
import tarfile
from pathlib import Path, PurePosixPath

COMMIT = '5e7c69a37dfa07e1107aef1b0d718fe4976dd445'
TREE = '6c1adfab1c3c58506e9ca4f17b0acdd5f4f7a49c'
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
        digest = desc['digest']
        check(re.fullmatch(r'sha256:[0-9a-f]{64}', digest))
        member = files['blobs/sha256/' + digest[7:]]
        check(member.size == desc['size'])
        data = archive.extractfile(member).read()
        check(sha(data) == digest[7:])
        return data

    def select(index, depth):
        check(depth <= 2 and index['schemaVersion'] == 2)
        for desc in index['manifests']:
            if desc.get('platform', {}).get('os') == 'unknown':
                continue
            data = blob(desc)
            obj = json.loads(data, object_pairs_hook=unique)
            if desc['mediaType'] == INDEX:
                yield from select(obj, depth + 1)
                continue
            check(desc['mediaType'] == MANIFEST and obj['schemaVersion'] == 2)
            # Retain the raw manifest only when it contains digest metadata alone.
            # No inline data, URLs, annotations, subjects or extension payloads.
            check(set(obj) == {'schemaVersion', 'mediaType', 'config', 'layers'})
            check(obj['mediaType'] == MANIFEST)
            check(obj['config']['mediaType'] == 'application/vnd.oci.image.config.v1+json')
            for descriptor in [obj['config'], *obj['layers']]:
                check(set(descriptor) == {'mediaType', 'digest', 'size'})
                check(type(descriptor['size']) is int and descriptor['size'] > 0)
            for layer in obj['layers']:
                check(layer['mediaType'] in {'application/vnd.oci.image.layer.v1.tar' + suffix
                                             for suffix in ('', '+gzip', '+zstd')})
            config = json.loads(blob(obj['config']))
            if config['os'] == 'linux' and config['architecture'] == 'amd64':
                check(obj['config']['digest'] == image and obj['layers'])
                for layer in obj['layers']:
                    blob(layer)
                yield data

    check(json.loads(read('oci-layout'))['imageLayoutVersion'] == '1.0.0')
    matches = list(select(json.loads(read('index.json')), 0))
    check(len(matches) == 1)
    return matches[0]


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
        raw = manifest(archive, image)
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
          platform='linux/amd64', config=image, sha256=hashes,
          scope='Fresh build, Docker export files, app npm manifests and installed dpkg packages only. '
                'No dependency graph, global toolchain SBOM, attestation or original smoke image.'))


if __name__ == '__main__':
    collect(Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3])
