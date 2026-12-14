# Codex browser handoff (opt-in)

This sample Codex `PostToolUse` handler is a client-side convenience, not an MCP
server hook or an authorization mechanism. It never calls GitHub, changes
permissions, launches a browser process or executes any command from a tool
result. It supplies the exact canonical HTTPS GitHub target to Codex through
`PostToolUse` `additionalContext`. Codex can show that target with its built-in
`@Browser`. If browser use is unavailable, blocked or declined, Codex should
return the clickable link instead. There is no Safari or shell fallback.
This relies on the agent acting on hook context, not a direct app command.
It does not register automatically or run on non-macOS clients.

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
produce a handoff. Approvals remain entirely on the original tool call. A local
marker suppresses repeat handoffs for the same destination within a Codex turn.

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

See [Codex hook docs](https://learn.chatgpt.com/docs/hooks#posttooluse) and the
[built-in browser guide](https://learn.chatgpt.com/docs/browser#computer-use-in-the-browser). The
examples are not installed or activated by the plugin. Dot, ChatGPT or cloud
clients should deliver the verified link in their own UI rather than try to
open a window on a remote MCP host. Verify any additional tool result shape
before adding it to the matcher.
