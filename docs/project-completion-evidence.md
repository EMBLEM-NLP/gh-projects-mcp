# Project completion evidence: read-only pilot

A Project Status of Done and a repository issue closure or pull request merge are
different signals; none implies the acceptance check passed. This offline
command compares GitHub Project snapshots and checks for explicit completion
evidence. It makes no network calls, writes no GitHub data, and does not treat a
missing item as deleted. It adds no tools or grants to the canonical tool catalog.

## Capture and run

Use the existing `gh_project_snapshot` read for the intended Project, without a
query filter. Keep the tool's actual JSON payload, not any surrounding transport
wrapper. Follow every continuation cursor, keeping the same Project and filters.
Save a single response as an object or all response pages as an ordered array.
Each capture must be complete; regenerate it if pagination fails or the count
changes. Tool snapshots are not an atomic historical feed. Treat the captures
and report as private, and keep them out of version control.

```sh
node scripts/project-completion-evidence.mjs --current current.json --previous previous.json --evidence evidence.json --check
```

Omit `--previous` for a baseline audit or `--evidence` to list missing evidence.
The report distinguishes implementation verification, partial evidence, explicit
unverified, superseded, and missing. It also calls out inaccessible state and
marks earlier receipts for review when a newly observed completion signal or
changed content could make a receipt stale. It uses observed diffs, not guesses
about intermediate changes, time or author.

## Evidence file

Use a local manifest scoped to the Project. This is sample data:

```json
{
  "schemaVersion": 1,
  "records": [
    {
      "itemId": "fixture-item-id",
      "disposition": "verified",
      "summary": "Verified fixture acceptance with independent readback.",
      "links": ["https://example.org/test-receipt"]
    }
  ]
}
```

Use `partial` when the artifact covers only part of the acceptance criteria;
`unverified` when no proof is available; `superseded` with a replacement link;
and `verified` only when the sources support the entire stated scope. When
available, add `transition` with `source` (the exact event receipt) and
`actor` and/or `occurredAt` (a UTC timestamp). Never substitute a Project date,
snapshot observation time, or the last editor for a missing event timestamp or
actor. The tool validates manifest shape, not the truth or availability of the
linked evidence. A reviewer must check both.

Exit status is 0 for a completed report, 1 when `--check` finds gaps, and 2
for input or usage errors. `--check` is a local diagnostic, not a GitHub
workflow gate. A fresh change still requires review: record the newly verified
evidence and audit the current snapshot after reviewing the diff.

## Future transport

A read-only collector can take periodic snapshots on the Mac and report changes
to the same harness. A future GitHub App receiver can trigger a readback for
Project item edits and repository issue changes. Validate deliveries, handle
duplicates and missed events, and use periodic reconciliation. Do not expose
the Model Context Protocol service as a webhook receiver or treat a webhook as
completion evidence. Saved-view column order is separate. No receiver, schedule,
automatic close, reopen or Project status write is installed by this pilot.

