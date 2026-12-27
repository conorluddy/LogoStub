# LogoStub for local agents

The optional Node server uses MCP over stdio. It uses the same pinned font bytes, shaping library, recipes and geometry as the browser. The browser has no connection to this server.

## Connect a client

Run `npm ci` in the checkout first. With Codex installed, register the checkout from its root.

```sh
codex mcp add logostub -- node "$PWD/apps/mcp/server.ts"
```

For another client, configure `node` as the command and use the absolute path to `apps/mcp/server.ts` as its sole argument. The server writes protocol messages on stdout and opens no network listener. Your client may send names, images and project data to its model provider. Use the standalone browser for work that should stay off that channel.

By default, the server exchanges inline JSON in memory. To use files, set `LOGOSTUB_PROJECT_ROOT` to a dedicated existing directory in the server environment. File tools accept a single JSON basename. They refuse nested paths, symlinks, existing destinations and files larger than 20 MiB. Keep sensitive and unrelated files outside that directory.

## Try a round trip

Ask your agent to open a project, generate a sheet, show its preview and save the project before closing the session. Alternatively, start with the checked [Afterset specimen](../fixtures/proofs/project.json). Pass its parsed contents to `open_project` under `project`. Use `design` for an exported design, or `filename` for a permitted file.

1. Call `open_project` with `{}` to get an empty session handle and revision 0.
2. Use that returned handle for `generate_contact_sheet`. Substitute the handle for the placeholder below.
3. Use the resulting sheet ID with `render_preview`. Select recipe IDs from its ordered rows. Cell numbers are meaningful only on that sheet.
4. Call `compose_wordmark` with a `parentId` and `trackingDeltaEm` such as 0.01 to create a variant. Send the latest revision and a fresh request ID.
5. Save with `save_project`. Supply `proofSheetId` to include frozen outlines. Import the resulting project JSON in LogoStub.

```json
{
  "projectId": "<returned project ID>",
  "expectedRevision": 0,
  "requestId": "sheet-1",
  "brief": {
    "name": "Afterset",
    "mood": "Industrial",
    "boundaries": [5],
    "algorithm": 2
  },
  "seed": 48291,
  "count": 16
}
```

Each write requires `expectedRevision` and `requestId`. Retry an identical request to retrieve its original receipt. A stale revision or a reused key with a different payload fails. Save before closing the client. A session handle belongs to one running process.

## Tools

| Purpose | Tools |
| --- | --- |
| Portable files | `open_project`, `save_project` |
| Search and eligibility | `analyse_brand`, `search_fonts`, `inspect_font`, `list_treatments` |
| Explore | `generate_contact_sheet`, `compose_wordmark`, `evaluate_wordmark` |
| Branch | `record_feedback`, `evolve_sheet` |
| Inspect and edit | `inspect_glyph`, `measure_pair`, `detect_opportunities`, `modify_wordmark` |
| Proof and export | `render_preview`, `render_comparison`, `export_wordmark` |

The server advertises strict schemas. Positions use integer ticks of 1/100,000 em. Inputs ending in `Em` use em units. Boundaries are zero-based source grapheme positions. Obtain a current fingerprint from `inspect_glyph` before editing. Set `preview` on `modify_wordmark` to inspect without saving. Experimental FT edits require the geometry digest, explicit opt-in and a matching preview ID.

For `export_wordmark`, pass `recipeId` and format `svg`, `optimised`, `png` or `design`. Use `sheetId` with `pdf` for vector contact sheets. PNGs are image blocks. PDFs are returned as base64. Only request large proofs when needed.

See the [stdio integration tests](../tests/mcp.test.ts) for executable examples, including error handling and frozen previews.
