/**
 * Safe GDevelop 5 project I/O, reference scanning, semantic diffing,
 * and direct lossless extension import / upgrade / export / removal.
 * Supports both single-file projects and multi-file folder projects (`folderProject: true`).
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  normalizeInlineCode,
  normalizeExtensionForExport,
  prepareExtensionForProject,
  validateExtension,
} from './catalog.mjs';

function isProjectJson(obj) {
  return (
    obj &&
    typeof obj === 'object' &&
    !Array.isArray(obj) &&
    obj.properties &&
    typeof obj.properties === 'object' &&
    Array.isArray(obj.layouts)
  );
}

/**
 * Resolve a GDevelop project JSON file from either a `.json` file path or a project directory.
 */
export function resolveProjectFile(projectInput) {
  const abs = path.resolve(projectInput);
  if (!fs.existsSync(abs)) {
    throw new Error(`Project path not found: ${abs}`);
  }
  const stat = fs.statSync(abs);
  if (stat.isFile()) {
    const parsed = JSON.parse(fs.readFileSync(abs, 'utf8'));
    if (!isProjectJson(parsed)) {
      throw new Error(`File is not a valid GDevelop project JSON: ${abs}`);
    }
    return abs;
  }

  // Directory: locate the main GDevelop project .json file
  const candidates = [];
  for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
    if (!e.isFile()) continue;
    const lower = e.name.toLowerCase();
    if (!lower.endsWith('.json') || lower.endsWith('.autosave')) continue;
    if (lower === 'package.json' || lower === 'package-lock.json') continue;
    const p = path.join(abs, e.name);
    try {
      const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
      if (isProjectJson(parsed)) {
        candidates.push(p);
      }
    } catch {
      // Ignore unrelated JSON files
    }
  }
  if (candidates.length === 1) return candidates[0];
  if (candidates.length > 1) {
    const gameJson = candidates.find((c) => path.basename(c).toLowerCase() === 'game.json');
    if (gameJson) return gameJson;
    throw new Error(
      `Multiple GDevelop project JSON files found in ${abs}:\n${candidates.map((c) => `  - ${c}`).join('\n')}\nSpecify the exact .json file.`
    );
  }
  throw new Error(`No GDevelop project .json file found inside directory: ${abs}`);
}

/**
 * Resolve a split-object reference path relative to a project directory.
 */
function resolveSplitPath(projectDir, referenceTo) {
  const cleaned = String(referenceTo || '').replace(/^[\\/]+/, '');
  return path.resolve(projectDir, cleaned);
}

/**
 * Load a GDevelop project and hydrate its extensions (including split-file extensions
 * when `properties.folderProject` is true).
 */
export function loadProject(projectInput) {
  const projectFile = resolveProjectFile(projectInput);
  const projectDir = path.dirname(projectFile);
  const raw = fs.readFileSync(projectFile, 'utf8');
  const project = JSON.parse(raw);
  const isFolderProject = Boolean(project.properties && project.properties.folderProject);

  if (!Array.isArray(project.eventsFunctionsExtensions)) {
    project.eventsFunctionsExtensions = [];
  }

  const extensions = [];
  const splitRefs = new Map(); // extName -> { index, referenceTo, filePath }

  for (let i = 0; i < project.eventsFunctionsExtensions.length; i++) {
    const item = project.eventsFunctionsExtensions[i];
    if (item && item.__REFERENCE_TO_SPLIT_OBJECT && item.referenceTo) {
      const splitFile = resolveSplitPath(projectDir, item.referenceTo);
      if (fs.existsSync(splitFile)) {
        const extData = JSON.parse(fs.readFileSync(splitFile, 'utf8'));
        extensions.push(extData);
        if (extData && extData.name) {
          splitRefs.set(extData.name, {
            index: i,
            referenceTo: item.referenceTo,
            filePath: splitFile,
          });
        }
      }
    } else if (item && typeof item === 'object' && item.name) {
      extensions.push(item);
    }
  }

  return {
    projectFile,
    projectDir,
    isFolderProject,
    project,
    extensions,
    splitRefs,
  };
}

/**
 * Create a timestamped backup of `filePath` under `<projectDir>/.ext-backups/`.
 * Keeps the most recent `maxKeep` backups per filename.
 */
export function backupFile(filePath, projectDir, maxKeep = 10) {
  if (!fs.existsSync(filePath)) return null;
  const backupDir = path.join(projectDir, '.ext-backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const base = path.basename(filePath);
  const backupPath = path.join(backupDir, `${stamp}_${base}`);
  fs.copyFileSync(filePath, backupPath);

  // Prune older backups for the same basename
  try {
    const suffix = `_${base}`;
    const matching = fs
      .readdirSync(backupDir)
      .filter((f) => f.endsWith(suffix))
      .sort();
    while (matching.length > maxKeep) {
      const oldest = matching.shift();
      fs.unlinkSync(path.join(backupDir, oldest));
    }
  } catch {
    // Non-fatal cleanup error
  }
  return backupPath;
}

/**
 * Write JSON atomically using a sibling temp file + rename.
 */
export function atomicWriteJson(filePath, obj) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  const serialized = JSON.stringify(obj, null, 2) + '\n';
  fs.writeFileSync(tmpPath, serialized, 'utf8');
  fs.renameSync(tmpPath, filePath);
}

/* ============================================================================
 * Reference Usage Scanner
 * ========================================================================== */

/**
 * Scan a GDevelop project for all usages of an extension's behaviors, custom objects,
 * and functions across global objects, scenes, external events, and other extensions.
 */
export function scanProjectReferences(project, extName, hydratedExtensions = []) {
  const prefix = `${extName}::`;
  const behaviorsUsed = new Set();
  const objectsUsed = new Set();
  const instructionsUsed = new Set();
  const locations = [];

  const scanObjectList = (objs, scopeLabel) => {
    for (const obj of objs || []) {
      if (!obj || typeof obj !== 'object') continue;
      if (typeof obj.type === 'string' && obj.type.startsWith(prefix)) {
        const customObjName = obj.type.slice(prefix.length);
        objectsUsed.add(customObjName);
        locations.push(`${scopeLabel}: object "${obj.name}" uses type ${obj.type}`);
      }
      for (const beh of obj.behaviors || []) {
        if (beh && typeof beh.type === 'string' && beh.type.startsWith(prefix)) {
          const behName = beh.type.slice(prefix.length);
          behaviorsUsed.add(behName);
          locations.push(`${scopeLabel}: object "${obj.name}" has behavior ${beh.type}`);
        }
      }
    }
  };

  const exprRegex = new RegExp(`\\b${extName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}::([A-Za-z0-9_]+(?:::[A-Za-z0-9_]+)?)`, 'g');

  const scanInstructions = (instrs, scopeLabel) => {
    for (const ins of instrs || []) {
      if (!ins || typeof ins !== 'object') continue;
      const t = ins.type && typeof ins.type.value === 'string' ? ins.type.value : '';
      if (t.startsWith(prefix)) {
        const rest = t.slice(prefix.length);
        instructionsUsed.add(rest);
        locations.push(`${scopeLabel}: instruction ${t}`);
      }
      for (const param of ins.parameters || []) {
        if (typeof param === 'string' && param.includes(prefix)) {
          exprRegex.lastIndex = 0;
          let m;
          while ((m = exprRegex.exec(param)) !== null) {
            instructionsUsed.add(m[1]);
            locations.push(`${scopeLabel}: expression ${extName}::${m[1]}`);
          }
        }
      }
      if (Array.isArray(ins.subInstructions)) {
        scanInstructions(ins.subInstructions, scopeLabel);
      }
    }
  };

  const scanEvents = (events, scopeLabel) => {
    for (const ev of events || []) {
      if (!ev || typeof ev !== 'object') continue;
      if (Array.isArray(ev.conditions)) scanInstructions(ev.conditions, scopeLabel);
      if (Array.isArray(ev.actions)) scanInstructions(ev.actions, scopeLabel);
      if (Array.isArray(ev.events)) scanEvents(ev.events, scopeLabel);
    }
  };

  scanObjectList(project.objects, 'Global');

  for (const layout of project.layouts || []) {
    if (!layout || layout.__REFERENCE_TO_SPLIT_OBJECT) continue;
    scanObjectList(layout.objects, `Scene "${layout.name}"`);
    scanEvents(layout.events, `Scene "${layout.name}"`);
  }

  for (const extEv of project.externalEvents || []) {
    if (!extEv || extEv.__REFERENCE_TO_SPLIT_OBJECT) continue;
    scanEvents(extEv.events, `ExternalEvents "${extEv.name}"`);
  }

  for (const otherExt of hydratedExtensions) {
    if (!otherExt || otherExt.name === extName) continue;
    for (const fn of otherExt.eventsFunctions || []) {
      scanEvents(fn.events, `Extension "${otherExt.name}".${fn.name}`);
    }
    for (const beh of otherExt.eventsBasedBehaviors || []) {
      for (const fn of beh.eventsFunctions || []) {
        scanEvents(fn.events, `Extension "${otherExt.name}::${beh.name}".${fn.name}`);
      }
    }
    for (const obj of otherExt.eventsBasedObjects || []) {
      scanObjectList(obj.objects, `Extension "${otherExt.name}::${obj.name}"`);
      for (const fn of obj.eventsFunctions || []) {
        scanEvents(fn.events, `Extension "${otherExt.name}::${obj.name}".${fn.name}`);
      }
    }
  }

  return {
    inUse: behaviorsUsed.size > 0 || objectsUsed.size > 0 || instructionsUsed.size > 0,
    behaviorsUsed: [...behaviorsUsed].sort(),
    objectsUsed: [...objectsUsed].sort(),
    instructionsUsed: [...instructionsUsed].sort(),
    locations,
  };
}

/**
 * Determine whether upgrading from `oldExt` to `newExt` removes any behavior, custom object,
 * or function currently referenced in the project.
 */
export function findBreakingChanges(usage, newExt) {
  const breaking = [];
  const newBehaviors = new Set((newExt.eventsBasedBehaviors || []).map((b) => b.name));
  const newObjects = new Set((newExt.eventsBasedObjects || []).map((o) => o.name));
  const newFreeFns = new Set((newExt.eventsFunctions || []).map((f) => f.name));

  const newBehFns = new Map();
  for (const b of newExt.eventsBasedBehaviors || []) {
    newBehFns.set(b.name, new Set((b.eventsFunctions || []).map((f) => f.name)));
  }
  const newObjFns = new Map();
  for (const o of newExt.eventsBasedObjects || []) {
    newObjFns.set(o.name, new Set((o.eventsFunctions || []).map((f) => f.name)));
  }

  for (const beh of usage.behaviorsUsed) {
    if (!newBehaviors.has(beh)) {
      breaking.push(`Removed behavior "${beh}" is still attached to scene/global objects.`);
    }
  }
  for (const obj of usage.objectsUsed) {
    if (!newObjects.has(obj)) {
      breaking.push(`Removed custom object "${obj}" is still used by scene/global objects.`);
    }
  }
  for (const ins of usage.instructionsUsed) {
    const parts = ins.split('::');
    if (parts.length === 1) {
      if (!newFreeFns.has(parts[0]) && !newBehaviors.has(parts[0]) && !newObjects.has(parts[0])) {
        breaking.push(`Removed free function "${parts[0]}" is still called in events.`);
      }
    } else if (parts.length === 2) {
      const [owner, fnName] = parts;
      const behSet = newBehFns.get(owner);
      const objSet = newObjFns.get(owner);
      if (behSet && !behSet.has(fnName)) {
        breaking.push(`Removed behavior function "${owner}::${fnName}" is still called in events.`);
      } else if (objSet && !objSet.has(fnName)) {
        breaking.push(`Removed custom object function "${owner}::${fnName}" is still called in events.`);
      } else if (!behSet && !objSet) {
        breaking.push(`Removed owner "${owner}" for "${ins}" is still called in events.`);
      }
    }
  }

  return breaking;
}

/* ============================================================================
 * Semantic Extension Diff
 * ========================================================================== */

function canonicalValue(v) {
  if (v === undefined || v === null) return '';
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v;
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return v.map(canonicalValue);
  const out = {};
  for (const k of Object.keys(v).sort()) {
    if (v[k] !== undefined) out[k] = canonicalValue(v[k]);
  }
  return out;
}

function normalizeFnEvents(events) {
  return (events || []).map((ev) => {
    if (!ev || typeof ev !== 'object') return ev;
    if (ev.type === 'BuiltinCommonInstructions::JsCode') {
      return {
        type: ev.type,
        inlineCode: normalizeInlineCode(ev.inlineCode).trimEnd(),
        parameterObjects: ev.parameterObjects || '',
      };
    }
    return canonicalValue(ev);
  });
}

function normalizeText(v) {
  if (Array.isArray(v)) return normalizeInlineCode(v);
  return v === undefined || v === null ? '' : String(v).replace(/\r\n/g, '\n');
}

function canonicalPropDescriptor(prop) {
  const type = prop.type || 'Number';
  const out = {
    name: prop.name || '',
    type,
    value: prop.value !== undefined ? String(prop.value) : '',
    label: normalizeText(prop.label),
    description: normalizeText(prop.description),
    group: normalizeText(prop.group),
    hidden: Boolean(prop.hidden),
    advanced: Boolean(prop.advanced),
    deprecated: Boolean(prop.deprecated),
    generateGetterAndSetter: Boolean(prop.generateGetterAndSetter),
    measurementUnit: prop.measurementUnit && prop.measurementUnit.name ? String(prop.measurementUnit.name) : '',
  };
  if (type === 'Choice' || type === 'NumberWithChoices') {
    const rawChoices = Array.isArray(prop.choices)
      ? prop.choices
      : Array.isArray(prop.extraInformation)
        ? prop.extraInformation
        : Array.isArray(prop.extraInfo)
          ? prop.extraInfo
          : [];
    out.choices = rawChoices.map((c) => {
      if (typeof c === 'string') return { value: c, label: c };
      return { value: String(c.value ?? ''), label: String(c.label ?? c.value ?? '') };
    });
  } else {
    const rawExtra = prop.extraInformation ?? prop.extraInfo ?? [];
    out.extraInfo = Array.isArray(rawExtra) ? rawExtra.map(String) : rawExtra ? [String(rawExtra)] : [];
  }
  return out;
}

function canonicalFnType(fn) {
  const ft = fn.functionType || 'Action';
  const rawEt =
    fn.expressionType && typeof fn.expressionType === 'object'
      ? fn.expressionType.type || ''
      : fn.expressionType || '';
  if (ft === 'StringExpression') return { functionType: 'Expression', expressionType: 'string' };
  if (ft === 'NumberExpression') return { functionType: 'Expression', expressionType: 'expression' };
  if (ft === 'Expression' || ft === 'ExpressionAndCondition') {
    const et = rawEt === 'string' ? 'string' : 'expression';
    return { functionType: ft, expressionType: et };
  }
  return { functionType: ft, expressionType: '' };
}

function fnSettingsSnapshot(fn) {
  const { functionType, expressionType } = canonicalFnType(fn);
  return {
    fullName: normalizeText(fn.fullName),
    description: normalizeText(fn.description),
    sentence: normalizeText(fn.sentence),
    group: normalizeText(fn.group),
    functionType,
    expressionType,
    getterName: fn.getterName || '',
    private: Boolean(fn.private),
    async: Boolean(fn.async),
    isDeprecated: Boolean(fn.isDeprecated),
  };
}

function fnParamsSnapshot(fn) {
  return (fn.parameters || []).map((p) => ({
    name: p.name || '',
    type: p.type || '',
    description: normalizeText(p.description),
    longDescription: normalizeText(p.longDescription),
    supplementaryInformation: p.supplementaryInformation || '',
    optional: Boolean(p.optional),
    defaultValue: p.defaultValue !== undefined ? String(p.defaultValue) : '',
    codeOnly: Boolean(p.codeOnly),
  }));
}

function diffFunctionLists(oldFns, newFns) {
  const oldMap = new Map((oldFns || []).map((f) => [f.name, f]));
  const newMap = new Map((newFns || []).map((f) => [f.name, f]));

  const added = [];
  const removed = [];
  const changed = [];

  for (const [name, newFn] of newMap) {
    if (!oldMap.has(name)) {
      added.push(name);
      continue;
    }
    const oldFn = oldMap.get(name);
    const settingsChanged =
      JSON.stringify(fnSettingsSnapshot(oldFn)) !== JSON.stringify(fnSettingsSnapshot(newFn));
    const paramsChanged =
      JSON.stringify(fnParamsSnapshot(oldFn)) !== JSON.stringify(fnParamsSnapshot(newFn));
    const codeChanged =
      JSON.stringify(normalizeFnEvents(oldFn.events)) !==
      JSON.stringify(normalizeFnEvents(newFn.events));

    if (settingsChanged || paramsChanged || codeChanged) {
      changed.push({ name, settingsChanged, paramsChanged, codeChanged });
    }
  }

  for (const name of oldMap.keys()) {
    if (!newMap.has(name)) removed.push(name);
  }

  return { added, removed, changed };
}

function isFnDiffEmpty(d) {
  return d.added.length === 0 && d.removed.length === 0 && d.changed.length === 0;
}

/**
 * Compute a detailed semantic diff between `oldExt` (installed) and `newExt` (incoming).
 * Ignores string vs array-of-lines `inlineCode` formatting differences.
 */
export function diffExtensions(oldExt, newExt) {
  const metaFields = [
    'version',
    'fullName',
    'shortDescription',
    'description',
    'category',
    'tags',
    'author',
    'helpPath',
    'iconUrl',
    'previewIconUrl',
  ];
  const metadataChanges = [];
  for (const f of metaFields) {
    const a = normalizeText(oldExt[f]);
    const b = normalizeText(newExt[f]);
    if (a !== b) metadataChanges.push({ field: f, from: a, to: b });
  }

  const dependenciesChanged =
    JSON.stringify(canonicalValue(oldExt.dependencies || [])) !==
    JSON.stringify(canonicalValue(newExt.dependencies || []));

  const variablesChanged = {
    global:
      JSON.stringify(canonicalValue(oldExt.globalVariables || [])) !==
      JSON.stringify(canonicalValue(newExt.globalVariables || [])),
    scene:
      JSON.stringify(canonicalValue(oldExt.sceneVariables || [])) !==
      JSON.stringify(canonicalValue(newExt.sceneVariables || [])),
  };

  const freeFunctions = diffFunctionLists(oldExt.eventsFunctions, newExt.eventsFunctions);

  // Behaviors
  const oldBehMap = new Map((oldExt.eventsBasedBehaviors || []).map((b) => [b.name, b]));
  const newBehMap = new Map((newExt.eventsBasedBehaviors || []).map((b) => [b.name, b]));
  const behaviors = { added: [], removed: [], changed: [] };

  for (const [name, nb] of newBehMap) {
    if (!oldBehMap.has(name)) {
      behaviors.added.push(name);
      continue;
    }
    const ob = oldBehMap.get(name);
    const settingsChanged =
      normalizeText(ob.fullName) !== normalizeText(nb.fullName) ||
      normalizeText(ob.description) !== normalizeText(nb.description) ||
      (ob.objectType || '') !== (nb.objectType || '') ||
      Boolean(ob.private) !== Boolean(nb.private);
    const propertiesChanged =
      JSON.stringify((ob.propertyDescriptors || []).map(canonicalPropDescriptor)) !==
      JSON.stringify((nb.propertyDescriptors || []).map(canonicalPropDescriptor));
    const sharedPropertiesChanged =
      JSON.stringify((ob.sharedPropertyDescriptors || []).map(canonicalPropDescriptor)) !==
      JSON.stringify((nb.sharedPropertyDescriptors || []).map(canonicalPropDescriptor));
    const functions = diffFunctionLists(ob.eventsFunctions, nb.eventsFunctions);

    if (settingsChanged || propertiesChanged || sharedPropertiesChanged || !isFnDiffEmpty(functions)) {
      behaviors.changed.push({
        name,
        settingsChanged,
        propertiesChanged,
        sharedPropertiesChanged,
        functions,
      });
    }
  }
  for (const name of oldBehMap.keys()) {
    if (!newBehMap.has(name)) behaviors.removed.push(name);
  }

  // Custom objects
  const oldObjMap = new Map((oldExt.eventsBasedObjects || []).map((o) => [o.name, o]));
  const newObjMap = new Map((newExt.eventsBasedObjects || []).map((o) => [o.name, o]));
  const customObjects = { added: [], removed: [], changed: [] };

  for (const [name, no] of newObjMap) {
    if (!oldObjMap.has(name)) {
      customObjects.added.push(name);
      continue;
    }
    const oo = oldObjMap.get(name);
    const settingsChanged =
      normalizeText(oo.fullName) !== normalizeText(no.fullName) ||
      normalizeText(oo.description) !== normalizeText(no.description) ||
      (oo.defaultName || '') !== (no.defaultName || '') ||
      Boolean(oo.is3D) !== Boolean(no.is3D) ||
      Boolean(oo.isAnimatable) !== Boolean(no.isAnimatable) ||
      Boolean(oo.isTextContainer) !== Boolean(no.isTextContainer) ||
      Boolean(oo.isInnerAreaFollowingParentSize) !== Boolean(no.isInnerAreaFollowingParentSize) ||
      Boolean(oo.private) !== Boolean(no.private);
    const propertiesChanged =
      JSON.stringify((oo.propertyDescriptors || []).map(canonicalPropDescriptor)) !==
      JSON.stringify((no.propertyDescriptors || []).map(canonicalPropDescriptor));
    const childrenChanged =
      JSON.stringify(canonicalValue(oo.objects || [])) !==
        JSON.stringify(canonicalValue(no.objects || [])) ||
      JSON.stringify(canonicalValue(oo.instances || [])) !==
        JSON.stringify(canonicalValue(no.instances || []));
    const functions = diffFunctionLists(oo.eventsFunctions, no.eventsFunctions);

    if (settingsChanged || propertiesChanged || childrenChanged || !isFnDiffEmpty(functions)) {
      customObjects.changed.push({
        name,
        settingsChanged,
        propertiesChanged,
        childrenChanged,
        functions,
      });
    }
  }
  for (const name of oldObjMap.keys()) {
    if (!newObjMap.has(name)) customObjects.removed.push(name);
  }

  const identical =
    metadataChanges.length === 0 &&
    !dependenciesChanged &&
    !variablesChanged.global &&
    !variablesChanged.scene &&
    isFnDiffEmpty(freeFunctions) &&
    behaviors.added.length === 0 &&
    behaviors.removed.length === 0 &&
    behaviors.changed.length === 0 &&
    customObjects.added.length === 0 &&
    customObjects.removed.length === 0 &&
    customObjects.changed.length === 0;

  return {
    identical,
    metadataChanges,
    dependenciesChanged,
    variablesChanged,
    freeFunctions,
    behaviors,
    customObjects,
  };
}

/* ============================================================================
 * High-Level Project Operations
 * ========================================================================== */

/**
 * Import or upgrade one or more extensions directly into a GDevelop project on disk.
 */
export function importExtensionsIntoProject(projectInput, extensionEntries, options = {}) {
  const dryRun = Boolean(options.dryRun);
  const force = Boolean(options.force);
  const noBackup = Boolean(options.noBackup);

  const loaded = loadProject(projectInput);
  const { projectFile, projectDir, isFolderProject, project, extensions, splitRefs } = loaded;

  const existingByName = new Map(extensions.map((e) => [e.name, e]));
  const report = {
    projectFile,
    isFolderProject,
    dryRun,
    installed: [],
    upgraded: [],
    unchanged: [],
    warnings: [],
    backupPaths: [],
  };

  // Phase 1: Validate all incoming extensions and check breaking changes before writing anything
  const preparedEntries = [];
  for (const entry of extensionEntries) {
    const validation = validateExtension(entry.data, entry.filePath || entry.name);
    if (!validation.valid) {
      throw new Error(
        `Validation failed for "${entry.name}":\n${validation.errors.map((e) => `  - ${e}`).join('\n')}`
      );
    }
    for (const w of validation.warnings) report.warnings.push(w);

    const prepared = prepareExtensionForProject(entry.data);
    const existing = existingByName.get(prepared.name);

    if (existing) {
      const diff = diffExtensions(existing, prepared);
      if (diff.identical && !force) {
        report.unchanged.push({ name: prepared.name, version: prepared.version });
        continue;
      }
      const usage = scanProjectReferences(project, prepared.name, extensions);
      const breaking = findBreakingChanges(usage, prepared);
      if (breaking.length > 0 && !force) {
        throw new Error(
          `Upgrading "${prepared.name}" would break existing project references:\n${breaking.map((b) => `  - ${b}`).join('\n')}\nRe-run with --force to apply anyway.`
        );
      }
      for (const b of breaking) report.warnings.push(`[FORCED] ${b}`);
      preparedEntries.push({ action: 'upgrade', ext: prepared, oldVersion: existing.version || '', diff });
    } else {
      preparedEntries.push({ action: 'install', ext: prepared, oldVersion: null, diff: null });
    }
  }

  if (preparedEntries.length === 0) {
    return report;
  }

  // Phase 2: Apply mutations in memory
  const splitWrites = []; // { filePath, ext }
  let projectJsonDirty = false;

  for (const item of preparedEntries) {
    const { action, ext, oldVersion, diff } = item;

    if (isFolderProject) {
      const existingSplit = splitRefs.get(ext.name);
      if (existingSplit) {
        splitWrites.push({ filePath: existingSplit.filePath, ext });
      } else {
        const inlineIdx = project.eventsFunctionsExtensions.findIndex(
          (e) => e && !e.__REFERENCE_TO_SPLIT_OBJECT && e.name === ext.name
        );
        if (inlineIdx >= 0) {
          project.eventsFunctionsExtensions[inlineIdx] = ext;
          projectJsonDirty = true;
        } else {
          const refPath = `/extensions/${ext.name}.json`;
          const splitFile = resolveSplitPath(projectDir, refPath);
          splitWrites.push({ filePath: splitFile, ext });
          project.eventsFunctionsExtensions.push({
            __REFERENCE_TO_SPLIT_OBJECT: true,
            referenceTo: refPath,
          });
          projectJsonDirty = true;
        }
      }
    } else {
      const idx = project.eventsFunctionsExtensions.findIndex((e) => e && e.name === ext.name);
      if (idx >= 0) {
        project.eventsFunctionsExtensions[idx] = ext;
      } else {
        project.eventsFunctionsExtensions.push(ext);
      }
      projectJsonDirty = true;
    }

    if (action === 'install') {
      report.installed.push({ name: ext.name, version: ext.version || '0.0.0' });
    } else {
      report.upgraded.push({
        name: ext.name,
        fromVersion: oldVersion,
        toVersion: ext.version || '0.0.0',
        diff,
      });
    }
  }

  // Phase 3: Backup and write atomically
  if (!dryRun) {
    if (!noBackup) {
      if (projectJsonDirty) {
        const b = backupFile(projectFile, projectDir);
        if (b) report.backupPaths.push(b);
      }
      for (const sw of splitWrites) {
        if (fs.existsSync(sw.filePath)) {
          const b = backupFile(sw.filePath, projectDir);
          if (b) report.backupPaths.push(b);
        }
      }
    }
    for (const sw of splitWrites) {
      atomicWriteJson(sw.filePath, sw.ext);
    }
    if (projectJsonDirty) {
      atomicWriteJson(projectFile, project);
    }
  }

  return report;
}

/**
 * Safely remove an extension from a GDevelop project on disk.
 */
export function removeExtensionFromProject(projectInput, extName, options = {}) {
  const dryRun = Boolean(options.dryRun);
  const force = Boolean(options.force);
  const noBackup = Boolean(options.noBackup);

  const loaded = loadProject(projectInput);
  const { projectFile, projectDir, project, extensions, splitRefs } = loaded;

  const target = extensions.find((e) => e.name === extName);
  if (!target) {
    throw new Error(`Extension "${extName}" is not installed in ${projectFile}.`);
  }

  const usage = scanProjectReferences(project, extName, extensions);
  if (usage.inUse && !force) {
    const sample = usage.locations.slice(0, 8).map((l) => `  - ${l}`).join('\n');
    const more = usage.locations.length > 8 ? `\n  ... and ${usage.locations.length - 8} more` : '';
    throw new Error(
      `Cannot remove "${extName}": it is still referenced in the project:\n${sample}${more}\nRe-run with --force to remove anyway.`
    );
  }

  const backupPaths = [];
  const split = splitRefs.get(extName);

  if (!dryRun) {
    if (!noBackup) {
      const b = backupFile(projectFile, projectDir);
      if (b) backupPaths.push(b);
      if (split && fs.existsSync(split.filePath)) {
        const sb = backupFile(split.filePath, projectDir);
        if (sb) backupPaths.push(sb);
      }
    }

    if (split) {
      project.eventsFunctionsExtensions.splice(split.index, 1);
      if (fs.existsSync(split.filePath)) fs.unlinkSync(split.filePath);
    } else {
      const idx = project.eventsFunctionsExtensions.findIndex((e) => e && e.name === extName);
      if (idx >= 0) project.eventsFunctionsExtensions.splice(idx, 1);
    }
    atomicWriteJson(projectFile, project);
  }

  return {
    projectFile,
    removed: extName,
    version: target.version || '',
    dryRun,
    usage,
    backupPaths,
  };
}

/**
 * Extract an extension from a GDevelop project to a clean standalone `.json` file.
 */
export function exportExtensionFromProject(projectInput, extName, outFile) {
  const loaded = loadProject(projectInput);
  const target = loaded.extensions.find((e) => e.name === extName);
  if (!target) {
    throw new Error(`Extension "${extName}" is not installed in ${loaded.projectFile}.`);
  }

  const clean = normalizeExtensionForExport(target);
  const targetPath = path.resolve(outFile || `${extName}.json`);
  atomicWriteJson(targetPath, clean);
  return {
    projectFile: loaded.projectFile,
    extensionName: extName,
    version: clean.version || '',
    outFile: targetPath,
  };
}
