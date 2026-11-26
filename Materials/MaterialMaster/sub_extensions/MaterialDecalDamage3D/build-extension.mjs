/**
 * build-extension.mjs — Builds MaterialDecalDamage3D.json
 * Run: node Materials/MaterialMaster/sub_extensions/MaterialDecalDamage3D/build-extension.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

const rawRuntime = fs.readFileSync(path.join(here, 'DecalDamageMaterial3D.runtime.js'), 'utf8');
const iconSvg = fs.readFileSync(path.join(here, 'icon.svg'), 'utf8');
const iconUrl = 'data:image/svg+xml;base64,' + Buffer.from(iconSvg, 'utf8').toString('base64');

const EXTENSION_NAME = 'MaterialDecalDamage3D';
const BEHAVIOR_NAME = 'DecalDamageMaterial3D';
const BEHAVIOR_TYPE = `${EXTENSION_NAME}::${BEHAVIOR_NAME}`;
const NS = 'gdjs.__decalDamageMaterial3D';

const OB = [
  { name: 'Object', type: 'object', description: 'Object' },
  { name: 'Behavior', type: 'behavior', description: 'Behavior', supplementaryInformation: BEHAVIOR_TYPE },
];

const num = (name, description, value = '') => ({
  name, type: 'expression', description, ...(value ? { defaultValue: value } : {}),
});
const str = (name, description) => ({ name, type: 'string', description });
const bool = (name, description) => ({ name, type: 'yesorno', description });
const color = (name, description) => ({ name, type: 'color', description });
const choiceParam = (name, description, options) => ({
  name, type: 'stringWithSelector', description,
  supplementaryInformation: JSON.stringify(options),
});

const DAMAGE_TYPES = ['Blood', 'Rust', 'Cracks', 'Burn', 'Custom'];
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

function optsGroup(prop) {
  if (['TargetMode', 'MaterialIndex', 'MaterialName', 'MeshName'].includes(prop)) return 'Targeting';
  return 'Damage';
}

const damageSetter = (prop, label, type = 'num', options = null) => bfn(
  `Set${prop}`, `Set ${label}`, `Set _PARAM0_ ${label} to _PARAM2_`, `Change ${label}.`,
  'Action',
  [options ? choiceParam('Value', label, options) : (type === 'color' ? color('Value', label) : (type === 'str' ? str('Value', label) : (type === 'bool' ? bool('Value', label) : num('Value', label))))],
  `if (!${NS}) return;\n` +
  `var o = eventsFunctionContext.getObjects("Object"), n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
  `for (var i = 0; i < o.length; i++) {\n` +
  `  var b = o[i].getBehavior(n);\n` +
  `  if (b) {\n` +
  `    b._set${prop}(eventsFunctionContext.getArgument("Value"));\n` +
  `    ${NS}.sync(b, o[i]);\n` +
  `  }\n` +
  `}\n`, { group: optsGroup(prop) });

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
    `if (b) ${NS}.dispose(b);\n`,
    { private: true }),

  // Setters
  damageSetter('Enabled', 'damage enabled', 'bool'),
  damageSetter('DamageType', 'damage type', 'choice', DAMAGE_TYPES),
  damageSetter('DamageAmount', 'damage amount', 'num'),
  damageSetter('DamageColor', 'damage color', 'color'),
  damageSetter('RoughnessOffset', 'roughness offset', 'num'),
  damageSetter('MaskScale', 'mask scale', 'num'),
  damageSetter('Seed', 'noise seed', 'num'),

  damageSetter('TargetMode', 'target mode', 'choice', TARGET_MODES),
  damageSetter('MaterialIndex', 'material index', 'num'),
  damageSetter('MaterialName', 'material name', 'str'),
  damageSetter('MeshName', 'mesh name', 'str'),

  // Conditions
  bfn('IsEnabled', 'Is enabled', '_PARAM0_ damage is enabled',
    'True if surface decal damage is enabled on this object.', 'Condition', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = false;\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getEnabled) r = !!b._getEnabled();\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Damage' }),

  bfn('IsActive', 'Is actively damaged', '_PARAM0_ has active decal damage visible',
    'True if decal damage is enabled and amount is greater than 0.', 'Condition', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = false;\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getEnabled && b._getEnabled() && b._getDamageAmount) {\n` +
    `    r = Number(b._getDamageAmount()) > 0.0;\n` +
    `  }\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Damage' }),

  bfn('IsCorePresent', 'Material 3D Core is present', '_PARAM0_ has Material 3D Core active',
    'True when Material 3D Core is active on this object.', 'Condition', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = false;\n` +
    `if (o.length) {\n` +
    `  var root = (typeof o[0].get3DRendererObject === "function") ? o[0].get3DRendererObject() : null;\n` +
    `  r = !!(root && gdjs.__materialController3D && gdjs.__materialController3D.hasCore(o[0], root));\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Diagnostics' }),

  // Expressions
  bfn('DamageAmount', 'Damage amount', '', 'Current decal damage coverage from 0.0 to 1.0.', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = 0.0;\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getDamageAmount) r = Number(b._getDamageAmount());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Damage' }),

  bfn('RoughnessOffset', 'Roughness offset', '', 'Current roughness shift on damaged areas.', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = -0.5;\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getRoughnessOffset) r = Number(b._getRoughnessOffset());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Damage' }),

  bfn('MaskScale', 'Mask scale', '', 'Current spatial frequency of damage noise.', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = 8.0;\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getMaskScale) r = Number(b._getMaskScale());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Damage' }),

  bfn('Seed', 'Noise seed', '', 'Current seed offset for damage distribution.', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = 0.0;\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getSeed) r = Number(b._getSeed());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Damage' }),

  bfn('DamageColor', 'Damage color', '', 'Current color of decal damage overlay (R;G;B).', 'StringExpression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = "140;10;10";\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getDamageColor) r = String(b._getDamageColor());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Damage' }),

  bfn('DamageType', 'Damage type', '', 'Current decal damage preset mode.', 'StringExpression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = "Blood";\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getDamageType) r = String(b._getDamageType());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Damage' }),

  bfn('State', 'State', '', 'Diagnostic status of the decal damage contributor.', 'StringExpression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = "Uninitialized";\n` +
    `if (o.length && ${NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b) r = ${NS}.stateOf(b).state || "Uninitialized";\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Diagnostics' }),
];

const prop = (name, type, label, description, defaultValue, extra = {}) => ({
  name, type, label, description, value: String(defaultValue),
  ...(extra.extraInformation ? { extraInformation: extra.extraInformation } : {}),
  ...(extra.group ? { group: extra.group } : {}),
});

const propertyDescriptors = [
  prop('Enabled', 'Boolean', 'Enabled', 'Enable or disable surface decal damage.', 'true', { group: 'Damage' }),
  prop('DamageType', 'Choice', 'Damage type', 'Style of surface wear (Blood, Rust, Cracks, Burn, or Custom).', 'Blood', {
    extraInformation: DAMAGE_TYPES, group: 'Damage',
  }),
  prop('DamageAmount', 'Number', 'Damage amount', 'Coverage of the damage overlay from 0.0 (pristine) to 1.0 (heavy destruction).', '0.0', { group: 'Damage' }),
  prop('DamageColor', 'Color', 'Damage color', 'Tint color applied to damaged regions (default blood red: 140;10;10).', '140;10;10', { group: 'Damage' }),
  prop('RoughnessOffset', 'Number', 'Roughness offset', 'Roughness modification on damaged areas (-0.5 for glossy wet blood, +0.4 for matte crusty rust).', '-0.5', { group: 'Damage' }),
  prop('MaskScale', 'Number', 'Mask scale', 'Spatial frequency of procedural damage splatters and cracks.', '8.0', { group: 'Damage' }),
  prop('Seed', 'Number', 'Noise seed', 'Offset seed to randomize damage patterns across instances.', '0.0', { group: 'Damage' }),

  prop('TargetMode', 'Choice', 'Target mode', 'Which materials on the object to apply to.', 'All materials', {
    extraInformation: TARGET_MODES, group: 'Targeting',
  }),
  prop('MaterialIndex', 'Number', 'Material slot index', 'Used when Target mode is "Material index". 0 is first slot.', '0', { group: 'Targeting' }),
  prop('MaterialName', 'String', 'Material name', 'Used when Target mode is "Material name". Matches authored .glb material name.', '', { group: 'Targeting' }),
  prop('MeshName', 'String', 'Mesh name', 'Used when Target mode is "Mesh name". Matches authored .glb mesh node name.', '', { group: 'Targeting' }),
];

const behavior = {
  name: BEHAVIOR_NAME,
  fullName: 'Material 3D: Surface Decal Damage',
  description: 'Overlays procedural or masked blood splatters, rust, corrosion, cracks, and burns with roughness modulation for horror and combat damage.',
  objectType: '',
  propertyDescriptors,
  eventsFunctions: behaviorFunctions,
};

const extension = {
  name: EXTENSION_NAME,
  fullName: 'Material 3D: Surface Decal Damage',
  version: '1.0.0',
  author: 'Christopher Monhollen (Twillion)',
  category: '3D',
  extensionNamespace: '',
  shortDescription: 'Procedural blood, rust, cracks, and combat wear on Material 3D Core.',
  description: '**Material 3D: Surface Decal Damage** adds dynamic procedural wear, blood splatters, and environmental decay directly onto 3D surfaces.\n\n### Features\n- **Multiple Damage Presets:** Blood, Rust, Cracks, Burn, and Custom.\n- **PBR Roughness Modulation:** Wet glossy blood or coarse dry rust automatically modulates surface roughness.\n- **Zero-Recompile Animation:** Animate DamageAmount dynamically from 0.0 to 1.0 as entities take damage.\n- **ShaderChain Integration:** Injects at Band 460 after procedural patterns and base texture maps.',
  helpPath: '',
  iconUrl,
  previewIconUrl: iconUrl,
  tags: ['3D', 'material', 'damage', 'decal', 'blood', 'rust', 'cracks', 'horror', 'combat', 'shader'],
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
      events: [{
        type: 'BuiltinCommonInstructions::JsCode',
        inlineCode: rawRuntime,
      }],
      parameters: [],
    },
  ],
  eventsFunctionsFolderStructure: { folderName: '__ROOT', children: [] },
  eventsBasedBehaviors: [behavior],
};

const out = path.join(here, `${EXTENSION_NAME}.json`);
fs.writeFileSync(out, JSON.stringify(extension, null, 2) + '\n', 'utf8');

const bytes = fs.statSync(out).size;
const fnSummary = behaviorFunctions.reduce((acc, f) => {
  acc[f.functionType] = (acc[f.functionType] || 0) + 1;
  return acc;
}, {});

console.log('='.repeat(40));
console.log(` Successfully built ${EXTENSION_NAME}.json`);
console.log(` Output size:        ${(bytes / 1024).toFixed(1)} KB`);
console.log(` ${BEHAVIOR_NAME}:      ${propertyDescriptors.length} props, ${JSON.stringify(fnSummary)}`);
console.log('='.repeat(40));
