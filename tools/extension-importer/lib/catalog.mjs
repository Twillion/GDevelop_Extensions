/**
 * Extension discovery, normalization, and validation for GDevelop 5 extensions.
 * Pure Node.js ESM — zero external dependencies.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/** Default root of the GDevelop_Extensions repository. */
export const DEFAULT_REPO_ROOT = path.resolve(__dirname, '..', '..', '..');

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  '.ext-backups',
  'tools',
  'reference',
  'published',
  'demos',
  'dist',
  'build',
  'coverage',
]);

/**
 * Normalize a GDevelop JsCode `inlineCode` field (which GDevelop project saves
 * may store as an array of lines, while standalone exports use a single string).
 */
export function normalizeInlineCode(inlineCode) {
  if (Array.isArray(inlineCode)) {
    return inlineCode.join('\n').replace(/\r\n/g, '\n');
  }
  if (typeof inlineCode === 'string') {
    return inlineCode.replace(/\r\n/g, '\n');
  }
  return '';
}

/**
 * Return true if a parsed JSON object looks like a GDevelop EventsFunctionsExtension.
 */
export function isExtensionJson(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
  if (typeof obj.name !== 'string' || !obj.name.trim()) return false;
  // Exclude full GDevelop project files
  if (Array.isArray(obj.layouts) && obj.properties && typeof obj.properties === 'object') {
    return false;
  }
  return (
    Array.isArray(obj.eventsFunctions) ||
    Array.isArray(obj.eventsBasedBehaviors) ||
    Array.isArray(obj.eventsBasedObjects)
  );
}

/**
 * Deep-clone an extension and normalize every JsCode event's `inlineCode` to a string
 * (matching GDevelop's standalone Export Extension JSON format).
 */
export function normalizeExtensionForExport(ext) {
  const clone = structuredClone(ext);

  const normalizeText = (v) => (Array.isArray(v) ? normalizeInlineCode(v) : v);

  if (Array.isArray(clone.description)) clone.description = normalizeInlineCode(clone.description);
  if (Array.isArray(clone.shortDescription)) clone.shortDescription = normalizeInlineCode(clone.shortDescription);

  const normalizeEvents = (events) => {
    if (!Array.isArray(events)) return;
    for (const ev of events) {
      if (!ev || typeof ev !== 'object') continue;
      if (ev.type === 'BuiltinCommonInstructions::JsCode' && ev.inlineCode !== undefined) {
        ev.inlineCode = normalizeInlineCode(ev.inlineCode);
      }
      if (Array.isArray(ev.events)) {
        normalizeEvents(ev.events);
      }
    }
  };

  const normalizeFn = (fn) => {
    if (Array.isArray(fn.description)) fn.description = normalizeText(fn.description);
    normalizeEvents(fn.events);
  };

  for (const fn of clone.eventsFunctions || []) normalizeFn(fn);
  for (const beh of clone.eventsBasedBehaviors || []) {
    if (Array.isArray(beh.description)) beh.description = normalizeText(beh.description);
    for (const fn of beh.eventsFunctions || []) normalizeFn(fn);
  }
  for (const obj of clone.eventsBasedObjects || []) {
    if (Array.isArray(obj.description)) obj.description = normalizeText(obj.description);
    for (const fn of obj.eventsFunctions || []) normalizeFn(fn);
  }

  return clone;
}

/**
 * Prepare a standalone extension object for injection into a GDevelop project's
 * `eventsFunctionsExtensions` array (ensuring required GDevelop top-level keys exist).
 */
export function prepareExtensionForProject(ext) {
  const clean = normalizeExtensionForExport(ext);
  if (clean.dimension === undefined) clean.dimension = '';
  if (clean.gdevelopVersion === undefined) clean.gdevelopVersion = '';
  if (!Array.isArray(clean.authorIds)) clean.authorIds = [];
  if (!Array.isArray(clean.dependencies)) clean.dependencies = [];
  if (!Array.isArray(clean.eventsFunctions)) clean.eventsFunctions = [];
  if (!Array.isArray(clean.eventsBasedBehaviors)) clean.eventsBasedBehaviors = [];
  if (!Array.isArray(clean.eventsBasedObjects)) clean.eventsBasedObjects = [];
  if (!Array.isArray(clean.globalVariables)) clean.globalVariables = [];
  if (!Array.isArray(clean.sceneVariables)) clean.sceneVariables = [];
  if (clean.extensionNamespace === undefined) clean.extensionNamespace = '';
  return clean;
}

/**
 * Summarize an extension JSON object for tables and status reports.
 */
export function summarizeExtension(ext, filePath = null) {
  const freeFns = (ext.eventsFunctions || []).length;
  const behaviors = (ext.eventsBasedBehaviors || []).length;
  const objects = (ext.eventsBasedObjects || []).length;
  const behFns = (ext.eventsBasedBehaviors || []).reduce(
    (sum, b) => sum + (b.eventsFunctions || []).length,
    0
  );
  const objFns = (ext.eventsBasedObjects || []).reduce(
    (sum, o) => sum + (o.eventsFunctions || []).length,
    0
  );
  return {
    name: ext.name,
    fullName: ext.fullName || ext.name,
    version: ext.version || '0.0.0',
    category: ext.category || '',
    author: ext.author || '',
    freeFunctions: freeFns,
    behaviors,
    behaviorFunctions: behFns,
    customObjects: objects,
    objectFunctions: objFns,
    totalFunctions: freeFns + behFns + objFns,
    dependencies: (ext.dependencies || []).length,
    filePath,
  };
}

/**
 * Recursively discover all GDevelop extension JSON files under `rootDir`.
 */
export function discoverExtensions(rootDir = DEFAULT_REPO_ROOT) {
  const results = [];
  const seen = new Set();

  if (!fs.existsSync(rootDir)) return results;

  function walk(dir, depth) {
    if (depth > 5) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    // Standalone copies bundled beside a game project are dependencies of that
    // game, not a second source extension catalog. Explicit file imports still
    // work; only recursive catalog discovery omits its "extensions" directory.
    const hasGameProject = entries.some((entry) => {
      if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.json')) return false;
      try {
        const data = JSON.parse(fs.readFileSync(path.join(dir, entry.name), 'utf8'));
        return Array.isArray(data.layouts) && !!data.properties;
      } catch { return false; }
    });
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name)) continue;
        if (entry.name === 'extensions' && hasGameProject) continue;
        walk(path.join(dir, entry.name), depth + 1);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.json')) {
        const fullPath = path.resolve(dir, entry.name);
        if (seen.has(fullPath)) continue;
        try {
          const raw = fs.readFileSync(fullPath, 'utf8');
          const parsed = JSON.parse(raw);
          if (isExtensionJson(parsed)) {
            seen.add(fullPath);
            results.push({
              ...summarizeExtension(parsed, fullPath),
              relativePath: path.relative(rootDir, fullPath),
              data: parsed,
            });
          }
        } catch {
          // Ignore non-JSON or malformed unrelated files during discovery
        }
      }
    }
  }

  walk(path.resolve(rootDir), 0);
  results.sort((a, b) => a.name.localeCompare(b.name));
  return results;
}

/**
 * Load a single extension JSON file from disk and assert it is a valid extension.
 */
export function loadExtensionFile(filePath) {
  const abs = path.resolve(filePath);
  if (!fs.existsSync(abs)) {
    throw new Error(`Extension file not found: ${abs}`);
  }
  const raw = fs.readFileSync(abs, 'utf8');
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`Failed to parse JSON in ${abs}: ${err.message}`);
  }
  if (!isExtensionJson(parsed)) {
    throw new Error(`File is not a GDevelop extension JSON: ${abs}`);
  }
  return {
    ...summarizeExtension(parsed, abs),
    data: parsed,
  };
}

/**
 * Resolve one or more CLI extension specifiers into loaded extension entries.
 * Each specifier may be:
 *  - Path to a `.json` extension file
 *  - Path to a directory containing `.json` extension files (e.g. "Extensions to import")
 *  - An extension's `name` (case-insensitive) or filename stem from the catalog
 */
export function resolveExtensionInputs(inputs, options = {}) {
  const repoRoot = options.repoRoot || DEFAULT_REPO_ROOT;
  let catalogCache = null;
  const getCatalog = () => {
    if (!catalogCache) catalogCache = discoverExtensions(repoRoot);
    return catalogCache;
  };

  const resolved = [];
  const seenNames = new Set();

  const pushEntry = (entry) => {
    if (seenNames.has(entry.name)) {
      throw new Error(`Duplicate extension "${entry.name}" in import list (${entry.filePath})`);
    }
    seenNames.add(entry.name);
    resolved.push(entry);
  };

  for (const input of inputs) {
    const asPath = path.resolve(input);
    if (fs.existsSync(asPath)) {
      const stat = fs.statSync(asPath);
      if (stat.isFile()) {
        pushEntry(loadExtensionFile(asPath));
        continue;
      }
      if (stat.isDirectory()) {
        const entries = fs.readdirSync(asPath, { withFileTypes: true });
        let found = 0;
        for (const e of entries) {
          if (e.isFile() && e.name.toLowerCase().endsWith('.json')) {
            const p = path.join(asPath, e.name);
            try {
              const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
              if (isExtensionJson(parsed)) {
                pushEntry({ ...summarizeExtension(parsed, p), data: parsed });
                found++;
              }
            } catch {
              // Skip unrelated JSON files in folder
            }
          }
        }
        if (found === 0) {
          throw new Error(`No GDevelop extension JSON files found in directory: ${asPath}`);
        }
        continue;
      }
    }

    // Fall back to catalog lookup by extension name or file basename
    const catalog = getCatalog();
    const needle = input.replace(/\.json$/i, '').toLowerCase();
    const matches = catalog.filter(
      (c) =>
        c.name.toLowerCase() === needle ||
        path.basename(c.filePath, '.json').toLowerCase() === needle
    );
    if (matches.length === 1) {
      pushEntry(matches[0]);
      continue;
    }
    if (matches.length > 1) {
      const paths = matches.map((m) => `  - ${m.relativePath}`).join('\n');
      throw new Error(
        `Ambiguous extension name "${input}" matched multiple files:\n${paths}\nPass a specific file path instead.`
      );
    }
    throw new Error(
      `Could not find extension "${input}" as a file, folder, or catalog name under ${repoRoot}.`
    );
  }

  return resolved;
}

/**
 * Validate an extension's structure, naming, parameters, and embedded JavaScript syntax.
 * Returns `{ valid, errors, warnings, stats }`.
 */
export function validateExtension(ext, label = ext?.name || '<unknown>') {
  const errors = [];
  const warnings = [];
  const stats = { jsBlocks: 0, nonJsEvents: 0, freeFunctions: 0, behaviors: 0, customObjects: 0 };

  if (!isExtensionJson(ext)) {
    return {
      valid: false,
      errors: [`${label}: Not a valid GDevelop extension JSON object.`],
      warnings,
      stats,
    };
  }

  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(ext.name)) {
    errors.push(`Extension name "${ext.name}" must contain only letters, digits, and underscores and not start with a digit.`);
  }

  const checkEvents = (events, ctxName) => {
    if (!Array.isArray(events)) return;
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (!ev || typeof ev !== 'object') continue;
      if (ev.type === 'BuiltinCommonInstructions::JsCode') {
        stats.jsBlocks++;
        const code = normalizeInlineCode(ev.inlineCode);
        try {
          // Validate JavaScript syntax inside GDJS wrapper parameters
          new Function('runtimeScene', 'eventsFunctionContext', 'objects', code);
        } catch (err) {
          errors.push(`${ctxName} event[${i}] JS syntax error: ${err.message}`);
        }
      } else {
        stats.nonJsEvents++;
      }
      if (Array.isArray(ev.events)) {
        checkEvents(ev.events, `${ctxName}.event[${i}]`);
      }
    }
  };

  const checkFunctionList = (fns, ownerLabel) => {
    const seen = new Set();
    for (const fn of fns || []) {
      if (!fn || typeof fn.name !== 'string' || !fn.name) {
        errors.push(`${ownerLabel}: Encountered function with missing name.`);
        continue;
      }
      const key = `${fn.functionType || 'Action'}:${fn.name}`;
      if (seen.has(key)) {
        errors.push(`${ownerLabel}: Duplicate function "${fn.name}" (${fn.functionType}).`);
      }
      seen.add(key);

      for (const p of fn.parameters || []) {
        if (p.type === 'identifier') {
          const info = String(p.supplementaryInformation || '');
          if (info && !info.startsWith('scene') && !info.startsWith('object')) {
            warnings.push(
              `${ownerLabel}.${fn.name} param "${p.name}": identifier scope "${info}" should start with "scene" or "object" in GDevelop.`
            );
          }
        }
      }
      checkEvents(fn.events, `${ownerLabel}.${fn.name}`);
    }
  };

  stats.freeFunctions = (ext.eventsFunctions || []).length;
  checkFunctionList(ext.eventsFunctions, ext.name);

  const seenBehaviors = new Set();
  for (const beh of ext.eventsBasedBehaviors || []) {
    stats.behaviors++;
    if (!beh.name) {
      errors.push(`${ext.name}: Behavior with missing name.`);
      continue;
    }
    if (seenBehaviors.has(beh.name)) {
      errors.push(`${ext.name}: Duplicate behavior "${beh.name}".`);
    }
    seenBehaviors.add(beh.name);
    checkFunctionList(beh.eventsFunctions, `${ext.name}::${beh.name}`);
  }

  const seenObjects = new Set();
  for (const obj of ext.eventsBasedObjects || []) {
    stats.customObjects++;
    if (!obj.name) {
      errors.push(`${ext.name}: Custom object with missing name.`);
      continue;
    }
    if (seenObjects.has(obj.name)) {
      errors.push(`${ext.name}: Duplicate custom object "${obj.name}".`);
    }
    seenObjects.add(obj.name);
    checkFunctionList(obj.eventsFunctions, `${ext.name}::${obj.name}`);
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    stats,
  };
}
