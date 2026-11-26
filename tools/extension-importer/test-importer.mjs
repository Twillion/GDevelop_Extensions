/**
 * Comprehensive test suite for tools/extension-importer.
 * Run with: node test-importer.mjs
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  DEFAULT_REPO_ROOT,
  discoverExtensions,
  resolveExtensionInputs,
  validateExtension,
  normalizeInlineCode,
  normalizeExtensionForExport,
} from './lib/catalog.mjs';
import {
  loadProject,
  diffExtensions,
  scanProjectReferences,
  importExtensionsIntoProject,
  removeExtensionFromProject,
  exportExtensionFromProject,
} from './lib/project-io.mjs';
import { generateMcpSyncPlan, computeMinimalJsEdit } from './lib/mcp-sync.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CLI_PATH = path.join(__dirname, 'ext-import.mjs');

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`  PASS  ${name}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL  ${name}\n        ${err.stack || err.message}`);
    failed++;
  }
}

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeMinimalProject(folderProject = false) {
  return {
    firstLayout: 'Main',
    gdVersion: { major: 5, minor: 6, build: 0, revision: 0 },
    properties: {
      name: 'TestProject',
      folderProject,
    },
    resources: { resources: [] },
    objects: [],
    objectsGroups: [],
    variables: [],
    layouts: [
      {
        name: 'Main',
        objects: [],
        objectsGroups: [],
        variables: [],
        layers: [{ name: '', visibility: true }],
        instances: [],
        events: [],
      },
    ],
    externalEvents: [],
    externalLayouts: [],
    eventsFunctionsExtensions: [],
  };
}

function makeTinyExt(overrides = {}) {
  return {
    name: 'DemoExt',
    fullName: 'Demo Extension',
    shortDescription: 'Test extension',
    description: 'Detailed test description',
    category: 'General',
    tags: 'demo, test',
    author: 'Tester',
    version: '1.0.0',
    extensionNamespace: '',
    helpPath: '',
    iconUrl: '',
    previewIconUrl: '',
    authorIds: [],
    dependencies: [],
    globalVariables: [],
    sceneVariables: [],
    eventsBasedBehaviors: [
      {
        name: 'DemoBeh',
        fullName: 'Demo Behavior',
        description: 'Demo behavior',
        objectType: '',
        private: false,
        propertyDescriptors: [
          { name: 'Speed', type: 'Number', value: '100', label: 'Speed' },
        ],
        sharedPropertyDescriptors: [],
        eventsFunctions: [
          {
            name: 'onCreated',
            fullName: '',
            sentence: '',
            description: '',
            functionType: 'Action',
            parameters: [
              { name: 'Object', type: 'object', description: 'Object' },
              { name: 'Behavior', type: 'behavior', description: 'Behavior', supplementaryInformation: 'DemoExt::DemoBeh' },
            ],
            events: [
              {
                type: 'BuiltinCommonInstructions::JsCode',
                inlineCode: 'const s = 1;\n// line 2\n// line 3\nconsole.log(s);',
                parameterObjects: '',
              },
            ],
          },
          {
            name: 'SetBoost',
            fullName: 'Set Boost',
            sentence: 'Set boost on _PARAM0_ to _PARAM2_',
            description: 'Sets boost multiplier',
            functionType: 'Action',
            group: 'Movement',
            parameters: [
              { name: 'Object', type: 'object', description: 'Object' },
              { name: 'Behavior', type: 'behavior', description: 'Behavior', supplementaryInformation: 'DemoExt::DemoBeh' },
              { name: 'Amount', type: 'expression', description: 'Boost amount' },
            ],
            events: [
              {
                type: 'BuiltinCommonInstructions::JsCode',
                inlineCode: 'eventsFunctionContext.getArgument("Amount");',
                parameterObjects: '',
              },
            ],
          },
        ],
      },
    ],
    eventsBasedObjects: [],
    eventsFunctions: [
      {
        name: 'onSceneLoaded',
        fullName: 'onSceneLoaded',
        sentence: '',
        description: '',
        functionType: 'Action',
        private: true,
        parameters: [],
        events: [
          {
            type: 'BuiltinCommonInstructions::JsCode',
            inlineCode: 'gdjs.__demoExt = { v: 1 };',
            parameterObjects: '',
          },
        ],
      },
      {
        name: 'Ping',
        fullName: 'Ping',
        sentence: 'Ping with _PARAM1_',
        description: 'Ping action',
        functionType: 'Action',
        parameters: [{ name: 'Label', type: 'string', description: 'Label' }],
        events: [
          {
            type: 'BuiltinCommonInstructions::JsCode',
            inlineCode: 'console.log(eventsFunctionContext.getArgument("Label"));',
            parameterObjects: '',
          },
        ],
      },
    ],
    ...overrides,
  };
}

console.log('\n[1/4] Catalog discovery & validation');

test('Discovers extensions across GDevelop_Extensions catalog', () => {
  const cat = discoverExtensions(DEFAULT_REPO_ROOT);
  assert.ok(cat.length >= 25, `Expected >=25 extensions, found ${cat.length}`);
  assert.ok(cat.some((c) => c.name === 'Tween3D'), 'Tween3D discovered');
  assert.ok(cat.some((c) => c.name === 'Material3DCore'), 'Material3DCore discovered');
  assert.ok(cat.some((c) => c.name === 'FacePerformance3D'), 'FacePerformance3D discovered');
  assert.ok(!cat.some((c) => c.name === 'ExternalEmote3D'), 'Retired ExternalEmote3D is absent');
});

test('Catalog omits game-bundled copies while explicit file imports remain available', () => {
  const tmp = makeTempDir('ext-game-catalog-');
  try {
    const source = path.join(tmp, 'Source');
    const game = path.join(tmp, 'Game');
    const bundled = path.join(game, 'extensions');
    fs.mkdirSync(source, { recursive: true });
    fs.mkdirSync(bundled, { recursive: true });
    fs.writeFileSync(path.join(source, 'DemoExt.json'), JSON.stringify(makeTinyExt()));
    const copy = path.join(bundled, 'DemoExt.json');
    fs.writeFileSync(copy, JSON.stringify(makeTinyExt()));
    fs.writeFileSync(path.join(game, 'Game.json'), JSON.stringify({ properties: { name: 'Game' }, layouts: [] }));
    const catalog = discoverExtensions(tmp);
    assert.equal(catalog.length, 1, 'bundled copy does not cause ambiguous name resolution');
    assert.equal(catalog[0].filePath, path.join(source, 'DemoExt.json'));
    assert.equal(resolveExtensionInputs([copy]).length, 1, 'explicit dependency imports still work');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Resolves extensions by catalog name, file path, and folder', () => {
  const byName = resolveExtensionInputs(['Tween3D']);
  assert.equal(byName.length, 1);
  assert.equal(byName[0].name, 'Tween3D');

  const tmp = makeTempDir('ext-folder-');
  try {
    fs.writeFileSync(path.join(tmp, 'DemoExt.json'), JSON.stringify(makeTinyExt()));
    fs.writeFileSync(path.join(tmp, 'unrelated.json'), JSON.stringify({ hello: 'world' }));
    const fromDir = resolveExtensionInputs([tmp]);
    assert.equal(fromDir.length, 1);
    assert.equal(fromDir[0].name, 'DemoExt');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Validates real Tween3D extension and catches JS syntax errors & identifier scope warnings', () => {
  const [tween] = resolveExtensionInputs(['Tween3D']);
  const res = validateExtension(tween.data, tween.filePath);
  assert.equal(res.valid, true, `Tween3D errors: ${res.errors.join('; ')}`);
  assert.ok(res.stats.jsBlocks >= 80);

  const badExt = makeTinyExt();
  badExt.eventsFunctions[1].events[0].inlineCode = 'function broken( {';
  const badRes = validateExtension(badExt);
  assert.equal(badRes.valid, false);
  assert.ok(badRes.errors[0].includes('JS syntax error'));

  const warnExt = makeTinyExt();
  warnExt.eventsFunctions[1].parameters.push({
    name: 'Id',
    type: 'identifier',
    supplementaryInformation: 'badScope',
  });
  const warnRes = validateExtension(warnExt);
  assert.equal(warnRes.valid, true);
  assert.equal(warnRes.warnings.length, 1);
});

console.log('\n[2/4] Single-file & folder-project import, diff, guards, export & remove');

test('Single-file project: install, idempotent re-import, array-inlineCode diff parity, upgrade, export', () => {
  const tmp = makeTempDir('gd-single-');
  try {
    const projFile = path.join(tmp, 'MyGame.json');
    fs.writeFileSync(projFile, JSON.stringify(makeMinimalProject(false), null, 2));

    const extV1 = makeTinyExt();
    const r1 = importExtensionsIntoProject(tmp, [{ name: extV1.name, data: extV1 }]);
    assert.equal(r1.installed.length, 1);
    assert.equal(r1.backupPaths.length, 1);
    assert.ok(fs.existsSync(r1.backupPaths[0]), 'Backup created');

    // Simulate GDevelop saving inlineCode & description as arrays, extraInformation -> choices,
    // and Expression expressionType as { type: 'expression' }
    const rawProj = JSON.parse(fs.readFileSync(projFile, 'utf8'));
    rawProj.eventsFunctionsExtensions[0].description = ['Detailed test description'];
    rawProj.eventsFunctionsExtensions[0].eventsBasedBehaviors[0].eventsFunctions[0].events[0].inlineCode =
      ['const s = 1;', '// line 2', '// line 3', 'console.log(s);'];
    fs.writeFileSync(projFile, JSON.stringify(rawProj, null, 2));

    // Re-importing same version should see 0 semantic diffs despite GDevelop's save-format changes!
    const r2 = importExtensionsIntoProject(projFile, [{ name: extV1.name, data: extV1 }]);
    assert.equal(r2.unchanged.length, 1);
    assert.equal(r2.upgraded.length, 0);

    // Upgrade to v1.1.0 with updated code
    const extV2 = makeTinyExt({ version: '1.1.0' });
    extV2.eventsFunctions[1].events[0].inlineCode = 'console.log("v2", eventsFunctionContext.getArgument("Label"));';
    const r3 = importExtensionsIntoProject(projFile, [{ name: extV2.name, data: extV2 }]);
    assert.equal(r3.upgraded.length, 1);
    assert.equal(r3.upgraded[0].fromVersion, '1.0.0');
    assert.equal(r3.upgraded[0].toVersion, '1.1.0');
    assert.equal(r3.upgraded[0].diff.freeFunctions.changed[0].name, 'Ping');
    assert.equal(r3.upgraded[0].diff.freeFunctions.changed[0].codeChanged, true);

    // Export back out and verify inlineCode is normalized string
    const outFile = path.join(tmp, 'exported.json');
    const exp = exportExtensionFromProject(projFile, 'DemoExt', outFile);
    assert.equal(exp.version, '1.1.0');
    const expJson = JSON.parse(fs.readFileSync(outFile, 'utf8'));
    assert.equal(typeof expJson.eventsBasedBehaviors[0].eventsFunctions[0].events[0].inlineCode, 'string');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Breaking-change guard blocks unsafe upgrade & in-use removal unless --force is passed', () => {
  const tmp = makeTempDir('gd-guard-');
  try {
    const proj = makeMinimalProject(false);
    proj.layouts[0].objects.push({
      name: 'Hero',
      type: 'Sprite',
      behaviors: [{ name: 'DemoBeh', type: 'DemoExt::DemoBeh' }],
    });
    proj.layouts[0].events.push({
      type: 'BuiltinCommonInstructions::Standard',
      conditions: [],
      actions: [{ type: { value: 'DemoExt::Ping' }, parameters: ['"hi"'] }],
    });
    const projFile = path.join(tmp, 'Guarded.json');
    fs.writeFileSync(projFile, JSON.stringify(proj, null, 2));

    const extV1 = makeTinyExt();
    importExtensionsIntoProject(projFile, [{ name: extV1.name, data: extV1 }]);

    // Verify usage scanner detects both behavior and instruction
    const loaded = loadProject(projFile);
    const usage = scanProjectReferences(loaded.project, 'DemoExt', loaded.extensions);
    assert.equal(usage.inUse, true);
    assert.deepEqual(usage.behaviorsUsed, ['DemoBeh']);
    assert.deepEqual(usage.instructionsUsed, ['Ping']);

    // Try upgrading to a version that removes Ping -> must throw without force
    const extBreaking = makeTinyExt({ version: '2.0.0' });
    extBreaking.eventsFunctions = extBreaking.eventsFunctions.filter((f) => f.name !== 'Ping');
    assert.throws(
      () => importExtensionsIntoProject(projFile, [{ name: extBreaking.name, data: extBreaking }]),
      /break existing project references/
    );

    // Remove must throw without force
    assert.throws(() => removeExtensionFromProject(projFile, 'DemoExt'), /still referenced/);

    // Force upgrade succeeds with warning
    const forced = importExtensionsIntoProject(
      projFile,
      [{ name: extBreaking.name, data: extBreaking }],
      { force: true }
    );
    assert.equal(forced.upgraded.length, 1);
    assert.ok(forced.warnings.some((w) => w.includes('[FORCED]')));

    // Force remove succeeds
    const rem = removeExtensionFromProject(projFile, 'DemoExt', { force: true });
    assert.equal(rem.removed, 'DemoExt');
    assert.equal(loadProject(projFile).extensions.length, 0);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Multi-file folder project (folderProject: true): install, upgrade, export & remove split files', () => {
  const tmp = makeTempDir('gd-folder-');
  try {
    const projFile = path.join(tmp, 'game.json');
    fs.writeFileSync(projFile, JSON.stringify(makeMinimalProject(true), null, 2));

    const extV1 = makeTinyExt();
    const r1 = importExtensionsIntoProject(tmp, [{ name: extV1.name, data: extV1 }]);
    assert.equal(r1.isFolderProject, true);
    assert.equal(r1.installed.length, 1);

    const splitFile = path.join(tmp, 'extensions', 'DemoExt.json');
    assert.ok(fs.existsSync(splitFile), 'Split extension file created');

    const rawGame = JSON.parse(fs.readFileSync(projFile, 'utf8'));
    assert.deepEqual(rawGame.eventsFunctionsExtensions[0], {
      __REFERENCE_TO_SPLIT_OBJECT: true,
      referenceTo: '/extensions/DemoExt.json',
    });

    // Upgrade updates split file in place
    const extV2 = makeTinyExt({ version: '1.2.0' });
    const r2 = importExtensionsIntoProject(tmp, [{ name: extV2.name, data: extV2 }]);
    assert.equal(r2.upgraded.length, 1);
    assert.equal(loadProject(tmp).extensions[0].version, '1.2.0');

    // Remove deletes split file and removes reference
    removeExtensionFromProject(tmp, 'DemoExt');
    assert.equal(fs.existsSync(splitFile), false);
    assert.equal(loadProject(tmp).extensions.length, 0);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

console.log('\n[3/4] MCP live-sync plan generator');

test('computeMinimalJsEdit generates compact unique hunk for large JS files', () => {
  const lines = Array.from({ length: 200 }, (_, i) => `const line_${i} = ${i};`);
  const oldCode = lines.join('\n');
  const next = [...lines];
  next[100] = 'const line_100 = 9999;';
  const newCode = next.join('\n');

  const edit = computeMinimalJsEdit(oldCode, newCode);
  assert.ok(edit);
  assert.ok(edit.old_string.split('\n').length < 15, 'Hunk should be compact');
  assert.equal(oldCode.replace(edit.old_string, edit.new_string), newCode);
});

test('Generates syntactically valid MCP structureScript & incremental diff-only eventCalls', () => {
  const [tween] = resolveExtensionInputs(['Tween3D']);
  const fullPlan = generateMcpSyncPlan(tween.data, null, { full: true });
  assert.equal(fullPlan.mode, 'full');
  assert.equal(fullPlan.warnings.length, 0);
  assert.ok(fullPlan.eventCalls.length > 50);

  // Verify generated structureScript parses cleanly as an async function body!
  new AsyncFunction(fullPlan.structureScript);

  // Identical comparison (with array inlineCode) -> 0 event calls
  const arrayCopy = structuredClone(tween.data);
  arrayCopy.eventsFunctions[0].events[0].inlineCode = normalizeInlineCode(
    arrayCopy.eventsFunctions[0].events[0].inlineCode
  ).split('\n');
  const samePlan = generateMcpSyncPlan(tween.data, arrayCopy);
  assert.equal(samePlan.identical, true);
  assert.equal(samePlan.eventCalls.length, 0);

  // 1-line runtime change -> emits only the 2 modified embedded runtime calls as compact edit_js!
  const modified = structuredClone(tween.data);
  modified.eventsFunctions[0].events[0].inlineCode = normalizeInlineCode(
    modified.eventsFunctions[0].events[0].inlineCode
  ).replace(`var VERSION = '${tween.data.version}';`, "var VERSION = 'test-version';");
  const incPlan = generateMcpSyncPlan(modified, arrayCopy);
  assert.equal(incPlan.mode, 'incremental');
  assert.equal(incPlan.eventCalls.length, 1);
  assert.equal(incPlan.eventCalls[0].mode, 'edit_js');
  assert.equal(incPlan.eventCalls[0].arguments.function_name, 'onSceneLoaded');
  assert.ok(incPlan.eventCalls[0].arguments.event_batches[0].edits[0].new_string.includes('test-version'));
});

test('Handles custom objects, legacy NumberExpression, eventsFunctionContext, and unsupported param warnings', () => {
  for (const name of ['Tween3D', 'AdvancedLighting3D', 'GraphicBlack3D', 'CRT3D']) {
    const [entry] = resolveExtensionInputs([name]);
    const plan = generateMcpSyncPlan(entry.data, null, { full: true });
    new AsyncFunction(plan.structureScript);
  }
  const unsupported = makeTinyExt({ eventsFunctions: [{
    name: 'Compare', functionType: 'Condition',
    parameters: [{ name: 'Operator', type: 'relationalOperator' }], events: [],
  }] });
  const plan = generateMcpSyncPlan(unsupported, null, { full: true });
  new AsyncFunction(plan.structureScript);
  assert.ok(plan.warnings.some((w) => w.includes('relationalOperator')),
    'Unsupported parameter types should warn without depending on a repository extension');
});

console.log('\n[4/4] CLI end-to-end tests');

test('CLI list, validate, and mcp-plan --out-dir run cleanly', () => {
  const listOut = execFileSync(process.execPath, [CLI_PATH, 'list', '--json'], { encoding: 'utf8' });
  const listed = JSON.parse(listOut);
  assert.ok(Array.isArray(listed) && listed.length >= 25);

  const valOut = execFileSync(process.execPath, [CLI_PATH, 'validate', 'Tween3D', '--json'], {
    encoding: 'utf8',
  });
  const val = JSON.parse(valOut);
  assert.equal(val.valid, true);

  const tmp = makeTempDir('gd-cli-plan-');
  try {
    const planOut = execFileSync(
      process.execPath,
      [CLI_PATH, 'mcp-plan', 'Tween3D', '--out-dir', tmp, '--json'],
      { encoding: 'utf8' }
    );
    const summary = JSON.parse(planOut);
    assert.equal(summary.extensionName, 'Tween3D');
    assert.ok(fs.existsSync(summary.files.structurePath));
    assert.ok(fs.existsSync(summary.files.eventsPath));
    assert.ok(fs.existsSync(summary.files.summaryPath));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

console.log(`\n========================================`);
console.log(` Extension Importer Tests: ${passed} passed, ${failed} failed`);
console.log(`========================================\n`);

if (failed > 0) process.exit(1);
