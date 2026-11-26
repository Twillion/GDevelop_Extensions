/**
 * build-extension.mjs
 * Compiles MeshDeformation.json containing the MeshDeformation behavior.
 *
 * Run: node Meshes/MeshDeformation/build-extension.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

const rawGeometryControllerRuntime = fs.readFileSync(path.join(here, 'GeometryController3D.runtime.js'), 'utf8');
const rawMeshBlendRuntime = fs.readFileSync(path.join(here, 'MeshBlend3D.runtime.js'), 'utf8');
const rawPatternMathRuntime = fs.readFileSync(path.join(here, 'PatternMath3D.runtime.js'), 'utf8');
const rawMeshDeformationRuntime = fs.readFileSync(path.join(here, 'MeshDeformation.runtime.js'), 'utf8');

const iconSvg = fs.readFileSync(path.join(here, 'icon.svg'), 'utf8');
const iconUrl = 'data:image/svg+xml;base64,' + Buffer.from(iconSvg, 'utf8').toString('base64');

const runtime =
  rawGeometryControllerRuntime + '\n' +
  rawMeshBlendRuntime + '\n' +
  rawPatternMathRuntime + '\n' +
  rawMeshDeformationRuntime;

const EXTENSION_NAME = 'MeshDeformation';
const BEHAVIOR_NAME = 'MeshDeformation';
const BEHAVIOR_TYPE = `${EXTENSION_NAME}::${BEHAVIOR_NAME}`;
const NS = 'gdjs.__meshDeformation';

const OB = [
  { name: 'Object', type: 'object', description: 'Object' },
  { name: 'Behavior', type: 'behavior', description: 'Behavior', supplementaryInformation: BEHAVIOR_TYPE },
];

const num = (name, description, value = '') => ({
  name, type: 'expression', description, ...(value ? { defaultValue: value } : {}),
});
const str = (name, description) => ({ name, type: 'string', description });
const bool = (name, description) => ({ name, type: 'yesorno', description });
const choiceParam = (name, description, choices) => ({
  name,
  type: 'stringWithSelector',
  description,
  extraInformation: choices,
});

const fn = (name, fullName, sentence, description, functionType, parameters, code, opts = {}) => ({
  name, fullName, sentence, description, functionType,
  ...(opts.group ? { group: opts.group } : {}),
  private: opts.private === true,
  parameters: [...OB, ...parameters],
  events: [{
    type: 'BuiltinCommonInstructions::JsCode',
    inlineCode: (opts.withRuntime ? runtime + '\n' : '') + code,
    parameterObjects: 'Object',
  }],
});

const setFn = (prop, label, type = 'number', choices = [], group = 'Displacement') =>
  fn(`Set${prop}`, `Set ${label}`, `Set _PARAM0_ ${label} to _PARAM2_`, `Change ${label}.`, 'Action',
    [type === 'bool' ? bool('Value', label) : type === 'choice' ? choiceParam('Value', label, choices) : type === 'string' ? str('Value', label) : num('Value', label)],
    `if(!${NS})return;var o=eventsFunctionContext.getObjects("Object"),n=eventsFunctionContext.getBehaviorName("Behavior");for(var i=0;i<o.length;i++){var b=o[i].getBehavior(n);if(b){b._set${prop}(eventsFunctionContext.getArgument("Value"));${NS}.markDirty(b,o[i]);}}\n`,
    { group: group }
  );

const DISPLACEMENT_MODES = ['Hybrid', 'Pattern Driven', 'Geological Weathering', 'Custom Noise'];
const UPDATE_MODES = ['On creation', 'On property change', 'Manual'];
const PATTERN_TYPES = [
  'Solid', 'Grid', 'Brick', 'Checker', 'Stripes', 'Dots', 'Hexagons',
  'Voronoi', 'Herringbone', 'Basketweave', 'WoodPlanks'
];
const ANISOTROPY_MODES = ['Off', '2x', '4x', '8x', '16x'];

const fields = [
  ['DisplacementMode', 'displacement mode', 'choice', DISPLACEMENT_MODES, 'Displacement & Mode'],
  ['Enabled', 'enabled', 'bool', [], 'Displacement & Mode'],
  ['UpdateMode', 'update mode', 'choice', UPDATE_MODES, 'General'],
  ['IncludeChildren', 'include children', 'bool', [], 'General'],
  ['Seed', 'seed', 'number', [], 'General'],
  ['AnisotropicFiltering', 'anisotropic filtering', 'choice', ANISOTROPY_MODES, 'General'],

  ['SubdivideCubes', 'subdivide cubes', 'bool', [], 'Geometry Budget'],
  ['Subdivision', 'subdivision', 'number', [], 'Geometry Budget'],
  ['MaxVerticesPerObject', 'max vertices per object', 'number', [], 'Geometry Budget'],
  ['PreserveSharpEdges', 'preserve sharp edges', 'bool', [], 'Geometry Budget'],
  ['BridgeSeams', 'bridge seams', 'bool', [], 'Geometry Budget'],

  ['UseRelativeUnits', 'use relative units', 'bool', [], 'Surface Expansion'],
  ['Inflate', 'inflate', 'number', [], 'Surface Expansion'],
  ['EdgeSeal', 'edge seal', 'number', [], 'Surface Expansion'],
  ['EdgeSealWidth', 'edge seal width', 'number', [], 'Surface Expansion'],

  ['BlendNeighbors', 'blend with neighbours', 'bool', [], 'Neighbour Blending'],
  ['BlendGroup', 'blend group', 'string', [], 'Neighbour Blending'],
  ['BlendRadius', 'blend radius', 'number', [], 'Neighbour Blending'],
  ['BlendCornerRadius', 'blend corner radius', 'number', [], 'Neighbour Blending'],

  ['AutoTiling', 'auto tiling', 'bool', [], 'Pattern Displacement'],
  ['PatternDepth', 'pattern depth', 'number', [], 'Pattern Displacement'],
  ['PatternRaise', 'pattern raise', 'number', [], 'Pattern Displacement'],
  ['PatternBevel', 'pattern bevel', 'number', [], 'Pattern Displacement'],
  ['PatternHeightVariance', 'pattern height variance', 'number', [], 'Pattern Displacement'],
  ['PatternSurfaceNoise', 'pattern surface noise', 'number', [], 'Pattern Displacement'],
  ['UseDirectPattern', 'use direct pattern', 'bool', [], 'Pattern Displacement'],
  ['PatternType', 'pattern type', 'choice', PATTERN_TYPES, 'Pattern Displacement'],
  ['ScaleX', 'scale X', 'number', [], 'Pattern Displacement'],
  ['ScaleY', 'scale Y', 'number', [], 'Pattern Displacement'],
  ['GapWidth', 'gap width', 'number', [], 'Pattern Displacement'],
  ['EdgeSoftness', 'edge softness', 'number', [], 'Pattern Displacement'],
  ['PatternTiltStrength', 'pattern tilt strength', 'number', [], 'Pattern Displacement'],
  ['BrickAspectRatio', 'brick aspect ratio', 'number', [], 'Pattern Displacement'],

  ['RoughnessStrength', 'roughness strength', 'number', [], 'Geological Displacement'],
  ['NoiseFrequency', 'noise frequency', 'number', [], 'Geological Displacement'],
  ['NoiseOctaves', 'noise octaves', 'number', [], 'Geological Displacement'],
  ['NoisePersistence', 'noise persistence', 'number', [], 'Geological Displacement'],
  ['NoiseLacunarity', 'noise lacunarity', 'number', [], 'Geological Displacement'],
  ['TerraceLayers', 'terrace layers', 'number', [], 'Geological Displacement'],
  ['TerraceSharpness', 'terrace sharpness', 'number', [], 'Geological Displacement'],
  ['CornerErosion', 'corner erosion', 'number', [], 'Geological Displacement'],
  ['MicroPitting', 'micro pitting', 'number', [], 'Geological Displacement'],
  ['CreviceShading', 'crevice shading', 'number', [], 'Crevice Shading'],
];

const behaviorFunctions = [
  fn('doStepPreEvents', 'doStepPreEvents', '', '', 'Action', [],
    `var o=eventsFunctionContext.getObjects("Object");if(!o.length)return;var b=o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));if(b&&${NS})${NS}.sync(b,o[0]);\n`,
    { withRuntime: true, private: true }
  ),
  fn('onDestroy', 'onDestroy', '', '', 'Action', [],
    `var o=eventsFunctionContext.getObjects("Object");if(!o.length||!${NS})return;var b=o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));if(b)${NS}.dispose(b,o[0]);\n`,
    { private: true }
  ),
  ...fields.map((f) => setFn(f[0], f[1], f[2], f[3], f[4])),
  fn('RandomizeSeed', 'Randomize seed', 'Randomize _PARAM0_ displacement seed', 'Assign a random stable seed and mark dirty.', 'Action', [],
    `var o=eventsFunctionContext.getObjects("Object");if(o.length&&${NS}){var b=o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));if(b){b._setSeed(Math.floor(Math.random()*2147483647));${NS}.markDirty(b,o[0]);}}\n`,
    { group: 'General' }
  ),
  fn('RebuildMesh', 'Rebuild deformed mesh', 'Rebuild deformed mesh on _PARAM0_', 'Forces an immediate geometry rebuild.', 'Action', [],
    `var o=eventsFunctionContext.getObjects("Object");if(o.length&&${NS}){var b=o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));if(b)${NS}.rebuildMesh(b,o[0]);}\n`,
    { group: 'General' }
  ),
  fn('CaptureCurrentAsBase', 'Capture current mesh as base', 'Capture current deformed mesh on _PARAM0_ as new base', 'Freezes current displacement as the baseline geometry.', 'Action', [],
    `var o=eventsFunctionContext.getObjects("Object");if(o.length&&${NS}){var b=o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));if(b)${NS}.captureCurrentAsBase(b,o[0]);}\n`,
    { group: 'General' }
  ),
  fn('ResetToOriginal', 'Reset to original geometry', 'Reset _PARAM0_ to pristine original geometry', 'Reverts geometry and releases ownership.', 'Action', [],
    `var o=eventsFunctionContext.getObjects("Object");if(o.length&&${NS}){var b=o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));if(b)${NS}.dispose(b,o[0]);}\n`,
    { group: 'General' }
  ),
  fn('IsReady', 'Mesh deformation is ready', '_PARAM0_ mesh deformation is ready', 'Behavior is initialized and geometry is ready.', 'Condition', [],
    `var o=eventsFunctionContext.getObjects("Object"),r=false;if(o.length&&${NS}){var b=o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));r=!!b&&${NS}.stateOf(b).state==="Ready";}eventsFunctionContext.returnValue=r;\n`,
    { group: 'Diagnostics' }
  ),
  fn('IsMeshDisplaced', 'Mesh is deformed', '_PARAM0_ mesh is deformed', 'True if at least one mesh has been deformed.', 'Condition', [],
    `var o=eventsFunctionContext.getObjects("Object"),r=false;if(o.length&&${NS}){var b=o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));r=!!b&&${NS}.stateOf(b).affectedMeshCount>0;}eventsFunctionContext.returnValue=r;\n`,
    { group: 'Diagnostics' }
  ),
  fn('IsBridgeSeams', 'Bridge seams is enabled', '_PARAM0_ bridge seams is enabled', 'True if seam bridging is enabled to prevent holes between faces.', 'Condition', [],
    `var o=eventsFunctionContext.getObjects("Object"),r=false;if(o.length&&${NS}){var b=o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));r=!!b&&${NS}.readParams(b).bridgeSeams;}eventsFunctionContext.returnValue=r;\n`,
    { group: 'Geometry Budget' }
  ),
  fn('IsAutoTiling', 'Auto tiling is enabled', '_PARAM0_ auto tiling is enabled', 'True if auto tiling is enabled.', 'Condition', [],
    `var o=eventsFunctionContext.getObjects("Object"),r=false;if(o.length&&${NS}){var b=o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));r=!!b&&${NS}.readParams(b).autoTiling;}eventsFunctionContext.returnValue=r;\n`,
    { group: 'Pattern Displacement' }
  ),
  fn('HasPendingRebuild', 'Has pending rebuild', '_PARAM0_ has pending rebuild', 'True if properties changed and rebuild has not yet executed.', 'Condition', [],
    `var o=eventsFunctionContext.getObjects("Object"),r=false;if(o.length&&${NS}){var b=o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));r=!!b&&${NS}.stateOf(b).hasPendingRebuild;}eventsFunctionContext.returnValue=r;\n`,
    { group: 'Diagnostics' }
  ),
  fn('IsBudgetExceeded', 'Vertex budget is exceeded', '_PARAM0_ vertex budget is exceeded', 'True if subdivision exceeds MaxVerticesPerObject budget.', 'Condition', [],
    `var o=eventsFunctionContext.getObjects("Object"),r=false;if(o.length&&${NS}){var b=o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));r=!!b&&${NS}.stateOf(b).isBudgetExceeded;}eventsFunctionContext.returnValue=r;\n`,
    { group: 'Diagnostics' }
  ),
  fn('HasUnsupportedMeshes', 'Has unsupported meshes', '_PARAM0_ has unsupported meshes', 'True if any child mesh was skipped (e.g. skinned or missing attributes).', 'Condition', [],
    `var o=eventsFunctionContext.getObjects("Object"),r=false;if(o.length&&${NS}){var b=o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));r=!!b&&${NS}.stateOf(b).hasUnsupportedMeshes;}eventsFunctionContext.returnValue=r;\n`,
    { group: 'Diagnostics' }
  ),
  fn('State', 'Mesh deformation state', '', 'Current behavior lifecycle state.', 'StringExpression', [],
    `var o=eventsFunctionContext.getObjects("Object"),r="Uninitialized";if(o.length&&${NS}){var b=o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));if(b)r=${NS}.stateOf(b).state;}eventsFunctionContext.returnValue=r;\n`,
    { group: 'Diagnostics' }
  ),
  fn('LastError', 'Mesh deformation last error', '', 'Last diagnostic error message.', 'StringExpression', [],
    `var o=eventsFunctionContext.getObjects("Object"),r="";if(o.length&&${NS}){var b=o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));if(b)r=${NS}.stateOf(b).error;}eventsFunctionContext.returnValue=r;\n`,
    { group: 'Diagnostics' }
  ),
  fn('Seed', 'Displacement seed', '', 'Current stable displacement seed.', 'Expression', [],
    `var o=eventsFunctionContext.getObjects("Object"),r=0;if(o.length&&${NS}){var b=o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));if(b)r=${NS}.readParams(b).seed;}eventsFunctionContext.returnValue=r;\n`,
    { group: 'Diagnostics' }
  ),
  fn('Subdivision', 'Cube subdivision', '', 'Configured subdivision segments per cube face.', 'Expression', [],
    `var o=eventsFunctionContext.getObjects("Object"),r=0;if(o.length&&${NS}){var b=o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));if(b)r=${NS}.readParams(b).subdivision;}eventsFunctionContext.returnValue=r;\n`,
    { group: 'Diagnostics' }
  ),
  fn('AffectedMeshCount', 'Affected mesh count', '', 'Number of meshes currently deformed.', 'Expression', [],
    `var o=eventsFunctionContext.getObjects("Object"),r=0;if(o.length&&${NS}){var b=o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));if(b)r=${NS}.stateOf(b).affectedMeshCount;}eventsFunctionContext.returnValue=r;\n`,
    { group: 'Diagnostics' }
  ),
  fn('SkippedMeshCount', 'Skipped mesh count', '', 'Number of unsupported meshes skipped.', 'Expression', [],
    `var o=eventsFunctionContext.getObjects("Object"),r=0;if(o.length&&${NS}){var b=o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));if(b)r=${NS}.stateOf(b).skippedMeshCount;}eventsFunctionContext.returnValue=r;\n`,
    { group: 'Diagnostics' }
  ),
  fn('VertexCount', 'Total deformed vertices', '', 'Total vertices across affected meshes.', 'Expression', [],
    `var o=eventsFunctionContext.getObjects("Object"),r=0;if(o.length&&${NS}){var b=o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));if(b)r=${NS}.stateOf(b).vertexCount;}eventsFunctionContext.returnValue=r;\n`,
    { group: 'Diagnostics' }
  ),
  fn('TriangleCount', 'Total deformed triangles', '', 'Total triangles across affected meshes.', 'Expression', [],
    `var o=eventsFunctionContext.getObjects("Object"),r=0;if(o.length&&${NS}){var b=o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));if(b)r=${NS}.stateOf(b).triangleCount;}eventsFunctionContext.returnValue=r;\n`,
    { group: 'Diagnostics' }
  ),
  fn('EstimatedGeometryBytes', 'Estimated geometry bytes', '', 'Estimated buffer byte size of working geometries.', 'Expression', [],
    `var o=eventsFunctionContext.getObjects("Object"),r=0;if(o.length&&${NS}){var b=o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));if(b)r=${NS}.stateOf(b).estimatedBytes;}eventsFunctionContext.returnValue=r;\n`,
    { group: 'Diagnostics' }
  ),
  fn('GeometryRebuildCount', 'Geometry rebuild count', '', 'Number of geometry rebuild attempts for this behavior instance.', 'Expression', [],
    `var o=eventsFunctionContext.getObjects("Object"),r=0;if(o.length&&${NS}){var b=o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));if(b)r=${NS}.stateOf(b).rebuildCount;}eventsFunctionContext.returnValue=r;\n`,
    { group: 'Diagnostics' }
  ),
  fn('LastRebuildMilliseconds', 'Last rebuild milliseconds', '', 'Measured duration of the last successful geometry rebuild.', 'Expression', [],
    `var o=eventsFunctionContext.getObjects("Object"),r=0;if(o.length&&${NS}){var b=o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));if(b)r=${NS}.stateOf(b).lastRebuildMilliseconds;}eventsFunctionContext.returnValue=r;\n`,
    { group: 'Diagnostics' }
  ),
  fn('SetTextureAnisotropy', 'Set texture anisotropy', 'Set _PARAM0_ texture anisotropy to _PARAM2_', 'Set maximum texture anisotropy level (e.g. 16, 8, 4, 2, 1).', 'Action',
    [num('Value', 'Anisotropy level (1 to 16)', '16')],
    `if(!${NS})return;var o=eventsFunctionContext.getObjects("Object"),n=eventsFunctionContext.getBehaviorName("Behavior");for(var i=0;i<o.length;i++){var b=o[i].getBehavior(n);if(b){if(b._setAnisotropicFiltering)b._setAnisotropicFiltering(String(eventsFunctionContext.getArgument("Value")));${NS}.sync(b,o[i]);}}\n`,
    { group: 'General' }
  ),
  fn('AnisotropicFiltering', 'Anisotropic filtering mode', '', 'Active anisotropic filtering mode.', 'StringExpression', [],
    `var o=eventsFunctionContext.getObjects("Object"),r="16x";if(o.length){var b=o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));if(b&&b._getAnisotropicFiltering)r=String(b._getAnisotropicFiltering());}eventsFunctionContext.returnValue=r;\n`,
    { group: 'Diagnostics' }
  ),
  fn('TextureAnisotropy', 'Texture anisotropy', '', 'Current resolved texture anisotropy level (1 to 16).', 'Expression', [],
    `var o=eventsFunctionContext.getObjects("Object"),r=1;if(o.length&&gdjs.__materialController3D){var root=o[0].get3DRendererObject?o[0].get3DRendererObject():null;if(root)r=gdjs.__materialController3D.getObjectAnisotropy(root);}eventsFunctionContext.returnValue=r;\n`,
    { group: 'Diagnostics' }
  ),
  fn('IsAnisotropicFilteringEnabled', 'Anisotropic filtering is enabled', '_PARAM0_ anisotropic filtering is enabled', 'Whether anisotropic filtering is active (anisotropy > 1).', 'Condition', [],
    `var o=eventsFunctionContext.getObjects("Object"),r=false;if(o.length&&gdjs.__materialController3D){var root=o[0].get3DRendererObject?o[0].get3DRendererObject():null;if(root)r=gdjs.__materialController3D.getObjectAnisotropy(root)>1;}eventsFunctionContext.returnValue=r;\n`,
    { group: 'Diagnostics' }
  ),
  fn('IsDirectPatternUsed', 'Direct pattern is enabled', '_PARAM0_ direct pattern is enabled', 'True if direct pattern properties drive displacement.', 'Condition', [],
    `var o=eventsFunctionContext.getObjects("Object"),r=false;if(o.length&&${NS}){var b=o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));if(b)r=!!${NS}.readParams(b).useDirectPattern;}eventsFunctionContext.returnValue=r;\n`,
    { group: 'Pattern Displacement' }
  ),
  fn('PatternTiltStrength', 'Pattern tilt strength', '', 'Current pattern tilt strength.', 'Expression', [],
    `var o=eventsFunctionContext.getObjects("Object"),r=0;if(o.length&&${NS}){var b=o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));if(b)r=${NS}.readParams(b).patternTiltStrength;}eventsFunctionContext.returnValue=r;\n`,
    { group: 'Diagnostics' }
  ),
  fn('UVRepairCount', 'UV repair count', '', 'How many times the engine 24-vertex Cube3D UV remap had to be undone on this object.', 'Expression', [],
    `var o=eventsFunctionContext.getObjects("Object"),r=0;if(o.length&&${NS}){var b=o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));if(b)r=${NS}.stateOf(b).uvRepairCount||0;}eventsFunctionContext.returnValue=r;\n`,
    { group: 'Diagnostics' }
  ),
  fn('IsBlendingNeighbors', 'Blending with neighbours', '_PARAM0_ is blending with neighbours', 'True only when blending is on AND at least one matching neighbour was actually found.', 'Condition', [],
    `var o=eventsFunctionContext.getObjects("Object"),r=false;if(o.length&&${NS}){var b=o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));r=!!b&&${NS}.stateOf(b).blendNeighborCount>0;}eventsFunctionContext.returnValue=r;\n`,
    { group: 'Neighbour Blending' }
  ),
  fn('BlendNeighborCount', 'Blended neighbour count', '', 'How many neighbouring objects the last rebuild blended this one into.', 'Expression', [],
    `var o=eventsFunctionContext.getObjects("Object"),r=0;if(o.length&&${NS}){var b=o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));if(b)r=${NS}.stateOf(b).blendNeighborCount||0;}eventsFunctionContext.returnValue=r;\n`,
    { group: 'Neighbour Blending' }
  ),
  fn('BlendParticipantCount', 'Blend participant count', '', 'Total objects currently published to the scene-wide blend registry.', 'Expression', [],
    `var r=0;if(gdjs.__meshBlend3D)r=gdjs.__meshBlend3D.count();eventsFunctionContext.returnValue=r;\n`,
    { group: 'Neighbour Blending' }
  ),
  fn('RecommendedBlendRadius', 'Recommended blend radius', '', 'A blend radius that reads well for this object, in whatever unit mode is active.', 'Expression', [],
    `var o=eventsFunctionContext.getObjects("Object"),r=0.25;if(o.length&&${NS}){var b=o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));if(b){var p=${NS}.readParams(b);if(p.useRelativeUnits)r=0.25;else{var w=o[0].getWidth?o[0].getWidth():1,h=o[0].getHeight?o[0].getHeight():1,d=o[0].getDepth?o[0].getDepth():1;r=0.25*Math.min(w,Math.min(h,d));}}}eventsFunctionContext.returnValue=r;\n`,
    { group: 'Neighbour Blending' }
  ),
  fn('RecommendedEdgeSealWidth', 'Recommended edge seal width', '', 'The narrowest seal that still closes the gap between packed blocks.', 'Expression', [],
    `var o=eventsFunctionContext.getObjects("Object"),r=0.15;if(o.length&&${NS}){var b=o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));if(b){var seg=${NS}.readParams(b).subdivision;if(seg>0)r=Math.min(0.5,1.1/seg);}}eventsFunctionContext.returnValue=r;\n`,
    { group: 'Surface Expansion' }
  ),
  fn('Inflate', 'Inflate amount', '', 'Current inflate amount.', 'Expression', [],
    `var o=eventsFunctionContext.getObjects("Object"),r=0;if(o.length&&${NS}){var b=o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));if(b)r=${NS}.readParams(b).inflate;}eventsFunctionContext.returnValue=r;\n`,
    { group: 'Surface Expansion' }
  ),
  fn('BlendGroup', 'Blend group', '', 'Current blend group. Empty blends with any participating neighbour.', 'StringExpression', [],
    `var o=eventsFunctionContext.getObjects("Object"),r="";if(o.length&&${NS}){var b=o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));if(b)r=${NS}.readParams(b).blendGroup;}eventsFunctionContext.returnValue=r;\n`,
    { group: 'Neighbour Blending' }
  ),
  fn('BrickAspectRatio', 'Brick aspect ratio', '', 'Current brick aspect ratio.', 'Expression', [],
    `var o=eventsFunctionContext.getObjects("Object"),r=2.85;if(o.length&&${NS}){var b=o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));if(b)r=${NS}.readParams(b).brickAspectRatio;}eventsFunctionContext.returnValue=r;\n`,
    { group: 'Diagnostics' }
  ),
];

const pProp = (name, type, label, value, group = 'General', extra = {}) => ({
  name,
  type,
  label,
  description: label,
  value: String(value),
  group,
  ...extra,
});

const behavior = {
  name: BEHAVIOR_NAME,
  fullName: 'Mesh Deformation 3D',
  description: 'Physical mesh displacement, cube subdivision, pattern relief, geological surface weathering, and organic neighbour blending.',
  objectType: '',
  propertyDescriptors: [
    pProp('DisplacementMode', 'Choice', 'Displacement mode', 'Hybrid', 'Displacement & Mode', { extraInformation: DISPLACEMENT_MODES }),
    pProp('Enabled', 'Boolean', 'Enabled', 'true', 'Displacement & Mode'),

    pProp('SubdivideCubes', 'Boolean', 'Subdivide cubes', 'true', 'Geometry Budget'),
    pProp('Subdivision', 'Number', 'Subdivision', '12', 'Geometry Budget'),
    pProp('MaxVerticesPerObject', 'Number', 'Max vertices per object', '20000', 'Geometry Budget'),
    pProp('PreserveSharpEdges', 'Boolean', 'Preserve sharp edges', 'true', 'Geometry Budget'),
    pProp('BridgeSeams', 'Boolean', 'Bridge seams', 'true', 'Geometry Budget'),

    pProp('UseRelativeUnits', 'Boolean', 'Use relative units', 'true', 'Surface Expansion'),
    pProp('Inflate', 'Number', 'Inflate', '0', 'Surface Expansion'),
    pProp('EdgeSeal', 'Number', 'Edge seal', '0', 'Surface Expansion'),
    pProp('EdgeSealWidth', 'Number', 'Edge seal width', '0.15', 'Surface Expansion'),

    pProp('BlendNeighbors', 'Boolean', 'Blend with neighbours', 'false', 'Neighbour Blending'),
    pProp('BlendGroup', 'String', 'Blend group', '', 'Neighbour Blending'),
    pProp('BlendRadius', 'Number', 'Blend radius', '0.25', 'Neighbour Blending'),
    pProp('BlendCornerRadius', 'Number', 'Blend corner radius', '0.15', 'Neighbour Blending'),

    pProp('AutoTiling', 'Boolean', 'Auto tiling', 'true', 'Pattern Displacement'),
    pProp('PatternDepth', 'Number', 'Pattern depth', '0.08', 'Pattern Displacement'),
    pProp('PatternRaise', 'Number', 'Pattern raise', '0.02', 'Pattern Displacement'),
    pProp('PatternBevel', 'Number', 'Pattern bevel', '0.5', 'Pattern Displacement'),
    pProp('PatternHeightVariance', 'Number', 'Pattern height variance', '0.25', 'Pattern Displacement'),
    pProp('PatternSurfaceNoise', 'Number', 'Pattern surface noise', '0.15', 'Pattern Displacement'),
    pProp('UseDirectPattern', 'Boolean', 'Use direct pattern', 'false', 'Pattern Displacement'),
    pProp('PatternType', 'Choice', 'Pattern type', 'Brick', 'Pattern Displacement', { extraInformation: PATTERN_TYPES }),
    pProp('ScaleX', 'Number', 'Scale X', '8', 'Pattern Displacement'),
    pProp('ScaleY', 'Number', 'Scale Y', '8', 'Pattern Displacement'),
    pProp('GapWidth', 'Number', 'Gap width', '0.06', 'Pattern Displacement'),
    pProp('EdgeSoftness', 'Number', 'Edge softness', '0.02', 'Pattern Displacement'),
    pProp('PatternTiltStrength', 'Number', 'Pattern tilt strength', '0.15', 'Pattern Displacement'),
    pProp('BrickAspectRatio', 'Number', 'Brick aspect ratio', '2.85', 'Pattern Displacement'),

    pProp('RoughnessStrength', 'Number', 'Roughness strength', '0.15', 'Geological Displacement'),
    pProp('NoiseFrequency', 'Number', 'Noise frequency', '2', 'Geological Displacement'),
    pProp('NoiseOctaves', 'Number', 'Noise octaves', '4', 'Geological Displacement'),
    pProp('NoisePersistence', 'Number', 'Noise persistence', '0.5', 'Geological Displacement'),
    pProp('NoiseLacunarity', 'Number', 'Noise lacunarity', '2', 'Geological Displacement'),
    pProp('TerraceLayers', 'Number', 'Terrace layers', '4', 'Geological Displacement'),
    pProp('TerraceSharpness', 'Number', 'Terrace sharpness', '0.6', 'Geological Displacement'),
    pProp('CornerErosion', 'Number', 'Corner erosion', '0.35', 'Geological Displacement'),
    pProp('MicroPitting', 'Number', 'Micro pitting', '0.05', 'Geological Displacement'),
    pProp('CreviceShading', 'Number', 'Crevice shading', '0.5', 'Crevice Shading'),

    pProp('UpdateMode', 'Choice', 'Update mode', 'On creation', 'General', { extraInformation: UPDATE_MODES }),
    pProp('IncludeChildren', 'Boolean', 'Include children', 'true', 'General'),
    pProp('Seed', 'Number', 'Seed', '1', 'General'),
    pProp('AnisotropicFiltering', 'Choice', 'Anisotropic filtering', '16x', 'General', { extraInformation: ANISOTROPY_MODES }),
  ],
  eventsFunctions: behaviorFunctions,
};

const extension = {
  $schema: 'https://raw.githubusercontent.com/4ian/GDevelop/master/newIDE/app/src/fixtures/extension-schema.json',
  name: EXTENSION_NAME,
  version: '1.0.2',
  author: 'Twillion',
  shortDescription: 'Physical 3D mesh deformation, cube subdivision, pattern relief, geological weathering, and neighbour blending.',
  description: `Deforms 3D meshes with real vertex displacement without requiring high-poly asset bakes.

### Features
- **Procedural Subdivision:** Subdivides stock 3D cubes into high-density grids dynamically.
- **Displacement Modes:** Pattern Driven (brick, tiles, voronoi, wood), Geological Weathering (sedimentary terraces, noise, corner erosion), Custom Noise, and Hybrid.
- **Surface Expansion:** Inflate and edge sealing to eliminate gaps between contiguous objects.
- **Neighbour Blending:** Organically bulges and merges adjacent blocks that belong to the same blend group.
- **Crevice Shading:** Calculates height-derived cavity occlusion and darkens vertex colors automatically.
- **Single-Owner Geometry:** Owns and manages \`mesh.geometry\` safely, restoring pristine original geometry upon removal.
- **Interoperability:** Synchronizes automatically with MaterialMaster when present, or functions completely standalone.`,
  helpPath: '',
  iconUrl: iconUrl,
  previewIconUrl: iconUrl,
  tags: [
    '3D', 'mesh', 'deformation', 'displacement', 'geometry', 'subdivision',
    'weathering', 'erosion', 'noise', 'procedural', 'blending', 'crevice shading'
  ],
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
      events: [{ type: 'BuiltinCommonInstructions::JsCode', inlineCode: runtime }],
      parameters: [],
    },
  ],
  eventsFunctionsFolderStructure: { folderName: '__ROOT', children: [] },
  eventsBasedBehaviors: [behavior],
  eventsBasedObjects: [],
};

/* ================================================================= Validation & export */

const isForbiddenCode = (code) =>
  code < 9 || code === 11 || code === 12 || (code >= 14 && code < 32);

const findControlChar = (text) => {
  for (let i = 0; i < text.length; i++) {
    if (isForbiddenCode(text.charCodeAt(i))) return i;
  }
  return -1;
};

const checkControlChars = (text, where) => {
  const at = findControlChar(text);
  if (at < 0) return;
  const upto = text.slice(0, at);
  const line = upto.split('\n').length;
  const col = at - upto.lastIndexOf('\n');
  const code = text.charCodeAt(at).toString(16).padStart(4, '0');
  console.error(`\nControl character U+${code} in ${where} at line ${line}, column ${col}.\n`);
  process.exit(1);
};

checkControlChars(rawGeometryControllerRuntime, 'GeometryController3D.runtime.js');
checkControlChars(rawMeshBlendRuntime, 'MeshBlend3D.runtime.js');
checkControlChars(rawPatternMathRuntime, 'PatternMath3D.runtime.js');
checkControlChars(rawMeshDeformationRuntime, 'MeshDeformation.runtime.js');

let blocks = 0;
const validateCode = (str, where) => {
  checkControlChars(str, where);
  new Function('eventsFunctionContext', str);
  blocks++;
};

for (const f of extension.eventsFunctions) {
  for (const e of f.events) {
    if (e.type === 'BuiltinCommonInstructions::JsCode' && e.inlineCode) {
      validateCode(e.inlineCode, `extension::${f.name}`);
    }
  }
}

for (const b of extension.eventsBasedBehaviors) {
  for (const f of b.eventsFunctions) {
    for (const e of f.events) {
      if (e.type === 'BuiltinCommonInstructions::JsCode' && e.inlineCode) {
        validateCode(e.inlineCode, `${b.name}::${f.name}`);
      }
    }
  }
}

const out = path.join(here, `${EXTENSION_NAME}.json`);
const json = JSON.stringify(extension, null, 2);
fs.writeFileSync(out, json, 'utf8');

const counts = behavior.eventsFunctions.reduce((acc, f) => {
  const k = f.private ? 'lifecycle' : f.functionType;
  acc[k] = (acc[k] || 0) + 1;
  return acc;
}, {});

console.log(`\n========================================`);
console.log(` Successfully built ${path.basename(out)}`);
console.log(` Output size:        ${(json.length / 1024).toFixed(1)} KB`);
console.log(` Validated:          ${blocks} JavaScript blocks parsed clean`);
console.log(` MeshDeformation:    ${behavior.propertyDescriptors.length} props, ${JSON.stringify(counts)}`);
console.log(`========================================\n`);
