/**
 * build-extension.mjs — Builds MaterialRetroPSX3D.json
 * Run: node Materials/MaterialMaster/sub_extensions/MaterialRetroPSX3D/build-extension.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

const rawChainRuntime = fs.readFileSync(path.join(here, '..', '..', 'ShaderChain.runtime.js'), 'utf8');
const rawControllerRuntime = fs.readFileSync(path.join(here, '..', '..', 'MaterialController3D.runtime.js'), 'utf8');
const rawRetroRuntime = fs.readFileSync(path.join(here, 'RetroPSXMaterial3D.runtime.js'), 'utf8');
const rawRuntime = rawChainRuntime + '\n' + rawControllerRuntime + '\n' + rawRetroRuntime;
const iconSvg = fs.readFileSync(path.join(here, 'icon.svg'), 'utf8');
const iconUrl = 'data:image/svg+xml;base64,' + Buffer.from(iconSvg, 'utf8').toString('base64');

const EXTENSION_NAME = 'MaterialRetroPSX3D';
const BEHAVIOR_NAME = 'RetroPSXMaterial3D';
const RETRO_BEHAVIOR_TYPE = `${EXTENSION_NAME}::${BEHAVIOR_NAME}`;
const RETRO_NS = 'gdjs.__retroPSXMaterial3D';

const RETRO_PRESETS = [
  'Custom', 'Authentic PSX', 'Crunchy Pixel Art', 'Dithered 16-Bit', 'Vertex Wobble Only'
];
const PIXEL_MODES = ['UV Resolution', 'World Space Density'];
const TARGET_MODES = ['All materials', 'First material', 'Material index', 'Material name', 'Mesh name'];

const RETRO_OB = [
  { name: 'Object', type: 'object', description: 'Object' },
  { name: 'Behavior', type: 'behavior', description: 'Behavior', supplementaryInformation: RETRO_BEHAVIOR_TYPE },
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

const rfn = (name, fullName, sentence, description, functionType, parameters, code, opts = {}) => ({
  name, fullName, sentence, description, functionType,
  ...(opts.group ? { group: opts.group } : {}),
  private: opts.private === true,
  parameters: [...RETRO_OB, ...parameters],
  events: [{
    type: 'BuiltinCommonInstructions::JsCode',
    inlineCode: (opts.withRuntime ? rawRuntime + '\n' : '') + code,
    parameterObjects: 'Object',
  }],
});

const retroSetter = (prop, label, type = 'number', group = 'Parameters', options = []) => rfn(
  `Set${prop}`, `Set ${label}`, `Set _PARAM0_ ${label} to _PARAM2_`, `Change ${label}.`,
  'Action', [
    type === 'bool' ? bool('Value', label) :
    type === 'choice' ? choiceParam('Value', label, options) :
    num('Value', label)
  ],
  `if (!${RETRO_NS}) return;\n` +
  `var o = eventsFunctionContext.getObjects("Object"), n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
  `for (var i = 0; i < o.length; i++) {\n` +
  `  var b = o[i].getBehavior(n);\n` +
  `  if (b) {\n` +
  `    ${RETRO_NS}.useCustom(b);\n` +
  `    b._set${prop}(eventsFunctionContext.getArgument("Value"));\n` +
  `    ${RETRO_NS}.sync(b, o[i]);\n` +
  `  }\n` +
  `}\n`, { group });

const retroFunctions = [
  rfn('doStepPreEvents', 'doStepPreEvents', '', '', 'Action', [],
    `var o = eventsFunctionContext.getObjects("Object");\n` +
    `if (!o.length) return;\n` +
    `var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `if (b && ${RETRO_NS}) ${RETRO_NS}.tick(b, o[0], runtimeScene.getTimeManager().getElapsedTime() / 1000);\n`,
    { withRuntime: true, private: true }),
  rfn('onDestroy', 'onDestroy', '', '', 'Action', [],
    `var o = eventsFunctionContext.getObjects("Object");\n` +
    `if (!o.length || !${RETRO_NS}) return;\n` +
    `var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `if (b) ${RETRO_NS}.dispose(b);\n`, { private: true }),

  // Presets & Modes
  rfn('SetPreset', 'Set preset', 'Set _PARAM0_ retro preset to _PARAM2_', 'Choose a preset.',
    'Action', [choiceParam('Value', 'Preset', RETRO_PRESETS)],
    `if (!${RETRO_NS}) return;\n` +
    `var o = eventsFunctionContext.getObjects("Object"), n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < o.length; i++) {\n` +
    `  var b = o[i].getBehavior(n);\n` +
    `  if (b) {\n` +
    `    b._setPreset(eventsFunctionContext.getArgument("Value"));\n` +
    `    ${RETRO_NS}.sync(b, o[i]);\n` +
    `  }\n` +
    `}\n`, { group: 'Presets' }),
  rfn('Preset', 'Current preset', '', 'Current preset.', 'StringExpression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = "Custom";\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getPreset) r = String(b._getPreset());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Presets' }),

  // Surface Pixelation
  retroSetter('EnablePixelation', 'enable pixelation', 'bool', 'Surface Pixelation'),
  retroSetter('PixelMode', 'pixel mode', 'choice', 'Surface Pixelation', PIXEL_MODES),
  rfn('PixelMode', 'Pixel mode', '', 'UV Resolution or World Space Density.', 'StringExpression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = "UV Resolution";\n` +
    `if (o.length && ${RETRO_NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b) r = ${RETRO_NS}.read(b).pixelMode;\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Surface Pixelation' }),
  rfn('IsPixelationEnabled', 'Pixelation is enabled', '_PARAM0_ pixelation is enabled',
    'Returns true if surface pixelation is active.', 'Condition', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = false;\n` +
    `if (o.length && ${RETRO_NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b) r = !!${RETRO_NS}.read(b).enablePixelation;\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Surface Pixelation' }),

  retroSetter('PixelResolutionX', 'pixel resolution X', 'number', 'Surface Pixelation'),
  rfn('PixelResolutionX', 'Pixel resolution X', '', 'Texel blocks across U.', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = 32;\n` +
    `if (o.length && ${RETRO_NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b) r = ${RETRO_NS}.read(b).pixelResolutionX;\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Surface Pixelation' }),

  retroSetter('PixelResolutionY', 'pixel resolution Y', 'number', 'Surface Pixelation'),
  rfn('PixelResolutionY', 'Pixel resolution Y', '', 'Texel blocks across V.', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = 32;\n` +
    `if (o.length && ${RETRO_NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b) r = ${RETRO_NS}.read(b).pixelResolutionY;\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Surface Pixelation' }),

  retroSetter('WorldTexelDensity', 'world texel density', 'number', 'Surface Pixelation'),
  rfn('WorldTexelDensity', 'World texel density', '', 'Pixels per meter in World Space Density mode.', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = 32;\n` +
    `if (o.length && ${RETRO_NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b) r = ${RETRO_NS}.read(b).worldTexelDensity;\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Surface Pixelation' }),

  retroSetter('ForceNearestFilter', 'force nearest texture filtering', 'bool', 'Surface Pixelation'),
  rfn('IsNearestFilterForced', 'Nearest filtering is forced', '_PARAM0_ forces nearest texture filtering',
    'Returns true if point sampling is enforced.', 'Condition', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = false;\n` +
    `if (o.length && ${RETRO_NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b) r = !!${RETRO_NS}.read(b).forceNearestFilter;\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Surface Pixelation' }),

  // Geometry & Warping
  retroSetter('EnableAffineWarp', 'affine texture warping', 'bool', 'PSX Geometry'),
  rfn('IsAffineWarpEnabled', 'Affine warping is enabled', '_PARAM0_ has affine texture warping enabled',
    'Returns true if perspective-uncorrected texture mapping is active.', 'Condition', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = false;\n` +
    `if (o.length && ${RETRO_NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b) r = !!${RETRO_NS}.read(b).enableAffineWarp;\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'PSX Geometry' }),

  retroSetter('AffineIntensity', 'affine warp intensity', 'number', 'PSX Geometry'),
  rfn('AffineIntensity', 'Affine warp intensity', '', 'Intensity of affine texture warping (0-1).', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = 1;\n` +
    `if (o.length && ${RETRO_NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b) r = ${RETRO_NS}.read(b).affineIntensity;\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'PSX Geometry' }),

  retroSetter('EnableVertexSnap', 'vertex jitter/snapping', 'bool', 'PSX Geometry'),
  rfn('IsVertexSnapEnabled', 'Vertex snapping is enabled', '_PARAM0_ has vertex snapping enabled',
    'Returns true if clip-space vertex grid snapping is active.', 'Condition', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = false;\n` +
    `if (o.length && ${RETRO_NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b) r = !!${RETRO_NS}.read(b).enableVertexSnap;\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'PSX Geometry' }),

  retroSetter('VertexSnapResolution', 'vertex snap resolution', 'number', 'PSX Geometry'),
  rfn('VertexSnapResolution', 'Vertex snap resolution', '', 'Coordinate grid resolution for vertex snapping.', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = 240;\n` +
    `if (o.length && ${RETRO_NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b) r = ${RETRO_NS}.read(b).vertexSnapResolution;\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'PSX Geometry' }),

  // Color Depth & Dithering
  retroSetter('ColorBands', 'color depth bands', 'number', 'Color & Dithering'),
  rfn('ColorBands', 'Color depth bands', '', 'Discrete color steps per channel (e.g. 32 for 15-bit RGB).', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = 32;\n` +
    `if (o.length && ${RETRO_NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b) r = ${RETRO_NS}.read(b).colorBands;\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Color & Dithering' }),

  retroSetter('DitherStrength', 'Bayer dither strength', 'number', 'Color & Dithering'),
  rfn('DitherStrength', 'Bayer dither strength', '', '4x4 ordered dither pattern strength.', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = 1;\n` +
    `if (o.length && ${RETRO_NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b) r = ${RETRO_NS}.read(b).ditherStrength;\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Color & Dithering' }),

  retroSetter('DitherScale', 'Bayer dither scale (pixel size)', 'number', 'Color & Dithering'),
  rfn('DitherScale', 'Bayer dither scale', '', 'Pixel scaling factor for Bayer dither pattern.', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = 2;\n` +
    `if (o.length && ${RETRO_NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b) r = ${RETRO_NS}.read(b).ditherScale;\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Color & Dithering' }),

  // Diagnostics
  rfn('IsReady', 'Retro PSX material is ready', '_PARAM0_ retro material is ready',
    'Returns true when attached to targeted materials.', 'Condition', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = false;\n` +
    `if (o.length && ${RETRO_NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  r = !!b && ${RETRO_NS}.stateOf(b).state === "Ready";\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Diagnostics' }),
  rfn('IsCorePresent', 'Material 3D Core is present', '_PARAM0_ has Material 3D Core active',
    'True when Material 3D Core is attached to this object.', 'Condition', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = false;\n` +
    `if (o.length) {\n` +
    `  var root = (typeof o[0].get3DRendererObject === "function") ? o[0].get3DRendererObject() : null;\n` +
    `  r = !!(root && gdjs.__materialController3D && gdjs.__materialController3D.hasCore(o[0], root));\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Diagnostics' }),
  rfn('State', 'Retro material state', '', 'Ready, WaitingForCore, or Uninitialized.', 'StringExpression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = "Uninitialized";\n` +
    `if (o.length && ${RETRO_NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b) r = ${RETRO_NS}.stateOf(b).state;\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Diagnostics' }),

  // Targeting Setters
  rfn('SetTargetMode', 'Set target mode', 'Set _PARAM0_ target mode to _PARAM2_', 'Which materials to drive.', 'Action',
    [choiceParam('Value', 'Target mode', TARGET_MODES)],
    `if (!${RETRO_NS}) return;\n` +
    `var o = eventsFunctionContext.getObjects("Object"), n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < o.length; i++) {\n` +
    `  var b = o[i].getBehavior(n);\n` +
    `  if (b) {\n` +
    `    b._setTargetMode(eventsFunctionContext.getArgument("Value"));\n` +
    `    ${RETRO_NS}.sync(b, o[i]);\n` +
    `  }\n` +
    `}\n`, { group: 'Targeting' }),
  rfn('SetMaterialIndex', 'Set target material index', 'Set _PARAM0_ material index to _PARAM2_', 'Slot index to target.', 'Action',
    [num('Value', 'Material index')],
    `if (!${RETRO_NS}) return;\n` +
    `var o = eventsFunctionContext.getObjects("Object"), n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < o.length; i++) {\n` +
    `  var b = o[i].getBehavior(n);\n` +
    `  if (b) {\n` +
    `    b._setMaterialIndex(eventsFunctionContext.getArgument("Value"));\n` +
    `    ${RETRO_NS}.sync(b, o[i]);\n` +
    `  }\n` +
    `}\n`, { group: 'Targeting' }),
  rfn('SetMaterialName', 'Set target material name', 'Set _PARAM0_ material name to _PARAM2_', 'Authored material name.', 'Action',
    [str('Value', 'Material name')],
    `if (!${RETRO_NS}) return;\n` +
    `var o = eventsFunctionContext.getObjects("Object"), n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < o.length; i++) {\n` +
    `  var b = o[i].getBehavior(n);\n` +
    `  if (b) {\n` +
    `    b._setMaterialName(eventsFunctionContext.getArgument("Value"));\n` +
    `    ${RETRO_NS}.sync(b, o[i]);\n` +
    `  }\n` +
    `}\n`, { group: 'Targeting' }),
  rfn('SetMeshName', 'Set target mesh name', 'Set _PARAM0_ mesh name to _PARAM2_', 'Authored mesh node name.', 'Action',
    [str('Value', 'Mesh name')],
    `if (!${RETRO_NS}) return;\n` +
    `var o = eventsFunctionContext.getObjects("Object"), n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < o.length; i++) {\n` +
    `  var b = o[i].getBehavior(n);\n` +
    `  if (b) {\n` +
    `    b._setMeshName(eventsFunctionContext.getArgument("Value"));\n` +
    `    ${RETRO_NS}.sync(b, o[i]);\n` +
    `  }\n` +
    `}\n`, { group: 'Targeting' }),

  rfn('TargetMode', 'Target mode', '', 'Target mode.', 'StringExpression', [],
    `var o = eventsFunctionContext.getObjects("Object"), out = "All materials";\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getTargetMode) out = String(b._getTargetMode());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = out;\n`, { group: 'Diagnostics' }),
  rfn('MaterialIndex', 'Target material index', '', 'Target material slot index.', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), out = 0;\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getMaterialIndex) out = Number(b._getMaterialIndex());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = out;\n`, { group: 'Diagnostics' }),
  rfn('MaterialName', 'Target material name', '', 'Target material name.', 'StringExpression', [],
    `var o = eventsFunctionContext.getObjects("Object"), out = "";\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getMaterialName) out = String(b._getMaterialName());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = out;\n`, { group: 'Diagnostics' }),
  rfn('MeshName', 'Target mesh name', '', 'Target mesh name.', 'StringExpression', [],
    `var o = eventsFunctionContext.getObjects("Object"), out = "";\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getMeshName) out = String(b._getMeshName());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = out;\n`, { group: 'Diagnostics' }),
];

const prop = (name, type, label, description, defaultValue, extra = {}) => ({
  name, type, label, description, value: String(defaultValue),
  ...(extra.extraInformation ? { extraInformation: extra.extraInformation } : {}),
  ...(extra.group ? { group: extra.group } : {}),
});

const propertyDescriptors = [
  prop('Preset', 'Choice', 'Retro Preset', 'Choose an authentic retro profile or Custom.', 'Authentic PSX', { extraInformation: RETRO_PRESETS, group: 'Presets & Profile' }),

  prop('EnablePixelation', 'Boolean', 'Enable pixelation', 'Quantize surface texture coordinates to a pixel grid.', 'true', { group: 'Surface Pixelation' }),
  prop('PixelMode', 'Choice', 'Pixel mode', 'UV-based resolution or World space texel density.', 'UV Resolution', { extraInformation: PIXEL_MODES, group: 'Surface Pixelation' }),
  prop('PixelResolutionX', 'Number', 'Pixel resolution X', 'Number of texel blocks across U (horizontal).', '32', { group: 'Surface Pixelation' }),
  prop('PixelResolutionY', 'Number', 'Pixel resolution Y', 'Number of texel blocks across V (vertical).', '32', { group: 'Surface Pixelation' }),
  prop('WorldTexelDensity', 'Number', 'World texel density', 'Pixels per meter when Pixel mode is World Space Density.', '32', { group: 'Surface Pixelation' }),
  prop('ForceNearestFilter', 'Boolean', 'Force nearest filtering', 'Enforces sharp point sampling on textures (disables bilinear blur).', 'true', { group: 'Surface Pixelation' }),

  prop('EnableAffineWarp', 'Boolean', 'Enable affine texture warping', 'Bypasses perspective-correct UV division for authentic PS1 texture swimming.', 'true', { group: 'PSX Geometry & Warping' }),
  prop('AffineIntensity', 'Number', 'Affine warp intensity', 'Intensity of affine texture warping (0 = off, 1 = full PS1 swimming).', '1.0', { group: 'PSX Geometry & Warping' }),
  prop('EnableVertexSnap', 'Boolean', 'Enable vertex jitter/snapping', 'Snaps 3D vertices to a discrete screen-space grid (PS1 fixed-point wobble).', 'true', { group: 'PSX Geometry & Warping' }),
  prop('VertexSnapResolution', 'Number', 'Vertex snap resolution', 'Grid resolution for vertex snapping (e.g. 240 for 320x240 PS1 look).', '240', { group: 'PSX Geometry & Warping' }),

  prop('ColorBands', 'Number', 'Color depth bands', 'Discrete color levels per channel (32 for 15-bit RGB 5:5:5, 0 for off).', '32', { group: 'Color & Dithering' }),
  prop('DitherStrength', 'Number', 'Bayer dither strength', 'Intensity of the 4x4 ordered Bayer dithering matrix on lighting ramps.', '1.2', { group: 'Color & Dithering' }),
  prop('DitherScale', 'Number', 'Dither scale (pixel size)', 'Screen-space size of Bayer dither pattern dots (2 gives chunky 2x2 retro dots on high-res displays).', '2', { group: 'Color & Dithering' }),

  prop('TargetMode', 'Choice', 'Target mode', 'Which materials on the object this behavior manages.', 'All materials', { extraInformation: TARGET_MODES, group: 'Targeting' }),
  prop('MaterialIndex', 'Number', 'Material index', 'Slot index to target when Target Mode is "Material index" (0-based).', '0', { group: 'Targeting' }),
  prop('MaterialName', 'String', 'Material name', 'Material name to match when Target Mode is "Material name".', '', { group: 'Targeting' }),
  prop('MeshName', 'String', 'Mesh name', 'Mesh name to match when Target Mode is "Mesh name".', '', { group: 'Targeting' }),
];

const behavior = {
  name: BEHAVIOR_NAME,
  fullName: 'Retro & PSX Pixelated Material 3D',
  description: 'Applies authentic PS1 affine texture swimming, vertex jitter, surface UV pixelation, 15-bit color banding, and 4x4 Bayer dithering to Material 3D Core.',
  objectType: '',
  propertyDescriptors,
  eventsFunctions: retroFunctions,
};

const extension = {
  author: 'Christopher Monhollen (Twillion)',
  category: '3D',
  extensionNamespace: '',
  fullName: 'Material 3D: Retro PSX & Pixelation',
  name: EXTENSION_NAME,
  version: '1.0.0',
  shortDescription: 'Applies authentic PS1 affine texture swimming, vertex jitter, surface UV pixelation, 15-bit color banding, and 4x4 Bayer dithering.',
  description: `**Material 3D: Retro PSX & Pixelation** brings authentic 90s console aesthetics and stylized "fake pixel art" to 3D models and materials without needing hand-drawn textures.

### Features
- **Surface UV Pixelation:** Quantizes standard or high-res PBR textures into discrete, crunchy pixel grids ($32\\times 32$, $64\\times 64$, $128\\times 128$) directly on the 3D surface.
- **Point Filtering Enforcement:** Automatically forces \`THREE.NearestFilter\` on active texture maps, eliminating blurry bilinear smoothing while preserving original settings upon removal.
- **Affine Texture Warping:** Recreates authentic PS1 perspective-uncorrected texture mapping ("texture swimming") as triangles rotate relative to the camera.
- **Vertex Jitter / Snapping:** Emulates fixed-point integer coordinate math by snapping clip-space vertex positions to a retro resolution grid (simulating PS1 polygon wobble).
- **15-Bit Color Banding & 4x4 Bayer Dithering:** Recreates 5:5:5 RGB color steps with hardware cross-hatch matrix dithering across lighting ramps.
- **Presets:** Quick-switch between *Authentic PSX*, *Crunchy Pixel Art*, *Dithered 16-Bit*, *Vertex Wobble Only*, and *Custom*.
- Seamlessly integrates with **Material 3D Core** and the **Material 3D Suite**.`,
  helpPath: '',
  iconUrl: iconUrl,
  previewIconUrl: iconUrl,
  tags: ['3D', 'material', 'retro', 'psx', 'pixelate', 'dither', 'affine', 'wobble', 'shading'],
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
const out = path.join(here, 'MaterialRetroPSX3D.json');
fs.writeFileSync(out, json, 'utf8');

const counts = behavior.eventsFunctions.reduce((acc, f) => {
  const k = f.private ? 'lifecycle' : f.functionType;
  acc[k] = (acc[k] || 0) + 1;
  return acc;
}, {});

console.log(`========================================`);
console.log(` Successfully built ${path.basename(out)}`);
console.log(` Output size:        ${(json.length / 1024).toFixed(1)} KB`);
console.log(` RetroPSXMaterial3D: ${propertyDescriptors.length} props, ${JSON.stringify(counts)}`);
console.log(`========================================`);
