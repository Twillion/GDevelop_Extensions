/**
 * build-extension.mjs — Builds MaterialPatterns3D.json
 * Run: node 3D/MaterialPatterns3D/build-extension.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

const rawPatternMathRuntime = fs.readFileSync(path.join(here, 'PatternMath3D.runtime.js'), 'utf8');
const rawPatternRuntime = fs.readFileSync(path.join(here, 'PatternMaterial3D.runtime.js'), 'utf8');
const patternRuntime = rawPatternMathRuntime + '\n' + rawPatternRuntime;
const iconSvg = fs.readFileSync(path.join(here, 'icon.svg'), 'utf8');
const iconUrl = 'data:image/svg+xml;base64,' + Buffer.from(iconSvg, 'utf8').toString('base64');

const EXTENSION_NAME = 'MaterialPatterns3D';
const BEHAVIOR_NAME = 'TiledCustomPatternMaterial3D';
const PATTERN_BEHAVIOR_TYPE = `${EXTENSION_NAME}::${BEHAVIOR_NAME}`;
const PATTERN_NS = 'gdjs.__patternMaterial3D';

const PATTERN_OB = [
  { name: 'Object', type: 'object', description: 'Object' },
  { name: 'Behavior', type: 'behavior', description: 'Behavior', supplementaryInformation: PATTERN_BEHAVIOR_TYPE },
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

const TARGET_MODES = ['All materials', 'First material', 'Material index', 'Material name', 'Mesh name'];
const PATTERN_PRESETS = [
  'Custom', 'Red Brick', 'Subway Tiles', 'Herringbone Wood',
  'Hexagon Mosaic', 'Checkerboard', 'Cobblestone', 'Noise Weathering',
  'Vertical Stripes',
];
const PATTERN_TYPES = [
  'Solid', 'Grid', 'Brick', 'Checker', 'Stripes', 'Dots',
  'Hexagons', 'Voronoi', 'Herringbone', 'Basketweave', 'WoodPlanks'
];

const patternFn = (name, fullName, sentence, description, functionType, parameters, code, opts = {}) => ({
  name, fullName, sentence, description, functionType,
  ...(opts.group ? { group: opts.group } : {}),
  private: opts.private === true,
  parameters: [...PATTERN_OB, ...parameters],
  events: [{
    type: 'BuiltinCommonInstructions::JsCode',
    inlineCode: (opts.withRuntime ? patternRuntime + '\n' : '') + code,
    parameterObjects: 'Object',
  }],
});

const patternSet = (prop, label, type = 'number', choices = []) => patternFn(
  `Set${prop}`, `Set ${label}`, `Set _PARAM0_ ${label} to _PARAM2_`, `Change ${label}.`,
  'Action',
  [type === 'bool' ? bool('Value', label) : type === 'color' ? color('Value', label) : type === 'choice' ? choiceParam('Value', label, choices) : num('Value', label)],
  `if (!${PATTERN_NS}) return;\n` +
  `var o = eventsFunctionContext.getObjects("Object"), n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
  `for (var i = 0; i < o.length; i++) {\n` +
  `  var b = o[i].getBehavior(n);\n` +
  `  if (b) {\n` +
  `    b._set${prop}(eventsFunctionContext.getArgument("Value"));\n` +
  `    ${PATTERN_NS}.sync(b, o[i]);\n` +
  `  }\n` +
  `}\n`,
  { group: 'Recipe' }
);

const patternFields = [
  ['Enabled', 'enabled', 'bool'],
  ['PatternType', 'pattern type', 'choice'],
  ['ScaleX', 'scale X'],
  ['ScaleY', 'scale Y'],
  ['RotationAngle', 'rotation angle'],
  ['Seed', 'seed'],
  ['GapWidth', 'gap width'],
  ['EdgeSoftness', 'edge softness'],
  ['PrimaryColor', 'primary colour', 'color'],
  ['SecondaryColor', 'secondary colour', 'color'],
  ['BorderColor', 'border colour', 'color'],
  ['TextureOverlayColor', 'texture overlay colour', 'color'],
  ['Saturation', 'saturation'],
  ['ColorVariation', 'colour variation'],
  ['NoiseScale', 'noise scale'],
  ['NoiseStrength', 'noise strength'],
  ['SurfaceRoughness', 'surface roughness'],
  ['BorderRoughness', 'border roughness'],
  ['Metalness', 'metalness'],
  ['Strength', 'strength'],
  ['OverwriteTexture', 'overwrite texture', 'bool'],
  ['AutoTiling', 'auto tiling', 'bool']
];

const patternFunctions = [
  patternFn('doStepPreEvents', 'doStepPreEvents', '', '', 'Action', [],
    `var o = eventsFunctionContext.getObjects("Object");\n` +
    `if (!o.length) return;\n` +
    `var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `if (b && ${PATTERN_NS}) ${PATTERN_NS}.tick(b, o[0]);\n`,
    { withRuntime: true, private: true }),
  patternFn('onDestroy', 'onDestroy', '', '', 'Action', [],
    `var o = eventsFunctionContext.getObjects("Object");\n` +
    `if (!o.length || !${PATTERN_NS}) return;\n` +
    `var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `if (b) ${PATTERN_NS}.dispose(b);\n`,
    { private: true }),
  patternFn('SetPreset', 'Set pattern preset', 'Set _PARAM0_ pattern preset to _PARAM2_', 'Choose a procedural pattern preset.', 'Action',
    [choiceParam('Value', 'Pattern preset', PATTERN_PRESETS)],
    `if (!${PATTERN_NS}) return;\n` +
    `var o = eventsFunctionContext.getObjects("Object"), n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < o.length; i++) {\n` +
    `  var b = o[i].getBehavior(n);\n` +
    `  if (b) {\n` +
    `    if (b._setPreset) b._setPreset(eventsFunctionContext.getArgument("Value"));\n` +
    `    ${PATTERN_NS}.sync(b, o[i]);\n` +
    `  }\n` +
    `}\n`,
    { group: 'Presets & Pattern' }),
  patternFn('IsPreset', 'Pattern preset is active', '_PARAM0_ pattern preset is _PARAM2_', 'Check whether a pattern preset is active.', 'Condition',
    [choiceParam('Value', 'Pattern preset', PATTERN_PRESETS)],
    `var o = eventsFunctionContext.getObjects("Object"), r = false;\n` +
    `if (o.length && ${PATTERN_NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b) r = String(${PATTERN_NS}.read(b).preset || "Custom") === String(eventsFunctionContext.getArgument("Value"));\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`,
    { group: 'Presets & Pattern' }),
  patternFn('Preset', 'Pattern preset name', '', 'Current pattern preset name.', 'StringExpression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = "Custom";\n` +
    `if (o.length && ${PATTERN_NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b) r = String(${PATTERN_NS}.read(b).preset || "Custom");\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`,
    { group: 'Presets & Pattern' }),

  ...patternFields.map(x => patternSet(x[0], x[1], x[2], x[0] === 'PatternType' ? PATTERN_TYPES : [])),

  patternFn('RandomizeSeed', 'Randomize recipe seed', 'Randomize _PARAM0_ recipe seed', 'Assign a new stable random seed.', 'Action', [],
    `var o = eventsFunctionContext.getObjects("Object");\n` +
    `if (o.length && ${PATTERN_NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b) {\n` +
    `    b._setSeed(Math.floor(Math.random() * 2147483647));\n` +
    `    ${PATTERN_NS}.sync(b, o[0]);\n` +
    `  }\n` +
    `}\n`,
    { group: 'Recipe' }),
  patternFn('IsReady', 'Pattern material is ready', '_PARAM0_ pattern material is ready', 'Contributor is attached to Core.', 'Condition', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = false;\n` +
    `if (o.length && ${PATTERN_NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  r = !!b && ${PATTERN_NS}.stateOf(b).state === "Ready";\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`,
    { group: 'Diagnostics' }),
  patternFn('IsShaderActive', 'Pattern shader is active', '_PARAM0_ pattern shader is active', 'The injector reached the compiled shader.', 'Condition', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = false;\n` +
    `if (o.length && gdjs.__materialController3D && gdjs.__m3dShaderChain) {\n` +
    `  var root = o[0].get3DRendererObject ? o[0].get3DRendererObject() : null;\n` +
    `  var t = root ? gdjs.__materialController3D.getTargets(root) : [];\n` +
    `  r = t.length > 0 && gdjs.__m3dShaderChain.hasInjector(t[0].material, "pattern-material");\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`,
    { group: 'Diagnostics' }),
  patternFn('IsOverwriteTexture', 'Overwrite texture is enabled', '_PARAM0_ is overwriting texture', 'Whether the underlying texture is being overwritten by pattern colors.', 'Condition', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = false;\n` +
    `if (o.length && ${PATTERN_NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b) r = !!${PATTERN_NS}.read(b).overwriteTexture;\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`,
    { group: 'Recipe' }),
  patternFn('IsAutoTiling', 'Auto tiling is enabled', '_PARAM0_ auto tiling is enabled', 'Whether auto tiling scales pattern repetition proportionally with object dimensions.', 'Condition', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = false;\n` +
    `if (o.length && ${PATTERN_NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b) r = !!${PATTERN_NS}.read(b).autoTiling;\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`,
    { group: 'Structure' }),
  patternFn('RecipeSeed', 'Recipe seed', '', 'Current deterministic seed.', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = 0;\n` +
    `if (o.length && ${PATTERN_NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b) r = ${PATTERN_NS}.read(b).seed;\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`,
    { group: 'Diagnostics' }),
  patternFn('PatternType', 'Pattern type', '', 'Current pattern type.', 'StringExpression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = "";\n` +
    `if (o.length && ${PATTERN_NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b) r = ${PATTERN_NS}.read(b).type;\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`,
    { group: 'Diagnostics' }),
  patternFn('RotationAngle', 'Pattern rotation angle', '', 'Current pattern rotation angle in degrees.', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = 0;\n` +
    `if (o.length && ${PATTERN_NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getRotationAngle) r = Number(b._getRotationAngle());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`,
    { group: 'Structure' }),

  patternFn('SetTargetMode', 'Set target mode', 'Set _PARAM0_ target mode to _PARAM2_', 'Which materials to drive.', 'Action',
    [choiceParam('Value', 'Target mode', TARGET_MODES)],
    `if (!${PATTERN_NS}) return;\n` +
    `var o = eventsFunctionContext.getObjects("Object"), n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < o.length; i++) {\n` +
    `  var b = o[i].getBehavior(n);\n` +
    `  if (b) {\n` +
    `    if (b._setTargetMode) b._setTargetMode(eventsFunctionContext.getArgument("Value"));\n` +
    `    ${PATTERN_NS}.sync(b, o[i]);\n` +
    `  }\n` +
    `}\n`,
    { group: 'Targeting' }),
  patternFn('SetMaterialIndex', 'Set material index', 'Set _PARAM0_ material index to _PARAM2_', 'Slot to target when Target Mode is "Material index".', 'Action',
    [num('Value', 'Material index')],
    `if (!${PATTERN_NS}) return;\n` +
    `var o = eventsFunctionContext.getObjects("Object"), n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < o.length; i++) {\n` +
    `  var b = o[i].getBehavior(n);\n` +
    `  if (b) {\n` +
    `    if (b._setMaterialIndex) b._setMaterialIndex(eventsFunctionContext.getArgument("Value"));\n` +
    `    ${PATTERN_NS}.sync(b, o[i]);\n` +
    `  }\n` +
    `}\n`,
    { group: 'Targeting' }),
  patternFn('SetMaterialName', 'Set material name', 'Set _PARAM0_ material name to _PARAM2_', 'Name to match when Target Mode is "Material name".', 'Action',
    [str('Value', 'Material name')],
    `if (!${PATTERN_NS}) return;\n` +
    `var o = eventsFunctionContext.getObjects("Object"), n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < o.length; i++) {\n` +
    `  var b = o[i].getBehavior(n);\n` +
    `  if (b) {\n` +
    `    if (b._setMaterialName) b._setMaterialName(eventsFunctionContext.getArgument("Value"));\n` +
    `    ${PATTERN_NS}.sync(b, o[i]);\n` +
    `  }\n` +
    `}\n`,
    { group: 'Targeting' }),
  patternFn('SetMeshName', 'Set mesh name', 'Set _PARAM0_ mesh name to _PARAM2_', 'Name to match when Target Mode is "Mesh name".', 'Action',
    [str('Value', 'Mesh name')],
    `if (!${PATTERN_NS}) return;\n` +
    `var o = eventsFunctionContext.getObjects("Object"), n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < o.length; i++) {\n` +
    `  var b = o[i].getBehavior(n);\n` +
    `  if (b) {\n` +
    `    if (b._setMeshName) b._setMeshName(eventsFunctionContext.getArgument("Value"));\n` +
    `    ${PATTERN_NS}.sync(b, o[i]);\n` +
    `  }\n` +
    `}\n`,
    { group: 'Targeting' }),

  patternFn('TargetMode', 'Target mode', '', 'Active targeting mode.', 'StringExpression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = "All materials";\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getTargetMode) r = String(b._getTargetMode());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`,
    { group: 'Diagnostics' }),
  patternFn('MaterialIndex', 'Target material index', '', 'Target slot index.', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = 0;\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getMaterialIndex) r = Number(b._getMaterialIndex());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`,
    { group: 'Diagnostics' }),
  patternFn('MaterialName', 'Target material name', '', 'Target material name.', 'StringExpression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = "";\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getMaterialName) r = String(b._getMaterialName());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`,
    { group: 'Diagnostics' }),
  patternFn('MeshName', 'Target mesh name', '', 'Target mesh name.', 'StringExpression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = "";\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getMeshName) r = String(b._getMeshName());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`,
    { group: 'Diagnostics' })
];

const prop = (name, type, label, description, defaultValue, extra = {}) => ({
  name, type, label, description, value: String(defaultValue),
  ...(extra.extraInformation ? { extraInformation: extra.extraInformation } : {}),
  ...(extra.group ? { group: extra.group } : {}),
});

const propertyDescriptors = [
  prop('Preset', 'Choice', 'Pattern preset', 'Choose a procedural pattern preset.', 'Custom', { extraInformation: PATTERN_PRESETS, group: 'Presets & Pattern' }),
  prop('PatternType', 'Choice', 'Pattern type', 'Procedural geometric pattern type.', 'Brick', { extraInformation: PATTERN_TYPES, group: 'Presets & Pattern' }),
  prop('Enabled', 'Boolean', 'Enabled', 'Whether the procedural pattern is actively synthesized.', 'true', { group: 'Presets & Pattern' }),

  prop('ScaleX', 'Number', 'Scale X', 'Horizontal pattern frequency.', '8', { group: 'Structure' }),
  prop('ScaleY', 'Number', 'Scale Y', 'Vertical pattern frequency.', '8', { group: 'Structure' }),
  prop('RotationAngle', 'Number', 'Rotation angle', 'Pattern rotation in degrees.', '0', { group: 'Structure' }),
  prop('AutoTiling', 'Boolean', 'Auto tiling', 'Scales UV frequency proportionally with 3D object dimensions.', 'true', { group: 'Structure' }),
  prop('GapWidth', 'Number', 'Gap width', 'Width of grout / borders / gaps between cells (0 to 0.49).', '0.06', { group: 'Structure' }),
  prop('EdgeSoftness', 'Number', 'Edge softness', 'Anti-aliased transition softness at borders.', '0.02', { group: 'Structure' }),

  prop('PrimaryColor', 'Color', 'Primary colour', 'Main cell / brick / tile color.', '180;180;180', { group: 'Palette' }),
  prop('SecondaryColor', 'Color', 'Secondary colour', 'Alternate cell color for variation and checks.', '130;130;130', { group: 'Palette' }),
  prop('BorderColor', 'Color', 'Border colour', 'Grout / seam / border color.', '45;45;45', { group: 'Palette' }),
  prop('ColorVariation', 'Number', 'Colour variation', 'Per-cell color randomness (0 to 1).', '0.15', { group: 'Palette' }),

  prop('SurfaceRoughness', 'Number', 'Surface roughness', 'Roughness of main pattern tiles (0 to 1).', '0.6', { group: 'Surface' }),
  prop('BorderRoughness', 'Number', 'Border roughness', 'Roughness of grout / seams (0 to 1).', '0.9', { group: 'Surface' }),
  prop('Metalness', 'Number', 'Metalness', 'Metalness of pattern surface (0 to 1).', '0', { group: 'Surface' }),
  prop('Strength', 'Number', 'Effect strength', 'Overall pattern blend strength (0 to 1).', '1', { group: 'Surface' }),

  prop('NoiseScale', 'Number', 'Noise scale', 'Weathering noise frequency.', '2', { group: 'Weathering' }),
  prop('NoiseStrength', 'Number', 'Noise strength', 'Weathering noise amplitude.', '0.15', { group: 'Weathering' }),

  prop('TextureOverlayColor', 'Color', 'Texture overlay colour', 'Tint color multiplier applied over pattern.', '255;255;255', { group: 'Texture Overlay' }),
  prop('Saturation', 'Number', 'Saturation', 'Color saturation adjustment (0 is grayscale, 1 is normal, 2 is boosted).', '1', { group: 'Texture Overlay' }),
  prop('OverwriteTexture', 'Boolean', 'Overwrite texture', 'Completely replace diffuse texture maps rather than multiplying.', 'true', { group: 'Texture Overlay' }),

  prop('Seed', 'Number', 'Seed', 'Deterministic random seed integer.', '1', { group: 'Recipe' }),

  prop('TargetMode', 'Choice', 'Target mode', 'Which materials on the object this behavior manages.', 'All materials', { extraInformation: TARGET_MODES, group: 'Targeting' }),
  prop('MaterialIndex', 'Number', 'Material index', 'Slot index to target when Target Mode is "Material index" (0-based).', '0', { group: 'Targeting' }),
  prop('MaterialName', 'String', 'Material name', 'Material name to match when Target Mode is "Material name".', '', { group: 'Targeting' }),
  prop('MeshName', 'String', 'Mesh name', 'Mesh name to match when Target Mode is "Mesh name".', '', { group: 'Targeting' }),
];

const behavior = {
  name: BEHAVIOR_NAME,
  fullName: 'Tiled Custom Pattern Material 3D',
  description: 'Synthesizes repeatable shapes, seeded variation, noise, colour and PBR response with no required image textures.',
  objectType: '',
  propertyDescriptors,
  eventsFunctions: patternFunctions,
};

const extension = {
  author: 'Christopher Monhollen (Twillion)',
  category: '3D',
  extensionNamespace: '',
  fullName: 'Material 3D: Procedural Patterns',
  name: EXTENSION_NAME,
  version: '1.0.0',
  shortDescription: 'Synthesizes procedural tile, brick, wood, voronoi, and geometric patterns without external texture images.',
  description: `**Material 3D: Procedural Patterns** generates customizable, infinite-resolution procedural patterns on 3D objects using GLSL shaders without external texture images.

### Features
- **11 Pattern Types:** Solid, Grid, Brick, Checker, Stripes, Dots, Hexagons, Voronoi, Herringbone, Basketweave, Wood Planks.
- **Curated Presets:** Red Brick, Subway Tiles, Herringbone Wood, Hexagon Mosaic, Checkerboard, Cobblestone, Noise Weathering, Vertical Stripes.
- **Procedural PBR:** Computes primary color, border color, surface roughness, border roughness, and metalness directly in the shader.
- **Weathering & Variation:** Built-in seedable noise and per-tile color variation for organic, non-repeating surfaces.
- **Auto-Tiling:** Scales UV frequency automatically according to 3D object dimensions.
- **Texture Overlay Mode:** Blend patterns with existing model textures or completely overwrite them.
- Requires **Material 3D: Core** on the target object.`,
  helpPath: '',
  iconUrl: iconUrl,
  previewIconUrl: iconUrl,
  tags: ['3D', 'material', 'pattern', 'procedural', 'shader', 'brick', 'tile', 'voronoi', 'PBR'],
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
      events: [{ type: 'BuiltinCommonInstructions::JsCode', inlineCode: patternRuntime }],
      parameters: [],
    },
  ],
  eventsFunctionsFolderStructure: { folderName: '__ROOT', children: [] },
  eventsBasedBehaviors: [behavior],
  eventsBasedObjects: [],
};

const json = JSON.stringify(extension, null, 2);
const out = path.join(here, 'MaterialPatterns3D.json');
fs.writeFileSync(out, json, 'utf8');

const counts = behavior.eventsFunctions.reduce((acc, f) => {
  const k = f.private ? 'lifecycle' : f.functionType;
  acc[k] = (acc[k] || 0) + 1;
  return acc;
}, {});

console.log(`========================================`);
console.log(` Successfully built ${path.basename(out)}`);
console.log(` Output size:        ${(json.length / 1024).toFixed(1)} KB`);
console.log(` TiledCustomPattern: ${propertyDescriptors.length} props, ${JSON.stringify(counts)}`);
console.log(`========================================`);
