# Keep the web UI in sync with Quill

Use **Quill only** for UI design and synchronization. Every visible change in `web/` belongs
in the editable source in the same change. Design new screens before building them and retire
removed states. Follow [agent routing](agent-routing.md) and include the screens, states and
copy in the UI handover. Grok does not edit design files.

## Source and first use

The repository target is `design/web.quill` for the shared frame, Skull King and Ocho.
Check for it first. Treat existing `.pen` files and old references to them as historical.
Keep them unchanged. Never launch another editor or MCP server to satisfy this rule.

If the target is absent, the repository has no shared Quill source yet. Prefer an approved
GameOn Quill board supplied for this work. Review the document and embedded assets for
private data, unrelated work and permission to share before saving a separate copy in the
repository. Keep the original intact. If no suitable board is available, start a new Quill
document with the shared tokens and the affected screens. For a requested legacy migration,
Quill can open an archived drawing directly. Save to a new explicit `.quill` path and compare
the imported frames before adopting them. Never replace an existing source with an import.
Record which screens are covered and which still need migration.

## Agent workflow

1. Use the configured Quill MCP server. Quill's Settings → MCP shows the installed executable
   and configuration. The stdio command is the Quill executable with argument `mcp`. On a
   Mac with the standard app installation this is `/Applications/Quill.app/Contents/MacOS/quill mcp`.
   See [Quill's MCP documentation](https://github.com/AsP3X/quill/blob/master/app/AI.md).
2. Inspect `get_state` before opening or changing anything. Use `open_document` with the
   absolute source path, or start an empty document for first use. Confirm the document
   identity and target that document explicitly. Protect unrelated unsaved work.
3. Use `get_guide`, `read_layers` and `edit_layers`. Reuse components and variables from the
   document and the tokens in `web/src/styles/tokens.css`. Check copy, spacing, light and
   dark themes, phone and desktop layouts, and relevant empty, loading, error and disconnected
   states. Compare Quill's `screenshot` with the running app.
4. Call `save_document` with the document and the intended absolute `.quill` path. Verify
   the saved file on disk and inspect it in Quill before staging. A screenshot or export
   does not save the editable source. Never hand-edit a binary design or resolve it as text.
5. If a call times out, check document state and disk before repeating any edit or save.
   If MCP is unavailable, use the Quill app directly when safe. If the target, unsaved work
   or sharing permissions cannot be verified, leave the file untouched and report the
   operation, affected screens and remaining sync work. Never claim an unverified save.
