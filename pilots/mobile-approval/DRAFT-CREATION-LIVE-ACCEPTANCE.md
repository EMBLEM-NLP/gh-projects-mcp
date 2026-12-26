# Draft creation live acceptance and receipt gap

A dedicated private disposable Project test on 2026-12-25 verified:
- Denial returned an explicit denial and independent Project reads remained at two items.
- One real owner passkey approval created one draft issue with the exact title and body and expected status; the original two records remained unchanged.
- The owner service reported an uncertain result. Its durable intent journal recorded a single uncertain creation, alongside the previous verified status transition. Do not replay or reset this intent.

The backend command documented by GitHub returns a Project item identifier. The exact live acknowledgement was not retained; the root cause is not yet proven. The automatic item-added status workflow may settle after the initial read.

The candidate now separates acknowledgement decoding from bounded read-only verification. Matching acknowledgement ID, one added draft, complete independent reads and preservation of the baseline are required. Missing/mismatched acknowledgement stays uncertain. No mutation retry is introduced. Live qualification of this revision requires a separately approved new disposable intent, never replay of the existing one.

Source: https://cli.github.com/manual/gh_project_item-create and https://github.com/cli/cli/blob/trunk/pkg/cmd/project/item-create/item_create_test.go.
