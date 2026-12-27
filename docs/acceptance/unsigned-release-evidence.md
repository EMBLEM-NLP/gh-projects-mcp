# Unsigned release evidence index v1

Run `node --test test/unsigned-release-evidence.test.mjs` for the fabricated example.
The module exports only `unsignedReleaseEvidence(input)`. It reads no files, environment
or network and returns compact JSON with recursively sorted ASCII keys and no trailing
newline. Encode as UTF-8. The output always says HOLD, UNSIGNED, authorization NONE,
evidenceAuthentication UNKNOWN and candidateAuthentication UNKNOWN.

Supply plain records with exactly the fields in the test's fixture. Use fixed, nonempty
ArrayBuffers containing the exact raw bytes, with no surrounding buffer pool. Supply an
expectedSha256 field for every entry. Use null for UNKNOWN or a lowercase SHA-256 hex
reference. STALE means a digest mismatch. DECLARED_MATCH means byte equality against a
caller-supplied reference only. These labels establish neither freshness nor authenticity.
The generator does no parsing, redaction, trust validation, time check or approval.
Do not supply secrets. It rejects missing slots, malformed pins, getters and inconsistent
receipt envelopes. An envelope is an external declaration. Opaque receipt contents,
role separation, completeness and successful outcomes require independent verification.

Declare the exact commit and tree, Node and npm versions, platform (linux/amd64 or
linux/arm64), platform-specific base image digest and full Git SHAs for checkout,
setup-node and upload-artifact. Review the workflow list separately if actions change.
Use one index per platform. These are declarations, not proof of runtime support.
The test values are fictional. No candidate release artifacts are produced here.

## After remediation

1. Independently verify the checkout, workflow pins and resolved toolchain. Inventory
   the source archive, frozen tool contract and package.json. Record root full and
   production-only lock SBOMs, mobile and Code Mode lock SBOMs separately.
2. Build twice in isolated clean environments. Compare actual npm tarballs, extracted
   file inventories and SBOMs. Resolve the OCI index for the exact platform, verify
   the manifest bytes against the registry digest and inspect the shipped filesystem,
   application dependencies and OS packages. A lock projection cannot fill those roles.
3. Independently verify provenance signatures, issuer, workflow identity, subject
   digests, revocation and current trust policy outside this module. Verify each receipt
   against the declared source, npm and OCI digests and its own scope. Recheck drift,
   rollback readiness, negative tests and independent reviewer, distributor and owner
   authority. Record Local Codex, Managed Codex Cloud, iOS Safari and Windows/Edge
   observations separately. Synthetic results cannot establish host acceptance.
4. Missing evidence prevents indexing. Unknown or stale references require reconciliation.
   Even a complete matching index conveys no release or dispatch authority.
