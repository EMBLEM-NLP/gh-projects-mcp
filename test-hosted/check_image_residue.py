"""Check a completed docker export without extracting or executing image contents.

This is a merged-filesystem check only. It conveys no provenance or release grant.
"""
from pathlib import Path, PurePosixPath
import sys
import tarfile


def require(condition, message):
    if not condition:
        raise ValueError(message)


def check_export(path, source):
    expected = {
        'app/' + name: (source / name).read_bytes()
        for name in ('server-http.mjs', 'contracts/tools.json')
    }
    require(all(expected.values()), 'Missing source controls')
    required_dirs = {'app', 'app/contracts', 'tmp', 'root'}
    seen = set()
    with path.open('rb') as stream:
        size = stream.seek(0, 2)
        require(1024 <= size <= 2**30 and size % 512 == 0, 'Invalid export size')
        stream.seek(0)
        with tarfile.open(fileobj=stream, mode='r:') as archive:
            for entry in archive:
                p = PurePosixPath(entry.name)
                name = str(p)
                require(name != '.' and not p.is_absolute() and '..' not in p.parts and
                        name not in seen and len(seen) < 100000, 'Invalid export paths')
                seen.add(name)
                if name in required_dirs or name == 'root/.npm':
                    require(entry.isdir(), 'Indirect inspection path')
                for blocked in ('tmp/node-compile-cache', 'root/.npm/_logs'):
                    require(name != blocked and not name.startswith(blocked + '/'),
                            'Build cache or log found in final image')
                if name in expected:
                    data = expected.pop(name)
                    require(entry.isreg() and entry.size == len(data), 'Invalid control file')
                    with archive.extractfile(entry) as contents:
                        require(contents.read() == data,
                                'Control bytes differ from source')
            require(not expected and required_dirs <= seen, 'Incomplete export')
            # tarfile may otherwise stop on a truncated or malformed header.
            remaining = size - archive.offset
            require(1024 <= remaining <= 1024 * 1024, 'Invalid end of archive')
            stream.seek(archive.offset)
            require(stream.read() == bytes(remaining), 'Invalid trailer or hidden archive')


if __name__ == '__main__':
    check_export(Path(sys.argv[1]), Path.cwd())
    print('Image export matches the two source controls and has no Node cache or npm log paths.')
