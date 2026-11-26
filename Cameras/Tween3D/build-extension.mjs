/**
 * build-extension.mjs
 * Builds Tween3D.json (v2.6.2) from Tween3D.runtime.js + extension declarations.
 *
 * Run: node "C:\Users\chris\Documents\Projects & Engine Dev\GDevelop_Extensions\Cameras\Tween3D\build-extension.mjs"
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const runtime = fs.readFileSync(path.join(here, 'Tween3D.runtime.js'), 'utf8');
const iconSvg = fs.readFileSync(path.join(here, 'icon.svg'), 'utf8');
const iconUrl = 'data:image/svg+xml;base64,' + Buffer.from(iconSvg, 'utf8').toString('base64');

const NS = 'gdjs.__tween3D';
const EXTENSION_NAME = 'Tween3D';
const VERSION = '2.6.2';
const BEHAVIOR_NAME = 'Tween3D';
const BEHAVIOR_TYPE = `${EXTENSION_NAME}::${BEHAVIOR_NAME}`;
const SHOT_BEHAVIOR_NAME = 'CameraShot3D';
const SHOT_BEHAVIOR_TYPE = `${EXTENSION_NAME}::${SHOT_BEHAVIOR_NAME}`;
const WAYPOINT_BEHAVIOR_NAME = 'PathWaypoint3D';
const WAYPOINT_BEHAVIOR_TYPE = `${EXTENSION_NAME}::${WAYPOINT_BEHAVIOR_NAME}`;

/* ------------------------------------------------------------- Parameters & Helpers */

const makeOB = (behaviorType) => [
  { name: 'Object', type: 'object', description: 'Object' },
  { name: 'Behavior', type: 'behavior', description: 'Behavior', supplementaryInformation: behaviorType },
];

const num = (name, description, value = '', optional = false) => ({
  name,
  type: 'expression',
  description,
  ...(value !== '' ? { defaultValue: String(value) } : {}),
  ...(optional ? { optional: true } : {}),
});

const str = (name, description, value = '', optional = false) => ({
  name,
  type: 'string',
  description,
  ...(value !== '' ? { defaultValue: value } : {}),
  ...(optional ? { optional: true } : {}),
});

const ident = (name, description, scope, value = '', optional = false) => ({
  name,
  type: 'identifier',
  description,
  supplementaryInformation: scope,
  ...(value !== '' ? { defaultValue: value } : {}),
  ...(optional ? { optional: true } : {}),
});

const bool = (name, description, defaultVal = 'no', optional = false) => ({
  name,
  type: 'yesorno',
  description,
  ...(defaultVal ? { defaultValue: defaultVal } : {}),
  ...(optional ? { optional: true } : {}),
});

const layer = (
  name = 'Layer',
  description = 'Target 3D layer (leave empty for Base layer)',
  optional = true
) => ({
  name,
  type: 'layer',
  description,
  defaultValue: '""',
  ...(optional ? { optional: true } : {}),
});

const objList = (name, description) => ({ name, type: 'objectList', description });

const choice = (name, description, options, defaultChoice = '', optional = false) => ({
  name,
  type: 'stringWithSelector',
  description,
  supplementaryInformation: JSON.stringify(options),
  ...(defaultChoice ? { defaultValue: JSON.stringify(defaultChoice) } : {}),
  ...(optional ? { optional: true } : {}),
});

const prop = (name, type, label, description, value, extra = {}) => ({
  name, type, value, label, description, ...extra,
});

const EASING_CHOICES = [
  'linear',
  'easeInQuad', 'easeOutQuad', 'easeInOutQuad',
  'easeInCubic', 'easeOutCubic', 'easeInOutCubic',
  'easeInQuart', 'easeOutQuart', 'easeInOutQuart',
  'easeInQuint', 'easeOutQuint', 'easeInOutQuint',
  'easeInSine', 'easeOutSine', 'easeInOutSine',
  'easeInExpo', 'easeOutExpo', 'easeInOutExpo',
  'easeInCirc', 'easeOutCirc', 'easeInOutCirc',
  'easeOutBounce', 'easeInBack', 'easeOutBack', 'easeInOutBack',
  'elastic', 'swingFromTo', 'swingFrom', 'swingTo',
  'bounce', 'bouncePast', 'easeFromTo', 'easeFrom', 'easeTo',
];

const AXES = ['+X', '-X', '+Y', '-Y', '+Z', '-Z'];
const ORBIT_MODES = ['Relative (By delta)', 'Absolute (To angle)'];

const easingParam = () => choice(
  'Easing',
  'Easing curve (or a custom "cubic-bezier(x1, y1, x2, y2)" string)',
  EASING_CHOICES,
  'easeInOutSine'
);

const IDENT_CAM = 'sceneCameraTween3D';
const IDENT_OBJ = 'objectTween3D';
const IDENT_PATH = 'scenePath3D';
const IDENT_SHOT = 'sceneShot3D';

/* ------------------------------------------------------------- Preambles & Builders */

const formatExpressionType = (exprType) => {
  if (!exprType) return undefined;
  if (typeof exprType === 'object') return exprType;
  return { type: exprType === 'number' ? 'expression' : exprType };
};

const ev = (inlineCode, { withRuntime = false } = {}) => [{
  type: 'BuiltinCommonInstructions::JsCode',
  inlineCode: (withRuntime ? runtime + '\n' : '') + inlineCode,
  parameterObjects: 'Object',
}];

const evFree = (inlineCode, { withRuntime = false } = {}) => [{
  type: 'BuiltinCommonInstructions::JsCode',
  inlineCode: (withRuntime ? runtime + '\n' : '') + inlineCode,
}];

const defaultReturnInit = (functionType) => {
  if (functionType === 'Condition') return 'eventsFunctionContext.returnValue = false;\n';
  if (functionType === 'Expression' || functionType === 'ExpressionAndCondition') {
    return 'eventsFunctionContext.returnValue = 0;\n';
  }
  if (functionType === 'StringExpression') return 'eventsFunctionContext.returnValue = "";\n';
  return '';
};

const behaviorPreamble = (functionType, isAsync = false) => {
  const taskInit = isAsync
    ? 'const __t3dTask = new gdjs.ManuallyResolvableTask();\neventsFunctionContext.task = __t3dTask;\n'
    : '';
  const abort = isAsync ? '{ __t3dTask.resolve(); return; }' : 'return;';
  return `${defaultReturnInit(functionType)}${taskInit}const __t3dObjects = eventsFunctionContext.getObjects("Object");
const object = __t3dObjects.length ? __t3dObjects[0] : null;
if (!object) ${abort}
const behavior = object.getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));
if (!behavior) ${abort}
if (!${NS}) ${abort}
const T3D = ${NS};
`;
};

const freePreamble = (functionType, isAsync = false) => {
  const taskInit = isAsync
    ? 'const __t3dTask = new gdjs.ManuallyResolvableTask();\neventsFunctionContext.task = __t3dTask;\n'
    : '';
  const abort = isAsync ? '{ __t3dTask.resolve(); return; }' : 'return;';
  return `${defaultReturnInit(functionType)}${taskInit}if (!${NS}) ${abort}
const T3D = ${NS};
`;
};

const makeBehaviorFn = (behaviorType) => (
  name, fullName, sentence, description, functionType, parameters, code, opts = {}
) => ({
  name,
  fullName,
  sentence,
  description,
  functionType,
  ...(opts.group ? { group: opts.group } : {}),
  ...(opts.expressionType ? { expressionType: formatExpressionType(opts.expressionType) } : {}),
  ...(opts.async ? { async: true } : {}),
  private: false,
  parameters: [...makeOB(behaviorType), ...parameters],
  events: ev(behaviorPreamble(functionType, !!opts.async) + code, opts),
});

const fn = makeBehaviorFn(BEHAVIOR_TYPE);

const freeFn = (name, fullName, sentence, description, functionType, parameters, code, opts = {}) => ({
  name,
  fullName,
  sentence,
  description,
  functionType,
  ...(opts.group ? { group: opts.group } : {}),
  ...(opts.expressionType ? { expressionType: formatExpressionType(opts.expressionType) } : {}),
  ...(opts.async ? { async: true } : {}),
  private: false,
  parameters,
  events: evFree(freePreamble(functionType, !!opts.async) + code, opts),
});

const lifecycleHook = (behaviorType, name, body) => ({
  name,
  fullName: name,
  description: '',
  functionType: 'Action',
  private: true,
  parameters: makeOB(behaviorType),
  events: ev(`const __t3dObjects = eventsFunctionContext.getObjects("Object");
const object = __t3dObjects.length ? __t3dObjects[0] : null;
if (!object) return;
const behavior = object.getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));
if (!behavior) return;
if (!${NS}) return;
${body}
`),
});

/* ------------------------------------------------------------- Scene / Camera Functions */

const G_SHOTS = '3D Camera Shots';
const G_CAM = '3D Camera Tweens';
const G_PATH = '3D Paths (Splines)';
const G_CAM_CTRL = '3D Camera Tween Control';

const freeFunctions = [
  {
    name: 'onSceneLoaded',
    fullName: 'onSceneLoaded',
    description: '',
    functionType: 'Action',
    private: true,
    parameters: [],
    events: evFree('', { withRuntime: true }),
  },

  /* ---- 3D Camera Shots ---- */

  freeFn('CutCameraToShot3D', 'Cut 3D camera to a CameraShot3D',
    'Cut 3D camera to shot _PARAM1_',
    'Instantly cuts the 3D camera to a CameraShot3D marker object by its ShotName (uses its FOV and forward axis).',
    'Action',
    [
      ident('ShotName', 'Shot name on a CameraShot3D object', IDENT_SHOT, '"Wide"'),
      layer(),
    ],
    `T3D.cutCameraToShot(
  runtimeScene,
  eventsFunctionContext.getArgument("ShotName"),
  eventsFunctionContext.getArgument("Layer")
);\n`,
    { group: G_SHOTS }),

  freeFn('BlendCameraToShot3D', 'Blend 3D camera to a CameraShot3D',
    'Blend 3D camera to shot _PARAM2_ with easing _PARAM3_ over _PARAM4_s as _PARAM1_',
    'Smoothly blends position, SLERP rotation, and FOV to a CameraShot3D marker object by ShotName.',
    'Action',
    [
      ident('Name', 'Tween identifier', IDENT_CAM, '"cam_shot"'),
      ident('ShotName', 'Shot name on a CameraShot3D object', IDENT_SHOT, '"Wide"'),
      easingParam(),
      num('Duration', 'Duration in seconds', '1.0'),
      layer(),
      bool('TrackMarker', 'Follow the shot marker if it moves during the blend', 'no', true),
    ],
    `T3D.blendCameraToShot(
  runtimeScene,
  eventsFunctionContext.getArgument("Name"),
  eventsFunctionContext.getArgument("ShotName"),
  eventsFunctionContext.getArgument("Easing"),
  eventsFunctionContext.getArgument("Duration"),
  eventsFunctionContext.getArgument("Layer"),
  eventsFunctionContext.getArgument("TrackMarker")
);\n`,
    { group: G_SHOTS }),

  freeFn('CutCameraToMarker3D', 'Cut 3D camera to a marker object',
    'Cut 3D camera to marker _PARAM1_',
    'Instantly cuts the 3D camera to a placed 3D marker object pose.',
    'Action',
    [
      objList('Marker', '3D camera marker object placed in the scene'),
      num('TargetFOV', 'Target FOV in degrees (0 = keep current FOV)', '0', true),
      layer(),
      choice('ForwardAxis', 'Which local axis of the marker the camera looks along', AXES, '+X', true),
    ],
    `const __markers = eventsFunctionContext.getObjects("Marker");
const marker = __markers.length ? __markers[0] : null;
if (!marker) return;
T3D.cutCameraToMarker(
  runtimeScene,
  eventsFunctionContext.getArgument("Layer"),
  marker,
  eventsFunctionContext.getArgument("ForwardAxis"),
  eventsFunctionContext.getArgument("TargetFOV")
);\n`,
    { group: G_SHOTS }),

  freeFn('TweenCameraToMarker3D', 'Tween 3D camera to a 3D marker object',
    'Tween 3D camera to marker _PARAM2_ with easing _PARAM3_ over _PARAM4_s as _PARAM1_',
    'Cuts (Duration = 0) or smoothly blends the 3D camera to match a placed 3D marker object pose (+X forward by default).',
    'Action',
    [
      ident('Name', 'Tween identifier', IDENT_CAM, '"cam_shot"'),
      objList('Marker', '3D camera marker object placed in the scene'),
      easingParam(),
      num('Duration', 'Duration in seconds (0 = instant cut)', '1.0'),
      num('TargetFOV', 'Target FOV in degrees (0 = keep current FOV)', '0', true),
      layer(),
      choice('ForwardAxis', 'Which local axis of the marker the camera looks along', AXES, '+X', true),
      bool('TrackMarker', 'Follow the marker if it moves during the tween', 'no', true),
    ],
    `const __markers = eventsFunctionContext.getObjects("Marker");
const marker = __markers.length ? __markers[0] : null;
if (!marker) return;
T3D.tweenCameraToMarker(
  runtimeScene,
  eventsFunctionContext.getArgument("Name"),
  eventsFunctionContext.getArgument("Layer"),
  marker,
  eventsFunctionContext.getArgument("ForwardAxis"),
  eventsFunctionContext.getArgument("TargetFOV"),
  eventsFunctionContext.getArgument("Easing"),
  eventsFunctionContext.getArgument("Duration"),
  eventsFunctionContext.getArgument("TrackMarker")
);\n`,
    { group: G_SHOTS }),

  /* ---- 3D Camera Tweens ---- */

  freeFn('TweenCameraPosition3D', 'Tween 3D camera position',
    'Tween 3D camera position to (_PARAM2_, _PARAM3_, _PARAM4_) with easing _PARAM5_ over _PARAM6_s as _PARAM1_',
    'Smoothly moves a 3D camera to (X, Y, Z) without changing its rotation or FOV.',
    'Action',
    [
      ident('Name', 'Tween identifier', IDENT_CAM, '"cam_pos"'),
      num('X', 'Target X position', '0'),
      num('Y', 'Target Y position', '0'),
      num('Z', 'Target Z position', '200'),
      easingParam(),
      num('Duration', 'Duration in seconds (0 = instant cut)', '1.0'),
      layer(),
    ],
    `T3D.tweenCameraPosition(
  runtimeScene,
  eventsFunctionContext.getArgument("Name"),
  eventsFunctionContext.getArgument("Layer"),
  eventsFunctionContext.getArgument("X"),
  eventsFunctionContext.getArgument("Y"),
  eventsFunctionContext.getArgument("Z"),
  eventsFunctionContext.getArgument("Easing"),
  eventsFunctionContext.getArgument("Duration")
);\n`,
    { group: G_CAM }),

  freeFn('TweenCameraRotation3D', 'Tween 3D camera rotation (SLERP)',
    'Tween 3D camera rotation to (_PARAM2_, _PARAM3_, _PARAM4_)° with easing _PARAM5_ over _PARAM6_s as _PARAM1_',
    'Smoothly rotates a 3D camera along the shortest quaternion arc (SLERP) to target (RotX, RotY, RotZ) degrees.',
    'Action',
    [
      ident('Name', 'Tween identifier', IDENT_CAM, '"cam_rot"'),
      num('RotX', 'Target X rotation in degrees', '0'),
      num('RotY', 'Target Y rotation in degrees', '0'),
      num('RotZ', 'Target Z rotation in degrees', '0'),
      easingParam(),
      num('Duration', 'Duration in seconds (0 = instant cut)', '1.0'),
      layer(),
    ],
    `T3D.tweenCameraRotation(
  runtimeScene,
  eventsFunctionContext.getArgument("Name"),
  eventsFunctionContext.getArgument("Layer"),
  eventsFunctionContext.getArgument("RotX"),
  eventsFunctionContext.getArgument("RotY"),
  eventsFunctionContext.getArgument("RotZ"),
  eventsFunctionContext.getArgument("Easing"),
  eventsFunctionContext.getArgument("Duration")
);\n`,
    { group: G_CAM }),

  freeFn('TweenCameraFOV', 'Tween 3D camera field of view',
    'Tween 3D camera FOV to _PARAM2_° with easing _PARAM3_ over _PARAM4_s as _PARAM1_',
    'Smoothly animates a perspective 3D layer camera field of view in degrees (1–179).',
    'Action',
    [
      ident('Name', 'Tween identifier', IDENT_CAM, '"cam_fov"'),
      num('FOV', 'Target field of view in degrees', '45'),
      easingParam(),
      num('Duration', 'Duration in seconds (0 = instant cut)', '1.0'),
      layer(),
    ],
    `T3D.tweenCameraFOV(
  runtimeScene,
  eventsFunctionContext.getArgument("Name"),
  eventsFunctionContext.getArgument("Layer"),
  eventsFunctionContext.getArgument("FOV"),
  eventsFunctionContext.getArgument("Easing"),
  eventsFunctionContext.getArgument("Duration")
);\n`,
    { group: G_CAM }),

  freeFn('TweenCameraTransform3D', 'Tween 3D camera full shot (Position + Rotation + FOV)',
    'Tween 3D camera shot to (_PARAM2_, _PARAM3_, _PARAM4_), rot (_PARAM5_, _PARAM6_, _PARAM7_)° with easing _PARAM8_ over _PARAM9_s as _PARAM1_',
    'Tweens 3D camera position, SLERP orientation, and optionally FOV (TargetFOV = 0 keeps current FOV) in a single shot.',
    'Action',
    [
      ident('Name', 'Tween identifier', IDENT_CAM, '"cam_shot"'),
      num('X', 'Target X position', '0'),
      num('Y', 'Target Y position', '0'),
      num('Z', 'Target Z position', '200'),
      num('RotX', 'Target X rotation in degrees', '0'),
      num('RotY', 'Target Y rotation in degrees', '0'),
      num('RotZ', 'Target Z rotation in degrees', '0'),
      easingParam(),
      num('Duration', 'Duration in seconds (0 = instant cut)', '1.0'),
      num('TargetFOV', 'Target FOV in degrees (0 = keep current FOV)', '0', true),
      layer(),
    ],
    `T3D.tweenCameraTransform(
  runtimeScene,
  eventsFunctionContext.getArgument("Name"),
  eventsFunctionContext.getArgument("Layer"),
  eventsFunctionContext.getArgument("X"),
  eventsFunctionContext.getArgument("Y"),
  eventsFunctionContext.getArgument("Z"),
  eventsFunctionContext.getArgument("RotX"),
  eventsFunctionContext.getArgument("RotY"),
  eventsFunctionContext.getArgument("RotZ"),
  eventsFunctionContext.getArgument("TargetFOV"),
  eventsFunctionContext.getArgument("Easing"),
  eventsFunctionContext.getArgument("Duration")
);\n`,
    { group: G_CAM }),

  freeFn('TweenCameraLookAtPosition3D', 'Tween 3D camera to look at a 3D position',
    'Tween 3D camera to look at (_PARAM2_, _PARAM3_, _PARAM4_) with easing _PARAM5_ over _PARAM6_s as _PARAM1_',
    'Smoothly rotates the 3D camera (SLERP) to face a 3D point. Composes cleanly with concurrent camera position or path tweens.',
    'Action',
    [
      ident('Name', 'Tween identifier', IDENT_CAM, '"cam_look"'),
      num('TargetX', 'Target X position', '0'),
      num('TargetY', 'Target Y position', '0'),
      num('TargetZ', 'Target Z position', '0'),
      easingParam(),
      num('Duration', 'Duration in seconds (0 = instant cut)', '1.0'),
      num('Roll', 'Optional Dutch roll angle in degrees', '0', true),
      layer(),
    ],
    `T3D.tweenCameraLookAtPosition(
  runtimeScene,
  eventsFunctionContext.getArgument("Name"),
  eventsFunctionContext.getArgument("Layer"),
  eventsFunctionContext.getArgument("TargetX"),
  eventsFunctionContext.getArgument("TargetY"),
  eventsFunctionContext.getArgument("TargetZ"),
  false,
  eventsFunctionContext.getArgument("Roll"),
  eventsFunctionContext.getArgument("Easing"),
  eventsFunctionContext.getArgument("Duration")
);\n`,
    { group: G_CAM }),

  freeFn('TweenCameraLookAtObject3D', 'Tween 3D camera to look at a 3D object',
    'Tween 3D camera to look at _PARAM2_ with easing _PARAM3_ over _PARAM4_s as _PARAM1_',
    'Smoothly rotates the 3D camera (SLERP) to look at a 3D object center plus optional OffsetZ (e.g. head height).',
    'Action',
    [
      ident('Name', 'Tween identifier', IDENT_CAM, '"cam_look"'),
      objList('Target', '3D object to look at'),
      easingParam(),
      num('Duration', 'Duration in seconds (0 = instant cut)', '1.0'),
      num('OffsetZ', 'Offset Z added to target center (e.g. head height)', '0', true),
      num('Roll', 'Optional Dutch roll angle in degrees', '0', true),
      bool('TrackObject', 'Keep tracking the object if it moves during the tween', 'yes', true),
      layer(),
    ],
    `const __targets = eventsFunctionContext.getObjects("Target");
const target = __targets.length ? __targets[0] : null;
if (!target) return;
T3D.tweenCameraLookAtObject(
  runtimeScene,
  eventsFunctionContext.getArgument("Name"),
  eventsFunctionContext.getArgument("Layer"),
  target,
  0,
  0,
  eventsFunctionContext.getArgument("OffsetZ"),
  false,
  eventsFunctionContext.getArgument("Roll"),
  eventsFunctionContext.getArgument("TrackObject"),
  eventsFunctionContext.getArgument("Easing"),
  eventsFunctionContext.getArgument("Duration")
);\n`,
    { group: G_CAM }),

  freeFn('OrbitCameraAroundPosition3D', 'Orbit 3D camera around a 3D position',
    'Orbit 3D camera around (_PARAM2_, _PARAM3_, _PARAM4_) by _PARAM5_° with easing _PARAM6_ over _PARAM7_s as _PARAM1_',
    'Arcs the 3D camera smoothly in spherical coordinates around a 3D point while keeping the target centered.',
    'Action',
    [
      ident('Name', 'Tween identifier', IDENT_CAM, '"cam_orbit"'),
      num('CenterX', 'Orbit center X', '0'),
      num('CenterY', 'Orbit center Y', '0'),
      num('CenterZ', 'Orbit center Z', '0'),
      num('Azimuth', 'Horizontal orbit angle delta in degrees', '45'),
      easingParam(),
      num('Duration', 'Duration in seconds', '1.5'),
      num('Distance', 'Optional distance delta (0 keeps current radius)', '0', true),
      num('Elevation', 'Optional vertical elevation delta in degrees', '0', true),
      layer(),
    ],
    `T3D.orbitCameraAroundPosition(
  runtimeScene,
  eventsFunctionContext.getArgument("Name"),
  eventsFunctionContext.getArgument("Layer"),
  eventsFunctionContext.getArgument("CenterX"),
  eventsFunctionContext.getArgument("CenterY"),
  eventsFunctionContext.getArgument("CenterZ"),
  'Relative (By delta)',
  eventsFunctionContext.getArgument("Distance"),
  eventsFunctionContext.getArgument("Azimuth"),
  eventsFunctionContext.getArgument("Elevation"),
  0,
  eventsFunctionContext.getArgument("Easing"),
  eventsFunctionContext.getArgument("Duration")
);\n`,
    { group: G_CAM }),

  freeFn('OrbitCameraAroundObject3D', 'Orbit 3D camera around a 3D object',
    'Orbit 3D camera around _PARAM2_ by _PARAM3_° with easing _PARAM4_ over _PARAM5_s as _PARAM1_',
    'Arcs the 3D camera smoothly around a 3D object center + optional OffsetZ while keeping it framed.',
    'Action',
    [
      ident('Name', 'Tween identifier', IDENT_CAM, '"cam_orbit"'),
      objList('Target', '3D object to orbit around'),
      num('Azimuth', 'Horizontal orbit angle delta in degrees', '45'),
      easingParam(),
      num('Duration', 'Duration in seconds', '1.5'),
      num('Distance', 'Optional distance delta (0 keeps current radius)', '0', true),
      num('Elevation', 'Optional vertical elevation delta in degrees', '0', true),
      num('OffsetZ', 'Offset Z added to object center (e.g. head height)', '0', true),
      layer(),
    ],
    `const __targets = eventsFunctionContext.getObjects("Target");
const target = __targets.length ? __targets[0] : null;
if (!target) return;
T3D.orbitCameraAroundObject(
  runtimeScene,
  eventsFunctionContext.getArgument("Name"),
  eventsFunctionContext.getArgument("Layer"),
  target,
  0,
  0,
  eventsFunctionContext.getArgument("OffsetZ"),
  'Relative (By delta)',
  eventsFunctionContext.getArgument("Distance"),
  eventsFunctionContext.getArgument("Azimuth"),
  eventsFunctionContext.getArgument("Elevation"),
  0,
  true,
  eventsFunctionContext.getArgument("Easing"),
  eventsFunctionContext.getArgument("Duration")
);\n`,
    { group: G_CAM }),

  freeFn('PushCameraForward3D', 'Push / dolly 3D camera forward',
    'Push 3D camera forward by _PARAM2_ with easing _PARAM3_ over _PARAM4_s as _PARAM1_',
    'Smoothly dollies the 3D camera forward (or backward with negative Distance) along its current viewing direction.',
    'Action',
    [
      ident('Name', 'Tween identifier', IDENT_CAM, '"cam_push"'),
      num('Distance', 'Distance to push forward (negative pulls back)', '100'),
      easingParam(),
      num('Duration', 'Duration in seconds', '1.0'),
      layer(),
    ],
    `T3D.pushCameraForward(
  runtimeScene,
  eventsFunctionContext.getArgument("Name"),
  eventsFunctionContext.getArgument("Layer"),
  eventsFunctionContext.getArgument("Distance"),
  eventsFunctionContext.getArgument("Easing"),
  eventsFunctionContext.getArgument("Duration")
);\n`,
    { group: G_CAM }),

  /* ---- 3D Paths (Splines) ---- */

  freeFn('ClearPath3D', 'Clear a 3D path',
    'Clear 3D path _PARAM1_',
    'Removes all explicit waypoints from a named 3D spline path.',
    'Action',
    [ident('PathName', '3D path name', IDENT_PATH, '"dolly_path"')],
    `T3D.clearPath(runtimeScene, eventsFunctionContext.getArgument("PathName"));\n`,
    { group: G_PATH }),

  freeFn('AddPathPoint3D', 'Add a 3D point to a path',
    'Add point (_PARAM2_, _PARAM3_, _PARAM4_) to 3D path _PARAM1_',
    'Appends a 3D coordinate waypoint to a named Centripetal Catmull-Rom spline path.',
    'Action',
    [
      ident('PathName', '3D path name', IDENT_PATH, '"dolly_path"'),
      num('X', 'Waypoint X', '0'),
      num('Y', 'Waypoint Y', '0'),
      num('Z', 'Waypoint Z', '0'),
    ],
    `T3D.addPathPoint(
  runtimeScene,
  eventsFunctionContext.getArgument("PathName"),
  eventsFunctionContext.getArgument("X"),
  eventsFunctionContext.getArgument("Y"),
  eventsFunctionContext.getArgument("Z")
);\n`,
    { group: G_PATH }),

  freeFn('AddPathObjectPoint3D', 'Add an object position to a 3D path',
    'Add position of _PARAM2_ to 3D path _PARAM1_',
    'Appends a 3D object center position (+ optional Z offset) as a waypoint on a named 3D path.',
    'Action',
    [
      ident('PathName', '3D path name', IDENT_PATH, '"dolly_path"'),
      objList('Object', 'Waypoint marker object'),
      num('OffsetZ', 'Optional Z offset', '0', true),
    ],
    `const __pts = eventsFunctionContext.getObjects("Object");
const obj = __pts.length ? __pts[0] : null;
if (!obj) return;
T3D.addPathObjectPoint(
  runtimeScene,
  eventsFunctionContext.getArgument("PathName"),
  obj,
  eventsFunctionContext.getArgument("OffsetZ")
);\n`,
    { group: G_PATH }),

  freeFn('LoadPathFromJSON3D', 'Load a 3D path from JSON',
    'Load 3D path _PARAM1_ from JSON _PARAM2_',
    'Replaces a named 3D path from a JSON array of [[x,y,z], ...] or [{"x":...,"y":...,"z":...}, ...].',
    'Action',
    [
      ident('PathName', '3D path name', IDENT_PATH, '"dolly_path"'),
      str('JSON', 'JSON array of 3D points', '"[[0,0,100],[200,100,150],[400,0,120]]"'),
    ],
    `T3D.loadPathFromJSON(
  runtimeScene,
  eventsFunctionContext.getArgument("PathName"),
  eventsFunctionContext.getArgument("JSON")
);\n`,
    { group: G_PATH }),

  freeFn('RebuildPathFromWaypoints3D', 'Rebuild 3D path from PathWaypoint3D objects',
    'Rebuild 3D path _PARAM1_ from PathWaypoint3D objects',
    'Collects all PathWaypoint3D objects with matching PathName, sorts them by Order, and snapshots them into the named 3D path.',
    'Action',
    [ident('PathName', '3D path name', IDENT_PATH, '"dolly_path"')],
    `T3D.rebuildPathFromWaypoints(runtimeScene, eventsFunctionContext.getArgument("PathName"));\n`,
    { group: G_PATH }),

  freeFn('ShowPathGuide3D', 'Show 3D path guide line',
    'Show 3D guide line for path _PARAM1_',
    'Displays a visible 3D spline track and waypoint nodes in the 3D scene for the named path (open or closed cycle).',
    'Action',
    [
      ident('PathName', '3D path name', IDENT_PATH, '"dolly_path"'),
      bool('Closed', 'Close the guide line into a loop/cycle', 'no', true),
      str('Color', 'Guide line color ("R;G;B" or "#RRGGBB")', '"60;235;120"', true),
      num('Thickness', '3D guide tube radius in scene units', '2.2', true),
      layer(),
    ],
    `T3D.setPathGuideVisible(
  runtimeScene,
  eventsFunctionContext.getArgument("PathName"),
  true,
  eventsFunctionContext.getArgument("Closed"),
  eventsFunctionContext.getArgument("Color"),
  eventsFunctionContext.getArgument("Thickness"),
  eventsFunctionContext.getArgument("Layer")
);\n`,
    { group: G_PATH }),

  freeFn('HidePathGuide3D', 'Hide 3D path guide line',
    'Hide 3D guide line for path _PARAM1_',
    'Hides and disposes the visible 3D spline guide line for the named path.',
    'Action',
    [ident('PathName', '3D path name', IDENT_PATH, '"dolly_path"')],
    `T3D.setPathGuideVisible(runtimeScene, eventsFunctionContext.getArgument("PathName"), false);\n`,
    { group: G_PATH }),

  freeFn('TogglePathGuide3D', 'Toggle 3D path guide line',
    'Toggle 3D guide line for path _PARAM1_',
    'Toggles the visible 3D spline guide line on or off for the named path.',
    'Action',
    [
      ident('PathName', '3D path name', IDENT_PATH, '"dolly_path"'),
      bool('Closed', 'Close the guide line into a loop/cycle', 'no', true),
      str('Color', 'Guide line color ("R;G;B" or "#RRGGBB")', '"60;235;120"', true),
      num('Thickness', '3D guide tube radius in scene units', '2.2', true),
      layer(),
    ],
    `T3D.togglePathGuide(
  runtimeScene,
  eventsFunctionContext.getArgument("PathName"),
  eventsFunctionContext.getArgument("Closed"),
  eventsFunctionContext.getArgument("Color"),
  eventsFunctionContext.getArgument("Thickness"),
  eventsFunctionContext.getArgument("Layer")
);\n`,
    { group: G_PATH }),

  freeFn('SetAllPathGuidesVisible3D', 'Show or hide all 3D path guide lines',
    'Show all 3D path guide lines: _PARAM1_',
    'Turns all 3D path guide lines in the scene (waypoint paths and script paths) on or off together.',
    'Action',
    [bool('Visible', 'Show all path guide lines', 'yes')],
    `T3D.setAllPathGuidesVisible(runtimeScene, eventsFunctionContext.getArgument("Visible"));\n`,
    { group: G_PATH }),

  freeFn('PathGuideIsVisible3D', '3D path guide line is visible',
    '3D guide line for path _PARAM1_ is visible',
    'Returns true if the 3D spline guide line for the named path is currently visible.',
    'Condition',
    [ident('PathName', '3D path name', IDENT_PATH, '"dolly_path"')],
    `eventsFunctionContext.returnValue = T3D.pathGuideIsVisible(runtimeScene, eventsFunctionContext.getArgument("PathName"));\n`,
    { group: G_PATH }),

  freeFn('TweenCameraAlongPath3D', 'Tween 3D camera along a 3D path',
    'Move 3D camera along path _PARAM2_ with easing _PARAM3_ over _PARAM4_s as _PARAM1_',
    'Smoothly moves the 3D camera at constant arc-length speed along a 3D spline path (from explicit points, SplineTrack3D, or PathWaypoint3D objects).',
    'Action',
    [
      ident('Name', 'Tween identifier', IDENT_CAM, '"cam_path"'),
      ident('PathName', '3D path name', IDENT_PATH, '"dolly_path"'),
      easingParam(),
      num('Duration', 'Duration in seconds', '2.0'),
      bool('FollowTangent', 'Rotate camera along the curve tangent', 'yes', true),
      bool('Closed', 'Loop smoothly back to the first point', 'no', true),
      layer(),
      num('DistanceOffset', 'Arc-length offset along the path in world units (e.g. -50 to start behind)', '0', true),
      num('FractionOffset', 'Fractional offset along the path (0.25 = 25% ahead, -0.25 = 25% behind)', '0', true),
      bool('Reverse', 'Travel backward along the path (1 to 0 instead of 0 to 1)', 'no', true),
    ],
    `const __rev = !!eventsFunctionContext.getArgument("Reverse");
T3D.tweenCameraAlongPath(
  runtimeScene,
  eventsFunctionContext.getArgument("Name"),
  eventsFunctionContext.getArgument("Layer"),
  eventsFunctionContext.getArgument("PathName"),
  eventsFunctionContext.getArgument("Closed"),
  eventsFunctionContext.getArgument("FollowTangent"),
  __rev ? 1 : 0,
  __rev ? 0 : 1,
  eventsFunctionContext.getArgument("Easing"),
  eventsFunctionContext.getArgument("Duration"),
  eventsFunctionContext.getArgument("DistanceOffset"),
  eventsFunctionContext.getArgument("FractionOffset")
);\n`,
    { group: G_PATH }),

  freeFn('TweenCameraAlongPathLookingAtObject3D', 'Tween 3D camera along a 3D path looking at an object',
    'Move 3D camera along path _PARAM2_ looking at _PARAM3_ with easing _PARAM4_ over _PARAM5_s as _PARAM1_',
    'Moves the 3D camera at constant speed along a 3D spline path while keeping it aimed at a 3D object.',
    'Action',
    [
      ident('Name', 'Tween identifier', IDENT_CAM, '"cam_dolly"'),
      ident('PathName', '3D path name', IDENT_PATH, '"dolly_path"'),
      objList('Target', '3D object to look at while moving'),
      easingParam(),
      num('Duration', 'Duration in seconds', '2.0'),
      num('OffsetZ', 'Offset Z added to target center (e.g. head height)', '0', true),
      bool('Closed', 'Loop the spline path', 'no', true),
      layer(),
      num('DistanceOffset', 'Arc-length offset along the path in world units (e.g. -50 to start behind)', '0', true),
      num('FractionOffset', 'Fractional offset along the path (0.25 = 25% ahead, -0.25 = 25% behind)', '0', true),
      bool('Reverse', 'Travel backward along the path (1 to 0 instead of 0 to 1)', 'no', true),
    ],
    `const __targets = eventsFunctionContext.getObjects("Target");
const target = __targets.length ? __targets[0] : null;
if (!target) return;
const __rev = !!eventsFunctionContext.getArgument("Reverse");
T3D.tweenCameraAlongPathLookingAtObject(
  runtimeScene,
  eventsFunctionContext.getArgument("Name"),
  eventsFunctionContext.getArgument("Layer"),
  eventsFunctionContext.getArgument("PathName"),
  target,
  0,
  0,
  eventsFunctionContext.getArgument("OffsetZ"),
  eventsFunctionContext.getArgument("Closed"),
  true,
  eventsFunctionContext.getArgument("Easing"),
  eventsFunctionContext.getArgument("Duration"),
  __rev ? 1 : 0,
  __rev ? 0 : 1,
  eventsFunctionContext.getArgument("DistanceOffset"),
  eventsFunctionContext.getArgument("FractionOffset")
);\n`,
    { group: G_PATH }),

  freeFn('SetCameraPositionOnPath3D', 'Place 3D camera on a 3D path',
    'Place 3D camera on path _PARAM1_ at progress _PARAM2_',
    'Immediately places the 3D camera at a normalized progress (0 to 1) plus optional world-unit distance offset along a named 3D path.',
    'Action',
    [
      ident('PathName', '3D path name', IDENT_PATH, '"dolly_path"'),
      num('Progress', 'Normalized progress along the path (0 = start, 1 = end; wraps on closed loops)', '0'),
      num('DistanceOffset', 'Arc-length offset in world units added to Progress (e.g. -50)', '0', true),
      bool('FollowTangent', 'Rotate camera along the curve tangent', 'yes', true),
      bool('Closed', 'Wrap around as a closed loop (auto-synced for SplineTrack3D)', 'no', true),
      layer(),
    ],
    `T3D.setCameraPositionOnPath(
  runtimeScene,
  eventsFunctionContext.getArgument("Layer"),
  eventsFunctionContext.getArgument("PathName"),
  eventsFunctionContext.getArgument("Progress"),
  eventsFunctionContext.getArgument("DistanceOffset"),
  eventsFunctionContext.getArgument("FollowTangent"),
  eventsFunctionContext.getArgument("Closed")
);\n`,
    { group: G_PATH }),

  freeFn('PathPointCount3D', '3D path waypoint count', '',
    'Returns the number of control points currently in a named 3D path (explicit points or PathWaypoint3D objects).',
    'Expression',
    [ident('PathName', '3D path name', IDENT_PATH, '"dolly_path"')],
    `eventsFunctionContext.returnValue = T3D.getPathPointCount(runtimeScene, eventsFunctionContext.getArgument("PathName"));\n`,
    { group: G_PATH, expressionType: 'number' }),

  freeFn('PathLength3D', '3D path arc length', '',
    'Returns the total arc length of a named 3D spline path in world units.',
    'Expression',
    [ident('PathName', '3D path name', IDENT_PATH, '"dolly_path"'), bool('Closed', 'Measure as a closed loop', 'no', true)],
    `eventsFunctionContext.returnValue = T3D.getPathLength(runtimeScene, eventsFunctionContext.getArgument("PathName"), eventsFunctionContext.getArgument("Closed"));\n`,
    { group: G_PATH, expressionType: 'number' }),

  /* ---- 3D Camera Tween Control ---- */

  freeFn('AwaitCameraTween3D', 'Wait until 3D camera tween finishes',
    'Wait until 3D camera tween _PARAM1_ finishes',
    'Pauses subsequent actions in this event until the named 3D camera tween completes or is stopped.',
    'Action',
    [ident('Name', 'Tween identifier', IDENT_CAM, '"cam_shot"')],
    `T3D.awaitCameraTween(runtimeScene, eventsFunctionContext.getArgument("Name"), __t3dTask);\n`,
    { group: G_CAM_CTRL, async: true }),

  freeFn('PauseCameraTween3D', 'Pause 3D camera tween',
    'Pause 3D camera tween _PARAM1_',
    'Pauses an active 3D camera tween.',
    'Action',
    [ident('Name', 'Tween identifier', IDENT_CAM, '"cam_shot"')],
    `T3D.pauseCameraTween(runtimeScene, eventsFunctionContext.getArgument("Name"));\n`,
    { group: G_CAM_CTRL }),

  freeFn('ResumeCameraTween3D', 'Resume 3D camera tween',
    'Resume 3D camera tween _PARAM1_',
    'Resumes a paused 3D camera tween.',
    'Action',
    [ident('Name', 'Tween identifier', IDENT_CAM, '"cam_shot"')],
    `T3D.resumeCameraTween(runtimeScene, eventsFunctionContext.getArgument("Name"));\n`,
    { group: G_CAM_CTRL }),

  freeFn('StopCameraTween3D', 'Stop 3D camera tween',
    'Stop 3D camera tween _PARAM1_',
    'Stops a 3D camera tween and marks it finished, optionally jumping to its target pose.',
    'Action',
    [
      ident('Name', 'Tween identifier', IDENT_CAM, '"cam_shot"'),
      bool('JumpToEnd', 'Snap to the end pose when stopping', 'no', true),
    ],
    `T3D.stopCameraTween(runtimeScene, eventsFunctionContext.getArgument("Name"), eventsFunctionContext.getArgument("JumpToEnd"));\n`,
    { group: G_CAM_CTRL }),

  freeFn('RemoveCameraTween3D', 'Remove 3D camera tween',
    'Remove 3D camera tween _PARAM1_',
    'Removes a 3D camera tween from the scene.',
    'Action',
    [ident('Name', 'Tween identifier', IDENT_CAM, '"cam_shot"')],
    `T3D.removeCameraTween(runtimeScene, eventsFunctionContext.getArgument("Name"));\n`,
    { group: G_CAM_CTRL }),

  freeFn('PauseAllCameraTweens3D', 'Pause all 3D camera tweens',
    'Pause all 3D camera tweens',
    'Pauses all active 3D camera tweens (or only those on a specific non-empty Layer).',
    'Action',
    [layer('Layer', 'Optional layer filter (leave empty for ALL layers)', true)],
    `T3D.pauseAllCameraTweens(runtimeScene, eventsFunctionContext.getArgument("Layer"));\n`,
    { group: G_CAM_CTRL }),

  freeFn('ResumeAllCameraTweens3D', 'Resume all 3D camera tweens',
    'Resume all 3D camera tweens',
    'Resumes all paused 3D camera tweens (or only those on a specific non-empty Layer).',
    'Action',
    [layer('Layer', 'Optional layer filter (leave empty for ALL layers)', true)],
    `T3D.resumeAllCameraTweens(runtimeScene, eventsFunctionContext.getArgument("Layer"));\n`,
    { group: G_CAM_CTRL }),

  freeFn('StopAllCameraTweens3D', 'Stop all 3D camera tweens',
    'Stop all 3D camera tweens',
    'Stops every running 3D camera tween across all layers in the scene.',
    'Action',
    [bool('JumpToEnd', 'Snap each tween to its end pose', 'no', true)],
    `T3D.stopAllCameraTweens(runtimeScene, eventsFunctionContext.getArgument("JumpToEnd"));\n`,
    { group: G_CAM_CTRL }),

  freeFn('RemoveAllCameraTweens3D', 'Remove all 3D camera tweens',
    'Remove all 3D camera tweens',
    'Removes every 3D camera tween from all layers in the scene.',
    'Action',
    [],
    `T3D.removeAllCameraTweens(runtimeScene);\n`,
    { group: G_CAM_CTRL }),

  freeFn('StopAllCameraTweensOnLayer3D', 'Stop all 3D camera tweens on a layer',
    'Stop all 3D camera tweens on layer _PARAM1_',
    'Stops every 3D camera tween targeting the specified layer.',
    'Action',
    [
      layer('Layer', 'Target 3D layer (use StopAllCameraTweens3D for all layers)', false),
      bool('JumpToEnd', 'Snap each tween to its end pose', 'no', true),
    ],
    `T3D.stopAllCameraTweensOnLayer(runtimeScene, eventsFunctionContext.getArgument("Layer"), eventsFunctionContext.getArgument("JumpToEnd"));\n`,
    { group: G_CAM_CTRL }),

  freeFn('RemoveAllCameraTweensOnLayer3D', 'Remove all 3D camera tweens on a layer',
    'Remove all 3D camera tweens on layer _PARAM1_',
    'Removes every 3D camera tween targeting the specified layer.',
    'Action',
    [layer('Layer', 'Target 3D layer (use RemoveAllCameraTweens3D for all layers)', false)],
    `T3D.removeAllCameraTweensOnLayer(runtimeScene, eventsFunctionContext.getArgument("Layer"));\n`,
    { group: G_CAM_CTRL }),

  freeFn('CameraTweenExists3D', '3D camera tween exists',
    '3D camera tween _PARAM1_ exists',
    'Returns true if a 3D camera tween with the given name exists in the scene.',
    'Condition',
    [ident('Name', 'Tween identifier', IDENT_CAM, '"cam_shot"')],
    `eventsFunctionContext.returnValue = T3D.cameraTweenExists(runtimeScene, eventsFunctionContext.getArgument("Name"));\n`,
    { group: G_CAM_CTRL }),

  freeFn('CameraTweenIsPlaying3D', '3D camera tween is playing',
    '3D camera tween _PARAM1_ is playing',
    'Returns true if the named 3D camera tween is currently running (not paused or finished).',
    'Condition',
    [ident('Name', 'Tween identifier', IDENT_CAM, '"cam_shot"')],
    `eventsFunctionContext.returnValue = T3D.cameraTweenIsPlaying(runtimeScene, eventsFunctionContext.getArgument("Name"));\n`,
    { group: G_CAM_CTRL }),

  freeFn('AnyCameraTweenIsPlaying3D', 'Any 3D camera tween is playing',
    'Any 3D camera tween is playing',
    'Returns true if at least one 3D camera tween is currently playing in the scene.',
    'Condition',
    [],
    `eventsFunctionContext.returnValue = T3D.anyCameraTweenIsPlaying(runtimeScene);\n`,
    { group: G_CAM_CTRL }),

  freeFn('CameraTweenHasFinished3D', '3D camera tween has finished',
    '3D camera tween _PARAM1_ has finished playing',
    'Returns true once the named 3D camera tween has completed.',
    'Condition',
    [ident('Name', 'Tween identifier', IDENT_CAM, '"cam_shot"')],
    `eventsFunctionContext.returnValue = T3D.cameraTweenHasFinished(runtimeScene, eventsFunctionContext.getArgument("Name"));\n`,
    { group: G_CAM_CTRL }),

  freeFn('CameraTweenProgress3D', '3D camera tween progress',
    'the progress of 3D camera tween _PARAM1_',
    'Returns the raw normalized time progress (0 to 1) of a named 3D camera tween.',
    'ExpressionAndCondition',
    [ident('Name', 'Tween identifier', IDENT_CAM, '"cam_shot"')],
    `eventsFunctionContext.returnValue = T3D.cameraTweenProgress(runtimeScene, eventsFunctionContext.getArgument("Name"));\n`,
    { group: G_CAM_CTRL, expressionType: 'number' }),

  freeFn('CameraTweenEasedProgress3D', '3D camera tween eased progress', '',
    'Returns the eased progress value of a named 3D camera tween.',
    'Expression',
    [ident('Name', 'Tween identifier', IDENT_CAM, '"cam_shot"')],
    `eventsFunctionContext.returnValue = T3D.cameraTweenEasedProgress(runtimeScene, eventsFunctionContext.getArgument("Name"));\n`,
    { group: G_CAM_CTRL, expressionType: 'number' }),

  freeFn('Ease3D', 'Ease between two values (3D)', '',
    'Interpolates between two numbers using any Tween3D easing name or "cubic-bezier(x1,y1,x2,y2)" string.',
    'Expression',
    [easingParam(), num('From', 'Start value', '0'), num('To', 'End value', '1'), num('Progress', 'Normalized progress (0 to 1)', '0.5')],
    `eventsFunctionContext.returnValue = T3D.easeValue(
  eventsFunctionContext.getArgument("Easing"),
  eventsFunctionContext.getArgument("From"),
  eventsFunctionContext.getArgument("To"),
  eventsFunctionContext.getArgument("Progress")
);\n`,
    { group: G_CAM_CTRL, expressionType: 'number' }),
];

/* ------------------------------------------------------------- Behavior 1: Tween3D */

const G_OBJ_POS = 'Position';
const G_OBJ_ROT = 'Rotation';
const G_OBJ_SCALE = 'Scale';
const G_OBJ_SIZE = 'Size';
const G_OBJ_MATCH = 'Transform';
const G_OBJ_CTRL = 'Tween Control';

const BEHAVIOR_OPTIONS = `{
  timeScale: behavior._getTimeScale ? behavior._getTimeScale() : 1
}`;

const behaviorLifecycle = [
  {
    name: 'onCreated',
    fullName: 'onCreated',
    description: '',
    functionType: 'Action',
    private: true,
    parameters: makeOB(BEHAVIOR_TYPE),
    events: ev(`${runtime}
const __t3dObjects = eventsFunctionContext.getObjects("Object");
const object = __t3dObjects.length ? __t3dObjects[0] : null;
if (!object) return;
const behavior = object.getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));
if (!behavior) return;
if (!${NS}) return;
${NS}.initBehavior(object, behavior, ${BEHAVIOR_OPTIONS});
`),
  },
  lifecycleHook(BEHAVIOR_TYPE, 'doStepPreEvents', `${NS}.stepBehavior(runtimeScene, object, behavior);`),
  lifecycleHook(BEHAVIOR_TYPE, 'onActivate', `${NS}.onActivateBehavior(behavior);`),
  lifecycleHook(BEHAVIOR_TYPE, 'onDeActivate', `${NS}.onDeActivateBehavior(behavior);`),
  lifecycleHook(BEHAVIOR_TYPE, 'onDestroy', `${NS}.disposeBehavior(behavior);`),
];

const behaviorFunctions = [
  ...behaviorLifecycle,

  /* ---- 3D Object Tweens ---- */

  fn('TweenPosition3D', 'Tween 3D position (X, Y, Z)',
    'Tween 3D position of _PARAM0_ to (_PARAM3_, _PARAM4_, _PARAM5_) with easing _PARAM6_ over _PARAM7_s as _PARAM2_',
    'Smoothly animates a 3D object X, Y, and Z position in one action.',
    'Action',
    [
      ident('Name', 'Tween identifier', IDENT_OBJ, '"move3d"'),
      num('X', 'Target X position', '0'),
      num('Y', 'Target Y position', '0'),
      num('Z', 'Target Z position', '0'),
      easingParam(),
      num('Duration', 'Duration in seconds', '1.0'),
      bool('DestroyOnFinish', 'Destroy this object when the tween finishes', 'no', true),
    ],
    `T3D.tweenObjectPosition(
  runtimeScene, object, behavior,
  eventsFunctionContext.getArgument("Name"),
  eventsFunctionContext.getArgument("X"),
  eventsFunctionContext.getArgument("Y"),
  eventsFunctionContext.getArgument("Z"),
  eventsFunctionContext.getArgument("Easing"),
  eventsFunctionContext.getArgument("Duration"),
  eventsFunctionContext.getArgument("DestroyOnFinish")
);\n`,
    { group: G_OBJ_POS }),

  fn('TweenRotation3D', 'Tween 3D rotation (SLERP)',
    'Tween 3D rotation of _PARAM0_ to (_PARAM3_, _PARAM4_, _PARAM5_)° with easing _PARAM6_ over _PARAM7_s as _PARAM2_',
    'Smoothly rotates a 3D object to (RotX, RotY, RotZ) degrees along the shortest quaternion arc.',
    'Action',
    [
      ident('Name', 'Tween identifier', IDENT_OBJ, '"rot3d"'),
      num('RotX', 'Target X rotation in degrees', '0'),
      num('RotY', 'Target Y rotation in degrees', '0'),
      num('RotZ', 'Target Z rotation (Angle) in degrees', '0'),
      easingParam(),
      num('Duration', 'Duration in seconds', '1.0'),
      bool('DestroyOnFinish', 'Destroy this object when the tween finishes', 'no', true),
    ],
    `T3D.tweenObjectRotation(
  runtimeScene, object, behavior,
  eventsFunctionContext.getArgument("Name"),
  eventsFunctionContext.getArgument("RotX"),
  eventsFunctionContext.getArgument("RotY"),
  eventsFunctionContext.getArgument("RotZ"),
  eventsFunctionContext.getArgument("Easing"),
  eventsFunctionContext.getArgument("Duration"),
  eventsFunctionContext.getArgument("DestroyOnFinish")
);\n`,
    { group: G_OBJ_ROT }),

  fn('TweenUniformScale3D', 'Tween uniform 3D scale',
    'Tween uniform 3D scale of _PARAM0_ to _PARAM3_ with easing _PARAM4_ over _PARAM5_s as _PARAM2_',
    'Smoothly scales a 3D object uniformly on X, Y, and Z (exponential interpolation anchored at center by default).',
    'Action',
    [
      ident('Name', 'Tween identifier', IDENT_OBJ, '"scale3d"'),
      num('Scale', 'Target uniform scale (> 0)', '1'),
      easingParam(),
      num('Duration', 'Duration in seconds', '1.0'),
      bool('DestroyOnFinish', 'Destroy this object when the tween finishes', 'no', true),
      bool('ScaleFromCenter', 'Keep the object 3D center fixed while scaling', 'yes', true),
    ],
    `T3D.tweenObjectUniformScale(
  runtimeScene, object, behavior,
  eventsFunctionContext.getArgument("Name"),
  eventsFunctionContext.getArgument("Scale"),
  eventsFunctionContext.getArgument("Easing"),
  eventsFunctionContext.getArgument("Duration"),
  eventsFunctionContext.getArgument("DestroyOnFinish"),
  eventsFunctionContext.getArgument("ScaleFromCenter")
);\n`,
    { group: G_OBJ_SCALE }),

  fn('TweenScale3D', 'Tween 3D scale (X, Y, Z)',
    'Tween 3D scale of _PARAM0_ to (_PARAM3_, _PARAM4_, _PARAM5_) with easing _PARAM6_ over _PARAM7_s as _PARAM2_',
    'Smoothly animates a 3D object X, Y, and Z scale (exponential & center-anchored by default).',
    'Action',
    [
      ident('Name', 'Tween identifier', IDENT_OBJ, '"scale3d"'),
      num('ScaleX', 'Target X scale (> 0)', '1'),
      num('ScaleY', 'Target Y scale (> 0)', '1'),
      num('ScaleZ', 'Target Z scale (> 0)', '1'),
      easingParam(),
      num('Duration', 'Duration in seconds', '1.0'),
      bool('Exponential', 'Use exponential interpolation (more natural for scale)', 'yes', true),
      bool('ScaleFromCenter', 'Keep the object 3D center fixed while scaling', 'yes', true),
      bool('DestroyOnFinish', 'Destroy this object when the tween finishes', 'no', true),
    ],
    `T3D.tweenObjectScale(
  runtimeScene, object, behavior,
  eventsFunctionContext.getArgument("Name"),
  eventsFunctionContext.getArgument("ScaleX"),
  eventsFunctionContext.getArgument("ScaleY"),
  eventsFunctionContext.getArgument("ScaleZ"),
  eventsFunctionContext.getArgument("Easing"),
  eventsFunctionContext.getArgument("Duration"),
  eventsFunctionContext.getArgument("Exponential"),
  eventsFunctionContext.getArgument("ScaleFromCenter"),
  eventsFunctionContext.getArgument("DestroyOnFinish")
);\n`,
    { group: G_OBJ_SCALE }),

  fn('TweenSize3D', 'Tween 3D size (Width, Height, Depth)',
    'Tween 3D size of _PARAM0_ to (_PARAM3_, _PARAM4_, _PARAM5_) with easing _PARAM6_ over _PARAM7_s as _PARAM2_',
    'Smoothly animates a 3D object Width, Height, and Depth in pixels/world units.',
    'Action',
    [
      ident('Name', 'Tween identifier', IDENT_OBJ, '"size3d"'),
      num('Width', 'Target Width (> 0)', '100'),
      num('Height', 'Target Height (> 0)', '100'),
      num('Depth', 'Target Depth (> 0)', '100'),
      easingParam(),
      num('Duration', 'Duration in seconds', '1.0'),
      bool('DestroyOnFinish', 'Destroy this object when the tween finishes', 'no', true),
    ],
    `T3D.tweenObjectSize(
  runtimeScene, object, behavior,
  eventsFunctionContext.getArgument("Name"),
  eventsFunctionContext.getArgument("Width"),
  eventsFunctionContext.getArgument("Height"),
  eventsFunctionContext.getArgument("Depth"),
  eventsFunctionContext.getArgument("Easing"),
  eventsFunctionContext.getArgument("Duration"),
  eventsFunctionContext.getArgument("DestroyOnFinish")
);\n`,
    { group: G_OBJ_SIZE }),

  fn('TweenLookAtPosition3D', 'Tween 3D object to look at a 3D position',
    'Tween 3D rotation of _PARAM0_ to look at (_PARAM3_, _PARAM4_, _PARAM5_) with easing _PARAM6_ over _PARAM7_s as _PARAM2_',
    'Smoothly rotates a 3D object (SLERP) so its chosen local axis faces a 3D position.',
    'Action',
    [
      ident('Name', 'Tween identifier', IDENT_OBJ, '"look3d"'),
      num('TargetX', 'Target X position', '0'),
      num('TargetY', 'Target Y position', '0'),
      num('TargetZ', 'Target Z position', '0'),
      easingParam(),
      num('Duration', 'Duration in seconds', '1.0'),
      choice('ForwardAxis', 'Which local axis of this object should point at the target', AXES, '+X', true),
      bool('DestroyOnFinish', 'Destroy this object when the tween finishes', 'no', true),
    ],
    `T3D.tweenObjectLookAtPosition(
  runtimeScene, object, behavior,
  eventsFunctionContext.getArgument("Name"),
  eventsFunctionContext.getArgument("TargetX"),
  eventsFunctionContext.getArgument("TargetY"),
  eventsFunctionContext.getArgument("TargetZ"),
  eventsFunctionContext.getArgument("ForwardAxis"),
  eventsFunctionContext.getArgument("Easing"),
  eventsFunctionContext.getArgument("Duration"),
  eventsFunctionContext.getArgument("DestroyOnFinish")
);\n`,
    { group: G_OBJ_ROT }),

  fn('TweenLookAtObject3D', 'Tween 3D object to look at another 3D object',
    'Tween 3D rotation of _PARAM0_ to look at _PARAM3_ with easing _PARAM4_ over _PARAM5_s as _PARAM2_',
    'Smoothly rotates a 3D object (SLERP) to face another 3D object center + optional OffsetZ.',
    'Action',
    [
      ident('Name', 'Tween identifier', IDENT_OBJ, '"look3d"'),
      objList('Target', 'Target 3D object to look at'),
      easingParam(),
      num('Duration', 'Duration in seconds', '1.0'),
      num('OffsetZ', 'Offset Z added to target center', '0', true),
      choice('ForwardAxis', 'Which local axis of this object should point at the target', AXES, '+X', true),
      bool('DestroyOnFinish', 'Destroy this object when the tween finishes', 'no', true),
    ],
    `const __targets = eventsFunctionContext.getObjects("Target");
const target = __targets.length ? __targets[0] : null;
if (!target) return;
T3D.tweenObjectLookAtObject(
  runtimeScene, object, behavior,
  eventsFunctionContext.getArgument("Name"),
  target,
  0,
  0,
  eventsFunctionContext.getArgument("OffsetZ"),
  eventsFunctionContext.getArgument("ForwardAxis"),
  true,
  eventsFunctionContext.getArgument("Easing"),
  eventsFunctionContext.getArgument("Duration"),
  eventsFunctionContext.getArgument("DestroyOnFinish")
);\n`,
    { group: G_OBJ_ROT }),

  fn('TweenToObject3D', 'Tween 3D object to match another object',
    'Tween 3D transform of _PARAM0_ to match _PARAM3_ with easing _PARAM4_ over _PARAM5_s as _PARAM2_',
    'Smoothly interpolates a 3D object position, SLERP rotation, and scale to match a target 3D object.',
    'Action',
    [
      ident('Name', 'Tween identifier', IDENT_OBJ, '"match3d"'),
      objList('Target', 'Target 3D object to match'),
      easingParam(),
      num('Duration', 'Duration in seconds', '1.0'),
      bool('IncludePosition', 'Tween X, Y, Z position', 'yes', true),
      bool('IncludeRotation', 'Tween SLERP 3D rotation', 'yes', true),
      bool('IncludeScale', 'Tween X, Y, Z scale', 'yes', true),
      bool('DestroyOnFinish', 'Destroy this object when the tween finishes', 'no', true),
    ],
    `const __targets = eventsFunctionContext.getObjects("Target");
const target = __targets.length ? __targets[0] : null;
if (!target) return;
T3D.tweenObjectToObject(
  runtimeScene, object, behavior,
  eventsFunctionContext.getArgument("Name"),
  target,
  eventsFunctionContext.getArgument("IncludePosition"),
  eventsFunctionContext.getArgument("IncludeRotation"),
  eventsFunctionContext.getArgument("IncludeScale"),
  eventsFunctionContext.getArgument("Easing"),
  eventsFunctionContext.getArgument("Duration"),
  eventsFunctionContext.getArgument("DestroyOnFinish")
);\n`,
    { group: G_OBJ_MATCH }),

  fn('TweenAlongPath3D', 'Move 3D object along a 3D path',
    'Move _PARAM0_ along 3D path _PARAM3_ with easing _PARAM4_ over _PARAM5_s as _PARAM2_',
    'Smoothly moves a 3D object along a named Centripetal Catmull-Rom 3D path at constant arc-length speed.',
    'Action',
    [
      ident('Name', 'Tween identifier', IDENT_OBJ, '"path3d"'),
      ident('PathName', '3D path name', IDENT_PATH, '"dolly_path"'),
      easingParam(),
      num('Duration', 'Duration in seconds', '2.0'),
      bool('FollowPath', 'Orient the object along the path tangent', 'yes', true),
      choice('ForwardAxis', 'Local axis aligned with the path tangent when FollowPath is Yes', AXES, '+X', true),
      bool('Closed', 'Loop smoothly back to the first point', 'no', true),
      bool('DestroyOnFinish', 'Destroy this object when the tween finishes', 'no', true),
      bool('CenterOnPath', 'Align object center (instead of origin corner) onto the spline', 'yes', true),
      num('DistanceOffset', 'Arc-length offset along the path in world units (e.g. -50 for a trailing train car)', '0', true),
      num('FractionOffset', 'Fractional offset along the path (0.25 = 25% ahead, -0.25 = 25% behind)', '0', true),
      bool('Reverse', 'Travel backward along the path (1 to 0 instead of 0 to 1)', 'no', true),
    ],
    `const __rev = !!eventsFunctionContext.getArgument("Reverse");
T3D.tweenObjectAlongPath(
  runtimeScene, object, behavior,
  eventsFunctionContext.getArgument("Name"),
  eventsFunctionContext.getArgument("PathName"),
  eventsFunctionContext.getArgument("Closed"),
  eventsFunctionContext.getArgument("FollowPath"),
  eventsFunctionContext.getArgument("ForwardAxis"),
  __rev ? 1 : 0,
  __rev ? 0 : 1,
  eventsFunctionContext.getArgument("Easing"),
  eventsFunctionContext.getArgument("Duration"),
  eventsFunctionContext.getArgument("DestroyOnFinish"),
  eventsFunctionContext.getArgument("CenterOnPath"),
  eventsFunctionContext.getArgument("DistanceOffset"),
  eventsFunctionContext.getArgument("FractionOffset")
);\n`,
    { group: G_OBJ_POS }),

  fn('TweenAlongPathRange3D', 'Move 3D object along a 3D path range',
    'Move _PARAM0_ along 3D path _PARAM3_ from _PARAM4_ to _PARAM5_ with easing _PARAM6_ over _PARAM7_s as _PARAM2_',
    'Moves a 3D object along a custom start-to-end fraction range of a 3D spline path (supports partial segments, reverse ranges like 1 to 0, multi-lap loops like 0 to 3, and world-unit DistanceOffset).',
    'Action',
    [
      ident('Name', 'Tween identifier', IDENT_OBJ, '"path3d"'),
      ident('PathName', '3D path name', IDENT_PATH, '"dolly_path"'),
      num('StartFraction', 'Normalized start progress along the path (0 = start, 1 = end)', '0'),
      num('EndFraction', 'Normalized end progress along the path (e.g. 0.5, or 3 for 3 laps)', '1'),
      easingParam(),
      num('Duration', 'Duration in seconds', '2.0'),
      bool('FollowPath', 'Orient the object along the path tangent', 'yes', true),
      choice('ForwardAxis', 'Local axis aligned with the path tangent when FollowPath is Yes', AXES, '+X', true),
      bool('Closed', 'Loop smoothly back to the first point', 'no', true),
      bool('DestroyOnFinish', 'Destroy this object when the tween finishes', 'no', true),
      bool('CenterOnPath', 'Align object center (instead of origin corner) onto the spline', 'yes', true),
      num('DistanceOffset', 'Arc-length offset along the path in world units (e.g. -50 for a trailing train car)', '0', true),
    ],
    `T3D.tweenObjectAlongPath(
  runtimeScene, object, behavior,
  eventsFunctionContext.getArgument("Name"),
  eventsFunctionContext.getArgument("PathName"),
  eventsFunctionContext.getArgument("Closed"),
  eventsFunctionContext.getArgument("FollowPath"),
  eventsFunctionContext.getArgument("ForwardAxis"),
  eventsFunctionContext.getArgument("StartFraction"),
  eventsFunctionContext.getArgument("EndFraction"),
  eventsFunctionContext.getArgument("Easing"),
  eventsFunctionContext.getArgument("Duration"),
  eventsFunctionContext.getArgument("DestroyOnFinish"),
  eventsFunctionContext.getArgument("CenterOnPath"),
  eventsFunctionContext.getArgument("DistanceOffset"),
  0
);\n`,
    { group: G_OBJ_POS }),

  fn('SetPositionOnPath3D', 'Place 3D object on a 3D path',
    'Place _PARAM0_ on 3D path _PARAM2_ at progress _PARAM3_',
    'Immediately positions a 3D object along a named 3D path at Progress (0 to 1) plus optional world-unit DistanceOffset. Ideal for trains locked to a lead car progress or speed-driven conveyors.',
    'Action',
    [
      ident('PathName', '3D path name', IDENT_PATH, '"dolly_path"'),
      num('Progress', 'Normalized progress along the path (0 = start, 1 = end; wraps on closed loops)', '0'),
      num('DistanceOffset', 'Arc-length offset in world units added to Progress (e.g. -50 for a trailing train car)', '0', true),
      bool('FollowPath', 'Orient the object along the path tangent', 'yes', true),
      choice('ForwardAxis', 'Local axis aligned with the path tangent when FollowPath is Yes', AXES, '+X', true),
      bool('Closed', 'Wrap around as a closed loop (auto-synced for SplineTrack3D)', 'no', true),
      bool('CenterOnPath', 'Align object center (instead of origin corner) onto the spline', 'yes', true),
    ],
    `T3D.setObjectPositionOnPath(
  runtimeScene, object,
  eventsFunctionContext.getArgument("PathName"),
  eventsFunctionContext.getArgument("Progress"),
  eventsFunctionContext.getArgument("DistanceOffset"),
  eventsFunctionContext.getArgument("FollowPath"),
  eventsFunctionContext.getArgument("ForwardAxis"),
  eventsFunctionContext.getArgument("Closed"),
  eventsFunctionContext.getArgument("CenterOnPath")
);\n`,
    { group: G_OBJ_POS }),

  /* ---- Behavior Tween Control ---- */

  fn('AwaitTween3D', 'Wait until 3D tween finishes',
    'Wait until 3D tween _PARAM2_ on _PARAM0_ finishes',
    'Pauses subsequent actions in this event until the named 3D tween on this object completes or is stopped.',
    'Action',
    [ident('Name', 'Tween identifier', IDENT_OBJ, '"move3d"')],
    `T3D.awaitObjectTween(behavior, eventsFunctionContext.getArgument("Name"), __t3dTask);\n`,
    { group: G_OBJ_CTRL, async: true }),

  fn('PauseTween3D', 'Pause 3D tween',
    'Pause 3D tween _PARAM2_ on _PARAM0_',
    'Pauses an active 3D tween on this object.',
    'Action',
    [ident('Name', 'Tween identifier', IDENT_OBJ, '"move3d"')],
    `T3D.pauseObjectTween(behavior, eventsFunctionContext.getArgument("Name"));\n`,
    { group: G_OBJ_CTRL }),

  fn('ResumeTween3D', 'Resume 3D tween',
    'Resume 3D tween _PARAM2_ on _PARAM0_',
    'Resumes a paused 3D tween on this object.',
    'Action',
    [ident('Name', 'Tween identifier', IDENT_OBJ, '"move3d"')],
    `T3D.resumeObjectTween(behavior, eventsFunctionContext.getArgument("Name"));\n`,
    { group: G_OBJ_CTRL }),

  fn('StopTween3D', 'Stop 3D tween',
    'Stop 3D tween _PARAM2_ on _PARAM0_',
    'Stops a 3D tween on this object and marks it finished, optionally jumping to its target pose.',
    'Action',
    [
      ident('Name', 'Tween identifier', IDENT_OBJ, '"move3d"'),
      bool('JumpToEnd', 'Snap to the end pose when stopping', 'no', true),
    ],
    `T3D.stopObjectTween(behavior, eventsFunctionContext.getArgument("Name"), eventsFunctionContext.getArgument("JumpToEnd"));\n`,
    { group: G_OBJ_CTRL }),

  fn('RemoveTween3D', 'Remove 3D tween',
    'Remove 3D tween _PARAM2_ on _PARAM0_',
    'Removes a named 3D tween from this object.',
    'Action',
    [ident('Name', 'Tween identifier', IDENT_OBJ, '"move3d"')],
    `T3D.removeObjectTween(behavior, eventsFunctionContext.getArgument("Name"));\n`,
    { group: G_OBJ_CTRL }),

  fn('StopAllTweens3D', 'Stop all 3D tweens',
    'Stop all 3D tweens on _PARAM0_',
    'Stops every 3D tween running on this object.',
    'Action',
    [bool('JumpToEnd', 'Snap each tween to its end pose', 'no', true)],
    `T3D.stopAllObjectTweens(behavior, eventsFunctionContext.getArgument("JumpToEnd"));\n`,
    { group: G_OBJ_CTRL }),

  fn('RemoveAllTweens3D', 'Remove all 3D tweens',
    'Remove all 3D tweens on _PARAM0_',
    'Removes every 3D tween stored on this object.',
    'Action',
    [],
    `T3D.removeAllObjectTweens(behavior);\n`,
    { group: G_OBJ_CTRL }),

  fn('SetTimeScale3D', 'Set 3D tween time scale',
    'Set 3D tween time scale of _PARAM0_ to _PARAM2_',
    'Sets the speed multiplier for 3D tweens on this object (1 = normal, 0.5 = half speed, 0 = frozen).',
    'Action',
    [num('Scale', 'Time scale (>= 0)', '1.0')],
    `T3D.setObjectTimeScale(behavior, eventsFunctionContext.getArgument("Scale"));\n`,
    { group: G_OBJ_CTRL }),

  fn('Exists', '3D tween exists',
    '3D tween _PARAM2_ exists on _PARAM0_',
    'Returns true if the named 3D tween exists on this object.',
    'Condition',
    [ident('Name', 'Tween identifier', IDENT_OBJ, '"move3d"')],
    `eventsFunctionContext.returnValue = T3D.objectTweenExists(behavior, eventsFunctionContext.getArgument("Name"));\n`,
    { group: G_OBJ_CTRL }),

  fn('IsPlaying', '3D tween is playing',
    '3D tween _PARAM2_ is playing on _PARAM0_',
    'Returns true if the named 3D tween is currently running on this object.',
    'Condition',
    [ident('Name', 'Tween identifier', IDENT_OBJ, '"move3d"')],
    `eventsFunctionContext.returnValue = T3D.objectTweenIsPlaying(behavior, eventsFunctionContext.getArgument("Name"));\n`,
    { group: G_OBJ_CTRL }),

  fn('AnyIsPlaying', 'Any 3D tween is playing',
    'Any 3D tween is playing on _PARAM0_',
    'Returns true if any 3D tween is currently running on this object.',
    'Condition',
    [],
    `eventsFunctionContext.returnValue = T3D.anyObjectTweenIsPlaying(behavior);\n`,
    { group: G_OBJ_CTRL }),

  fn('HasFinished', '3D tween has finished',
    '3D tween _PARAM2_ on _PARAM0_ has finished playing',
    'Returns true once the named 3D tween on this object has completed.',
    'Condition',
    [ident('Name', 'Tween identifier', IDENT_OBJ, '"move3d"')],
    `eventsFunctionContext.returnValue = T3D.objectTweenHasFinished(behavior, eventsFunctionContext.getArgument("Name"));\n`,
    { group: G_OBJ_CTRL }),

  fn('Progress', '3D tween linear progress',
    'the progress of 3D tween _PARAM2_',
    'Returns the raw normalized time progress (0 to 1) of a named 3D tween on this object.',
    'ExpressionAndCondition',
    [ident('Name', 'Tween identifier', IDENT_OBJ, '"move3d"')],
    `eventsFunctionContext.returnValue = T3D.objectTweenProgress(behavior, eventsFunctionContext.getArgument("Name"));\n`,
    { group: G_OBJ_CTRL, expressionType: 'number' }),

  fn('EasedProgress', '3D tween eased progress', '',
    'Returns the eased progress value of a named 3D tween on this object.',
    'Expression',
    [ident('Name', 'Tween identifier', IDENT_OBJ, '"move3d"')],
    `eventsFunctionContext.returnValue = T3D.objectTweenEasedProgress(behavior, eventsFunctionContext.getArgument("Name"));\n`,
    { group: G_OBJ_CTRL, expressionType: 'number' }),

  fn('TimeScale', '3D tween time scale', '',
    'Returns the current 3D tween time scale multiplier on this object.',
    'Expression',
    [],
    `eventsFunctionContext.returnValue = T3D.getObjectTimeScale(behavior);\n`,
    { group: G_OBJ_CTRL, expressionType: 'number' }),
];

const behavior = {
  name: BEHAVIOR_NAME,
  fullName: 'Tween 3D',
  description:
    'Smoothly animates 3D object position (XYZ), SLERP rotation, scale (uniform or XYZ), ' +
    'size (W/H/D), look-at orientation, transform matching, and 3D Catmull-Rom spline paths.',
  objectType: '',
  propertyDescriptors: [
    prop('TimeScale', 'Number', 'Time Scale',
      'Time scale multiplier for this object\'s 3D tweens (1 = normal, 0.5 = half speed, 0 = frozen).',
      '1'),
  ],
  eventsFunctions: behaviorFunctions,
};

/* ------------------------------------------------------------- Behavior 2: CameraShot3D */

const shotFn = (name, fullName, sentence, description, functionType, parameters, code, opts = {}) => ({
  name,
  fullName,
  sentence,
  description,
  functionType,
  ...(opts.expressionType ? { expressionType: formatExpressionType(opts.expressionType) } : {}),
  private: false,
  parameters: [...makeOB(SHOT_BEHAVIOR_TYPE), ...parameters],
  events: ev(`${defaultReturnInit(functionType)}const __t3dObjects = eventsFunctionContext.getObjects("Object");
const object = __t3dObjects.length ? __t3dObjects[0] : null;
if (!object) return;
const behavior = object.getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));
if (!behavior) return;
${code}`),
});

const cameraShotFunctions = [
  {
    name: 'onCreated',
    fullName: 'onCreated',
    description: '',
    functionType: 'Action',
    private: true,
    parameters: makeOB(SHOT_BEHAVIOR_TYPE),
    events: ev(`const __t3dObjects = eventsFunctionContext.getObjects("Object");
const object = __t3dObjects.length ? __t3dObjects[0] : null;
if (!object) return;
const behavior = object.getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));
if (!behavior) return;
const shotName = behavior._getShotName ? behavior._getShotName() : 'Shot';
const fov = behavior._getFOV ? behavior._getFOV() : 45;
const forwardAxis = behavior._getForwardAxis ? behavior._getForwardAxis() : '+X';
const autoHide = behavior._getAutoHideOnStart ? !!behavior._getAutoHideOnStart() : true;
if (gdjs.__tween3D && gdjs.__tween3D.registerCameraShot) {
  gdjs.__tween3D.registerCameraShot(runtimeScene, object, behavior, { shotName, fov, forwardAxis, autoHide });
} else {
  if (!Array.isArray(runtimeScene.__t3dShots)) runtimeScene.__t3dShots = [];
  runtimeScene.__t3dShots.push({ object, behavior, shotName: String(shotName || ''), fov: Number(fov) || 0, forwardAxis });
  const game = runtimeScene && typeof runtimeScene.getGame === 'function' ? runtimeScene.getGame() : null;
  const inEditor = !!(game && typeof game.isInGameEdition === 'function' && game.isInGameEdition());
  if (autoHide && !inEditor && typeof object.hide === 'function') object.hide(true);
}
`),
  },
  {
    name: 'onDestroy',
    fullName: 'onDestroy',
    description: '',
    functionType: 'Action',
    private: true,
    parameters: makeOB(SHOT_BEHAVIOR_TYPE),
    events: ev(`const __t3dObjects = eventsFunctionContext.getObjects("Object");
const object = __t3dObjects.length ? __t3dObjects[0] : null;
if (!object) return;
const behavior = object.getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));
if (!behavior) return;
if (gdjs.__tween3D && gdjs.__tween3D.unregisterCameraShot) {
  gdjs.__tween3D.unregisterCameraShot(runtimeScene, behavior);
} else if (Array.isArray(runtimeScene.__t3dShots)) {
  for (let i = runtimeScene.__t3dShots.length - 1; i >= 0; i--) {
    if (runtimeScene.__t3dShots[i].behavior === behavior) runtimeScene.__t3dShots.splice(i, 1);
  }
}
`),
  },

  shotFn('SetShotName', 'Set camera shot name',
    'Set camera shot name of _PARAM0_ to _PARAM2_',
    'Changes the ShotName registered for CutCameraToShot3D / BlendCameraToShot3D.',
    'Action',
    [ident('ShotName', 'Shot name', IDENT_SHOT, '"Wide"')],
    `const val = String(eventsFunctionContext.getArgument("ShotName") || "");
if (behavior._setShotName) behavior._setShotName(val);
if (Array.isArray(runtimeScene.__t3dShots)) {
  for (let i = 0; i < runtimeScene.__t3dShots.length; i++) {
    if (runtimeScene.__t3dShots[i].behavior === behavior) runtimeScene.__t3dShots[i].shotName = val;
  }
}\n`),

  shotFn('SetFOV', 'Set camera shot FOV',
    'Set camera shot FOV of _PARAM0_ to _PARAM2_°',
    'Changes the camera FOV (degrees, or 0 to keep current FOV) stored on this shot marker.',
    'Action',
    [num('FOV', 'Field of view in degrees (0 = keep current)', '45')],
    `const val = Number(eventsFunctionContext.getArgument("FOV")) || 0;
if (behavior._setFOV) behavior._setFOV(val);
if (Array.isArray(runtimeScene.__t3dShots)) {
  for (let i = 0; i < runtimeScene.__t3dShots.length; i++) {
    if (runtimeScene.__t3dShots[i].behavior === behavior) runtimeScene.__t3dShots[i].fov = val;
  }
}\n`),

  shotFn('ShotName', 'Camera shot name', '',
    'Returns the ShotName configured on this CameraShot3D marker.',
    'StringExpression',
    [],
    `eventsFunctionContext.returnValue = behavior._getShotName ? String(behavior._getShotName()) : "";\n`,
    { expressionType: 'string' }),

  shotFn('FOV', 'Camera shot FOV', '',
    'Returns the FOV configured on this CameraShot3D marker.',
    'Expression',
    [],
    `eventsFunctionContext.returnValue = behavior._getFOV ? Number(behavior._getFOV()) : 45;\n`,
    { expressionType: 'number' }),
];

const cameraShotBehavior = {
  name: SHOT_BEHAVIOR_NAME,
  fullName: 'Camera Shot 3D',
  description:
    'Turn any placed 3D object into a named camera marker with FOV, forward axis, and auto-hide at runtime. ' +
    'Jump to it cleanly with CutCameraToShot3D or BlendCameraToShot3D.',
  objectType: '',
  propertyDescriptors: [
    prop('ShotName', 'String', 'Shot Name',
      'Shot name used by CutCameraToShot3D and BlendCameraToShot3D.',
      'Wide'),
    prop('FOV', 'Number', 'Field of View',
      'Target camera FOV in degrees when cutting or blending to this shot (0 = keep current FOV).',
      '45'),
    prop('ForwardAxis', 'Choice', 'Forward Axis',
      'Local axis of this marker object that the camera looks along.',
      '+X', { extraInformation: AXES }),
    prop('AutoHideOnStart', 'Boolean', 'Auto-Hide on Scene Start',
      'Automatically hide this marker object when the scene starts so it stays visible only in the editor.',
      'true'),
  ],
  eventsFunctions: cameraShotFunctions,
};

/* ------------------------------------------------------------- Behavior 3: PathWaypoint3D */

const waypointFn = (name, fullName, sentence, description, functionType, parameters, code, opts = {}) => ({
  name,
  fullName,
  sentence,
  description,
  functionType,
  ...(opts.expressionType ? { expressionType: formatExpressionType(opts.expressionType) } : {}),
  private: false,
  parameters: [...makeOB(WAYPOINT_BEHAVIOR_TYPE), ...parameters],
  events: ev(`${defaultReturnInit(functionType)}const __t3dObjects = eventsFunctionContext.getObjects("Object");
const object = __t3dObjects.length ? __t3dObjects[0] : null;
if (!object) return;
const behavior = object.getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));
if (!behavior) return;
${code}`),
});

const pathWaypointFunctions = [
  {
    name: 'onCreated',
    fullName: 'onCreated',
    description: '',
    functionType: 'Action',
    private: true,
    parameters: makeOB(WAYPOINT_BEHAVIOR_TYPE),
    events: ev(`const __t3dObjects = eventsFunctionContext.getObjects("Object");
const object = __t3dObjects.length ? __t3dObjects[0] : null;
if (!object) return;
const behavior = object.getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));
if (!behavior) return;
const pathName = behavior._getPathName ? behavior._getPathName() : 'dolly_path';
const orderVariable = behavior._getOrderVariable ? String(behavior._getOrderVariable() || '') : 'Order';
const autoHide = behavior._getAutoHideOnStart ? !!behavior._getAutoHideOnStart() : true;
const closedLoop = behavior._getClosedLoop ? !!behavior._getClosedLoop() : false;
const showGuideInEditor = behavior._getShowGuideInEditor ? !!behavior._getShowGuideInEditor() : true;
const guideColor = behavior._getGuideColor ? String(behavior._getGuideColor() || '60;235;120') : '60;235;120';
if (gdjs.__tween3D && gdjs.__tween3D.registerPathWaypoint) {
  gdjs.__tween3D.registerPathWaypoint(runtimeScene, object, behavior, { pathName, orderVariable, autoHide, closedLoop, showGuideInEditor, guideColor });
} else {
  if (!Array.isArray(runtimeScene.__t3dWaypoints)) runtimeScene.__t3dWaypoints = [];
  runtimeScene.__t3dWaypoints.push({ object, behavior, pathName: String(pathName || ''), order: 0, orderVariable, closedLoop, showGuideInEditor, guideColor });
  const game = runtimeScene && typeof runtimeScene.getGame === 'function' ? runtimeScene.getGame() : null;
  const inEditor = !!(game && typeof game.isInGameEdition === 'function' && game.isInGameEdition());
  if (autoHide && !inEditor && typeof object.hide === 'function') object.hide(true);
}
`),
  },
  {
    name: 'onDestroy',
    fullName: 'onDestroy',
    description: '',
    functionType: 'Action',
    private: true,
    parameters: makeOB(WAYPOINT_BEHAVIOR_TYPE),
    events: ev(`const __t3dObjects = eventsFunctionContext.getObjects("Object");
const object = __t3dObjects.length ? __t3dObjects[0] : null;
if (!object) return;
const behavior = object.getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));
if (!behavior) return;
if (gdjs.__tween3D && gdjs.__tween3D.unregisterPathWaypoint) {
  gdjs.__tween3D.unregisterPathWaypoint(runtimeScene, behavior);
} else if (Array.isArray(runtimeScene.__t3dWaypoints)) {
  for (let i = runtimeScene.__t3dWaypoints.length - 1; i >= 0; i--) {
    if (runtimeScene.__t3dWaypoints[i].behavior === behavior) runtimeScene.__t3dWaypoints.splice(i, 1);
  }
}
`),
  },

  waypointFn('SetPathName', 'Set waypoint 3D path name',
    'Set waypoint path of _PARAM0_ to _PARAM2_',
    'Changes the PathName this waypoint belongs to.',
    'Action',
    [ident('PathName', '3D path name', IDENT_PATH, '"dolly_path"')],
    `const val = String(eventsFunctionContext.getArgument("PathName") || "");
if (behavior._setPathName) behavior._setPathName(val);
if (Array.isArray(runtimeScene.__t3dWaypoints)) {
  for (let i = 0; i < runtimeScene.__t3dWaypoints.length; i++) {
    if (runtimeScene.__t3dWaypoints[i].behavior === behavior) runtimeScene.__t3dWaypoints[i].pathName = val;
  }
}\n`),

  waypointFn('SetOrder', 'Set waypoint order',
    'Set waypoint order of _PARAM0_ to _PARAM2_',
    'Sets the per-instance order variable (configured by OrderVariable) of this waypoint along its 3D spline path.',
    'Action',
    [num('Order', 'Order index along path (1, 2, 3, ...)', '1')],
    `const val = Number(eventsFunctionContext.getArgument("Order")) || 0;
const varName = (behavior._getOrderVariable ? String(behavior._getOrderVariable() || "") : "Order").trim() || "Order";
if (object && typeof object.getVariables === "function") {
  object.getVariables().get(varName).setNumber(val);
}
if (Array.isArray(runtimeScene.__t3dWaypoints)) {
  for (let i = 0; i < runtimeScene.__t3dWaypoints.length; i++) {
    if (runtimeScene.__t3dWaypoints[i].behavior === behavior) runtimeScene.__t3dWaypoints[i].order = val;
  }
}\n`),

  waypointFn('PathName', 'Waypoint 3D path name', '',
    'Returns the PathName this waypoint belongs to.',
    'StringExpression',
    [],
    `eventsFunctionContext.returnValue = behavior._getPathName ? String(behavior._getPathName()) : "";\n`,
    { expressionType: 'string' }),

  waypointFn('Order', 'Waypoint order', '',
    'Returns the numeric value of this waypoint\'s configured OrderVariable (0 if unset).',
    'Expression',
    [],
    `let ord = 0;
const varName = (behavior._getOrderVariable ? String(behavior._getOrderVariable() || "") : "Order").trim();
if (varName && object && typeof object.getVariables === "function") {
  const vars = object.getVariables();
  if (vars && vars.has(varName)) ord = Number(vars.get(varName).getAsNumber()) || 0;
}
eventsFunctionContext.returnValue = ord;\n`,
    { expressionType: 'number' }),
];

const pathWaypointBehavior = {
  name: WAYPOINT_BEHAVIOR_NAME,
  fullName: 'Path Waypoint 3D',
  description:
    'Turn any placed 3D object into a spline waypoint for TweenCameraAlongPath3D / TweenAlongPath3D. ' +
    'Use one object per path and designate which object/instance variable holds each point\'s order (default "Order").',
  objectType: '',
  propertyDescriptors: [
    prop('PathName', 'String', 'Path Name',
      '3D path identifier this waypoint belongs to.',
      'dolly_path'),
    prop('OrderVariable', 'String', 'Order Variable Name',
      'Object/instance Number variable used to sort waypoints along the path (default "Order"). Leave empty to use placement order.',
      'Order'),
    prop('AutoHideOnStart', 'Boolean', 'Auto-Hide on Scene Start',
      'Automatically hide this waypoint object when the scene starts so it stays visible only in the editor.',
      'true'),
    prop('ClosedLoop', 'Boolean', 'Closed Loop (Cycle)',
      'Connect the last waypoint smoothly back to the first to form a closed cyclic track.',
      'false'),
    prop('ShowGuideInEditor', 'Boolean', 'Show 3D Guide Line in Editor',
      'Render a visible 3D spline track line connecting this path in the 3D Scene Editor.',
      'true'),
    prop('GuideColor', 'Color', 'Guide Line Color',
      'Color of the 3D spline guide line in the editor and when shown at runtime.',
      '60;235;120'),
  ],
  eventsFunctions: pathWaypointFunctions,
};

/* ------------------------------------------------------------- SplineTrack3D Custom 3D Object */

const TRACK_OBJECT_NAME = 'SplineTrack3D';
const TRACK_OBJECT_TYPE = `${EXTENSION_NAME}::${TRACK_OBJECT_NAME}`;

const trackObjParam = () => [
  { name: 'Object', type: 'object', description: 'Object', supplementaryInformation: TRACK_OBJECT_TYPE },
];

const splineTrackFunctions = [
  {
    name: 'onCreated',
    fullName: '',
    description: '',
    sentence: '',
    functionType: 'Action',
    parameters: trackObjParam(),
    objectGroups: [],
    events: ev(`const objs = eventsFunctionContext.getObjects("Object");
const object = objs.length ? objs[0] : null;
if (!object) return;
const opts = {
  pathName: object._getPathName ? object._getPathName() : 'track_path',
  pointsJSON: object._getPointsJSON ? object._getPointsJSON() : '',
  closedLoop: object._getClosedLoop ? !!object._getClosedLoop() : false,
  guideColor: object._getGuideColor ? String(object._getGuideColor() || '255;195;40') : '255;195;40',
  guideThickness: object._getGuideThickness ? Number(object._getGuideThickness()) : 2.2,
  showGuideInEditor: object._getShowGuideInEditor ? !!object._getShowGuideInEditor() : true,
  showGuideAtRuntime: object._getShowGuideAtRuntime ? !!object._getShowGuideAtRuntime() : false
};
const targetScene = (typeof object.getRuntimeScene === 'function' && object.getRuntimeScene()) || (runtimeScene && typeof runtimeScene.getScene === 'function' && runtimeScene.getScene()) || runtimeScene;
if (gdjs.__tween3D && gdjs.__tween3D.registerSplineTrack) {
  gdjs.__tween3D.registerSplineTrack(targetScene, object, opts);
} else {
  if (!Array.isArray(targetScene.__t3dTracks)) targetScene.__t3dTracks = [];
  targetScene.__t3dTracks.push({
    object: object,
    pathName: opts.pathName,
    pointsJSON: opts.pointsJSON,
    closedLoop: opts.closedLoop,
    guideColor: opts.guideColor,
    guideThickness: opts.guideThickness,
    showGuideInEditor: opts.showGuideInEditor,
    runtimeGuideVisible: opts.showGuideAtRuntime,
    visualGroup: null,
    handleMeshes: [],
    pickTubeMesh: null,
    previewMesh: null,
    visualSig: ''
  });
}
`),
  },
  {
    name: 'onDestroy',
    fullName: '',
    description: '',
    sentence: '',
    functionType: 'Action',
    parameters: trackObjParam(),
    objectGroups: [],
    events: ev(`const objs = eventsFunctionContext.getObjects("Object");
const object = objs.length ? objs[0] : null;
if (!object) return;
if (gdjs.__tween3D && gdjs.__tween3D.unregisterSplineTrack) {
  gdjs.__tween3D.unregisterSplineTrack(runtimeScene, object);
}
`),
  },
  {
    name: 'onHotReloading',
    fullName: '',
    description: '',
    sentence: '',
    functionType: 'Action',
    parameters: trackObjParam(),
    objectGroups: [],
    events: ev(`const objs = eventsFunctionContext.getObjects("Object");
const object = objs.length ? objs[0] : null;
if (!object || !gdjs.__tween3D || !gdjs.__tween3D.registerSplineTrack) return;
gdjs.__tween3D.registerSplineTrack(runtimeScene, object, {
  pathName: object._getPathName ? object._getPathName() : 'track_path',
  pointsJSON: object._getPointsJSON ? object._getPointsJSON() : '',
  closedLoop: object._getClosedLoop ? !!object._getClosedLoop() : false,
  guideColor: object._getGuideColor ? String(object._getGuideColor() || '255;195;40') : '255;195;40',
  guideThickness: object._getGuideThickness ? Number(object._getGuideThickness()) : 2.2,
  showGuideInEditor: object._getShowGuideInEditor ? !!object._getShowGuideInEditor() : true,
  showGuideAtRuntime: object._getShowGuideAtRuntime ? !!object._getShowGuideAtRuntime() : false
});
`),
  },
  {
    name: 'ShowGuide',
    fullName: 'Show 3D track guide',
    description: 'Shows the visible 3D spline guide tube for this track at runtime.',
    sentence: 'Show 3D track guide of _PARAM0_',
    group: '3D Track',
    functionType: 'Action',
    parameters: trackObjParam(),
    objectGroups: [],
    events: ev(`const objs = eventsFunctionContext.getObjects("Object");
const object = objs.length ? objs[0] : null;
if (!object || !gdjs.__tween3D || !gdjs.__tween3D.setSplineTrackGuideVisible) return;
gdjs.__tween3D.setSplineTrackGuideVisible(runtimeScene, object, true);
`),
  },
  {
    name: 'HideGuide',
    fullName: 'Hide 3D track guide',
    description: 'Hides the visible 3D spline guide tube for this track at runtime.',
    sentence: 'Hide 3D track guide of _PARAM0_',
    group: '3D Track',
    functionType: 'Action',
    parameters: trackObjParam(),
    objectGroups: [],
    events: ev(`const objs = eventsFunctionContext.getObjects("Object");
const object = objs.length ? objs[0] : null;
if (!object || !gdjs.__tween3D || !gdjs.__tween3D.setSplineTrackGuideVisible) return;
gdjs.__tween3D.setSplineTrackGuideVisible(runtimeScene, object, false);
`),
  },
  {
    name: 'ToggleGuide',
    fullName: 'Toggle 3D track guide',
    description: 'Toggles visibility of the 3D spline guide tube for this track at runtime.',
    sentence: 'Toggle 3D track guide of _PARAM0_',
    group: '3D Track',
    functionType: 'Action',
    parameters: trackObjParam(),
    objectGroups: [],
    events: ev(`const objs = eventsFunctionContext.getObjects("Object");
const object = objs.length ? objs[0] : null;
if (!object || !gdjs.__tween3D || !gdjs.__tween3D.toggleSplineTrackGuide) return;
gdjs.__tween3D.toggleSplineTrackGuide(runtimeScene, object);
`),
  },
  {
    name: 'IsGuideVisible',
    fullName: '3D track guide is visible',
    description: 'Checks if this track\'s 3D guide tube is currently visible.',
    sentence: '3D track guide of _PARAM0_ is visible',
    group: '3D Track',
    functionType: 'Condition',
    parameters: trackObjParam(),
    objectGroups: [],
    events: ev(`eventsFunctionContext.returnValue = false;
const objs = eventsFunctionContext.getObjects("Object");
const object = objs.length ? objs[0] : null;
if (!object || !gdjs.__tween3D || !gdjs.__tween3D.splineTrackGuideIsVisible) return;
eventsFunctionContext.returnValue = gdjs.__tween3D.splineTrackGuideIsVisible(runtimeScene, object);
`),
  },
  {
    name: 'PathName',
    fullName: 'Track path name',
    description: 'Returns the PathName identifier of this 3D spline track.',
    sentence: '',
    group: '3D Track',
    functionType: 'StringExpression',
    expressionType: { type: 'string' },
    parameters: trackObjParam(),
    objectGroups: [],
    events: ev(`const objs = eventsFunctionContext.getObjects("Object");
const object = objs.length ? objs[0] : null;
eventsFunctionContext.returnValue = object && object._getPathName ? String(object._getPathName()) : "";
`),
  },
  {
    name: 'PointsJSON',
    fullName: 'Track points JSON',
    description: 'Returns the local [x, y, z] control points JSON of this 3D spline track.',
    sentence: '',
    group: '3D Track',
    functionType: 'StringExpression',
    expressionType: { type: 'string' },
    parameters: trackObjParam(),
    objectGroups: [],
    events: ev(`const objs = eventsFunctionContext.getObjects("Object");
const object = objs.length ? objs[0] : null;
eventsFunctionContext.returnValue = object && object._getPointsJSON ? String(object._getPointsJSON()) : "[]";
`),
  },
  {
    name: 'PointCount',
    fullName: 'Track point count',
    description: 'Returns the number of control points in this 3D spline track.',
    sentence: '',
    group: '3D Track',
    functionType: 'Expression',
    expressionType: { type: 'expression' },
    parameters: trackObjParam(),
    objectGroups: [],
    events: ev(`const objs = eventsFunctionContext.getObjects("Object");
const object = objs.length ? objs[0] : null;
eventsFunctionContext.returnValue = (object && gdjs.__tween3D && gdjs.__tween3D.getSplineTrackPointCount)
  ? gdjs.__tween3D.getSplineTrackPointCount(runtimeScene, object)
  : 0;
`),
  },
  {
    name: 'Length',
    fullName: 'Track arc length',
    description: 'Returns the total world-space arc length of this 3D spline track.',
    sentence: '',
    group: '3D Track',
    functionType: 'Expression',
    expressionType: { type: 'expression' },
    parameters: trackObjParam(),
    objectGroups: [],
    events: ev(`const objs = eventsFunctionContext.getObjects("Object");
const object = objs.length ? objs[0] : null;
eventsFunctionContext.returnValue = (object && gdjs.__tween3D && gdjs.__tween3D.getSplineTrackLength)
  ? gdjs.__tween3D.getSplineTrackLength(runtimeScene, object)
  : 0;
`),
  },
];

const splineTrackObject = {
  areaMaxX: 24,
  areaMaxY: 24,
  areaMaxZ: 24,
  areaMinX: -24,
  areaMinY: -24,
  areaMinZ: -24,
  defaultName: TRACK_OBJECT_NAME,
  description:
    'Interactive 3D spline path track. Move/rotate/scale the whole track with GDevelop\'s 3D gizmo, ' +
    'or use the floating 3D Editor Toolbar to drag, add, or remove individual control points.',
  fullName: 'Spline Track 3D',
  helpPath: '',
  iconUrl,
  is3D: true,
  isUsingLegacyInstancesRenderer: false,
  name: TRACK_OBJECT_NAME,
  previewIconUrl: iconUrl,
  objects: [
    {
      name: 'CenterPivot',
      type: 'Scene3D::Cube3DObject',
      variables: [],
      effects: [],
      behaviors: [],
      content: {
        width: 12,
        height: 12,
        depth: 12,
        enableTextureTransparency: false,
        facesOrientation: 'Y',
        frontFaceResourceName: '',
        backFaceResourceName: '',
        backFaceUpThroughWhichAxisRotation: 'X',
        leftFaceResourceName: '',
        rightFaceResourceName: '',
        topFaceResourceName: '',
        bottomFaceResourceName: '',
        frontFaceVisible: true,
        backFaceVisible: true,
        leftFaceVisible: true,
        rightFaceVisible: true,
        topFaceVisible: true,
        bottomFaceVisible: true,
        frontFaceResourceRepeat: false,
        backFaceResourceRepeat: false,
        leftFaceResourceRepeat: false,
        rightFaceResourceRepeat: false,
        topFaceResourceRepeat: false,
        bottomFaceResourceRepeat: false,
        tileScale: 0.78,
        materialType: 'Basic',
        isCastingShadow: false,
        isReceivingShadow: false,
        tint: '235;242;255',
      },
    },
  ],
  objectsFolderStructure: { folderName: '__ROOT', children: [{ objectName: 'CenterPivot' }] },
  objectsGroups: [],
  layers: [
    {
      ambientLightColorB: 200,
      ambientLightColorG: 200,
      ambientLightColorR: 200,
      camera2DPlaneMaxDrawingDistance: 5000,
      camera3DFarPlaneDistance: 10000,
      camera3DFieldOfView: 45,
      camera3DNearPlaneDistance: 3,
      cameraType: '',
      followBaseLayerCamera: false,
      isLightingLayer: false,
      isLocked: false,
      name: '',
      renderingType: '',
      visibility: true,
      cameras: [
        { defaultSize: true, defaultViewport: true, height: 0, viewportBottom: 1, viewportLeft: 0, viewportRight: 1, viewportTop: 0, width: 0 },
      ],
      effects: [],
    },
  ],
  instances: [
    {
      angle: 0,
      customSize: false,
      height: 0,
      keepRatio: true,
      layer: '',
      name: 'CenterPivot',
      width: 0,
      x: -6,
      y: -6,
      z: -6,
      zOrder: 0,
      numberProperties: [],
      stringProperties: [],
      initialVariables: [],
    },
  ],
  editionSettings: {},
  eventsFunctions: splineTrackFunctions,
  eventsFunctionsFolderStructure: {
    folderName: '__ROOT',
    children: splineTrackFunctions.map((f) => ({ functionName: f.name })),
  },
  propertyDescriptors: [
    prop('PathName', 'String', 'Path Name',
      '3D path identifier referenced by TweenAlongPath3D / TweenCameraAlongPath3D.',
      'track_path'),
    prop('PointsJSON', 'MultilineString', 'Control Points (Local JSON)',
      'Local [x, y, z] control points relative to this track\'s origin. Updated automatically when you drag, add, or remove points using the 3D Editor Toolbar.',
      '[[-80,-40,0],[80,-40,40],[80,40,0],[-80,40,40]]'),
    prop('ClosedLoop', 'Boolean', 'Closed Loop (Cycle)',
      'Connect the last point smoothly back to the first to form a closed cyclic track.',
      'false'),
    prop('GuideColor', 'Color', 'Guide Line Color',
      'Color of the 3D spline track tube and control handles.',
      '255;195;40'),
    prop('GuideThickness', 'Number', 'Guide Tube Thickness',
      'Radius of the 3D spline guide tube.',
      '2.2'),
    prop('ShowGuideInEditor', 'Boolean', 'Show Track in 3D Editor',
      'Render the 3D spline tube, direction cones, and draggable control handles in GDevelop\'s 3D Scene Editor.',
      'true'),
    prop('ShowGuideAtRuntime', 'Boolean', 'Show Track Guide at Runtime',
      'Automatically render the 3D spline guide tube when the game runs (can also be toggled anytime with ShowGuide / HideGuide / SetAllPathGuidesVisible3D).',
      'false'),
  ],
  propertiesFolderStructure: {
    folderName: '__ROOT',
    children: [
      { propertyName: 'PathName' },
      { propertyName: 'PointsJSON' },
      { propertyName: 'ClosedLoop' },
      { propertyName: 'GuideColor' },
      { propertyName: 'GuideThickness' },
      { propertyName: 'ShowGuideInEditor' },
      { propertyName: 'ShowGuideAtRuntime' },
    ],
  },
  variants: [],
};

/* ------------------------------------------------------------- Extension Manifest */

const extension = {
  author: 'Twillion',
  category: '3D',
  extensionNamespace: '',
  fullName: 'Tween 3D',
  name: EXTENSION_NAME,
  version: VERSION,
  shortDescription:
    'Effortless 3D camera & object tweening: named CameraShot3D cuts/blends, auto-conflicting channels, PathWaypoint3D splines, async cutscene waits, look-at, orbit, and 3D object tweens.',
  description:
    `**Tween 3D** brings GDevelop-style 3D tweening to the **Three.js backend** for both **3D layer cameras** and **3D objects**.

### Designed for Clean Event Sheets
- **Automatic Channel Conflict Cancellation:** Position, Rotation/Look-At, and FOV track separate channels—starting a marker cut or shot blend cleanly stops overlapping camera tweens without manual \`Stop\` boilerplate, while disjoint Position + Look-At + FOV tweens still compose in parallel.
- **\`CameraShot3D\` Markers:** Drop a marker object in the 3D scene, set \`ShotName\` + \`FOV\` on each instance, and direct cuts/blends with \`CutCameraToShot3D\` / \`BlendCameraToShot3D\`.
- **\`PathWaypoint3D\` Splines:** Drop numbered waypoint objects (\`Order\`: 1, 2, 3...) to form constant-speed Centripetal Catmull-Rom dollies with zero coordinate typing.
- **Async Cutscene Sequencing:** Use \`AwaitCameraTween3D\` / \`AwaitTween3D\` to wait sequentially inside a single event block.
- **3D Object Tweens (\`Tween3D\` Behavior):** Position XYZ, SLERP Rotation, Uniform & XYZ Scale, Size W/H/D, Look-At, Match Object, and Follow 3D Path with optional advanced parameters and per-object \`TimeScale\`.`,
  helpPath: '',
  iconUrl,
  previewIconUrl: iconUrl,
  tags: [
    '3D', 'tween', 'camera', 'slerp', 'rotation', 'fov', 'cutscene',
    'cinematic', 'marker', 'shot', 'look-at', 'orbit', 'spline', 'path', 'dolly',
  ],
  authorIds: [],
  dependencies: [],
  globalVariables: [],
  sceneVariables: [],
  eventsFunctions: freeFunctions,
  eventsFunctionsFolderStructure: {
    folderName: '__ROOT',
    children: [],
  },
  eventsBasedBehaviors: [behavior, cameraShotBehavior, pathWaypointBehavior],
  eventsBasedObjects: [splineTrackObject],
};

/* ------------------------------------------------------------- Validation Guards */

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

checkControlChars(runtime, 'Tween3D.runtime.js');

let blocks = 0;
let runtimeEmbedCount = 0;

const walkEvents = (fns, where) => {
  for (const f of fns) {
    if (f.async) {
      if (f.functionType !== 'Action') {
        console.error(`\nAsync function ${where}.${f.name} must have functionType "Action".\n`);
        process.exit(1);
      }
      const combined = (f.events || []).map((e) => e.inlineCode || '').join('\n');
      if (!/eventsFunctionContext\.task\b/.test(combined)) {
        console.error(`\nAsync function ${where}.${f.name} does not assign eventsFunctionContext.task.\n`);
        process.exit(1);
      }
    }
    if (f.functionType === 'ExpressionAndCondition') {
      if (!f.sentence || !String(f.sentence).trim()) {
        console.error(`\nExpressionAndCondition ${where}.${f.name} must have a non-empty sentence.\n`);
        process.exit(1);
      }
      if (!f.expressionType || f.expressionType.type !== 'expression') {
        console.error(`\nExpressionAndCondition ${where}.${f.name} must have expressionType { type: "expression" }.\n`);
        process.exit(1);
      }
    }
    for (const e of f.events) {
      blocks++;
      checkControlChars(e.inlineCode, `${where}.${f.name} inlineCode`);
      try {
        new Function('runtimeScene', 'eventsFunctionContext', e.inlineCode);
      } catch (err) {
        console.error(`\nSyntax error in ${where}.${f.name}:\n  ${err.message}\n`);
        process.exit(1);
      }

      const hasRuntime = e.inlineCode.startsWith(runtime);
      if (hasRuntime) runtimeEmbedCount++;
      const body = hasRuntime ? e.inlineCode.slice(runtime.length) : e.inlineCode;

      for (const [idName, usage] of [
        ['T3D', /(^|[^\w.$])T3D\b/],
        ['object', /(^|[^\w.$])object\.\w/],
        ['behavior', /(^|[^\w.$])behavior\.\w/],
      ]) {
        const declared = new RegExp(`(?:const|let|var)\\s+${idName}\\b`).test(body);
        if (usage.test(body) && !declared) {
          console.error(
            `\n${where}.${f.name} uses "${idName}" without declaring it in its own scope.\n`
          );
          process.exit(1);
        }
      }
    }
  }
};

for (const b of extension.eventsBasedBehaviors) {
  walkEvents(b.eventsFunctions, b.name);
}
walkEvents(extension.eventsFunctions, 'free');

if (runtimeEmbedCount !== 2) {
  console.error(`\nExpected runtime embedded strictly 2 times (onSceneLoaded + Tween3D.onCreated), got ${runtimeEmbedCount}.\n`);
  process.exit(1);
}

const checkNamesAndSentences = (fns, where) => {
  const seen = new Set();
  for (const f of fns) {
    if (seen.has(f.name)) {
      console.error(`\nDuplicate function name ${where}.${f.name}\n`);
      process.exit(1);
    }
    seen.add(f.name);
    const count = (f.parameters || []).length;
    if (count > 14) {
      console.error(`\n${where}.${f.name} has ${count} parameters (must be <= 14 to keep dialogs compact).\n`);
      process.exit(1);
    }
    if (where !== 'free' && f.functionType === 'ExpressionAndCondition' && /_PARAM0_\b/.test(f.sentence || '')) {
      console.error(`\nBehavior ExpressionAndCondition ${where}.${f.name} must not include _PARAM0_ in sentence (GDevelop auto-suffixes "of _PARAM0_").\n`);
      process.exit(1);
    }
    const text = `${f.description || ''} ${f.sentence || ''}`;
    for (const m of text.matchAll(/_PARAM(\d+)_/g)) {
      const idx = Number(m[1]);
      if (where === 'free') {
        if (idx < 1 || idx > count) {
          console.error(`\n${where}.${f.name} uses _PARAM${idx}_ (free functions use 1..${count}; _PARAM0_ is implicit currentScene).\n`);
          process.exit(1);
        }
      } else {
        if (idx < 0 || idx >= count || idx === 1) {
          console.error(`\n${where}.${f.name} uses _PARAM${idx}_ (behavior functions use 0 or 2..${count - 1}; _PARAM1_ is hidden Behavior).\n`);
          process.exit(1);
        }
      }
    }
  }
};

for (const b of extension.eventsBasedBehaviors) {
  checkNamesAndSentences(b.eventsFunctions, b.name);
}
checkNamesAndSentences(extension.eventsFunctions, 'free');

const VALID_PARAM_TYPES = new Set([
  'object', 'behavior', 'objectList', 'expression', 'string', 'identifier', 'yesorno',
  'model3DResource', 'imageResource', 'stringWithSelector', 'color', 'layer',
]);

for (const b of extension.eventsBasedBehaviors) {
  const expectedType = `${EXTENSION_NAME}::${b.name}`;
  for (const f of b.eventsFunctions) {
    for (let i = 0; i < f.parameters.length; i++) {
      const p = f.parameters[i];
      if (!VALID_PARAM_TYPES.has(p.type)) {
        console.error(`\nUnknown parameter type "${p.type}" on ${b.name}.${f.name}.${p.name}\n`);
        process.exit(1);
      }
      if (p.type === 'behavior' && p.supplementaryInformation !== expectedType) {
        console.error(`\nBehavior param ${b.name}.${f.name}.${p.name} must have supplementaryInformation "${expectedType}".\n`);
        process.exit(1);
      }
      if (p.type === 'identifier' && !/^(scene|object)/.test(p.supplementaryInformation || '')) {
        console.error(`\nIdentifier param ${b.name}.${f.name}.${p.name} must have supplementaryInformation starting with "scene" or "object" (got ${JSON.stringify(p.supplementaryInformation)}).\n`);
        process.exit(1);
      }
      if (p.type === 'object' && !(i === 0 && p.name === 'Object')) {
        console.error(`\nBehavior ${b.name}.${f.name}.${p.name} (index ${i}) uses "object"; extra object parameters must use "objectList".\n`);
        process.exit(1);
      }
    }
    if (f.parameters[0]?.type !== 'object' || f.parameters[1]?.type !== 'behavior') {
      console.error(`\nBehavior function ${b.name}.${f.name} must start with (Object, Behavior).\n`);
      process.exit(1);
    }
  }
}

for (const f of extension.eventsFunctions) {
  for (const p of f.parameters) {
    if (!VALID_PARAM_TYPES.has(p.type)) {
      console.error(`\nUnknown parameter type "${p.type}" on free.${f.name}.${p.name}\n`);
      process.exit(1);
    }
    if (p.type === 'identifier' && !/^(scene|object)/.test(p.supplementaryInformation || '')) {
      console.error(`\nIdentifier param free.${f.name}.${p.name} must have supplementaryInformation starting with "scene" or "object" (got ${JSON.stringify(p.supplementaryInformation)}).\n`);
      process.exit(1);
    }
    if (p.type === 'object') {
      console.error(`\nFree function ${f.name}.${p.name} uses "object"; free functions must use "objectList".\n`);
      process.exit(1);
    }
  }
}

const json = JSON.stringify(extension, null, 2);

const BAD_KEYS = [
  ['"properties"', 'behaviors serialize "propertyDescriptors", not "properties"'],
  ['"extraInfo"', 'properties use "extraInformation"; parameters use "supplementaryInformation"'],
  ['"type": "resource"', '"resource" is not a registered parameter type'],
  ['"expressionType": "', 'expressionType must be a ValueTypeMetadata object (e.g. { "type": "expression" }), never a bare string'],
];
for (const [needle, why] of BAD_KEYS) {
  if (json.includes(needle)) {
    console.error(`\nSchema lint failed: found ${needle} — ${why}\n`);
    process.exit(1);
  }
}

const out = path.join(here, 'Tween3D.json');
fs.writeFileSync(out, json, 'utf8');

const countFns = (fns) => fns.reduce((acc, f) => {
  const k = f.private ? 'lifecycle' : f.functionType;
  acc[k] = (acc[k] || 0) + 1;
  return acc;
}, {});

console.log(`\n========================================`);
console.log(` Successfully built ${path.basename(out)} v${VERSION}`);
console.log(` Output size: ${(json.length / 1024).toFixed(1)} KB`);
console.log(` Validated: ${blocks} JS blocks (${runtimeEmbedCount} runtime embeds)`);
console.log(` Free (Scene/Camera) functions: ${JSON.stringify(countFns(extension.eventsFunctions))}`);
for (const b of extension.eventsBasedBehaviors) {
  console.log(` Behavior (${b.name}) functions: ${JSON.stringify(countFns(b.eventsFunctions))}`);
}
console.log(`========================================\n`);
