#!/usr/bin/env node
/**
 * GDevelop 5 Extension Import & Sync CLI
 *
 * Subcommands:
 *   list                                          List all extensions in the local catalog
 *   validate <ext...>                             Validate extension JSON & JS syntax
 *   status <project>                              Compare installed project extensions vs catalog
 *   diff <ext> <project>                          Semantic diff between local extension & project copy
 *   import <ext...> --project <proj> [flags]      Direct lossless import/upgrade into a project on disk
 *   export <extName> --project <proj> [--out f]   Extract an extension from a project to standalone JSON
 *   remove <extName> --project <proj> [flags]     Safely remove an extension (checks scene references)
 *   mcp-plan <ext> [--project <proj>] [flags]     Generate live GDevelop MCP sync bundle (structure.js + events.json)
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_REPO_ROOT,
  discoverExtensions,
  resolveExtensionInputs,
  validateExtension,
} from './lib/catalog.mjs';
import {
  loadProject,
  diffExtensions,
  importExtensionsIntoProject,
  removeExtensionFromProject,
  exportExtensionFromProject,
} from './lib/project-io.mjs';
import { generateMcpSyncPlan } from './lib/mcp-sync.mjs';

function parseArgs(argv) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq !== -1) {
        flags[a.slice(2, eq)] = a.slice(eq + 1);
      } else {
        const key = a.slice(2);
        const next = argv[i + 1];
        if (
          ['project', 'out', 'out-dir', 'dir'].includes(key) &&
          next !== undefined &&
          !next.startsWith('--')
        ) {
          flags[key] = next;
          i++;
        } else {
          flags[key] = true;
        }
      }
    } else if (a === '-p' && argv[i + 1]) {
      flags.project = argv[++i];
    } else if (a === '-o' && argv[i + 1]) {
      flags.out = argv[++i];
    } else if (a === '-h') {
      flags.help = true;
    } else {
      positionals.push(a);
    }
  }
  return { command: positionals[0] || 'help', args: positionals.slice(1), flags };
}

function pad(str, width) {
  const s = String(str ?? '');
  return s.length >= width ? s : s + ' '.repeat(width - s.length);
}

function printHelp() {
  console.log(`
GDevelop 5 Extension Import & Sync CLI

Usage:
  node ext-import.mjs <command> [arguments] [options]

Commands:
  list                                            List extensions discovered in the catalog
  validate <ext...>                               Validate extension JSON schema & embedded JS syntax
  status <project>                                Audit extensions installed in a GDevelop project
  diff <ext> <project>                            Show semantic diff between local extension & project
  import <ext...> --project <project>             Import or upgrade extension(s) directly into a project
  export <extName> --project <project> [--out p]  Export an extension from a project to standalone JSON
  remove <extName> --project <project>            Safely remove an extension from a project
  mcp-plan <ext> [--project <project>]            Generate GDevelop MCP live-sync bundle

Options:
  --project, -p <path>   Path to a GDevelop project .json file or project folder
  --dir <path>           Override catalog search directory (default: GDevelop_Extensions root)
  --out, -o <path>       Output file path (for export)
  --out-dir <path>       Output directory (for mcp-plan; defaults to stdout summary if omitted)
  --dry-run              Preview changes without writing to disk
  --no-backup            Skip creating .ext-backups/ snapshot before modifying project files
  --force                Bypass breaking-change / in-use safety guards
  --full                 Force full MCP sync plan even when --project is provided
  --prune                Include deletion of obsolete functions in MCP structure script
  --json                 Emit machine-readable JSON output

Notes:
  - <ext> accepts a catalog name (e.g. Tween3D), a .json file path, or a folder of .json extensions.
  - Direct "import" modifies the project on disk (close the project in GDevelop first, or reopen it
    afterward). To import/sync into an ALREADY OPEN GDevelop editor, use "mcp-plan".
`);
}

function printDiffSummary(diff, extName) {
  if (diff.identical) {
    console.log(`  ${extName}: identical (0 semantic differences)`);
    return;
  }
  if (diff.metadataChanges.length > 0) {
    console.log('  Metadata:');
    for (const m of diff.metadataChanges) {
      const fromShort = m.from.length > 60 ? m.from.slice(0, 57) + '...' : m.from;
      const toShort = m.to.length > 60 ? m.to.slice(0, 57) + '...' : m.to;
      console.log(`    ~ ${m.field}: "${fromShort}" -> "${toShort}"`);
    }
  }
  if (diff.dependenciesChanged) console.log('  ~ Dependencies changed');
  if (diff.variablesChanged.global) console.log('  ~ Global extension variables changed');
  if (diff.variablesChanged.scene) console.log('  ~ Scene extension variables changed');

  const showFnDiff = (label, fd) => {
    if (fd.added.length === 0 && fd.removed.length === 0 && fd.changed.length === 0) return;
    console.log(`  ${label}:`);
    for (const n of fd.added) console.log(`    + ${n}`);
    for (const n of fd.removed) console.log(`    - ${n}`);
    for (const c of fd.changed) {
      const tags = [];
      if (c.settingsChanged) tags.push('settings');
      if (c.paramsChanged) tags.push('params');
      if (c.codeChanged) tags.push('js');
      console.log(`    ~ ${c.name} [${tags.join(', ')}]`);
    }
  };

  showFnDiff('Free functions', diff.freeFunctions);

  if (
    diff.behaviors.added.length ||
    diff.behaviors.removed.length ||
    diff.behaviors.changed.length
  ) {
    console.log('  Behaviors:');
    for (const b of diff.behaviors.added) console.log(`    + ${b}`);
    for (const b of diff.behaviors.removed) console.log(`    - ${b}`);
    for (const b of diff.behaviors.changed) {
      const tags = [];
      if (b.settingsChanged) tags.push('settings');
      if (b.propertiesChanged) tags.push('props');
      if (b.sharedPropertiesChanged) tags.push('sharedProps');
      console.log(`    ~ ${b.name}${tags.length ? ` [${tags.join(', ')}]` : ''}`);
      showFnDiff(`  ${b.name} functions`, b.functions);
    }
  }

  if (
    diff.customObjects.added.length ||
    diff.customObjects.removed.length ||
    diff.customObjects.changed.length
  ) {
    console.log('  Custom Objects:');
    for (const o of diff.customObjects.added) console.log(`    + ${o}`);
    for (const o of diff.customObjects.removed) console.log(`    - ${o}`);
    for (const o of diff.customObjects.changed) {
      const tags = [];
      if (o.settingsChanged) tags.push('settings');
      if (o.propertiesChanged) tags.push('props');
      if (o.childrenChanged) tags.push('children');
      console.log(`    ~ ${o.name}${tags.length ? ` [${tags.join(', ')}]` : ''}`);
      showFnDiff(`  ${o.name} functions`, o.functions);
    }
  }
}

function main() {
  const { command, args, flags } = parseArgs(process.argv.slice(2));
  const repoRoot = flags.dir ? path.resolve(flags.dir) : DEFAULT_REPO_ROOT;
  const asJson = Boolean(flags.json);

  if (flags.help || command === 'help' || command === '--help') {
    printHelp();
    return;
  }

  if (command === 'list') {
    const catalog = discoverExtensions(repoRoot);
    if (asJson) {
      console.log(
        JSON.stringify(
          catalog.map(({ data, ...meta }) => meta),
          null,
          2
        )
      );
      return;
    }
    console.log(`\nDiscovered ${catalog.length} extension(s) under ${repoRoot}:\n`);
    console.log(
      `${pad('Name', 28)} ${pad('Ver', 8)} ${pad('Beh', 4)} ${pad('Obj', 4)} ${pad('Fns', 5)} Path`
    );
    console.log('-'.repeat(92));
    for (const c of catalog) {
      console.log(
        `${pad(c.name, 28)} ${pad(c.version, 8)} ${pad(c.behaviors, 4)} ${pad(c.customObjects, 4)} ${pad(c.totalFunctions, 5)} ${c.relativePath}`
      );
    }
    return;
  }

  if (command === 'validate') {
    if (args.length === 0) throw new Error('validate requires at least one extension name, file, or folder.');
    const entries = resolveExtensionInputs(args, { repoRoot });
    const results = entries.map((entry) => ({
      name: entry.name,
      version: entry.version,
      filePath: entry.filePath,
      ...validateExtension(entry.data, entry.filePath),
    }));
    const allValid = results.every((r) => r.valid);
    if (asJson) {
      console.log(JSON.stringify({ valid: allValid, results }, null, 2));
    } else {
      for (const r of results) {
        const status = r.valid ? 'OK  ' : 'FAIL';
        console.log(
          `[${status}] ${r.name} v${r.version} (${r.stats.jsBlocks} JS blocks, ${r.stats.behaviors} behaviors, ${r.stats.customObjects} objects)`
        );
        for (const e of r.errors) console.log(`  ERROR: ${e}`);
        for (const w of r.warnings) console.log(`  WARN:  ${w}`);
      }
    }
    if (!allValid) process.exit(1);
    return;
  }

  if (command === 'status') {
    const projectArg = args[0] || flags.project;
    if (!projectArg) throw new Error('status requires a <project> file or folder.');
    const loaded = loadProject(projectArg);
    const catalog = discoverExtensions(repoRoot);
    const catalogMap = new Map(catalog.map((c) => [c.name, c]));

    const rows = loaded.extensions.map((ext) => {
      const cat = catalogMap.get(ext.name);
      if (!cat) {
        return {
          name: ext.name,
          projectVersion: ext.version || '0.0.0',
          catalogVersion: null,
          status: 'EXTERNAL',
          catalogPath: null,
        };
      }
      const diff = diffExtensions(ext, cat.data);
      let status = 'UP TO DATE';
      if (!diff.identical) {
        status = ext.version !== cat.version ? 'UPDATE AVAILABLE' : 'DIFFERS';
      }
      return {
        name: ext.name,
        projectVersion: ext.version || '0.0.0',
        catalogVersion: cat.version,
        status,
        catalogPath: cat.relativePath,
      };
    });

    if (asJson) {
      console.log(
        JSON.stringify(
          { projectFile: loaded.projectFile, isFolderProject: loaded.isFolderProject, extensions: rows },
          null,
          2
        )
      );
      return;
    }

    console.log(`\nProject: ${loaded.projectFile} (${loaded.isFolderProject ? 'folder project' : 'single-file'})\n`);
    console.log(
      `${pad('Extension', 26)} ${pad('Installed', 10)} ${pad('Catalog', 10)} ${pad('Status', 18)} Source`
    );
    console.log('-'.repeat(92));
    for (const r of rows) {
      console.log(
        `${pad(r.name, 26)} ${pad(r.projectVersion, 10)} ${pad(r.catalogVersion || '-', 10)} ${pad(r.status, 18)} ${r.catalogPath || '(not in catalog)'}`
      );
    }
    return;
  }

  if (command === 'diff') {
    const extArg = args[0];
    const projectArg = args[1] || flags.project;
    if (!extArg || !projectArg) throw new Error('Usage: diff <ext> <project>');
    const [entry] = resolveExtensionInputs([extArg], { repoRoot });
    const loaded = loadProject(projectArg);
    const existing = loaded.extensions.find((e) => e.name === entry.name);
    if (!existing) {
      if (asJson) {
        console.log(JSON.stringify({ installed: false, extensionName: entry.name, incomingVersion: entry.version }, null, 2));
      } else {
        console.log(`Extension "${entry.name}" (v${entry.version}) is not yet installed in ${loaded.projectFile}.`);
      }
      return;
    }
    const diff = diffExtensions(existing, entry.data);
    if (asJson) {
      console.log(JSON.stringify({ installed: true, extensionName: entry.name, diff }, null, 2));
    } else {
      console.log(`\nDiff for ${entry.name} (project v${existing.version || '?'} -> local v${entry.version}):`);
      printDiffSummary(diff, entry.name);
    }
    return;
  }

  if (command === 'import') {
    const projectArg = flags.project;
    if (args.length === 0 || !projectArg) {
      throw new Error('Usage: import <ext...> --project <project> [--dry-run] [--no-backup] [--force]');
    }
    const entries = resolveExtensionInputs(args, { repoRoot });
    const report = importExtensionsIntoProject(projectArg, entries, {
      dryRun: Boolean(flags['dry-run']),
      noBackup: Boolean(flags['no-backup']),
      force: Boolean(flags.force),
    });
    if (asJson) {
      console.log(JSON.stringify(report, null, 2));
      return;
    }
    const tag = report.dryRun ? '[DRY RUN] ' : '';
    console.log(`\n${tag}Import report for ${report.projectFile}:`);
    for (const i of report.installed) console.log(`  + Installed ${i.name} v${i.version}`);
    for (const u of report.upgraded) {
      console.log(`  ^ Upgraded  ${u.name} v${u.fromVersion || '?'} -> v${u.toVersion}`);
    }
    for (const n of report.unchanged) console.log(`  = Unchanged ${n.name} v${n.version}`);
    for (const w of report.warnings) console.log(`  ! Warning:  ${w}`);
    for (const b of report.backupPaths) console.log(`  Backup:     ${b}`);
    return;
  }

  if (command === 'export') {
    const extName = args[0];
    const projectArg = flags.project;
    if (!extName || !projectArg) {
      throw new Error('Usage: export <extName> --project <project> [--out <file.json>]');
    }
    const res = exportExtensionFromProject(projectArg, extName, flags.out);
    if (asJson) {
      console.log(JSON.stringify(res, null, 2));
    } else {
      console.log(`Exported ${res.extensionName} v${res.version} -> ${res.outFile}`);
    }
    return;
  }

  if (command === 'remove') {
    const extName = args[0];
    const projectArg = flags.project;
    if (!extName || !projectArg) {
      throw new Error('Usage: remove <extName> --project <project> [--dry-run] [--force]');
    }
    const res = removeExtensionFromProject(projectArg, extName, {
      dryRun: Boolean(flags['dry-run']),
      noBackup: Boolean(flags['no-backup']),
      force: Boolean(flags.force),
    });
    if (asJson) {
      console.log(JSON.stringify(res, null, 2));
    } else {
      const tag = res.dryRun ? '[DRY RUN] ' : '';
      console.log(`${tag}Removed ${res.removed} v${res.version} from ${res.projectFile}`);
      for (const b of res.backupPaths) console.log(`  Backup: ${b}`);
    }
    return;
  }

  if (command === 'mcp-plan') {
    const extArg = args[0];
    if (!extArg) {
      throw new Error('Usage: mcp-plan <ext> [--project <project>] [--out-dir <dir>] [--full] [--prune]');
    }
    const [entry] = resolveExtensionInputs([extArg], { repoRoot });
    const validation = validateExtension(entry.data, entry.filePath);
    if (!validation.valid) {
      throw new Error(
        `Validation failed for "${entry.name}":\n${validation.errors.map((e) => `  - ${e}`).join('\n')}`
      );
    }

    let existing = null;
    if (flags.project) {
      const loaded = loadProject(flags.project);
      existing = loaded.extensions.find((e) => e.name === entry.name) || null;
    }

    const plan = generateMcpSyncPlan(entry.data, existing, {
      full: Boolean(flags.full),
      prune: Boolean(flags.prune),
    });

    if (flags['out-dir']) {
      const outDir = path.resolve(flags['out-dir']);
      fs.mkdirSync(outDir, { recursive: true });
      const structurePath = path.join(outDir, `${entry.name}.structure.js`);
      const eventsPath = path.join(outDir, `${entry.name}.events.json`);
      const summaryPath = path.join(outDir, `${entry.name}.summary.json`);
      fs.writeFileSync(structurePath, plan.structureScript, 'utf8');
      fs.writeFileSync(eventsPath, JSON.stringify(plan.eventCalls, null, 2) + '\n', 'utf8');
      fs.writeFileSync(
        summaryPath,
        JSON.stringify(
          {
            ...plan.summary,
            identical: plan.identical,
            warnings: plan.warnings,
            files: { structurePath, eventsPath },
          },
          null,
          2
        ) + '\n',
        'utf8'
      );

      if (asJson) {
        console.log(
          JSON.stringify(
            {
              ...plan.summary,
              identical: plan.identical,
              warnings: plan.warnings,
              files: { structurePath, eventsPath, summaryPath },
            },
            null,
            2
          )
        );
      } else {
        console.log(`\nGenerated GDevelop MCP sync bundle for ${plan.extensionName} v${plan.version} (${plan.mode} mode):`);
        console.log(`  Structure script (run_script):    ${structurePath}`);
        console.log(`  Event calls (generate_events):    ${eventsPath} (${plan.eventCalls.length} call(s))`);
        console.log(`  Summary:                          ${summaryPath}`);
        if (plan.identical) {
          console.log('  Note: Extension is already semantically identical to the target project.');
        }
        for (const w of plan.warnings) console.log(`  ! Warning: ${w}`);
      }
      return;
    }

    if (asJson) {
      console.log(JSON.stringify(plan, null, 2));
    } else {
      console.log(`\nMCP sync plan for ${plan.extensionName} v${plan.version} (${plan.mode} mode):`);
      console.log(`  Free functions:  ${plan.summary.freeFunctions}`);
      console.log(`  Behaviors:       ${plan.summary.behaviors}`);
      console.log(`  Custom objects:  ${plan.summary.customObjects}`);
      console.log(`  Event calls:     ${plan.summary.eventCallsCount}`);
      console.log(`  Warnings:        ${plan.summary.warningsCount}`);
      if (plan.identical) console.log('  Status:          Already identical to project (0 event calls needed).');
      for (const w of plan.warnings) console.log(`  ! Warning: ${w}`);
      console.log('\nPass --out-dir <dir> to write structure.js and events.json to disk.');
    }
    return;
  }

  throw new Error(`Unknown command: "${command}". Run with --help for usage.`);
}

try {
  main();
} catch (err) {
  console.error(`Error: ${err.message}`);
  process.exit(1);
}
