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
            payload = json.dumps(value).encode()
            digest = ev.sha(payload)
            files['blobs/sha256/' + digest] = payload
            return dict(digest='sha256:' + digest, size=len(payload))

        layer = blob('fixture')
        config = blob(dict(os='linux', architecture='amd64'))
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
