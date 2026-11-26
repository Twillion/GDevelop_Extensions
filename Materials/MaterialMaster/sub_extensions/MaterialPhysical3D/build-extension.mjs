/**
 * build-extension.mjs — Builds MaterialPhysical3D.json
 * Run: node 3D/MaterialPhysical3D/build-extension.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

const rawRuntime = fs.readFileSync(path.join(here, 'PhysicalMaterial3D.runtime.js'), 'utf8');
const iconSvg = fs.readFileSync(path.join(here, 'icon.svg'), 'utf8');
const iconUrl = 'data:image/svg+xml;base64,' + Buffer.from(iconSvg, 'utf8').toString('base64');

const EXTENSION_NAME = 'MaterialPhysical3D';
const BEHAVIOR_NAME = 'PhysicalMaterial3D';
const PHYSICAL_BEHAVIOR_TYPE = `${EXTENSION_NAME}::${BEHAVIOR_NAME}`;
const PHYSICAL_NS = 'gdjs.__physicalMaterial3D';

const PHYSICAL_OB = [
  { name: 'Object', type: 'object', description: 'Object' },
  { name: 'Behavior', type: 'behavior', description: 'Behavior', supplementaryInformation: PHYSICAL_BEHAVIOR_TYPE },
];

const num = (name, description, value = '') => ({
  name, type: 'expression', description, ...(value ? { defaultValue: value } : {}),
});
const str = (name, description) => ({ name, type: 'string', description });
const color = (name, description) => ({ name, type: 'color', description });
const choiceParam = (name, description, options) => ({
  name, type: 'stringWithSelector', description,
  supplementaryInformation: JSON.stringify(options),
});

const TARGET_MODES = ['All materials', 'First material', 'Material index', 'Material name', 'Mesh name'];
const PHYSICAL_PRESETS = [
  'Custom', 'Clear Glass', 'Frosted Glass', 'Tinted Glass', 'Car Lacquer',
  'Velvet Fabric', 'Satin / Silk', 'Soap Bubble', 'Brushed Metal'
];

const pfn = (name, fullName, sentence, description, functionType, parameters, code, opts = {}) => ({
  name, fullName, sentence, description, functionType,
  ...(opts.group ? { group: opts.group } : {}),
  private: opts.private === true,
  parameters: [...PHYSICAL_OB, ...parameters],
  events: [{
    type: 'BuiltinCommonInstructions::JsCode',
    inlineCode: (opts.withRuntime ? rawRuntime + '\n' : '') + code,
    parameterObjects: 'Object',
  }],
});

const physicalSetter = (prop, fullName, description, type = 'number') => pfn(
  `Set${prop}`, fullName, `Set _PARAM0_ ${fullName.toLowerCase()} to _PARAM2_`, description,
  'Action', [type === 'color' ? color('Value', description) : num('Value', description)],
  `if (!${PHYSICAL_NS}) return;\n` +
  `var objs = eventsFunctionContext.getObjects("Object");\n` +
  `var behaviorName = eventsFunctionContext.getBehaviorName("Behavior");\n` +
  `for (var i = 0; i < objs.length; i++) {\n` +
  `  var b = objs[i].getBehavior(behaviorName);\n` +
  `  if (!b) continue;\n` +
  `  b._set${prop}(eventsFunctionContext.getArgument("Value"));\n` +
  `  ${PHYSICAL_NS}.sync(b, objs[i]);\n` +
  `}\n`, { group: 'Physical Surface' });

const physicalFunctions = [
  pfn('doStepPreEvents', 'doStepPreEvents', '', '', 'Action', [],
    `var objs = eventsFunctionContext.getObjects("Object");\n` +
    `if (!objs.length) return;\n` +
    `var b = objs[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `if (b && ${PHYSICAL_NS}) ${PHYSICAL_NS}.tick(b, objs[0]);\n`,
    { withRuntime: true, private: true }),
  pfn('onDestroy', 'onDestroy', '', '', 'Action', [],
    `var objs = eventsFunctionContext.getObjects("Object");\n` +
    `if (!objs.length || !${PHYSICAL_NS}) return;\n` +
    `var b = objs[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `if (b) ${PHYSICAL_NS}.dispose(b);\n`, { private: true }),

  physicalSetter('Transmission', 'Transmission', 'Glass-like transmission, 0 to 1.'),
  physicalSetter('IOR', 'Index of refraction', 'Index of refraction, 1 to 2.333.'),
  physicalSetter('Thickness', 'Thickness', 'Volume thickness behind the surface.'),
  physicalSetter('Clearcoat', 'Clearcoat', 'Clear lacquer layer, 0 to 1.'),
  physicalSetter('ClearcoatRoughness', 'Clearcoat roughness', 'Roughness of the clearcoat, 0 to 1.'),
  physicalSetter('Sheen', 'Sheen', 'Micro-fibre back-scatter, 0 to 1.'),
  physicalSetter('SheenColor', 'Sheen colour', 'Colour of the sheen highlight.', 'color'),
  physicalSetter('SheenRoughness', 'Sheen roughness', 'Sheen highlight roughness, 0 to 1.'),
  physicalSetter('Iridescence', 'Iridescence', 'Thin-film interference strength, 0 to 1.'),
  physicalSetter('IridescenceIOR', 'Iridescence IOR', 'Thin-film refractive index, 1 to 2.5.'),
  physicalSetter('IridescenceThicknessMin', 'Iridescence thickness minimum', 'Minimum film thickness in nanometres.'),
  physicalSetter('IridescenceThicknessMax', 'Iridescence thickness maximum', 'Maximum film thickness in nanometres.'),
  physicalSetter('Anisotropy', 'Anisotropy', 'Directional specular stretch, 0 to 1.'),
  physicalSetter('AnisotropyRotation', 'Anisotropy rotation', 'Stretch direction in degrees.'),

  pfn('SetPreset', 'Set physical preset', 'Set _PARAM0_ preset to _PARAM2_', 'Apply a physical material preset.', 'Action',
    [choiceParam('Value', 'Preset', PHYSICAL_PRESETS)],
    `if (!${PHYSICAL_NS}) return;\n` +
    `var objs = eventsFunctionContext.getObjects("Object");\n` +
    `var behaviorName = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < objs.length; i++) {\n` +
    `  var b = objs[i].getBehavior(behaviorName);\n` +
    `  if (!b) continue;\n` +
    `  if (b._setPreset) b._setPreset(eventsFunctionContext.getArgument("Value"));\n` +
    `  ${PHYSICAL_NS}.sync(b, objs[i]);\n` +
    `}\n`, { group: 'Presets' }),

  pfn('SetTargetMode', 'Set target mode', 'Set _PARAM0_ target mode to _PARAM2_', 'Which materials to drive.', 'Action',
    [choiceParam('Value', 'Target mode', TARGET_MODES)],
    `if (!${PHYSICAL_NS}) return;\n` +
    `var objs = eventsFunctionContext.getObjects("Object");\n` +
    `var behaviorName = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < objs.length; i++) {\n` +
    `  var b = objs[i].getBehavior(behaviorName);\n` +
    `  if (!b) continue;\n` +
    `  if (b._setTargetMode) b._setTargetMode(eventsFunctionContext.getArgument("Value"));\n` +
    `  ${PHYSICAL_NS}.sync(b, objs[i]);\n` +
    `}\n`, { group: 'Targeting' }),
  pfn('SetMaterialIndex', 'Set material index', 'Set _PARAM0_ material index to _PARAM2_', 'Slot to target when Target Mode is "Material index".', 'Action',
    [num('Value', 'Material index')],
    `if (!${PHYSICAL_NS}) return;\n` +
    `var objs = eventsFunctionContext.getObjects("Object");\n` +
    `var behaviorName = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < objs.length; i++) {\n` +
    `  var b = objs[i].getBehavior(behaviorName);\n` +
    `  if (!b) continue;\n` +
    `  if (b._setMaterialIndex) b._setMaterialIndex(eventsFunctionContext.getArgument("Value"));\n` +
    `  ${PHYSICAL_NS}.sync(b, objs[i]);\n` +
    `}\n`, { group: 'Targeting' }),
  pfn('SetMaterialName', 'Set material name', 'Set _PARAM0_ material name to _PARAM2_', 'Name to match when Target Mode is "Material name".', 'Action',
    [str('Value', 'Material name')],
    `if (!${PHYSICAL_NS}) return;\n` +
    `var objs = eventsFunctionContext.getObjects("Object");\n` +
    `var behaviorName = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < objs.length; i++) {\n` +
    `  var b = objs[i].getBehavior(behaviorName);\n` +
    `  if (!b) continue;\n` +
    `  if (b._setMaterialName) b._setMaterialName(eventsFunctionContext.getArgument("Value"));\n` +
    `  ${PHYSICAL_NS}.sync(b, objs[i]);\n` +
    `}\n`, { group: 'Targeting' }),
  pfn('SetMeshName', 'Set mesh name', 'Set _PARAM0_ mesh name to _PARAM2_', 'Name to match when Target Mode is "Mesh name".', 'Action',
    [str('Value', 'Mesh name')],
    `if (!${PHYSICAL_NS}) return;\n` +
    `var objs = eventsFunctionContext.getObjects("Object");\n` +
    `var behaviorName = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < objs.length; i++) {\n` +
    `  var b = objs[i].getBehavior(behaviorName);\n` +
    `  if (!b) continue;\n` +
    `  if (b._setMeshName) b._setMeshName(eventsFunctionContext.getArgument("Value"));\n` +
    `  ${PHYSICAL_NS}.sync(b, objs[i]);\n` +
    `}\n`, { group: 'Targeting' }),

  pfn('IsReady', 'Physical material is ready', '_PARAM0_ physical material is ready',
    'The contributor is attached to Core-owned live materials.', 'Condition', [],
    `var objs=eventsFunctionContext.getObjects("Object"), result=false;\n` +
    `if(objs.length&&${PHYSICAL_NS}){var b=objs[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));result=!!b&&${PHYSICAL_NS}.stateOf(b).state==="Ready";}\n` +
    `eventsFunctionContext.returnValue=result;\n`, { group: 'Diagnostics' }),
  pfn('RequiresPhysicalMaterial', 'Requires Physical material', '_PARAM0_ requires a Physical material',
    'Whether an enabled field requires MeshPhysicalMaterial.', 'Condition', [],
    `var objs=eventsFunctionContext.getObjects("Object"), result=false;\n` +
    `if(objs.length&&${PHYSICAL_NS}){var b=objs[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));result=!!b&&${PHYSICAL_NS}.requiresPhysical(${PHYSICAL_NS}.read(b));}\n` +
    `eventsFunctionContext.returnValue=result;\n`, { group: 'Diagnostics' }),
  pfn('IsCorePresent', 'Material 3D Core is present', '_PARAM0_ has Material 3D Core active',
    'True when Material 3D Core is active on this object.', 'Condition', [],
    `var objs=eventsFunctionContext.getObjects("Object"), result=false;\n` +
    `if(objs.length&&${PHYSICAL_NS}){var b=objs[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));result=!!b&&${PHYSICAL_NS}.isCorePresent(objs[0]);}\n` +
    `eventsFunctionContext.returnValue=result;\n`, { group: 'Diagnostics' }),

  pfn('Preset', 'Physical preset', '', 'Active physical preset name.', 'StringExpression', [],
    `var objs=eventsFunctionContext.getObjects("Object"), out="Custom";\n` +
    `if(objs.length){var b=objs[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));if(b&&b._getPreset)out=String(b._getPreset());}eventsFunctionContext.returnValue=out;\n`,
    { group: 'Presets' }),
  pfn('State', 'Physical material state', '', 'Ready, WaitingForCore, or Uninitialized.', 'StringExpression', [],
    `var objs=eventsFunctionContext.getObjects("Object"), out="Uninitialized";\n` +
    `if(objs.length&&${PHYSICAL_NS}){var b=objs[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));if(b)out=${PHYSICAL_NS}.stateOf(b).state;}eventsFunctionContext.returnValue=out;\n`,
    { group: 'Diagnostics' }),
  pfn('LastError', 'Last physical error', '', 'Last error logged by this behavior.', 'StringExpression', [],
    `var objs=eventsFunctionContext.getObjects("Object"), out="";\n` +
    `if(objs.length&&${PHYSICAL_NS}){var b=objs[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));if(b)out=${PHYSICAL_NS}.stateOf(b).error;}eventsFunctionContext.returnValue=out;\n`,
    { group: 'Diagnostics' }),
  pfn('TargetMode', 'Target mode', '', 'Active targeting mode.', 'StringExpression', [],
    `var objs=eventsFunctionContext.getObjects("Object"), out="All materials";\n` +
    `if(objs.length){var b=objs[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));if(b&&b._getTargetMode)out=String(b._getTargetMode());}eventsFunctionContext.returnValue=out;\n`,
    { group: 'Diagnostics' }),
  pfn('MaterialIndex', 'Target material index', '', 'Target slot index.', 'Expression', [],
    `var objs=eventsFunctionContext.getObjects("Object"), out=0;\n` +
    `if(objs.length){var b=objs[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));if(b&&b._getMaterialIndex)out=Number(b._getMaterialIndex());}eventsFunctionContext.returnValue=out;\n`,
    { group: 'Diagnostics' }),
  pfn('MaterialName', 'Target material name', '', 'Target material name.', 'StringExpression', [],
    `var objs=eventsFunctionContext.getObjects("Object"), out="";\n` +
    `if(objs.length){var b=objs[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));if(b&&b._getMaterialName)out=String(b._getMaterialName());}eventsFunctionContext.returnValue=out;\n`,
    { group: 'Diagnostics' }),
  pfn('MeshName', 'Target mesh name', '', 'Target mesh name.', 'StringExpression', [],
    `var objs=eventsFunctionContext.getObjects("Object"), out="";\n` +
    `if(objs.length){var b=objs[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));if(b&&b._getMeshName)out=String(b._getMeshName());}eventsFunctionContext.returnValue=out;\n`,
    { group: 'Diagnostics' }),
];

const prop = (name, type, label, description, defaultValue, extra = {}) => ({
  name, type, label, description, value: String(defaultValue),
  ...(extra.extraInformation ? { extraInformation: extra.extraInformation } : {}),
  ...(extra.group ? { group: extra.group } : {}),
});

const propertyDescriptors = [
  prop('Preset', 'Choice', 'Physical preset', 'Choose a 1-click physical surface profile.', 'Custom', { extraInformation: PHYSICAL_PRESETS, group: 'Presets & Glass' }),
  prop('Transmission', 'Number', 'Transmission', 'Glass-like optical transmission, 0 to 1.', '0', { group: 'Presets & Glass' }),
  prop('IOR', 'Number', 'Index of refraction', 'Index of refraction (glass is 1.5, water 1.33, diamond 2.42).', '1.5', { group: 'Presets & Glass' }),
  prop('Thickness', 'Number', 'Thickness', 'Volume thickness behind surface for light absorption/refraction.', '0.1', { group: 'Presets & Glass' }),
  prop('Clearcoat', 'Number', 'Clearcoat', 'Clear reflective lacquer coat over surface, 0 to 1.', '0', { group: 'Clearcoat' }),
  prop('ClearcoatRoughness', 'Number', 'Clearcoat roughness', 'Roughness of the clearcoat layer, 0 to 1.', '0', { group: 'Clearcoat' }),
  prop('Sheen', 'Number', 'Sheen', 'Micro-fibre back-scatter for velvet and cloth, 0 to 1.', '0', { group: 'Sheen' }),
  prop('SheenColor', 'Color', 'Sheen colour', 'Colour of the micro-fibre highlight.', '255;255;255', { group: 'Sheen' }),
  prop('SheenRoughness', 'Number', 'Sheen roughness', 'Roughness of the sheen reflection, 0 to 1.', '1', { group: 'Sheen' }),
  prop('Iridescence', 'Number', 'Iridescence', 'Thin-film oil-slick / soap-bubble interference, 0 to 1.', '0', { group: 'Iridescence' }),
  prop('IridescenceIOR', 'Number', 'Iridescence IOR', 'Thin-film refractive index.', '1.3', { group: 'Iridescence' }),
  prop('IridescenceThicknessMin', 'Number', 'Iridescence thickness minimum', 'Minimum film thickness in nm.', '100', { group: 'Iridescence' }),
  prop('IridescenceThicknessMax', 'Number', 'Iridescence thickness maximum', 'Maximum film thickness in nm.', '400', { group: 'Iridescence' }),
  prop('Anisotropy', 'Number', 'Surface anisotropy', 'Directional specular stretch for brushed metal, 0 to 1.', '0', { group: 'Anisotropy' }),
  prop('AnisotropyRotation', 'Number', 'Anisotropy rotation', 'Direction of the specular stretch in degrees.', '0', { group: 'Anisotropy' }),

  prop('TargetMode', 'Choice', 'Target mode', 'Which materials on the object this behavior manages.', 'All materials', { extraInformation: TARGET_MODES, group: 'Targeting' }),
  prop('MaterialIndex', 'Number', 'Material index', 'Slot index to target when Target Mode is "Material index" (0-based).', '0', { group: 'Targeting' }),
  prop('MaterialName', 'String', 'Material name', 'Material name to match when Target Mode is "Material name".', '', { group: 'Targeting' }),
  prop('MeshName', 'String', 'Mesh name', 'Mesh name to match when Target Mode is "Mesh name".', '', { group: 'Targeting' }),
];

const behavior = {
  name: BEHAVIOR_NAME,
  fullName: 'Physical Material 3D',
  description: 'Contributes physical glass transmission, IOR, clearcoat, sheen, and iridescence to Material 3D Core.',
  objectType: '',
  propertyDescriptors,
  eventsFunctions: physicalFunctions,
};

const extension = {
  author: 'Christopher Monhollen (Twillion)',
  category: '3D',
  extensionNamespace: '',
  fullName: 'Material 3D: Glass & Clearcoat',
  name: EXTENSION_NAME,
  version: '1.0.0',
  shortDescription: 'Adds physical glass transmission, IOR, thickness, clearcoat, sheen, and iridescence to Material 3D Core.',
  description: `**Material 3D: Glass & Clearcoat** adds realistic physical optical properties to 3D objects.

### Features
- **Glass & Windows:** Transmission, Index of Refraction (IOR), and absorption thickness.
- **Lacquer & Varnish:** Car clearcoat and clearcoat roughness.
- **Fabrics & Cloth:** Micro-fiber sheen and sheen color.
- **Thin-Film Optics:** Oil-slick and soap-bubble iridescence with nanometer thickness ranges.
- **Brushed Metals:** Surface specular anisotropy and rotation.
- Automatically negotiates promotion to \`MeshPhysicalMaterial\` with **Material 3D: Core**.`,
  helpPath: '',
  iconUrl: iconUrl,
  previewIconUrl: iconUrl,
  tags: ['3D', 'material', 'glass', 'transmission', 'clearcoat', 'sheen', 'iridescence', 'PBR', 'Physical'],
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
const out = path.join(here, 'MaterialPhysical3D.json');
fs.writeFileSync(out, json, 'utf8');

const counts = behavior.eventsFunctions.reduce((acc, f) => {
  const k = f.private ? 'lifecycle' : f.functionType;
  acc[k] = (acc[k] || 0) + 1;
  return acc;
}, {});

console.log(`========================================`);
console.log(` Successfully built ${path.basename(out)}`);
console.log(` Output size:        ${(json.length / 1024).toFixed(1)} KB`);
console.log(` PhysicalMaterial3D: ${propertyDescriptors.length} props, ${JSON.stringify(counts)}`);
console.log(`========================================`);
