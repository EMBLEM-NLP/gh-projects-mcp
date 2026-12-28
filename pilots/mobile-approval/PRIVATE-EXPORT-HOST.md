# Fixed private Project export host candidate

This host-only source composes the existing `createFixedPrivateExport` guard with a distinct, explicitly enabled, authenticated local operator entrypoint. It is **not** an MCP tool registration, a connector fallback, or a live deployment. The normal export operation remains locked in the approval policy. No endpoint is exposed merely by importing this module.

## Operator boundary

- Default: `enabled: false`, returning an empty-denial envelope with HTTP 404 without initializing the exporter.
- To stage a future separately approved service, use a dedicated loopback listener and freshly generated independent 32-byte bearer capability (43 base64url characters). Never reuse the Projects tunnel runtime key, owner approval enrollment key, connector proposal credential, or GitHub token. Keep this capability outside model-visible inputs and logs. Bind only to explicitly configured loopback host; **do not mount under the proposal, browser, public, reverse proxy or shared MCP route**.
- Exact target is a private Project ID, owner, number, authorized audience and repository allowlist. The trusted operator must independently supply the scope authorization callback and verify audience ownership, project visibility and current exact repository permissions; a caller-supplied assertion cannot authorize access. The guard rechecks after all pages complete.
- The only request is `POST /private/export` with a JSON body containing exact owner/number and bounded archive, page size, status field and JSON/CSV format. No file/destination paths, mutation, arbitrary repository/owner, URL, or credentials are accepted in the body. Output returns only through the approved local operator channel, never an automatically published file.
- Duplicate or incorrect authorization/host headers, browser/proxy/forwarded headers, non-loopback peer, unexpected route/action, and oversized/invalid input fail closed. The guard performs only known exact GraphQL reads, enforces cumulative row/page/byte limits, consistent identity/archive/pagination, repository allowlist, status validity and complete private inventory. All uncertainty returns a typed denial without content; no retry or fallback is initiated here. One export may be active. A 30-second default total asynchronous export deadline (maximum configurable 120 seconds) covers authentication, authorization and GraphQL awaits. On expiry the exporter permanently denies further exports until a separately authorized restart; an unresolved backend read is never allowed to overlap a second export. This does not cancel an already running read or interrupt blocking synchronous I/O. Any future launcher must enforce transport/subprocess timeouts, request body/header deadlines, and process cleanup independently.
- The future reviewed launcher supplies a bounded, authorized read backend and a trusted `authorizeScope` implementation. Integrating and binding that listener, verifying operator identity, selecting a real target, preparing exact export scope and obtaining actual owner authorization are separate acceptance gates. This module intentionally does not start a process, provision a credential or alter the deployed relay.

## Offline verification

From the reviewed repository checkout:

```sh
node --test test/fixed-private-export.test.mjs test/private-export-host.test.mjs
```

Both suites call the exact original exporter with injected synthetic GraphQL responses. The host tests invoke the actual handler with Node Readable request bodies and response fixtures, not a real network service. They prove default lock, only an explicitly opt-in authenticated route, JSON/CSV scoped result, before/after authorization, exact project and repository constraints, all archive modes, incomplete/partial reads and non-exposure of errors/credentials, limits and concurrency. They do not establish any real private export, listener activation, client availability, or live authorization.

