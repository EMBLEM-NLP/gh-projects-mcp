"""Fabricated tar paths and byte controls only. No Docker daemon or network."""
from io import BytesIO
from pathlib import Path
import runpy
import tarfile
import unittest


check_export = runpy.run_path(str(Path(__file__).with_name('check_image_residue.py')))['check_export']


class FakeFile:
    def __init__(self, data):
        self.data = data

    def open(self, mode):
        assert mode == 'rb'
        return BytesIO(self.data)

    def read_bytes(self):
        return self.data


class Source:
    controls = {'server-http.mjs': b'fixture server', 'contracts/tools.json': b'{}'}

    def __truediv__(self, name):
        return FakeFile(self.controls[name])


def exported(extra=(), missing=None):
    buffer = BytesIO()
    with tarfile.open(fileobj=buffer, mode='w') as tar:
        entries = [(d, tarfile.DIRTYPE, b'') for d in ('tmp', 'root', 'app', 'app/contracts')]
        entries.extend(('app/' + name, tarfile.REGTYPE, data) for name, data in Source.controls.items())
        for name, kind, data in entries + list(extra):
            if name == missing:
                continue
            item = tarfile.TarInfo(name)
            item.type, item.size = kind, len(data)
            if kind == tarfile.SYMTYPE:
                item.linkname = 'elsewhere'
            tar.addfile(item, BytesIO(data))
    return buffer.getvalue()


class ExportChecks(unittest.TestCase):
    def refused(self, data):
        with self.assertRaises((ValueError, tarfile.TarError)):
            check_export(FakeFile(data), Source())

    def test_controls_and_unrelated_paths(self):
        check_export(FakeFile(exported([('tmp/other', tarfile.REGTYPE, b'ok')])), Source())

    def test_node_cache_file(self):
        self.refused(exported([('tmp/node-compile-cache/v24/example', tarfile.REGTYPE, b'x')]))

    def test_npm_log_path(self):
        self.refused(exported([('./root/.npm/_logs/debug.log', tarfile.REGTYPE, b'x')]))

    def test_link_and_directory_at_blocked_roots(self):
        self.refused(exported([('root/.npm/_logs', tarfile.SYMTYPE, b'')]))
        self.refused(exported([('tmp/node-compile-cache', tarfile.DIRTYPE, b'')]))

    def test_parent_symlink(self):
        self.refused(exported([('root/.npm', tarfile.SYMTYPE, b'')]))

    def test_escaping_and_duplicate_paths(self):
        for name in ['/tmp/file', 'tmp/../other', './app/server-http.mjs']:
            with self.subTest(name=name):
                self.refused(exported([(name, tarfile.REGTYPE, b'x')]))

    def test_missing_or_changed_control_bytes(self):
        self.refused(exported(missing='app/contracts/tools.json'))
        self.refused(exported().replace(b'fixture server', b'changed server'))

    def test_truncated_and_concatenated_exports(self):
        data = exported()
        self.refused(data[:-1])
        self.refused(data[:4096])
        self.refused(data + data)


if __name__ == '__main__':
    unittest.main()
