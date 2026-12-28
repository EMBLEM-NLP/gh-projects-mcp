import gzip
import io
import json
import tarfile
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import draft_image_evidence as ev


def tar(path, files):
    with tarfile.open(path, 'w') as out:
        for name, data in files.items():
            member = tarfile.TarInfo(name)
            member.size = len(data)
            out.addfile(member, io.BytesIO(data))


class Evidence(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name)
        self.out = self.path / 'result'
        files = self.files = {'oci-layout': b'{"imageLayoutVersion":"1.0.0"}'}

        def blob(value):
            payload = value if isinstance(value, bytes) else json.dumps(value).encode()
            digest = ev.sha(payload)
            files['blobs/sha256/' + digest] = payload
            return dict(digest='sha256:' + digest, size=len(payload))

        buf = io.BytesIO()
        with tarfile.open(fileobj=buf, mode='w') as archive:
            archive.addfile(tarfile.TarInfo('fixture'))
        layer = blob(gzip.compress(buf.getvalue(), mtime=0))
        self.config = dict(os='linux', architecture='amd64',
                           rootfs=dict(type='layers', diff_ids=['sha256:' + ev.sha(buf.getvalue())]))
        config = blob(self.config)
        (self.path / 'id').write_text(config['digest'])
        config['mediaType'] = 'application/vnd.oci.image.config.v1+json'
        layer['mediaType'] = 'application/vnd.oci.image.layer.v1.tar+gzip'
        self.payload = dict(schemaVersion=2, mediaType=ev.MANIFEST, config=config, layers=[layer])
        self.blob = blob
        self.desc = dict(blob(self.payload), mediaType=ev.MANIFEST)
        self.layer = 'blobs/sha256/' + layer['digest'][7:]
        self.entries = [self.desc]
        self.fs = {
            'var/lib/dpkg/status': b'Package: example\nVersion: 1\nArchitecture: amd64\nStatus: install ok installed\n',
            'app/package.json': b'{"name":"gh-projects-mcp","version":"1.9.0"}',
            'app/node_modules/zod/package.json': b'{"name":"zod","version":"4.6.7"}',
            'app/node_modules/@modelcontextprotocol/sdk/package.json':
                b'{"name":"@modelcontextprotocol/sdk","version":"1.32.3"}',
            'app/server-http.mjs': b'fake', 'usr/local/bin/node': b'fake',
            'app/contracts/tools.json': b'fixture',
        }

    def run_case(self):
        self.files['index.json'] = json.dumps(dict(schemaVersion=2, manifests=self.entries)).encode()
        tar(self.path / 'image.tar', self.files)
        tar(self.path / 'rootfs.tar', self.fs)
        with patch.object(ev, 'CONTRACT', ev.sha(b'fixture')):
            ev.collect(self.path, self.out, 'a' * 40)

    def indexed(self, platform='amd64', target=None, extra=False, alias=False, duplicate=False):
        # docker save: transport index -> tagged OCI index -> linux manifest
        # and an unknown/unknown BuildKit attestation referring to its sibling.
        self.desc.update(self.blob(self.payload))
        att = dict(schemaVersion=2, mediaType=ev.MANIFEST,
                   config=dict(self.blob(dict(os='unknown', architecture='unknown')),
                               mediaType='application/vnd.oci.image.config.v1+json'),
                   layers=[dict(self.blob({'fixture': True}), mediaType='application/vnd.in-toto+json')])
        self.attestation = dict(self.blob(att), mediaType=ev.MANIFEST,
            platform=dict(os='unknown', architecture='unknown'),
            annotations={'vnd.docker.reference.type': 'attestation-manifest',
                         'vnd.docker.reference.digest': target or self.desc['digest']})
        if alias:
            self.attestation.update(digest=self.desc['digest'], size=self.desc['size'])
        image = dict(self.desc, platform=dict(os='linux', architecture=platform))
        manifests = [image, self.attestation] + ([image] if extra else [])
        if duplicate:
            manifests.append(self.attestation)
        index = dict(schemaVersion=2, mediaType=ev.INDEX, manifests=manifests)
        self.entries = [dict(self.blob(index), mediaType=ev.INDEX,
                             annotations={'org.opencontainers.image.ref.name': 'local'})]
        self.chain = dict(index=self.entries[0]['digest'], manifest=self.desc['digest'],
                          config=self.payload['config']['digest'])
        (self.path / 'id').write_text(self.chain['index'])

    def expect_kind(self, kind):
        self.indexed()
        (self.path / 'id').write_text(self.chain[kind])
        self.run_case()
        r = json.loads((self.out / 'receipt.json').read_bytes())
        self.assertEqual(r['verifiedDigests'], self.chain)
        self.assertEqual(r['inspectedKind'], kind)
        self.assertEqual(r['inspectedDigest'], self.chain[kind])
        self.assertEqual(r['config'], self.chain['config'])
        self.assertEqual('sha256:' + r['sha256']['manifest.json'], self.chain['manifest'])
        self.assertEqual(r['authorization'], 'NONE')
        self.assertEqual(len(list(self.out.iterdir())), 5)

    def test_attestation_cannot_alias_image(self):
        self.indexed(alias=True)
        self.reject()

    def test_duplicate_attestation(self):
        self.indexed(duplicate=True)
        self.reject()

    def test_inspected_index(self):
        self.expect_kind('index')

    def test_inspected_manifest(self):
        self.expect_kind('manifest')

    def test_inspected_config(self):
        self.expect_kind('config')

    def test_attestation_cannot_identify_image(self):
        self.indexed()
        (self.path / 'id').write_text(self.attestation['digest'])
        self.reject()

    def test_foreign_attestation(self):
        self.indexed(target='sha256:' + '0' * 64)
        self.reject()

    def test_wrong_declared_platform(self):
        self.indexed(platform='arm64')
        self.reject()

    def test_wrong_rootfs_layer_count(self):
        self.payload['config'].update(self.blob(dict(self.config, rootfs=dict(type='layers', diff_ids=[]))))
        self.indexed()
        self.reject()

    def test_wrong_config_platform(self):
        self.payload['config'].update(self.blob(dict(self.config, architecture='arm64')))
        self.indexed()
        self.reject()

    def test_duplicate_platform(self):
        self.indexed(extra=True)
        self.reject()

    def test_corrupt_index(self):
        self.indexed()
        key = 'blobs/sha256/' + self.chain['index'][7:]
        self.files[key] = self.files[key].replace(b'amd64', b'arm64')
        self.reject()

    def test_corrupt_platform_manifest(self):
        self.indexed()
        key = 'blobs/sha256/' + self.chain['manifest'][7:]
        self.files[key] = self.files[key].replace(b'gzip', b'zstd')
        self.reject()

    def test_corrupt_config(self):
        self.indexed()
        key = 'blobs/sha256/' + self.chain['config'][7:]
        self.files[key] = self.files[key].replace(b'amd64', b'arm64')
        self.reject()

    def test_wrong_index_media_type(self):
        self.indexed()
        self.entries[0]['mediaType'] = ev.MANIFEST
        self.reject()

    def test_wrong_config_media_type(self):
        self.payload['config']['mediaType'] = ev.INDEX
        self.indexed()
        self.reject()

    def test_missing_layer(self):
        self.indexed()
        del self.files[self.layer]
        self.reject()

    def test_empty_layers(self):
        self.payload['layers'] = []
        self.indexed()
        self.reject()

    def test_wrong_descriptor_size(self):
        self.indexed()
        self.entries[0]['size'] += 1
        self.reject()

    def test_wrapper_is_not_a_content_descriptor(self):
        self.indexed()
        wrapper = json.dumps(dict(schemaVersion=2, manifests=self.entries)).encode()
        (self.path / 'id').write_text('sha256:' + ev.sha(wrapper))
        self.reject()

    def test_unsigned_only(self):
        self.run_case()
        r = json.loads((self.out / 'receipt.json').read_bytes())
        self.assertEqual([r[k] for k in ['disposition', 'authorization', 'signature', 'evidenceAuthentication']],
                         ['HOLD', 'NONE', 'UNSIGNED', 'UNKNOWN'])
        self.assertEqual('sha256:' + r['sha256']['manifest.json'], self.desc['digest'])
        self.assertEqual(len(r['sha256']), 4)
        for name, digest in r['sha256'].items():
            self.assertEqual(ev.sha((self.out / name).read_bytes()), digest)

    def reject(self):
        with self.assertRaises((KeyError, ValueError)):
            self.run_case()
        self.assertFalse(self.out.exists())

    def test_inline_config(self):
        self.payload['config']['data'] = 'ZmFrZQ=='
        self.desc.update(self.blob(self.payload))
        self.reject()

    def test_inline_layer(self):
        self.payload['layers'][0]['data'] = 'ZmFrZQ=='
        self.desc.update(self.blob(self.payload))
        self.reject()

    def test_extra_manifest_annotations(self):
        self.payload['annotations'] = {'fixture': 'arbitrary'}
        self.desc.update(self.blob(self.payload))
        self.reject()

    def test_ambiguous_platform(self):
        self.entries *= 2
        self.reject()

    def test_wrong_image(self):
        (self.path / 'id').write_text('sha256:' + '0' * 64)
        self.reject()

    def test_corrupt_layer(self):
        self.files[self.layer] = b'XXXXXXXXX'
        self.reject()

    def test_no_oci(self):
        del self.files['oci-layout']
        self.reject()

    def test_wrong_policy(self):
        self.fs['app/contracts/tools.json'] = b'different'
        self.reject()

    def test_missing_dpkg(self):
        del self.fs['var/lib/dpkg/status']
        self.reject()

    def test_missing_application(self):
        del self.fs['app/node_modules/zod/package.json']
        self.reject()

    def test_unsafe_archive(self):
        self.fs['../bad'] = b'fake'
        self.reject()
