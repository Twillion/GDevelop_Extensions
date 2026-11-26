/**
 * build-extension.mjs — Builds MeshDamage3D.json
 * Run: node Meshes/MeshDamage3D/build-extension.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

const rawControllerRuntime = fs.readFileSync(path.join(here, 'GeometryDamageController3D.runtime.js'), 'utf8');
const rawBehaviorRuntime = fs.readFileSync(path.join(here, 'MeshDamage3D.runtime.js'), 'utf8');
const combinedRuntime = `${rawControllerRuntime}\n${rawBehaviorRuntime}`;

const iconSvg = fs.readFileSync(path.join(here, 'icon.svg'), 'utf8');
const iconUrl = 'data:image/svg+xml;base64,' + Buffer.from(iconSvg, 'utf8').toString('base64');

const EXTENSION_NAME = 'MeshDamage3D';
const BEHAVIOR_NAME = 'MeshDamage3D';
const BEHAVIOR_TYPE = `${EXTENSION_NAME}::${BEHAVIOR_NAME}`;
const NS = 'gdjs.__meshDamage3D';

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

const DEFORMATION_MODES = ['Dent', 'Crumple', 'Crater', 'Blast', 'Chip'];

const bfn = (name, fullName, sentence, description, functionType, parameters, code, opts = {}) => ({
  name, fullName, sentence, description, functionType,
  ...(opts.group ? { group: opts.group } : {}),
  private: opts.private === true,
  parameters: [...OB, ...parameters],
  events: [{
    type: 'BuiltinCommonInstructions::JsCode',
    inlineCode: (opts.withRuntime ? combinedRuntime + '\n' : '') + code,
    parameterObjects: 'Object',
  }],
});

function optsGroup(prop) {
  if (['DeformationMode'].includes(prop)) return 'Deformation';
  if (['Hardness', 'Toughness', 'Density', 'Plasticity', 'YieldStrength', 'PunctureThreshold', 'MaxDeformationDepth'].includes(prop)) return 'Material Physics';
  if (['SubdivideLevels', 'AutoPillowPuff', 'PillowPuffAmount', 'PillowSeamTension', 'PillowCornerRounding'].includes(prop)) return 'Remeshing & Pillow';
  if (['SoftbodyStiffness', 'SoftbodyDamping'].includes(prop)) return 'Softbody';
  if (['AutoSyncPhysics'].includes(prop)) return 'Physics';
  if (['TargetMeshName'].includes(prop)) return 'Targeting';
  return 'General';
}

const propSetter = (prop, label, type = 'num', options = null) => bfn(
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

  // Physical Deformation Actions
  bfn('ApplyDent', 'Apply dent deformation', 'Dent _PARAM0_ at local (_PARAM2_, _PARAM3_, _PARAM4_) with direction (_PARAM5_, _PARAM6_, _PARAM7_), radius _PARAM8_, depth _PARAM9_',
    'Applies a local dent deformation with plastic displacement and raised flow rim.', 'Action',
    [num('X', 'Local X coordinate'), num('Y', 'Local Y coordinate'), num('Z', 'Local Z coordinate'),
     num('NormalX', 'Impact normal X', '0'), num('NormalY', 'Impact normal Y', '-1'), num('NormalZ', 'Impact normal Z', '0'),
     num('Radius', 'Deformation radius', '10'), num('Depth', 'Deformation depth', '5')],
    `if (!${NS}) return;\n` +
    `var o = eventsFunctionContext.getObjects("Object"), n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < o.length; i++) {\n` +
    `  var b = o[i].getBehavior(n);\n` +
    `  if (b) ${NS}.applyDent(b, o[i], eventsFunctionContext.getArgument("X"), eventsFunctionContext.getArgument("Y"), eventsFunctionContext.getArgument("Z"), eventsFunctionContext.getArgument("NormalX"), eventsFunctionContext.getArgument("NormalY"), eventsFunctionContext.getArgument("NormalZ"), eventsFunctionContext.getArgument("Radius"), eventsFunctionContext.getArgument("Depth"));\n` +
    `}\n`, { group: 'Deformation' }),

  bfn('ApplyCrumple', 'Apply crumple deformation', 'Crumple _PARAM0_ at local (_PARAM2_, _PARAM3_, _PARAM4_) with direction (_PARAM5_, _PARAM6_, _PARAM7_), radius _PARAM8_, depth _PARAM9_',
    'Applies an accordion-style vehicle crash crumple with folding wrinkles.', 'Action',
    [num('X', 'Local X coordinate'), num('Y', 'Local Y coordinate'), num('Z', 'Local Z coordinate'),
     num('NormalX', 'Impact normal X', '0'), num('NormalY', 'Impact normal Y', '-1'), num('NormalZ', 'Impact normal Z', '0'),
     num('Radius', 'Deformation radius', '15'), num('Depth', 'Deformation depth', '8')],
    `if (!${NS}) return;\n` +
    `var o = eventsFunctionContext.getObjects("Object"), n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < o.length; i++) {\n` +
    `  var b = o[i].getBehavior(n);\n` +
    `  if (b) ${NS}.applyCrumple(b, o[i], eventsFunctionContext.getArgument("X"), eventsFunctionContext.getArgument("Y"), eventsFunctionContext.getArgument("Z"), eventsFunctionContext.getArgument("NormalX"), eventsFunctionContext.getArgument("NormalY"), eventsFunctionContext.getArgument("NormalZ"), eventsFunctionContext.getArgument("Radius"), eventsFunctionContext.getArgument("Depth"));\n` +
    `}\n`, { group: 'Deformation' }),

  bfn('ApplyCrater', 'Apply crater puncture', 'Crater _PARAM0_ at local (_PARAM2_, _PARAM3_, _PARAM4_) with direction (_PARAM5_, _PARAM6_, _PARAM7_), radius _PARAM8_, depth _PARAM9_',
    'Applies a ballistic puncture crater with steep walls and raised ejecta lip.', 'Action',
    [num('X', 'Local X coordinate'), num('Y', 'Local Y coordinate'), num('Z', 'Local Z coordinate'),
     num('NormalX', 'Impact normal X', '0'), num('NormalY', 'Impact normal Y', '-1'), num('NormalZ', 'Impact normal Z', '0'),
     num('Radius', 'Crater radius', '8'), num('Depth', 'Crater depth', '12')],
    `if (!${NS}) return;\n` +
    `var o = eventsFunctionContext.getObjects("Object"), n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < o.length; i++) {\n` +
    `  var b = o[i].getBehavior(n);\n` +
    `  if (b) ${NS}.applyCrater(b, o[i], eventsFunctionContext.getArgument("X"), eventsFunctionContext.getArgument("Y"), eventsFunctionContext.getArgument("Z"), eventsFunctionContext.getArgument("NormalX"), eventsFunctionContext.getArgument("NormalY"), eventsFunctionContext.getArgument("NormalZ"), eventsFunctionContext.getArgument("Radius"), eventsFunctionContext.getArgument("Depth"));\n` +
    `}\n`, { group: 'Deformation' }),

  bfn('ApplyBlast', 'Apply blast shockwave', 'Blast shockwave on _PARAM0_ from local (_PARAM2_, _PARAM3_, _PARAM4_) with radius _PARAM5_, depth _PARAM6_',
    'Applies a radial explosive shockwave displacement pushed outward from origin.', 'Action',
    [num('X', 'Origin X coordinate'), num('Y', 'Origin Y coordinate'), num('Z', 'Origin Z coordinate'),
     num('Radius', 'Blast radius', '20'), num('Depth', 'Blast displacement', '10')],
    `if (!${NS}) return;\n` +
    `var o = eventsFunctionContext.getObjects("Object"), n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < o.length; i++) {\n` +
    `  var b = o[i].getBehavior(n);\n` +
    `  if (b) ${NS}.applyBlast(b, o[i], eventsFunctionContext.getArgument("X"), eventsFunctionContext.getArgument("Y"), eventsFunctionContext.getArgument("Z"), eventsFunctionContext.getArgument("Radius"), eventsFunctionContext.getArgument("Depth"));\n` +
    `}\n`, { group: 'Deformation' }),

  bfn('ApplyChip', 'Apply brittle chip fracture', 'Chip fracture on _PARAM0_ at local (_PARAM2_, _PARAM3_, _PARAM4_) with normal (_PARAM5_, _PARAM6_, _PARAM7_), radius _PARAM8_, depth _PARAM9_',
    'Chips away stone or concrete with brittle cleavage fracture.', 'Action',
    [num('X', 'Local X coordinate'), num('Y', 'Local Y coordinate'), num('Z', 'Local Z coordinate'),
     num('NormalX', 'Normal X', '0'), num('NormalY', 'Normal Y', '-1'), num('NormalZ', 'Normal Z', '0'),
     num('Radius', 'Fracture radius', '10'), num('Depth', 'Fracture depth', '6')],
    `if (!${NS}) return;\n` +
    `var o = eventsFunctionContext.getObjects("Object"), n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < o.length; i++) {\n` +
    `  var b = o[i].getBehavior(n);\n` +
    `  if (b) ${NS}.applyChip(b, o[i], eventsFunctionContext.getArgument("X"), eventsFunctionContext.getArgument("Y"), eventsFunctionContext.getArgument("Z"), eventsFunctionContext.getArgument("NormalX"), eventsFunctionContext.getArgument("NormalY"), eventsFunctionContext.getArgument("NormalZ"), eventsFunctionContext.getArgument("Radius"), eventsFunctionContext.getArgument("Depth"));\n` +
    `}\n`, { group: 'Deformation' }),

  bfn('ApplyPillowPuff', 'Puff out mesh as pillow', 'Puff _PARAM0_ with amount _PARAM2_, seam tension _PARAM3_, corner rounding _PARAM4_',
    'Inflates the 3D mesh like a plush pillow with edge seam tension and rounded corners.', 'Action',
    [num('PuffAmount', 'Puff amount', '5'), num('SeamTension', 'Seam tension exponent', '2'), num('CornerRounding', 'Corner rounding factor (0-1)', '0.2')],
    `if (!${NS}) return;\n` +
    `var o = eventsFunctionContext.getObjects("Object"), n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < o.length; i++) {\n` +
    `  var b = o[i].getBehavior(n);\n` +
    `  if (b) ${NS}.applyPillowPuff(b, o[i], eventsFunctionContext.getArgument("PuffAmount"), eventsFunctionContext.getArgument("SeamTension"), eventsFunctionContext.getArgument("CornerRounding"));\n` +
    `}\n`, { group: 'Remeshing & Pillow' }),

  bfn('TriggerSoftbodyJiggle', 'Trigger softbody jiggle impulse', 'Trigger jiggle on _PARAM0_ with impulse (_PARAM2_, _PARAM3_, _PARAM4_)',
    'Imparts a dynamic spring-damper vibration or jiggle to the softbody vertices.', 'Action',
    [num('ImpulseX', 'Impulse X', '0'), num('ImpulseY', 'Impulse Y', '10'), num('ImpulseZ', 'Impulse Z', '0')],
    `if (!${NS}) return;\n` +
    `var o = eventsFunctionContext.getObjects("Object"), n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < o.length; i++) {\n` +
    `  var b = o[i].getBehavior(n);\n` +
    `  if (b) ${NS}.triggerSoftbodyJiggle(b, o[i], eventsFunctionContext.getArgument("ImpulseX"), eventsFunctionContext.getArgument("ImpulseY"), eventsFunctionContext.getArgument("ImpulseZ"));\n` +
    `}\n`, { group: 'Softbody' }),

  bfn('ResetDeformation', 'Reset mesh deformation', 'Reset deformation on _PARAM0_ back to pristine base geometry',
    'Clears all dents, crumples, and elastic displacements back to pristine geometry.', 'Action', [],
    `if (!${NS}) return;\n` +
    `var o = eventsFunctionContext.getObjects("Object"), n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < o.length; i++) {\n` +
    `  var b = o[i].getBehavior(n);\n` +
    `  if (b) ${NS}.resetDeformation(b, o[i]);\n` +
    `}\n`, { group: 'Deformation' }),

  bfn('SyncPhysicsCollider', 'Sync physics collision shape', 'Sync Jolt physics collision mesh for _PARAM0_',
    'Rebuilds the Jolt Physics3D collision mesh to precisely match current deformed geometry.', 'Action', [],
    `if (!${NS}) return;\n` +
    `var o = eventsFunctionContext.getObjects("Object"), n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < o.length; i++) {\n` +
    `  var b = o[i].getBehavior(n);\n` +
    `  if (b) ${NS}.syncPhysics(b, o[i]);\n` +
    `}\n`, { group: 'Physics' }),

  // Setters
  propSetter('Enabled', 'deformation enabled', 'bool'),
  propSetter('DeformationMode', 'deformation mode', 'choice', DEFORMATION_MODES),
  propSetter('Hardness', 'hardness', 'num'),
  propSetter('Toughness', 'toughness', 'num'),
  propSetter('Density', 'density', 'num'),
  propSetter('Plasticity', 'plasticity', 'num'),
  propSetter('YieldStrength', 'yield strength', 'num'),
  propSetter('PunctureThreshold', 'puncture threshold', 'num'),
  propSetter('MaxDeformationDepth', 'max deformation depth', 'num'),
  propSetter('SubdivideLevels', 'subdivide levels', 'num'),
  propSetter('AutoPillowPuff', 'auto pillow puff', 'bool'),
  propSetter('PillowPuffAmount', 'pillow puff amount', 'num'),
  propSetter('PillowSeamTension', 'pillow seam tension', 'num'),
  propSetter('PillowCornerRounding', 'pillow corner rounding', 'num'),
  propSetter('SoftbodyStiffness', 'softbody stiffness', 'num'),
  propSetter('SoftbodyDamping', 'softbody damping', 'num'),
  propSetter('AutoSyncPhysics', 'auto sync physics', 'bool'),
  propSetter('TargetMeshName', 'target mesh name', 'str'),

  // Conditions
  bfn('IsEnabled', 'Is enabled', '_PARAM0_ mesh deformation is enabled',
    'True if mesh deformation is enabled on this object.', 'Condition', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = false;\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getEnabled) r = !!b._getEnabled();\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'General' }),

  bfn('HasDeformation', 'Has active deformation', '_PARAM0_ has accumulated permanent deformation',
    'True if permanent deformation depth is greater than 0.', 'Condition', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = false;\n` +
    `if (o.length && ${NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b) {\n` +
    `    var s = ${NS}.stateOf(b);\n` +
    `    r = !!(s && s.record && s.record.totalDeformationMagnitude > 0.0);\n` +
    `  }\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Deformation' }),

  bfn('IsSoftbodyActive', 'Is softbody jiggling', '_PARAM0_ is currently simulating softbody jiggle',
    'True if softbody spring-damper jiggle is active and vibrating.', 'Condition', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = false;\n` +
    `if (o.length && ${NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b) {\n` +
    `    var s = ${NS}.stateOf(b);\n` +
    `    r = !!(s && s.record && s.record.isSoftbodyActive);\n` +
    `  }\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Softbody' }),

  bfn('IsPhysicsSynced', 'Is physics shape synced', '_PARAM0_ Jolt physics shape is synced with deformed mesh',
    'True if Jolt collision collider has been successfully overridden with deformed mesh shape.', 'Condition', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = false;\n` +
    `if (o.length && ${NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b) {\n` +
    `    var s = ${NS}.stateOf(b);\n` +
    `    r = !!(s && s.physicsSynced);\n` +
    `  }\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Physics' }),

  // Expressions
  bfn('TotalDeformation', 'Total deformation magnitude', '', 'Total accumulated deformation depth on this mesh.', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = 0.0;\n` +
    `if (o.length && ${NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b) {\n` +
    `    var s = ${NS}.stateOf(b);\n` +
    `    if (s && s.record) r = Number(s.record.totalDeformationMagnitude || 0.0);\n` +
    `  }\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Deformation' }),

  bfn('ImpactCount', 'Impact count', '', 'Number of deformation impacts applied to this mesh.', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = 0;\n` +
    `if (o.length && ${NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b) {\n` +
    `    var s = ${NS}.stateOf(b);\n` +
    `    if (s && s.record) r = Number(s.record.impactCount || 0);\n` +
    `  }\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Deformation' }),

  bfn('VertexCount', 'Vertex count', '', 'Total number of vertices in the working mesh geometry.', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = 0;\n` +
    `if (o.length && ${NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b) {\n` +
    `    var s = ${NS}.stateOf(b);\n` +
    `    if (s && s.record) r = Number(s.record.vertexCount || 0);\n` +
    `  }\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Remeshing & Pillow' }),

  bfn('Hardness', 'Hardness', '', 'Current material hardness resistance.', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = 50.0;\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getHardness) r = Number(b._getHardness());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Material Physics' }),

  bfn('Toughness', 'Toughness', '', 'Current material toughness factor.', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = 50.0;\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getToughness) r = Number(b._getToughness());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Material Physics' }),

  bfn('Density', 'Density', '', 'Current material density.', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = 50.0;\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getDensity) r = Number(b._getDensity());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Material Physics' }),

  bfn('Plasticity', 'Plasticity', '', 'Current material plasticity percentage.', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = 70.0;\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getPlasticity) r = Number(b._getPlasticity());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Material Physics' }),

  bfn('YieldStrength', 'Yield strength', '', 'Current elastic yield threshold before damage begins.', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = 20.0;\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getYieldStrength) r = Number(b._getYieldStrength());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Material Physics' }),

  bfn('PuffAmount', 'Puff amount', '', 'Current pillow puff expansion amount.', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = 5.0;\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getPillowPuffAmount) r = Number(b._getPillowPuffAmount());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Remeshing & Pillow' }),

  bfn('State', 'State', '', 'Diagnostic status of mesh damage controller.', 'StringExpression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = "Uninitialized";\n` +
    `if (o.length && ${NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b) r = ${NS}.stateOf(b).state || "Uninitialized";\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Diagnostics' }),

  bfn('DeformationMode', 'Deformation mode', '', 'Current deformation mode preset.', 'StringExpression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = "Dent";\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getDeformationMode) r = String(b._getDeformationMode());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Deformation' }),
];

const prop = (name, type, label, description, defaultValue, extra = {}) => ({
  name, type, label, description, value: String(defaultValue),
  ...(extra.extraInformation ? { extraInformation: extra.extraInformation } : {}),
  ...(extra.group ? { group: extra.group } : {}),
});

const propertyDescriptors = [
  prop('Enabled', 'Boolean', 'Enabled', 'Enable or disable physical mesh deformation.', 'true', { group: 'General' }),
  prop('DeformationMode', 'Choice', 'Deformation mode', 'Deformation style: Dent (impact depression + rim), Crumple (crash accordion fold), Crater (ballistic puncture), Blast (shockwave), Chip (brittle stone fracture).', 'Dent', {
    extraInformation: DEFORMATION_MODES, group: 'Deformation',
  }),

  prop('Hardness', 'Number', 'Hardness', 'Resistance to indentation (1=soft foam/clay, 100=reinforced hardened armor).', '50', { group: 'Material Physics' }),
  prop('Toughness', 'Number', 'Toughness', 'Ductile energy absorption vs brittle fracture (1=brittle stone/glass, 100=ductile titanium/rubber).', '50', { group: 'Material Physics' }),
  prop('Density', 'Number', 'Density', 'Material mass density (affects softbody inertia and impact resistance).', '50', { group: 'Material Physics' }),
  prop('Plasticity', 'Number', 'Plasticity', 'Percentage of deformation that remains permanent (0%=fully elastic rubber, 100%=permanent lead/clay).', '70', { group: 'Material Physics' }),
  prop('YieldStrength', 'Number', 'Yield strength', 'Minimum impact velocity or impulse required before permanent plastic deformation begins.', '20', { group: 'Material Physics' }),
  prop('PunctureThreshold', 'Number', 'Puncture threshold', 'Impact force required to penetrate and crater through geometry.', '80', { group: 'Material Physics' }),
  prop('MaxDeformationDepth', 'Number', 'Max deformation depth', 'Maximum displacement clamp preventing mesh inversion or inside-out faces.', '50', { group: 'Material Physics' }),

  prop('SubdivideLevels', 'Number', 'Subdivide levels', 'Procedural mesh subdivision levels (0=original mesh, 1=4x triangles, 2=16x triangles) to allow smooth deformation on low-poly meshes.', '0', { group: 'Remeshing & Pillow' }),
  prop('AutoPillowPuff', 'Boolean', 'Auto pillow puff', 'Automatically inflates the mesh geometry into a plush pillow shape on start.', 'false', { group: 'Remeshing & Pillow' }),
  prop('PillowPuffAmount', 'Number', 'Pillow puff amount', 'Outward expansion distance along normals at face centers.', '5.0', { group: 'Remeshing & Pillow' }),
  prop('PillowSeamTension', 'Number', 'Pillow seam tension', 'Seam tightness exponent keeping borders and seams taut.', '2.0', { group: 'Remeshing & Pillow' }),
  prop('PillowCornerRounding', 'Number', 'Pillow corner rounding', 'Spherical rounding factor applied to mesh corners (0.0=flat, 1.0=curved).', '0.2', { group: 'Remeshing & Pillow' }),

  prop('SoftbodyStiffness', 'Number', 'Softbody stiffness', 'Spring constant k for dynamic softbody elastic jiggle.', '50', { group: 'Softbody' }),
  prop('SoftbodyDamping', 'Number', 'Softbody damping', 'Oscillation damping c dissipating jiggle energy over time.', '5', { group: 'Softbody' }),

  prop('AutoSyncPhysics', 'Boolean', 'Auto sync physics', 'Automatically updates the Jolt Physics3D collision mesh whenever geometry is deformed.', 'true', { group: 'Physics' }),
  prop('TargetMeshName', 'String', 'Target mesh node name', 'Optional child mesh node name to deform. Leave blank to target the first mesh found.', '', { group: 'Targeting' }),
];

const behavior = {
  name: BEHAVIOR_NAME,
  fullName: '3D Physical Mesh Damage & Softbody',
  description: 'Physical 3D geometry deformation (Dent, Crumple, Crater, Blast, Chip) with material physics (Hardness, Toughness, Plasticity), procedural remeshing, plush pillow puffing, softbody jiggle dynamics, and Jolt physics collider override.',
  objectType: '',
  propertyDescriptors,
  eventsFunctions: behaviorFunctions,
};

const extension = {
  name: EXTENSION_NAME,
  fullName: '3D Physical Mesh Damage & Softbody Deformation',
  version: '1.0.0',
  author: 'Christopher Monhollen (Twillion)',
  category: '3D',
  extensionNamespace: '',
  shortDescription: 'Physical 3D mesh deformation, dents, craters, softbody pillow dynamics, and Jolt physics collider updates.',
  description: '**MeshDamage3D** provides real-time physical vertex deformation and softbody dynamics for 3D meshes in GDevelop.\n\n### Features\n- **Physical Deformation Modes:** Dent (metal impact with plastic flow rim), Crumple (vehicle crash accordion fold), Crater (ballistic puncture), Blast (spherical shockwave), and Chip (brittle stone fracture).\n- **Material Physics:** Tune Hardness (indentation resistance), Toughness (ductility vs brittle chipping), Density (inertia), Plasticity (permanent deformation vs elastic springback), YieldStrength, and MaxDeformationDepth.\n- **Softbody & Pillow Dynamics:** Procedural mesh subdivision / remeshing for low-poly boxes, plush pillow puffing with seam tension and corner rounding, and spring-damper jiggle simulation.\n- **Jolt Physics Integration:** Listens to physics collisions and automatically overrides Jolt collision shapes (`bodyInterface.SetShape`) with the deformed geometry.\n- **Single Ownership:** Exclusively mutates geometry; compatible with all Material 3D shaders and extensions.',
  helpPath: '',
  iconUrl,
  previewIconUrl: iconUrl,
  tags: ['3D', 'mesh', 'deformation', 'damage', 'dent', 'crumple', 'softbody', 'pillow', 'jolt', 'physics'],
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
        inlineCode: combinedRuntime,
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
