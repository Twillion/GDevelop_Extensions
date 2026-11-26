/**
 * build-extension.mjs — Builds MaterialEmissivePulse3D.json
 * Run: node Materials/MaterialMaster/sub_extensions/MaterialEmissivePulse3D/build-extension.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

const rawRuntime = fs.readFileSync(path.join(here, 'EmissivePulseMaterial3D.runtime.js'), 'utf8');
const iconSvg = fs.readFileSync(path.join(here, 'icon.svg'), 'utf8');
const iconUrl = 'data:image/svg+xml;base64,' + Buffer.from(iconSvg, 'utf8').toString('base64');

const EXTENSION_NAME = 'MaterialEmissivePulse3D';
const BEHAVIOR_NAME = 'EmissivePulseMaterial3D';
const BEHAVIOR_TYPE = `${EXTENSION_NAME}::${BEHAVIOR_NAME}`;
const NS = 'gdjs.__emissivePulseMaterial3D';

const OB = [
  { name: 'Object', type: 'object', description: 'Object' },
  { name: 'Behavior', type: 'behavior', description: 'Behavior', supplementaryInformation: BEHAVIOR_TYPE },
];

const num = (name, description, value = '') => ({
  name, type: 'expression', description, ...(value ? { defaultValue: value } : {}),
});
const str = (name, description) => ({ name, type: 'string', description });
const bool = (name, description) => ({ name, type: 'yesorno', description });
const choiceParam = (name, description, options) => ({
  name, type: 'stringWithSelector', description,
  supplementaryInformation: JSON.stringify(options),
});

const WAVEFORMS = ['Sine', 'Heartbeat', 'FluorescentFlicker', 'Strobe'];
const TARGET_MODES = ['All materials', 'First material', 'Material index', 'Material name', 'Mesh name'];

const bfn = (name, fullName, sentence, description, functionType, parameters, code, opts = {}) => ({
  name, fullName, sentence, description, functionType,
  ...(opts.group ? { group: opts.group } : {}),
  private: opts.private === true,
  parameters: [...OB, ...parameters],
  events: [{
    type: 'BuiltinCommonInstructions::JsCode',
    inlineCode: (opts.withRuntime ? rawRuntime + '\n' : '') + code,
    parameterObjects: 'Object',
  }],
});

const pulseSetter = (prop, label, type = 'num', options = null) => bfn(
  `Set${prop}`, `Set ${label}`, `Set _PARAM0_ ${label} to _PARAM2_`, `Change ${label}.`,
  'Action',
  [options ? choiceParam('Value', label, options) : (type === 'str' ? str('Value', label) : (type === 'bool' ? bool('Value', label) : num('Value', label)))],
  `if (!${NS}) return;\n` +
  `var o = eventsFunctionContext.getObjects("Object"), n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
  `for (var i = 0; i < o.length; i++) {\n` +
  `  var b = o[i].getBehavior(n);\n` +
  `  if (b) {\n` +
  `    b._set${prop}(eventsFunctionContext.getArgument("Value"));\n` +
  `    ${NS}.sync(b, o[i]);\n` +
  `  }\n` +
  `}\n`, { group: 'Emissive Pulse' });

const behaviorFunctions = [
  // Lifecycle
  bfn('doStepPreEvents', 'doStepPreEvents', '', '', 'Action', [],
    `var o = eventsFunctionContext.getObjects("Object");\n` +
    `if (!o.length || !${NS}) return;\n` +
    `var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `if (b) {\n` +
    `  var dt = (typeof runtimeScene !== 'undefined' && runtimeScene.getTimeManager)\n` +
    `    ? (runtimeScene.getTimeManager().getElapsedTime() / 1000)\n` +
    `    : 0.016666;\n` +
    `  ${NS}.tick(b, o[0], dt);\n` +
    `}\n`,
    { withRuntime: true, private: true }),

  bfn('onDestroy', 'onDestroy', '', '', 'Action', [],
    `var o = eventsFunctionContext.getObjects("Object");\n` +
    `if (!o.length || !${NS}) return;\n` +
    `var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `if (b) ${NS}.dispose(b);\n`, { private: true }),

  // Setters
  pulseSetter('Enabled', 'enabled', 'bool'),
  pulseSetter('Waveform', 'waveform', 'str', WAVEFORMS),
  pulseSetter('Frequency', 'frequency', 'num'),
  pulseSetter('MinIntensity', 'minimum intensity', 'num'),
  pulseSetter('MaxIntensity', 'maximum intensity', 'num'),
  pulseSetter('ColorTint', 'color tint (R;G;B)', 'str'),

  // Expressions
  bfn('Frequency', 'Pulse frequency', '', 'Current pulse frequency in Hertz (cycles per second).', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), out = 1.5;\n` +
    `if (o.length && ${NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getFrequency) out = Number(b._getFrequency());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = out;\n`, { group: 'Emissive Pulse' }),

  bfn('MinIntensity', 'Minimum intensity', '', 'Current baseline glow intensity.', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), out = 0.1;\n` +
    `if (o.length && ${NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getMinIntensity) out = Number(b._getMinIntensity());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = out;\n`, { group: 'Emissive Pulse' }),

  bfn('MaxIntensity', 'Maximum intensity', '', 'Current peak glow intensity.', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), out = 3.0;\n` +
    `if (o.length && ${NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getMaxIntensity) out = Number(b._getMaxIntensity());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = out;\n`, { group: 'Emissive Pulse' }),

  bfn('CurrentIntensity', 'Current live intensity', '', 'The current animated intensity value on this frame.', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), out = 0;\n` +
    `if (o.length && ${NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b) out = ${NS}.stateOf(b).currentIntensity || 0;\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = out;\n`, { group: 'Emissive Pulse' }),

  bfn('Waveform', 'Active waveform', '', 'Current waveform shape (Sine, Heartbeat, FluorescentFlicker, Strobe).', 'StringExpression', [],
    `var o = eventsFunctionContext.getObjects("Object"), out = "Sine";\n` +
    `if (o.length && ${NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getWaveform) out = String(b._getWaveform());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = out;\n`, { group: 'Emissive Pulse' }),

  bfn('ColorTint', 'Color tint', '', 'Active glow tint in R;G;B format.', 'StringExpression', [],
    `var o = eventsFunctionContext.getObjects("Object"), out = "255;255;255";\n` +
    `if (o.length && ${NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getColorTint) out = String(b._getColorTint());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = out;\n`, { group: 'Emissive Pulse' }),

  // Conditions
  bfn('IsEnabled', 'Pulse is enabled', '_PARAM0_ emissive pulse is enabled',
    'True when the emissive pulse is active.', 'Condition', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = false;\n` +
    `if (o.length && ${NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  r = !!b && ${NS}.read(b).enabled;\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Diagnostics' }),

  bfn('IsReady', 'Pulse material is ready', '_PARAM0_ emissive pulse material is ready',
    'Contributor is attached to Core or mesh.', 'Condition', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = false;\n` +
    `if (o.length && ${NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  r = !!b && ${NS}.stateOf(b).state === "Ready";\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Diagnostics' }),

  bfn('IsCorePresent', 'Material 3D Core is present', '_PARAM0_ has Material 3D Core active',
    'True when Material 3D Core is active on this object.', 'Condition', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = false;\n` +
    `if (o.length) {\n` +
    `  var root = (typeof o[0].get3DRendererObject === "function") ? o[0].get3DRendererObject() : null;\n` +
    `  r = !!(root && gdjs.__materialController3D && gdjs.__materialController3D.hasCore(o[0], root));\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Diagnostics' }),

  bfn('State', 'Pulse material state', '', 'Ready, WaitingForCore, or Uninitialized.', 'StringExpression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = "Uninitialized";\n` +
    `if (o.length && ${NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b) r = ${NS}.stateOf(b).state;\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Diagnostics' }),

  // Targeting actions
  bfn('SetTargetMode', 'Set target mode', 'Set _PARAM0_ target mode to _PARAM2_', 'Which materials to drive.', 'Action',
    [choiceParam('Value', 'Target mode', TARGET_MODES)],
    `if (!${NS}) return;\n` +
    `var o = eventsFunctionContext.getObjects("Object"), n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < o.length; i++) {\n` +
    `  var b = o[i].getBehavior(n);\n` +
    `  if (b) {\n` +
    `    if (b._setTargetMode) b._setTargetMode(eventsFunctionContext.getArgument("Value"));\n` +
    `    ${NS}.sync(b, o[i]);\n` +
    `  }\n` +
    `}\n`, { group: 'Targeting' }),

  bfn('SetMaterialIndex', 'Set material index', 'Set _PARAM0_ material index to _PARAM2_',
    'Slot to target when Target Mode is "Material index".', 'Action', [num('Value', 'Material index')],
    `if (!${NS}) return;\n` +
    `var o = eventsFunctionContext.getObjects("Object"), n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < o.length; i++) {\n` +
    `  var b = o[i].getBehavior(n);\n` +
    `  if (b) {\n` +
    `    if (b._setMaterialIndex) b._setMaterialIndex(eventsFunctionContext.getArgument("Value"));\n` +
    `    ${NS}.sync(b, o[i]);\n` +
    `  }\n` +
    `}\n`, { group: 'Targeting' }),

  bfn('SetMaterialName', 'Set material name', 'Set _PARAM0_ material name to _PARAM2_',
    'Name to match when Target Mode is "Material name".', 'Action', [str('Value', 'Material name')],
    `if (!${NS}) return;\n` +
    `var o = eventsFunctionContext.getObjects("Object"), n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < o.length; i++) {\n` +
    `  var b = o[i].getBehavior(n);\n` +
    `  if (b) {\n` +
    `    if (b._setMaterialName) b._setMaterialName(eventsFunctionContext.getArgument("Value"));\n` +
    `    ${NS}.sync(b, o[i]);\n` +
    `  }\n` +
    `}\n`, { group: 'Targeting' }),

  bfn('SetMeshName', 'Set mesh name', 'Set _PARAM0_ mesh name to _PARAM2_',
    'Name to match when Target Mode is "Mesh name".', 'Action', [str('Value', 'Mesh name')],
    `if (!${NS}) return;\n` +
    `var o = eventsFunctionContext.getObjects("Object"), n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < o.length; i++) {\n` +
    `  var b = o[i].getBehavior(n);\n` +
    `  if (b) {\n` +
    `    if (b._setMeshName) b._setMeshName(eventsFunctionContext.getArgument("Value"));\n` +
    `    ${NS}.sync(b, o[i]);\n` +
    `  }\n` +
    `}\n`, { group: 'Targeting' }),

  // Targeting expressions
  bfn('TargetMode', 'Target mode', '', 'Active targeting mode.', 'StringExpression', [],
    `var o = eventsFunctionContext.getObjects("Object"), out = "All materials";\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getTargetMode) out = String(b._getTargetMode());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = out;\n`, { group: 'Diagnostics' }),

  bfn('MaterialIndex', 'Target material index', '', 'Target slot index.', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), out = 0;\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getMaterialIndex) out = Number(b._getMaterialIndex());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = out;\n`, { group: 'Diagnostics' }),

  bfn('MaterialName', 'Target material name', '', 'Target material name.', 'StringExpression', [],
    `var o = eventsFunctionContext.getObjects("Object"), out = "";\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getMaterialName) out = String(b._getMaterialName());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = out;\n`, { group: 'Diagnostics' }),

  bfn('MeshName', 'Target mesh name', '', 'Target mesh name.', 'StringExpression', [],
    `var o = eventsFunctionContext.getObjects("Object"), out = "";\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getMeshName) out = String(b._getMeshName());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = out;\n`, { group: 'Diagnostics' }),
];

// ── Properties ─────────────────────────────────────────────────────────────
const prop = (name, type, label, description, defaultValue, extra = {}) => ({
  name, type, label, description, value: String(defaultValue),
  ...(extra.extraInformation ? { extraInformation: extra.extraInformation } : {}),
  ...(extra.group ? { group: extra.group } : {}),
});

const propertyDescriptors = [
  prop('Enabled', 'Boolean', 'Enabled', 'Enable or disable the emissive pulse.', 'true', { group: 'Emissive Pulse' }),
  prop('Waveform', 'Choice', 'Waveform', 'Waveform shape of the pulse animation.', 'Sine', { extraInformation: WAVEFORMS, group: 'Emissive Pulse' }),
  prop('Frequency', 'Number', 'Frequency', 'Pulse frequency in Hertz (cycles per second). Must be greater than 0.', '1.5', { group: 'Emissive Pulse' }),
  prop('MinIntensity', 'Number', 'Minimum intensity', 'Minimum baseline glow intensity.', '0.1', { group: 'Emissive Pulse' }),
  prop('MaxIntensity', 'Number', 'Maximum intensity', 'Maximum peak glow intensity (values above 1.0 glow brightly with bloom).', '3.0', { group: 'Emissive Pulse' }),
  prop('ColorTint', 'String', 'Color tint', 'Color of the pulse in "R;G;B" format (0-255). Example: "255;50;20" for burning red.', '255;255;255', { group: 'Emissive Pulse' }),

  prop('TargetMode', 'Choice', 'Target mode', 'Which materials on the object this behavior manages.', 'All materials', { extraInformation: TARGET_MODES, group: 'Targeting' }),
  prop('MaterialIndex', 'Number', 'Material index', 'Slot index to target when Target Mode is "Material index" (0-based).', '0', { group: 'Targeting' }),
  prop('MaterialName', 'String', 'Material name', 'Material name to match when Target Mode is "Material name".', '', { group: 'Targeting' }),
  prop('MeshName', 'String', 'Mesh name', 'Mesh name to match when Target Mode is "Mesh name".', '', { group: 'Targeting' }),
];

// ── Behavior descriptor ────────────────────────────────────────────────────
const behavior = {
  name: BEHAVIOR_NAME,
  fullName: 'Emissive Pulse Material 3D',
  description: 'Adds animated emissive pulsing (Sine, Heartbeat, Fluorescent Flicker, Strobe) to 3D materials via Material 3D Core.',
  objectType: '',
  propertyDescriptors,
  eventsFunctions: behaviorFunctions,
};

// ── Extension descriptor ───────────────────────────────────────────────────
const extension = {
  author: 'Christopher Monhollen (Twillion)',
  category: '3D',
  extensionNamespace: '',
  fullName: 'Material 3D: Emissive Pulse',
  name: EXTENSION_NAME,
  version: '1.0.0',
  shortDescription: 'Adds animated emissive glow (heartbeats, fluorescent flicker, strobes, breathing) to 3D materials without extra draw calls.',
  description: `**Material 3D: Emissive Pulse** adds animated emissive glow waveforms to 3D materials.

### Features
- **4 Waveform Shapes:** Sine wave, realistic anatomical Heartbeat (double systolic pulse), failing Fluorescent Flicker with ballast dropouts, and sharp Strobe.
- **HDR Bloom Compatible:** Peak intensities above 1.0 pick up intense CinematicPostFX3D HDR bloom without washing out surrounding surfaces.
- **Additive Injection:** Composes cleanly with authored GLB emissive maps, Wetness, and ClusteredDetail without overwriting base emission.
- **Zero Recompile Ticking:** Waveform intensities animate smoothly through GPU uniforms with zero shader recompilations or hitching.
- Works with **Material 3D: Core** or standalone.`,
  helpPath: '',
  iconUrl: iconUrl,
  previewIconUrl: iconUrl,
  tags: ['3D', 'material', 'emissive', 'pulse', 'heartbeat', 'flicker', 'glow', 'horror', 'sci-fi', 'light'],
  authorIds: [],
  dependencies: [],
  globalVariables: [],
  sceneVariables: [],
  eventsFunctions: [
    {
      name: 'onFirstSceneLoaded',
      fullName: 'onFirstSceneLoaded',
      description: '',
      sentence: '',
      functionType: 'Action',
      private: true,
      events: [{ type: 'BuiltinCommonInstructions::JsCode', inlineCode: rawRuntime }],
      parameters: [],
    },
  ],
  eventsFunctionsFolderStructure: { folderName: '__ROOT', children: [] },
  eventsBasedBehaviors: [behavior],
  eventsBasedObjects: [],
};

const json = JSON.stringify(extension, null, 2);
const out = path.join(here, 'MaterialEmissivePulse3D.json');
fs.writeFileSync(out, json, 'utf8');

const counts = behavior.eventsFunctions.reduce((acc, f) => {
  const k = f.private ? 'lifecycle' : f.functionType;
  acc[k] = (acc[k] || 0) + 1;
  return acc;
}, {});

console.log(`========================================`);
console.log(` Successfully built ${path.basename(out)}`);
console.log(` Output size:        ${(json.length / 1024).toFixed(1)} KB`);
console.log(` EmissivePulse:      ${propertyDescriptors.length} props, ${JSON.stringify(counts)}`);
console.log(`========================================`);
