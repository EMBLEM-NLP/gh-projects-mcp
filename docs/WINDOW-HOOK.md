# Local GitHub window hook (opt-in)

This sample Codex `PostToolUse` handler is a client-side convenience, not an MCP
server hook or an authorization mechanism. It never calls GitHub, changes
permissions or executes any command from a tool result. It invokes macOS
`/usr/bin/open` only with a canonical HTTPS GitHub destination. It does not
register automatically or run on non-macOS clients.

## Routing

| Verified tool result | Target |
| --- | --- |
| One verified view created or renamed | Exact Project view |
| Multiple verified views created | One Project link, not several tabs |
| Issue or PR created, with a returned matching canonical URL | Exact issue or PR |
| Native sub-issue link explicitly applied with verified readback and an acknowledged mutation | Parent issue |

Item adds can return an existing item ID and field edits can return a generic
success message. Both are deliberately excluded, as are issue metadata edits
and view reapplications without proof of a new change. Older sub-issue tool
versions without a readback receipt do not open a window.
Read calls, previews, errors, unrecognized schemas, plan mode and CI do not
trigger navigation. Approvals remain entirely on the original tool call. A local
marker suppresses repeated opens of the same URL within a Codex turn. macOS's
default browser decides whether to reuse an existing tab across turns.

## Enable on an interactive Mac only

1. Copy `hooks/github-targets.example.json` to a local config file and fill in
   verified Project URLs and exact repo names. No credentials
   belong in this file. For a different MCP server alias, adjust both the
   `servers` list in your config and the hook matcher.
2. Merge the desired entry from `hooks/codex-post-tool-use.example.json` into
   your Codex hook config, using absolute paths to Node and the script. Quote
   the paths in the command if they contain spaces. Review and trust the hook
   through Codex's normal hook process.
3. Set `GH_PROJECTS_OPEN_MODE=writes` and
   `GH_PROJECTS_OPEN_CONFIG=/absolute/path/to/your-config.json` in the
   interactive Codex process that will run it. Do not export these variables
   globally or in a scheduled/headless Codex job. Unset the mode to turn it off.

See [Codex hook docs](https://learn.chatgpt.com/docs/hooks#posttooluse). The
examples are not installed or activated by the plugin. Dot, ChatGPT or cloud
clients should deliver the verified link in their own UI rather than try to
open a window on a remote MCP host. Verify any additional tool result shape
before adding it to the matcher.
