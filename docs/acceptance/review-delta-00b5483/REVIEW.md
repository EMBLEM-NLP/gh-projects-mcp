# PR #138 · Independent release review delta

**HOLD · UNSIGNED · authorization NONE · evidence authentication UNKNOWN**

This supplements the [original brief](https://github.com/EMBLEM-NLP/gh-projects-mcp/blob/5e7c69a37dfa07e1107aef1b0d718fe4976dd445/docs/acceptance/independent-release-reviewer-brief.md) for its 582cc9ed baseline. Review the exact build input below. The evidence collector is a later revision. No release, approval or deployment follows from these checks.

## Findings since the brief

- **Shared dispatch — corrected in candidate source.** Both shipped transports enforce 21 permitted reads and 40 denials, including private export. Extracted-package tests reported 61 tools, one bounded fake read and zero prohibited sends. A bearer or tool annotation supplies no owner authority. No trusted write provider has been activated.
- **Dependencies and runtime — candidate updated.** Node 24.24.0, npm 11.21.3, SDK 1.32.3 and native Zod 4.6.7. Prior root full and production audit snapshots reported zero findings. This does not cover current advisories, the OS or global tools. Compare the preserved v1 schema with the versioned strict contract, especially integer limits, reference expansion and empty objects.
- **Packaging — scoped reproduction.** A separate checkout on the same Mac reproduced the Git archive and npm tarball with umask 077 before extraction and packing. Different file modes changed the tarball. Review distribution modes independently. Repository skill discovery requires the nine symlinks missing from npm. Of 55 image application files outside node_modules, all matched source and 54 matched npm. Only package-lock.json was absent from npm.
- **Inventory — reconciled for this Linux amd64 build.** The old npm CycloneDX projection has 91 component rows. Its root is separate metadata. The npm 11.21.3 SBOM selector excludes .dev, which Arborist matches recursively through incoming development edges. Nine shared production dependencies also matched .dev despite lacking the dev-only lock flag. The selector reproduced all 91 prior name/version pairs. Restore `cross-spawn@7.1.2`, `debug@4.4.3`, `fast-deep-equal@3.1.3`, `isexe@2.0.0`, `ms@2.1.3`, `path-key@3.1.1`, `shebang-command@2.0.0`, `shebang-regex@3.0.0`, `which@2.0.2`. Exclude optional Darwin-only fsevents@2.3.2 and count gh-projects-mcp@1.9.0 once. **91 + 9 − 1 + 1 = 100**. Every installed application manifest path, name and version matched the lock. A separate traversal from the root over resolved non-development edges, excluding Darwin-only fsevents, reached the same 100 paths. Reconstructing the collector’s sorted application BOM from the lock reproduced its exact SHA-256. The adjacent JSON is derived from the lock, with an empty root path. It is specific to this target.

## Evidence ledger

- [Build source](https://github.com/EMBLEM-NLP/gh-projects-mcp/commit/5e7c69a37dfa07e1107aef1b0d718fe4976dd445) `5e7c69a37dfa07e1107aef1b0d718fe4976dd445` · tree `6c1adfab1c3c58506e9ca4f17b0acdd5f4f7a49c`
- [Collector](https://github.com/EMBLEM-NLP/gh-projects-mcp/commit/00b5483fb950bc9e31db9e741358c758ea33e218) `00b5483fb950bc9e31db9e741358c758ea33e218` · tree `95690597a77788f0645826910f50f4ef503b2eba`
- Five passing collector-head runs — [Code Mode 61 synthetic acceptance 52115537008](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/52115537008), [Pinned draft image evidence 52115537010](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/52115537010), [Hosted MCP container smoke 52115536987](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/52115536987), [Mobile approval pilot 52115537104](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/52115537104), [CI 52115536990](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/52115536990).
- [Inventory job 161148157579](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/52115537010/job/161148157579) · [artifact 17978636772](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/52115537010/artifacts/17978636772) · 504,034 bytes · expires **2027-01-03 13:28 UTC**. Seven-day retention unchanged. ZIP SHA-256 verified before reading, five unique members, four hashes matched receipt. No copy of the ZIP is attached.

| Object | SHA-256 |
|---|---|
| Git archive | `e8716224e43e622d27bd0395ff04aea1116e5709f2181c92d6d9cc2221e5350b` |
| npm tarball | `77ef3b705b64440a0d57683b6a0fd7995fdd321f14fe1260bc2b2c2c7fed7f5a` |
| Root lock | `308322f78f6b8da724ff802f3806c2a636018131d237bbb86b7e4c94c9e04292` |
| Prior production projection | `2a0e722d9f8cc6b365cb0f726ae0b0b928082a9f71b91bd73addbead76404fe1` |
| Strict contract | `fc80addf095b7bbaeb64d7e8eecdd01dd53e0f87520ecd57ace8fdebc5c77ca3` |
| Collector script | `c60fb2376a32436919d143f9ffb1d309a9e4e58d8b63484030653b32156ec12a` |
| ZIP | `3afd78d9b12bd978978669ba26211fb523974b4a2f79bb6e0450bebc56efd1a5` |
| receipt.json | `b3162784e0f2429403474cd63361ca8fc8925dddf2575f84a159493d4d555aad` |
| inventory.json | `2c3ab375204eda263bca43bdef3668dfc90a1f56583f16a8490aa33b00fba17b` |
| application.cdx.json | `e00ad91ca037d64b4fa79afd26f9bb2f2b4530aaa52c2a8b8c89a1e5adf23aac` |
| os.cdx.json | `aa9ce907c6f17a024e853c7b94cb60c309ca42d9aa0e0c3f96698767b2128c2d` |
| manifest.json / platform | `7e3086e7be3a1683d866250fe8cb998fdce8bff42c1a8fdc457e0bcb8810e1d3` |
| Index (inspected ID) | `cff7bb811b0e90f8a584b9d0132acf2f2c1f64ff9b321e64876e7302531333dc` |
| Configuration | `438c43b08a4dd0dce75beca9dd0c0581d6a34b2e696aed2ebbc951a76865e44e` |

The fresh build reports 12 layer descriptors, 12,339 filesystem entries, 10,242 hashed files and 88 installed dpkg components. The collector matched the index, platform manifest and configuration to build logs. The ZIP omits layer, index and configuration bytes and the raw dpkg database. Independent layer reconstruction, uncompressed diff ID verification, OS reconstruction, global npm/toolchain inventory, authenticated provenance and identity with any deployed image remain unproved.

## Human review sequence

1. Check the two Git trees and compare the source to the original brief. Inspect both shipped entry points, the packaged policy and the negative tests. Record any unverified behavior separately.
2. Before expiry, verify the ZIP digest first. Read only the five named members in memory. Check the receipt against the build, collector, platform chain and four member hashes. If expired or mismatched, record unavailable or drift and hold.
3. Compare the detached 100 rows to the pinned root lock and installed BOM by exact path, name and version. Map the empty path to app/package.json and every other path to app/{lockPath}/package.json. Independently check production reachability. Treat lock flags alone as insufficient for future builds.
4. Return the original brief’s findings table with exact evidence and exclusions. Keep HOLD pending authenticated release provenance, independent reviewer and distributor custody, revocation and rollback evidence, and a separate owner decision. Distinct native Local and Managed Codex acceptance, iOS Safari approval UI and Windows/Edge workflow proof remain open for this candidate. Historical live coverage remains 30/61 (21 reads, nine narrow writes). Thirty writes and private export remain outstanding. Do not sign, change permissions, run live operations or lift the incident hold.
