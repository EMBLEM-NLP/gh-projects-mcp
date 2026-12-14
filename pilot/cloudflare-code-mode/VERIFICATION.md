# Local fixture verification

On 2026-12-12, the pilot passed the MCP HTTP smoke on macOS ARM64, with Node 24.24.0, Code Mode 0.5.7, MCP SDK 1.32.2, and a previously installed matching local Wrangler 4.92.0 / workerd 2026-05-15 pair. This fallback run used a CLI compatibility-date override of 2026-05-15; it is not evidence for the newer pinned local runtime. The repository's own Wrangler setup remains pinned and unchanged.

- Four fixture contract tests and 146 existing GH Projects tests passed. Root tool and Claude/Codex package contracts remained at 45 tools; lint and isolated Worker bundle passed.
- The local client connected over MCP HTTP, listed exactly `search` and `execute`, discovered all four reads, and matched the four-operation in-memory baseline end to end.
- The negative checks covered attempted write, other owner, invalid page size, path not on the allowlist, excess calls, output/source limits, blocked networking, rejected Origin, oversized/array HTTP messages, and no console text in the response. A 9 s no-op was rejected after 4.01 s, matching the configured 4 s execution deadline.
- No live repository, private board, access token or remotely deployed service was used. Dot, ChatGPT, local Codex and Codex Cloud are all untested as clients of this pilot.

| Fixture measurement | Direct | Snapshot-equivalent | Code Mode |
| --- | ---: | ---: | ---: |
| Logical tool calls for one workflow | 4 | 1 | 2 with discovery, 1 with discovery reused |
| Serialized compact result data bytes | 365 | 362 | 362 result + 74 discovery if needed |

The 45-tool checked-in direct contract occupies 34,921 serialized JSON bytes. The 2-tool fixture manifest occupies 4,908 serialized JSON bytes; they differ in capability and the figures are not token counts or cost savings. The four-read local Code Mode execution's 10 warm samples gave p50 3.35 ms and p95 4.75 ms in this run. Snapshot-equivalent is fixture composition, not a live benchmark for the production snapshot. No comparative hosted latency, cost, or production benefit has been established.

## Pinned-runtime rerun

The complete suite also passed with the pinned Wrangler 4.173.1 and workerd 2026-12-08 on loopback, with no compatibility override. The native binary was supplied from the matching official npm tarball after checking the npm SHA-512. Search and execution parity and all 13 negative checks passed. Warm local execution (10 samples): p50 5.47 ms, p95 6.54 ms. First search 11.29 ms, first execute 8.79 ms, asynchronous deadline 4009.80 ms. Result sizes and logical call counts matched the table above. The local smoke ran on a generic MCP client; no acceptance claim for the four rollout client surfaces.
