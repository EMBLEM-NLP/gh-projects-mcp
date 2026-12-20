# Offline Project operation preview prototype

Related: [Issue #132: [P1 High] Close headless Project item removal and issue triage gaps](https://github.com/EMBLEM-NLP/gh-projects-mcp/issues/132).

Run the standalone preview with Node.js (no packages, credentials, network calls, or connected services):

```sh
node scripts/project-operation-preview.mjs < fixture.json
node --test test/project-operation-preview.test.mjs
```

JSON output has `mode: "read_only_preview"`, `mutationsPerformed: 0`, and `ok`. Exit status is 0 for a satisfiable preview or 1 for rejection. No flag can apply a plan. The program cannot create Projects, add items, change permissions, remove memberships, or delete issues.

## Prototype input contract

Supply synthetic fixtures or reviewed, normalized read-only input. A Project identity is `{ owner, number, id }`. Keep the expected identities separate from the observed fixture. This program checks submitted input; it **does not authenticate the snapshot**, prove freshness, implement an actual Project creation dialog, or certify live GitHub behavior. A future read-only adapter must fetch and verify the actual GitHub scope, completeness (including archive states), and observed origin independently before integrating this planner. Do not feed production or sensitive data into fixture tests.

- **Import:** Set `operation: "import"`, `expectedProject`, `expectedRepository` (an `owner/name`), and `draft: { project, sourceRepository, defaultRepository, visibility, autoAdd, candidates, candidateCount }`. This first slice requires private visibility, disabled Auto-add, exact repository match, and zero initial imports. A rejected source includes the expected and observed repository names, not a runnable change.
- **Remove:** Set `operation: "remove"`, `expectedProject`, `expectedPreserveProject`, `expectedRepository`, `itemIds`, `expectedItemCount`, and two independent `target` and `preserve` snapshots of shape `{ project, complete, totalCount, items }`. A membership is `{ id, contentId, repository, url, archived }`. Preview each exact target ID alongside the original Project/item ID that remains. Check for matching source content and URL, distinct Projects/item IDs, complete snapshots, and unrelated target items left untouched. This v1 intentionally supports only a single preserved Project and canonical GitHub issue or pull request URLs; draft issues and incomplete or filtered snapshots are out of scope.

## References

- [GitHub CLI project item-list](https://cli.github.com/manual/gh_project_item-list): the documented underlying list command is separate from this prototype.
- [GitHub CLI project item-delete](https://cli.github.com/manual/gh_project_item-delete) and [GitHub Docs: Archiving items from your project](https://docs.github.com/en/issues/planning-and-tracking-with-projects/managing-items-in-your-project/archiving-items-from-your-project): membership removal is distinct from Archive. This prototype calls neither operation.
