# Browser-free Project view title changes

Use the existing `gh_project_view_edit` tool. A name-only request goes through
GitHub's [public Projects GraphQL API](https://docs.github.com/en/graphql/reference/projects#updateprojectv2view)
rather than fetching the full configuration or opening a browser. Requests that
also change layout, filter, visible fields or grouping retain their prior paths.

The command-line client reads an exact argument object from standard input.
Preview the target with a read-only Projects query first; the write flag is
specific to this invocation.

```sh
cat <<'JSON' | node scripts/projects.mjs call gh_project_view_edit --approve-write
{"owner":"example","number":1,"viewName":"Delivery Roadmap","name":"🗓️ Delivery Roadmap"}
JSON
```

The tool matches the exact existing title within the selected Project, resolves
it to a stable view ID, sends only the ID and title as GraphQL variables, and
reads the numbered view back independently. The receipt verifies the ID, number,
title, layout, filter and Project URL. To avoid implying broader coverage,
it lists visible fields, sorting, grouping and date bindings as unverified.
An unacknowledged or unverified write is never automatically replayed. Read
the title before deciding whether a new invocation is necessary.

## Release gate

The local regression uses the actual command-line client, standard input/output
Model Context Protocol, and direct API backend against a loopback GraphQL
fixture, not live GitHub.

Before declaring live support, use a separately authorized disposable Project
view and the intended GitHub backend. Record the original view number, ID, URL,
name, layout, filter and settings; rename it once to a title containing an
actual emoji, requiring exact readback including the variation selector.
Independently check that the URL and settings are unchanged. Check settings not
returned by the title-only API separately, including Roadmap date selection
where applicable. Verify restoring the original name as a separately approved
action. Keep failures visible; do not fall back to a browser and count that as
a headless pass.
