# GDevelop 5 Extension Import & Sync Toolkit

Zero-dependency Node.js CLI & library for importing, upgrading, diffing, exporting, removing, and live-syncing local GDevelop 5 `.json` extensions across projects.

Supports **two workflows**:
1. **Direct Project Import (`import` / `export` / `remove`):** 100% lossless injection into any GDevelop project on disk (both single-file `.json` projects and multi-file `folderProject: true` projects), with automatic timestamped backups, atomic writes, JS syntax validation, and scene reference safety checks.
2. **Live Open-Editor MCP Sync (`mcp-plan`):** Generates an idempotent `run_script` payload (`*.structure.js`) + diff-minimal `generate_events` payloads (`*.events.json`) so local `.json` extensions can be installed or updated directly inside an **already-open GDevelop editor** via the GDevelop MCP without closing/reopening the project or manually clicking **Import extension**.

---

## Quick Start

Run commands from `tools/extension-importer/` (or pass the path to `ext-import.mjs`):

```bash
# List all extensions discovered across GDevelop_Extensions/
node ext-import.mjs list

# Check status of all extensions installed in a GDevelop project
node ext-import.mjs status "C:\Users\chris\Documents\GDevelop projects\Walk and Talk Test"

# Semantic diff between a local extension (or file) and the project's installed copy
node ext-import.mjs diff Tween3D "C:\Users\chris\Documents\GDevelop projects\Walk and Talk Test"

# Validate one or more extensions (schema, naming, embedded JS syntax)
node ext-import.mjs validate Tween3D Material3DCore
```

### Direct Import / Upgrade / Export / Remove (Project on Disk)

> **Tip:** Close the project in GDevelop before modifying its `.json` on disk (or reopen it afterward), otherwise saving in GDevelop will overwrite disk changes. For an already-open project, use `mcp-plan` below.

```bash
# Import or upgrade by catalog name, .json file path, or a whole folder (e.g. "Extensions to import")
node ext-import.mjs import Tween3D Material3DCore --project "C:\path\to\MyProject"
node ext-import.mjs import "C:\path\to\Extensions to import" --project "C:\path\to\MyProject"

# Preview without writing
node ext-import.mjs import Tween3D --project "C:\path\to\MyProject" --dry-run

# Export an extension out of a project into a clean standalone .json
node ext-import.mjs export Tween3D --project "C:\path\to\MyProject" --out Tween3D.json

# Safely remove an extension (blocks if any scene/object/event still references it unless --force)
node ext-import.mjs remove Tween3D --project "C:\path\to\MyProject"
```

Backups are automatically saved to `<projectDir>/.ext-backups/` (keeping the 10 most recent per file). Pass `--no-backup` to skip.

### Live Sync into an Open GDevelop Editor (MCP Bundle)

```bash
# Full install plan (for a brand-new extension not yet in the open project)
node ext-import.mjs mcp-plan Tween3D --out-dir ./out

# Incremental diff-only sync plan against a project (emits compact edit_js hunks only for changed JS!)
node ext-import.mjs mcp-plan Tween3D --project "C:\path\to\MyProject" --out-dir ./out
```

Outputs:
- `<Name>.structure.js` — Paste/pass to GDevelop MCP `run_script` (idempotently creates/updates extension metadata, dependencies, variables, behaviors, custom objects, child objects, and function signatures/parameters).
- `<Name>.events.json` — Exact `generate_events` call payloads (uses EventScript `js """..."""` for new functions and minimal unique `edits` hunks for updated `JsCode` functions).
- `<Name>.summary.json` — Plan summary and any MCP compatibility warnings.

---

## Testing

```bash
node test-importer.mjs
```

## Architecture

- `ext-import.mjs` — CLI entrypoint (`list`, `validate`, `status`, `diff`, `import`, `export`, `remove`, `mcp-plan`)
- `lib/catalog.mjs` — Recursive extension discovery, input resolution (name / file / folder), JS & schema validation, export normalization
- `lib/project-io.mjs` — Single-file & multi-file (`folderProject: true`) project I/O, atomic writes, backup rotation, reference scanner, breaking-change guard, semantic diff engine
- `lib/mcp-sync.mjs` — GDevelop MCP `run_script` & `generate_events` compiler with minimal JsCode diff hunking
- `test-importer.mjs` — Automated test suite covering catalog, single-file & folder projects, guards, MCP generation, and CLI
