# Cloudflare Code Mode fixture pilot

Isolated, local-only evaluation for GH Projects issue [#81](https://github.com/EMBLEM-NLP/gh-projects-mcp/issues/81). This is not a second production server or permission to send private board data to Cloudflare. The normal stdio/HTTP server, SDK, CLI, contracts, and workflows are unchanged.

The official [Cloudflare Code Mode MCP guide](https://developers.cloudflare.com/agents/model-context-protocol/guides/build-codemode-mcp-server/) describes the experimental `search` / `execute` interface. This package pins the relevant SDKs and uses that interface with a Web Worker running through Wrangler locally. Search can discover four OpenAPI GET operations; execute can combine board overview, field metadata, views, and one filtered item page. The host callbacks read in-memory synthetic fixtures only.

## Run from this directory

```sh
npm ci --ignore-scripts
npm test
WRANGLER_SEND_METRICS=false npm run dev -- --port 8798
# Then, in a second terminal:
npm run smoke
```

Requires Node 22.19+ and a compatible local Wrangler runtime. Bind to loopback only. This has no deployment scripts, credentials, production bindings or remote mode requirements. Stop with Ctrl-C. Do not make it public or route real GitHub traffic through this worker.

## Safety and scope

The HTTP entry point checks loopback hostname and Origin and bounds each JSON request to 12 KiB, with a 4 KiB submitted-source cap. The isolated executor disables global outbound networking explicitly, is configured for a 4 s deadline, and does not forward sandbox logs or untrusted error strings. Published results are limited to 8 KiB of serialized JSON before MCP formatting. This does not bound all transient isolate computation or result serialization memory. Each execution gets up to eight fixture requests, each page has at most five rows, and the host only allows the exact methods, paths, owners, and parameters described in the fixture. The prototype has no privileged actions or secret storage. This local hostname restriction is not production authentication.

## What the smoke test measures

The same four fixture reads are composed into one result. Direct = four logical calls; snapshot-equivalent = one combined call simulated against the fixture; Code Mode = discovery plus execution on first use, one execution once discovery is reused. The snapshot-equivalent case is not the real live GitHub snapshot backend. Reports distinguish JSON byte counts from tokens, and only time the real local Code Mode transport; they do not predict hosted cost or speed. The smoke connects via MCP HTTP, verifies the `tools/list` and actual search/execute roundtrip, checks parity, and checks denied writes, foreign owner, input/result caps, quota, logs, and outbound fetch. It does not exercise Dot, ChatGPT, Mac Codex, Codex Cloud, a hosted Worker, or private Projects.

Keep the existing direct interfaces until a separately authorized hosted fixture and designated-board trial, client-by-client acceptance and actual comparative production performance results justify a change.
