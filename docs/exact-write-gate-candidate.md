# Exact-write approval boundary (isolated candidate)

This is a host-side candidate, not a new MCP tool, transport approval integration, or release. Preserve the current read-only incident hold. The existing seven routine write names are the maximum eligible set; all other operations remain locked. The existing operation-policy module validates proposals. An integration must provide a trusted authenticated principal/audience, fresh scope resolution, and a trusted verifier for a real approval decision bound to the challenge digest. The fixture signer is not a production protocol and must not be used as one. No model-provided consent boolean, free-form approval message, or client-provided role establishes approval.

The challenge is bound to a unique instance/id, time, caller, audience, full normalized arguments and scope. Execution claims the challenge before awaiting verification, then rechecks scope and expiry immediately before one invocation. Failure or unknown acknowledgement consumes the challenge; use the separate exact readback helper, never replay automatically. A restarted registry cannot accept old challenges. The test suite uses only disposable fake operations and counts backend invocations.

Acceptance before restoring live writes: (1) obtain a verifiable host receipt through a documented trusted transport, or use an explicitly operator-controlled approval surface; (2) verify the host binding, denial, altered payload, principal/audience mismatch, expiry and replay against the same exact build through each intended client; (3) independently read back a disposable live write; (4) perform reviewed release and rollback. Do not register any write-capable route until that integration exists.

Test: `node --test test/exact-write-gate.test.mjs`.
