# Reproducing the reviewed archive

These hashes apply only to source commit `5e7c69a37dfa07e1107aef1b0d718fe4976dd445`, before the release file allowlist. The collector and documentation commits are separate. Use Git 2.50.1 with its default tar settings, Node 24.24.0 and npm 11.21.3 on macOS arm64. From the verified checkout, use a fresh directory outside it.

```sh
set -eu
umask 077
out=$(mktemp -d)
tree=6c1adfab1c3c58506e9ca4f17b0acdd5f4f7a49c
test "$(git rev-parse '5e7c69a37dfa07e1107aef1b0d718fe4976dd445^{tree}')" = "$tree"
git archive --format=tar --mtime=2026-12-27T12:54:02Z 6c1adfab1c3c58506e9ca4f17b0acdd5f4f7a49c > "$out/source.tar"
mkdir "$out/source"
tar -xf "$out/source.tar" -C "$out/source"
(cd "$out/source" && npm pack --ignore-scripts --offline --json --pack-destination "$out")
shasum -a 256 "$out/source.tar" "$out/gh-projects-mcp-1.9.0.tgz"
```

- Source tar SHA-256 `e8716224e43e622d27bd0395ff04aea1116e5709f2181c92d6d9cc2221e5350b`
- Original npm SHA-256 `77ef3b705b64440a0d57683b6a0fd7995fdd321f14fe1260bc2b2c2c7fed7f5a`

Archiving a commit can add a commit header. Changing the extraction mask changes package modes. This reproduction mask is specific to the historical receipt. Review consumer permissions separately.

For a new candidate, compare the extracted npm file list and every file's bytes with the reviewed source. Exercise all four executables, the SDK, the plugin manifests and all nine canonical skills. Repository discovery via .agents symlinks still requires a symlink-preserving checkout. A changed package needs its own evidence. These instructions convey no release or write authority.
