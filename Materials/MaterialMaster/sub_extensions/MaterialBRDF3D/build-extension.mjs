/**
 * build-extension.mjs — Builds MaterialBRDF3D.json
 * Run: node 3D/MaterialBRDF3D/build-extension.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

const rawRuntime = fs.readFileSync(path.join(here, 'BRDFMaterial.runtime.js'), 'utf8');
const iconSvg = fs.readFileSync(path.join(here, 'icon.svg'), 'utf8');
const iconUrl = 'data:image/svg+xml;base64,' + Buffer.from(iconSvg, 'utf8').toString('base64');

const EXTENSION_NAME = 'MaterialBRDF3D';
const BEHAVIOR_NAME = 'BRDFMaterial';
const BRDF_BEHAVIOR_TYPE = `${EXTENSION_NAME}::${BEHAVIOR_NAME}`;
const BRDF_NS = 'gdjs.__brdfMaterial3D';

const BRDF_MODELS = [
  'lambert', 'burley', 'oren-nayar', 'minnaert', 'toon', 'callisto',
  'half-lambert', 'wrap', 'lommel-seeliger', 'velvet', 'ashikhmin-shirley',
  'fresnel-diffuse', 'kajiya-kay',
];

const TARGET_MODES = ['All materials', 'First material', 'Material index', 'Material name', 'Mesh name'];

const BRDF_OB = [
  { name: 'Object', type: 'object', description: 'Object' },
  { name: 'Behavior', type: 'behavior', description: 'Behavior', supplementaryInformation: BRDF_BEHAVIOR_TYPE },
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

const bfn = (name, fullName, sentence, description, functionType, parameters, code, opts = {}) => ({
  name, fullName, sentence, description, functionType,
  ...(opts.group ? { group: opts.group } : {}),
  private: opts.private === true,
  parameters: [...BRDF_OB, ...parameters],
  events: [{
    type: 'BuiltinCommonInstructions::JsCode',
    inlineCode: (opts.withRuntime ? rawRuntime + '\n' : '') + code,
    parameterObjects: 'Object',
  }],
});

const brdfSetter = (prop, fullName, sentence, description, clamp) => bfn(
  `Set${prop}`, fullName, sentence, description, 'Action',
  [num('Value', description)],
  `if (!${BRDF_NS}) return;\n` +
  `var objs = eventsFunctionContext.getObjects("Object");\n` +
  `var behaviorName = eventsFunctionContext.getBehaviorName("Behavior");\n` +
  `var value = ${clamp};\n` +
  `for (var i = 0; i < objs.length; i++) {\n` +
  `  var b = objs[i].getBehavior(behaviorName);\n` +
  `  if (!b) continue;\n` +
  `  b._set${prop}(value);\n` +
  `  ${BRDF_NS}.updateUniforms(objs[i], ${BRDF_NS}.readParams(b));\n` +
  `}\n`,
  { group: 'BRDF' }
);

const C01 = 'Math.max(0, Math.min(1, Number(eventsFunctionContext.getArgument("Value"))))';
const C0256 = 'Math.max(0, Math.min(256, Number(eventsFunctionContext.getArgument("Value"))))';
const CN11 = 'Math.max(-1, Math.min(1, Number(eventsFunctionContext.getArgument("Value"))))';

const brdfFunctions = [
  bfn('onCreated', 'onCreated', '', '', 'Action', [],
    `var objs = eventsFunctionContext.getObjects("Object");\n` +
    `if (objs.length === 0) return;\n` +
    `var behaviorName = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < objs.length; i++) {\n` +
    `  var b = objs[i].getBehavior(behaviorName);\n` +
    `  if (!b) continue;\n` +
    `  ${BRDF_NS}.apply(objs[i], ${BRDF_NS}.readParams(b));\n` +
    `}\n`,
    { withRuntime: true, private: true }),

  bfn('onDestroy', 'onDestroy', '', '', 'Action', [],
    `if (!${BRDF_NS}) return;\n` +
    `var objs = eventsFunctionContext.getObjects("Object");\n` +
    `for (var i = 0; i < objs.length; i++) ${BRDF_NS}.dispose(objs[i]);\n`,
    { private: true }),

  bfn('SetBRDFModel', 'Set BRDF model', 'Set _PARAM0_ BRDF model to _PARAM2_',
    'Switch the diffuse lighting model.', 'Action',
    [choiceParam('Model', 'BRDF model', BRDF_MODELS)],
    `if (!${BRDF_NS}) return;\n` +
    `var objs = eventsFunctionContext.getObjects("Object");\n` +
    `var behaviorName = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `var model = String(eventsFunctionContext.getArgument("Model")).toLowerCase();\n` +
    `for (var i = 0; i < objs.length; i++) {\n` +
    `  var b = objs[i].getBehavior(behaviorName);\n` +
    `  if (!b) continue;\n` +
    `  b._setBRDFModel(model);\n` +
    `  ${BRDF_NS}.updateUniforms(objs[i], ${BRDF_NS}.readParams(b));\n` +
    `}\n`, { group: 'BRDF' }),

  brdfSetter('Roughness', 'Set BRDF roughness', 'Set _PARAM0_ BRDF roughness to _PARAM2_',
    'Roughness fed to the diffuse model, 0 to 1. Ignored while Follow material roughness is on.', C01),

  bfn('SetFollowMaterialRoughness', 'Set follow material roughness',
    'Set _PARAM0_ follow material roughness to _PARAM2_',
    'When on, the diffuse model uses the Material 3D roughness so the two agree.', 'Action',
    [bool('Value', 'Follow material roughness')],
    `if (!${BRDF_NS}) return;\n` +
    `var objs = eventsFunctionContext.getObjects("Object");\n` +
    `var behaviorName = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `var v = eventsFunctionContext.getArgument("Value");\n` +
    `for (var i = 0; i < objs.length; i++) {\n` +
    `  var b = objs[i].getBehavior(behaviorName);\n` +
    `  if (!b) continue;\n` +
    `  b._setFollowMaterialRoughness(v);\n` +
    `  ${BRDF_NS}.apply(objs[i], ${BRDF_NS}.readParams(b));\n` +
    `}\n`, { group: 'BRDF' }),

  brdfSetter('DiffuseFresnel', 'Set diffuse Fresnel (Callisto)', 'Set _PARAM0_ diffuse Fresnel to _PARAM2_',
    'Callisto diffuse Fresnel, 0 to 256. 1 is neutral.', C0256),
  brdfSetter('DiffuseFresnelFalloff', 'Set diffuse Fresnel falloff (Callisto)', 'Set _PARAM0_ diffuse Fresnel falloff to _PARAM2_',
    'Callisto diffuse Fresnel falloff, 0 to 1.', C01),
  brdfSetter('DiffuseFresnelTangentFalloff', 'Set diffuse Fresnel tangent falloff (Callisto)', 'Set _PARAM0_ diffuse Fresnel tangent falloff to _PARAM2_',
    'Callisto diffuse Fresnel tangent falloff, 0 to 1.', C01),
  brdfSetter('RetroReflection', 'Set retroreflection (Callisto)', 'Set _PARAM0_ retroreflection to _PARAM2_',
    'Callisto retroreflection, 0 to 256. 1 is neutral.', C0256),
  brdfSetter('RetroReflectionFalloff', 'Set retroreflection falloff (Callisto)', 'Set _PARAM0_ retroreflection falloff to _PARAM2_',
    'Callisto retroreflection falloff, 0 to 1.', C01),
  brdfSetter('RetroReflectionTangentFalloff', 'Set retroreflection tangent falloff (Callisto)', 'Set _PARAM0_ retroreflection tangent falloff to _PARAM2_',
    'Callisto retroreflection tangent falloff, 0 to 1.', C01),
  brdfSetter('SmoothTerminator', 'Set smooth terminator (Callisto)', 'Set _PARAM0_ smooth terminator to _PARAM2_',
    'Callisto terminator softening, -1 to 1. Positive softens.', CN11),
  brdfSetter('SmoothTerminatorLength', 'Set smooth terminator length (Callisto)', 'Set _PARAM0_ smooth terminator length to _PARAM2_',
    'Callisto terminator softening width, 0 to 1.', C01),

  bfn('IsBRDFModel', 'BRDF model is', '_PARAM0_ BRDF model is _PARAM2_',
    'Check which diffuse model is active.', 'Condition',
    [choiceParam('Model', 'BRDF model', BRDF_MODELS)],
    `var objs = eventsFunctionContext.getObjects("Object");\n` +
    `var behaviorName = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `var mode = String(eventsFunctionContext.getArgument("Model")).toLowerCase();\n` +
    `var result = false;\n` +
    `for (var i = 0; i < objs.length; i++) {\n` +
    `  var b = objs[i].getBehavior(behaviorName);\n` +
    `  if (b && String(b._getBRDFModel()).toLowerCase() === mode) { result = true; break; }\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = result;\n`, { group: 'BRDF' }),

  bfn('IsPatchActive', 'BRDF patch is active', '_PARAM0_ BRDF patch is active',
    'Whether the shader patch is currently installed. If this is false the surface is rendering with the stock diffuse model.',
    'Condition', [],
    `var objs = eventsFunctionContext.getObjects("Object");\n` +
    `var result = false;\n` +
    `if (${BRDF_NS} && objs.length) result = ${BRDF_NS}.isPatchActive(objs[0]);\n` +
    `eventsFunctionContext.returnValue = result;\n`, { group: 'BRDF' }),

  bfn('CurrentBRDFModel', 'Current BRDF model', '', 'The active diffuse model name.',
    'StringExpression', [],
    `var objs = eventsFunctionContext.getObjects("Object");\n` +
    `var behaviorName = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `var out = "";\n` +
    `if (objs.length) { var b = objs[0].getBehavior(behaviorName); if (b) out = String(b._getBRDFModel()); }\n` +
    `eventsFunctionContext.returnValue = out;\n`, { group: 'BRDF' }),

  bfn('CurrentRoughness', 'Current BRDF roughness', '', 'The roughness fed to the diffuse model.',
    'Expression', [],
    `var objs = eventsFunctionContext.getObjects("Object");\n` +
    `var behaviorName = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `var out = 0;\n` +
    `if (objs.length) { var b = objs[0].getBehavior(behaviorName); if (b) out = Number(b._getRoughness()) || 0; }\n` +
    `eventsFunctionContext.returnValue = out;\n`, { group: 'BRDF' }),

  bfn('SetTargetMode', 'Set target mode', 'Set _PARAM0_ target mode to _PARAM2_', 'Which materials to drive.', 'Action',
    [choiceParam('Value', 'Target mode', TARGET_MODES)],
    `if (!${BRDF_NS}) return;\n` +
    `var objs = eventsFunctionContext.getObjects("Object");\n` +
    `var behaviorName = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < objs.length; i++) {\n` +
    `  var b = objs[i].getBehavior(behaviorName);\n` +
    `  if (!b) continue;\n` +
    `  if (b._setTargetMode) b._setTargetMode(eventsFunctionContext.getArgument("Value"));\n` +
    `  ${BRDF_NS}.apply(objs[i], ${BRDF_NS}.readParams(b));\n` +
    `}\n`, { group: 'Targeting' }),
  bfn('SetMaterialIndex', 'Set material index', 'Set _PARAM0_ material index to _PARAM2_', 'Slot to target when Target Mode is "Material index".', 'Action',
    [num('Value', 'Material index')],
    `if (!${BRDF_NS}) return;\n` +
    `var objs = eventsFunctionContext.getObjects("Object");\n` +
    `var behaviorName = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < objs.length; i++) {\n` +
    `  var b = objs[i].getBehavior(behaviorName);\n` +
    `  if (!b) continue;\n` +
    `  if (b._setMaterialIndex) b._setMaterialIndex(eventsFunctionContext.getArgument("Value"));\n` +
    `  ${BRDF_NS}.apply(objs[i], ${BRDF_NS}.readParams(b));\n` +
    `}\n`, { group: 'Targeting' }),
  bfn('SetMaterialName', 'Set material name', 'Set _PARAM0_ material name to _PARAM2_', 'Name to match when Target Mode is "Material name".', 'Action',
    [str('Value', 'Material name')],
    `if (!${BRDF_NS}) return;\n` +
    `var objs = eventsFunctionContext.getObjects("Object");\n` +
    `var behaviorName = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < objs.length; i++) {\n` +
    `  var b = objs[i].getBehavior(behaviorName);\n` +
    `  if (!b) continue;\n` +
    `  if (b._setMaterialName) b._setMaterialName(eventsFunctionContext.getArgument("Value"));\n` +
    `  ${BRDF_NS}.apply(objs[i], ${BRDF_NS}.readParams(b));\n` +
    `}\n`, { group: 'Targeting' }),
  bfn('SetMeshName', 'Set mesh name', 'Set _PARAM0_ mesh name to _PARAM2_', 'Name to match when Target Mode is "Mesh name".', 'Action',
    [str('Value', 'Mesh name')],
    `if (!${BRDF_NS}) return;\n` +
    `var objs = eventsFunctionContext.getObjects("Object");\n` +
    `var behaviorName = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < objs.length; i++) {\n` +
    `  var b = objs[i].getBehavior(behaviorName);\n` +
    `  if (!b) continue;\n` +
    `  if (b._setMeshName) b._setMeshName(eventsFunctionContext.getArgument("Value"));\n` +
    `  ${BRDF_NS}.apply(objs[i], ${BRDF_NS}.readParams(b));\n` +
    `}\n`, { group: 'Targeting' }),

  bfn('TargetMode', 'Target mode', '', 'Active targeting mode.', 'StringExpression', [],
    `var objs = eventsFunctionContext.getObjects("Object");\n` +
    `var behaviorName = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `var out = "All materials";\n` +
    `if (objs.length) { var b = objs[0].getBehavior(behaviorName); if (b && b._getTargetMode) out = String(b._getTargetMode()); }\n` +
    `eventsFunctionContext.returnValue = out;\n`, { group: 'Diagnostics' }),
  bfn('MaterialIndex', 'Target material index', '', 'Target slot index.', 'Expression', [],
    `var objs = eventsFunctionContext.getObjects("Object");\n` +
    `var out = 0;\n` +
    `if (objs.length) { var b = objs[0].getBehavior(behaviorName); if (b && b._getMaterialIndex) out = Number(b._getMaterialIndex()); }\n` +
    `eventsFunctionContext.returnValue = out;\n`, { group: 'Diagnostics' }),
  bfn('MaterialName', 'Target material name', '', 'Target material name.', 'StringExpression', [],
    `var objs = eventsFunctionContext.getObjects("Object");\n` +
    `var out = "";\n` +
    `if (objs.length) { var b = objs[0].getBehavior(behaviorName); if (b && b._getMaterialName) out = String(b._getMaterialName()); }\n` +
    `eventsFunctionContext.returnValue = out;\n`, { group: 'Diagnostics' }),
  bfn('MeshName', 'Target mesh name', '', 'Target mesh name.', 'StringExpression', [],
    `var objs = eventsFunctionContext.getObjects("Object");\n` +
    `var out = "";\n` +
    `if (objs.length) { var b = objs[0].getBehavior(behaviorName); if (b && b._getMeshName) out = String(b._getMeshName()); }\n` +
    `eventsFunctionContext.returnValue = out;\n`, { group: 'Diagnostics' }),
];

const prop = (name, type, label, description, defaultValue, extra = {}) => ({
  name, type, label, description, value: String(defaultValue),
  ...(extra.extraInformation ? { extraInformation: extra.extraInformation } : {}),
  ...(extra.group ? { group: extra.group } : {}),
});

const G_BRDF_MODEL = 'Model';
const G_BRDF_CALLISTO = 'Callisto Parameters';

const propertyDescriptors = [
  prop('BRDFModel', 'Choice', 'BRDF model',
    'Which diffuse lighting model replaces GDevelop\'s built-in Lambert. '
    + 'lambert: stock look. burley: film-like skin/plastic. '
    + 'oren-nayar: rough matte (clay, concrete). '
    + 'minnaert: dusty/backlit. '
    + 'toon: cel-shaded bands. '
    + 'callisto: fully tunable skin/cloth. '
    + 'half-lambert / wrap: soft wraparound. '
    + 'lommel-seeliger: dark porous surfaces. '
    + 'velvet: grazing sheen fabric. '
    + 'ashikhmin-shirley / fresnel-diffuse: edge falloff. '
    + 'kajiya-kay: strand shading for hair/fur.',
    'lambert',
    { extraInformation: BRDF_MODELS, group: G_BRDF_MODEL }),
  prop('FollowMaterialRoughness', 'Boolean', 'Follow material roughness',
    'Use the Material 3D roughness for the diffuse model instead of the value below.',
    'true', { group: G_BRDF_MODEL }),
  prop('Roughness', 'Number', 'Roughness (0-1)',
    'Roughness fed to the diffuse model. Ignored while "Follow material roughness" is on.',
    '0.5', { group: G_BRDF_MODEL }),

  prop('DiffuseFresnel', 'Number', 'Diffuse Fresnel', 'Callisto only. 0-256; 1 is neutral (Lambert).', '1', { group: G_BRDF_CALLISTO }),
  prop('DiffuseFresnelFalloff', 'Number', 'Diffuse Fresnel falloff', 'Callisto only, 0-1.', '0.75', { group: G_BRDF_CALLISTO }),
  prop('DiffuseFresnelTangentFalloff', 'Number', 'Diffuse Fresnel tangent falloff', 'Callisto only, 0-1.', '0.75', { group: G_BRDF_CALLISTO }),
  prop('RetroReflection', 'Number', 'Retroreflection', 'Callisto only. 0-256; 1 is neutral.', '1', { group: G_BRDF_CALLISTO }),
  prop('RetroReflectionFalloff', 'Number', 'Retroreflection falloff', 'Callisto only, 0-1.', '0.75', { group: G_BRDF_CALLISTO }),
  prop('RetroReflectionTangentFalloff', 'Number', 'Retroreflection tangent falloff', 'Callisto only, 0-1.', '0.75', { group: G_BRDF_CALLISTO }),
  prop('SmoothTerminator', 'Number', 'Smooth terminator', 'Callisto only, -1 to 1. Positive softens the terminator.', '0', { group: G_BRDF_CALLISTO }),
  prop('SmoothTerminatorLength', 'Number', 'Smooth terminator length', 'Callisto only, 0-1.', '0.5', { group: G_BRDF_CALLISTO }),

  prop('TargetMode', 'Choice', 'Target mode', 'Which materials to drive.', 'All materials', { extraInformation: TARGET_MODES, group: 'Targeting' }),
  prop('MaterialIndex', 'Number', 'Material index', 'Slot to target when Target Mode is "Material index".', '0', { group: 'Targeting' }),
  prop('MaterialName', 'String', 'Material name', 'Name to match when Target Mode is "Material name".', '', { group: 'Targeting' }),
  prop('MeshName', 'String', 'Mesh name', 'Name to match when Target Mode is "Mesh name".', '', { group: 'Targeting' }),
];

const behavior = {
  name: BEHAVIOR_NAME,
  fullName: 'BRDF Material',
  description:
    'Applies a custom diffuse BRDF (Lambert, Burley, Oren-Nayar, Minnaert, Toon, Callisto and seven more) by patching ' +
    'the material shader through onBeforeCompile, preserving GDevelop lights, shadows and PBR specular. ' +
    'Composes on top of Material 3D rather than replacing it.',
  objectType: '',
  propertyDescriptors,
  eventsFunctions: brdfFunctions,
};

const extension = {
  author: 'Christopher Monhollen (Twillion)',
  category: '3D',
  extensionNamespace: '',
  fullName: 'Material 3D: BRDF Lighting Models',
  name: EXTENSION_NAME,
  version: '1.0.1',
  shortDescription: 'Applies 13 custom diffuse lighting models (Lambert, Burley, Oren-Nayar, Toon, Callisto, Velvet, etc.) to 3D materials.',
  description: `**Material 3D: BRDF Lighting Models** replaces standard Three.js Lambertian diffuse lighting with advanced and stylized BRDF (Bidirectional Reflectance Distribution Function) models.

### Features
- **13 Diffuse Models:** Lambert, Burley (Disney diffuse), Oren-Nayar, Minnaert, Toon, Callisto, Half-Lambert, Wrap, Lommel-Seeliger, Velvet, Ashikhmin-Shirley, Fresnel-Diffuse, Kajiya-Kay.
- **Composable Shader Patching:** Patches shaders non-destructively via \`onBeforeCompile\`, keeping GDevelop shadows, point/directional lights, and PBR specular intact.
- Requires **Material 3D: Core** on the target object.`,
  helpPath: '',
  iconUrl: iconUrl,
  previewIconUrl: iconUrl,
  tags: ['3D', 'material', 'BRDF', 'lighting', 'diffuse', 'toon', 'cel', 'shading', 'PBR'],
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
const out = path.join(here, 'MaterialBRDF3D.json');
fs.writeFileSync(out, json, 'utf8');

const counts = behavior.eventsFunctions.reduce((acc, f) => {
  const k = f.private ? 'lifecycle' : f.functionType;
  acc[k] = (acc[k] || 0) + 1;
  return acc;
}, {});

console.log(`========================================`);
console.log(` Successfully built ${path.basename(out)}`);
console.log(` Output size:        ${(json.length / 1024).toFixed(1)} KB`);
console.log(` BRDFMaterial:       ${propertyDescriptors.length} props, ${JSON.stringify(counts)}`);
console.log(`========================================`);
