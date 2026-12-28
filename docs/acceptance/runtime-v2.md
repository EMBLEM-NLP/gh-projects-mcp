# Runtime evidence for the v2 candidate

Node 24.24.0 (Krypton LTS) is the selected runtime. The [Node release index](https://nodejs.org/dist/index.json)
lists npm 11.21.3 for that release. The package engine floor remains Node 22.19.0,
matching the Code Mode workspace and above the unflagged Node SQLite floor of 22.13.0.
The mobile pilot runs in its own job on the same pinned runtime. Local validation covers
Node 24.24.0 on macOS arm64 with synthetic SQLite fixtures. It does not certify every
version admitted by the engine range. The runner's internal Actions runtime is separate
from the Node version selected for project commands.

## Container

[Docker Official Image metadata](https://hub.docker.com/v2/namespaces/library/repositories/node/tags/24.24.0-bookworm-slim)
for `node:24.24.0-bookworm-slim` identified the following digests.

| Scope | Digest |
| --- | --- |
| Multi-platform index | `sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202` |
| Linux amd64 base manifest | `sha256:1e2a191da7ef812346099744c3eabe9206ad21fdde53e9c2f5d2eaa76aeb60e0` |

The hosted build selects the Linux amd64 manifest and checks the platform, Node,
npm and SQLite before installing dependencies. Other platforms require independent
resolution and review. Neither base digest identifies a finished application image.
The hosted job must still build the candidate and exercise the valid, absent and
invalid contract cases with external networking disabled in the test container.

## Workflow actions

The existing v4 tag references resolved to commit objects in the official repositories.
The workflows use those full commits. Review any future pin change against its source.

- [actions/checkout v4](https://api.github.com/repos/actions/checkout/git/ref/tags/v4) `11d5960a326750d5838078e36cf38b85af677262`
- [actions/setup-node v4](https://api.github.com/repos/actions/setup-node/git/ref/tags/v4) `49933ea5288caeca8642d1e84afbd3f7d6820020`
- [actions/upload-artifact v4](https://api.github.com/repos/actions/upload-artifact/git/ref/tags/v4) `ea165f8d65b6e75b540449e92b4886f43607fa02`

Source metadata, dependency audits and synthetic checks do not establish artifact
provenance. Verify the resulting image, OS packages, application inventory, SBOMs
and release attestations separately before any release decision.
