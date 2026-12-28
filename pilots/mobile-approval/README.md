# Private mobile approval pilot (review candidate)
 
The Mac remains the private GitHub Projects host. Dot's current connector remains read-only until this pilot is integrated and independently accepted. The phone can eventually open a private owner-only HTTPS review from a Dot message; it must not need a Mac Terminal interaction per write. This is not a native ChatGPT approval card or a deployed mobile site.
 
## Source boundaries
 
- `workflow.mjs`: exact challenge registry integrated with a pinned SimpleWebAuthn library interface, enrolled owner credential lookup and atomic counter update; the operator reviews an exact proposal before signing. Deny consumes the challenge; no automatic retry or live change.
- `operator-routes.mjs` and `review.html`: authenticated review/decision handler and responsive passkey UI. Requires a trusted session callback; binds POST to exact origin, blocks cross-origin requests and frames, sets no-store and a restrictive content security policy. The opaque review ID is not authentication.
- `enrollment.mjs`: enrollment starts only with an independently authorized one-time owner grant; validates origin, RP ID and user verification, and requires a trusted store that refuses unapproved overwrites.
- No real credential, GitHub token, signing private key, approval service, public listener, or added MCP write route. The package does not contain a runnable production server.
 
## Deployment gates
 
1. Select and separately authorize a private HTTPS origin reachable by the owner's mobile device (private VPN and authenticated HTTPS is one option; do not expose the approval service directly to the Internet). Confirm device connectivity, actual TLS certificate, RP ID and owner-session integration. No sign-in link is a credential.
2. Wire a trusted source of authenticated caller principal/audience for the existing Mac bridge. A shared-tunnel identity is not a per-user assertion. If identity cannot be verified, fail closed.
3. Wire the credential database, atomic counter update, authenticated operator sessions, and administrative enrollment grant. Obtain owner approval before provisioning a real passkey; test revocation, expiry, recovery and session separation.
4. Connect the exact seven-operation preparation and backend invocation through the gate, with an authenticated review lookup and decision path. Keep existing 33 denied operations locked. Preserve the 61-name contract until a reviewed migration; no native approval proof is assumed.
5. Verify the mobile UI on actual hardware, user-confirmed deny and allow-once, independent GitHub readback of a disposable draft, concurrent and stale approvals, uncertain acknowledgement and rollback. Never treat a valid signature from a synthetic credential or a host annotation as production authorization.
 
## Test
 
`npm ci --ignore-scripts --no-audit --no-fund && npm test`
 
13 local pilot tests cover real WebAuthn library verification using synthetic signed authenticator responses/attestation, expiry, replay, scope, counter-store failure, route authentication/CSRF restrictions and enrollment denial. These are cryptographic fixtures, not a human passkey ceremony, native Dot card, live backend, actual private HTTPS deployment or browser-device proof. The separate authorization gate has 19 existing tests.
 
Sources: [SimpleWebAuthn server](https://simplewebauthn.dev/docs/packages/server), [custom challenges](https://simplewebauthn.dev/docs/advanced/server/custom-challenges), [passkeys](https://simplewebauthn.dev/docs/advanced/passkeys).

## Optional synthetic-only Mac/iPhone exercise

`pilot-host.mjs` implements a disposable in-memory test runtime, not the GitHub bridge. `start-private-mac-pilot.command` is an operator-run launcher: it verifies the local port is free and the dedicated private Tailscale Serve HTTPS port is unconfigured, refuses Funnel, binds the application only to loopback, preserves all existing Serve routes, and removes only its verified mapping on normal exit. Requires the owner to authorize the private mapping and run in their own Terminal. A one-time enrollment code is printed only there, never sent through Dot. On a same-account mobile device, enroll a disposable passkey and deny a first fake move, then approve one fake move. Refresh to verify the synthetic mutation counter. All state is in memory; a restart invalidates the test credential on the server. This test host has no GitHub credentials or backend route. Tailscale identity headers are accepted only from loopback with exact configured owner and host; local process compromise remains outside this synthetic trust assumption. Do not reuse this configuration as production authorization without an independently reviewed persistent credential store, proper owner authentication, and per-call principal/scope binding.


### Local enrollment and decision UI refinement (synthetic only)

The optional macOS CoreImage QR helper is compiled locally with `/usr/bin/swiftc -O qr-enrollment.swift -o qr-enrollment`; do not commit the binary. The owner-run launcher prints the QR only in a local TTY, with the same 192-bit one-time grant and five-minute expiration. The initial private HTTPS URL uses a fragment, which the page removes immediately and retains in memory until the operator explicitly taps Enroll. Do not capture, upload, log or share the QR, fragment or grant. The scanned grant is isolated from password autofill.

The inline review card shows the exact fake action, scope, expiry and separate Deny/Approve buttons. Both decisions use the original authenticated, same-origin review endpoint, and approval still requires actual WebAuthn user verification. The owner-only diagnostic endpoint records only fixed stage codes; it never returns the grant, assertion, credential material, action digest or raw exception. An expired/failed/replayed decision remains refused.

Run `node --test` in this package. The optional native QR encoder test is skipped on non-macOS or when the local helper has not been compiled. A simulated browser test runs the actual host registration, denial and signed approval path, verifying zero mutations after denial and exactly one after approval. This is not a physical browser test or production approval integration. Actual iPhone enrollment was verified in the QR diagnostic pilot, but the earlier separate-page approval attempt did not mutate the fixture; the inline decision candidate requires a fresh phone acceptance test. No real GitHub write or production permission change.
