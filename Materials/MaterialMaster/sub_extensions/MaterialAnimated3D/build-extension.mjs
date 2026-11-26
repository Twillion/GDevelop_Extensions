/**
 * build-extension.mjs — Builds MaterialAnimated3D.json
 * Run: node 3D/MaterialAnimated3D/build-extension.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

const rawRuntime = fs.readFileSync(path.join(here, 'AnimatedMaterial3D.runtime.js'), 'utf8');
const iconSvg = fs.readFileSync(path.join(here, 'icon.svg'), 'utf8');
const iconUrl = 'data:image/svg+xml;base64,' + Buffer.from(iconSvg, 'utf8').toString('base64');

const EXTENSION_NAME = 'MaterialAnimated3D';
const BEHAVIOR_NAME = 'AnimatedMaterial3D';
const ANIMATED_BEHAVIOR_TYPE = `${EXTENSION_NAME}::${BEHAVIOR_NAME}`;
const ANIMATED_NS = 'gdjs.__animatedMaterial3D';

const ANIMATED_OB = [
  { name: 'Object', type: 'object', description: 'Object' },
  { name: 'Behavior', type: 'behavior', description: 'Behavior', supplementaryInformation: ANIMATED_BEHAVIOR_TYPE },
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

const TARGET_MODES = ['All materials', 'First material', 'Material index', 'Material name', 'Mesh name'];

const afn = (name, fullName, sentence, description, functionType, parameters, code, opts = {}) => ({
  name, fullName, sentence, description, functionType,
  ...(opts.group ? { group: opts.group } : {}),
  private: opts.private === true,
  parameters: [...ANIMATED_OB, ...parameters],
  events: [{
    type: 'BuiltinCommonInstructions::JsCode',
    inlineCode: (opts.withRuntime ? rawRuntime + '\n' : '') + code,
    parameterObjects: 'Object',
  }],
});

const animatedSet = (prop, label, type = 'number') => afn(
  `Set${prop}`, `Set ${label}`, `Set _PARAM0_ ${label} to _PARAM2_`, `Change ${label}.`,
  'Action', [type === 'bool' ? bool('Value', label) : num('Value', label)],
  `if (!${ANIMATED_NS}) return;\n` +
  `var o = eventsFunctionContext.getObjects("Object"), n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
  `for (var i = 0; i < o.length; i++) {\n` +
  `  var b = o[i].getBehavior(n);\n` +
  `  if (b) {\n` +
  `    b._set${prop}(eventsFunctionContext.getArgument("Value"));\n` +
  `    ${ANIMATED_NS}.sync(b, o[i]);\n` +
  `  }\n` +
  `}\n`, { group: 'Animation' });

const animatedFunctions = [
  afn('doStepPreEvents', 'doStepPreEvents', '', '', 'Action', [],
    `var o = eventsFunctionContext.getObjects("Object");\n` +
    `if (!o.length) return;\n` +
    `var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `if (b && ${ANIMATED_NS}) ${ANIMATED_NS}.tick(b, o[0], runtimeScene.getTimeManager().getElapsedTime() / 1000);\n`,
    { withRuntime: true, private: true }),
  afn('onDestroy', 'onDestroy', '', '', 'Action', [],
    `var o = eventsFunctionContext.getObjects("Object");\n` +
    `if (!o.length || !${ANIMATED_NS}) return;\n` +
    `var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `if (b) ${ANIMATED_NS}.dispose(b);\n`, { private: true }),

  ...[
    ['TilingX', 'tiling X'], ['TilingY', 'tiling Y'],
    ['OffsetX', 'offset X'], ['OffsetY', 'offset Y'],
    ['RotationAngle', 'rotation'],
    ['RotationCenterX', 'rotation centre X'], ['RotationCenterY', 'rotation centre Y'],
    ['ScrollSpeedX', 'scroll speed X'], ['ScrollSpeedY', 'scroll speed Y'],
    ['ScrollRotationSpeed', 'scroll rotation speed'],
    ['FlipbookColumns', 'flipbook columns'], ['FlipbookRows', 'flipbook rows'],
    ['FlipbookFPS', 'flipbook FPS'], ['FlipbookTotalFrames', 'flipbook frame count']
  ].map(x => animatedSet(x[0], x[1])),

  animatedSet('EnableScroll', 'UV scrolling', 'bool'),
  animatedSet('EnableFlipbook', 'flipbook', 'bool'),
  animatedSet('FlipbookLoop', 'flipbook looping', 'bool'),

  afn('PlayFlipbook', 'Play flipbook', 'Play _PARAM0_ flipbook', 'Resume flipbook playback.', 'Action', [],
    `var o = eventsFunctionContext.getObjects("Object");\n` +
    `if (o.length && ${ANIMATED_NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b) {\n` +
    `    var s = ${ANIMATED_NS}.stateOf(b);\n` +
    `    s.playing = true;\n` +
    `    s.finished = false;\n` +
    `  }\n` +
    `}\n`, { group: 'Playback' }),
  afn('PauseFlipbook', 'Pause flipbook', 'Pause _PARAM0_ flipbook', 'Pause flipbook playback.', 'Action', [],
    `var o = eventsFunctionContext.getObjects("Object");\n` +
    `if (o.length && ${ANIMATED_NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b) ${ANIMATED_NS}.stateOf(b).playing = false;\n` +
    `}\n`, { group: 'Playback' }),
  afn('SetFrame', 'Set flipbook frame', 'Set _PARAM0_ frame to _PARAM2_', 'Set current zero-based frame.', 'Action', [num('Frame', 'Frame index')],
    `var o = eventsFunctionContext.getObjects("Object");\n` +
    `if (o.length && ${ANIMATED_NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b) {\n` +
    `    var s = ${ANIMATED_NS}.stateOf(b);\n` +
    `    s.frame = Math.max(0, Math.floor(eventsFunctionContext.getArgument("Frame")));\n` +
    `    ${ANIMATED_NS}.transform(s);\n` +
    `  }\n` +
    `}\n`, { group: 'Playback' }),
  afn('SetVideoTexture', 'Set video texture', 'Set _PARAM0_ video texture to _PARAM2_', 'Use a video URL as the albedo map.', 'Action',
    [str('URL', 'Video URL'), bool('Loop', 'Loop video'), bool('Muted', 'Mute video')],
    `var o = eventsFunctionContext.getObjects("Object");\n` +
    `if (o.length && ${ANIMATED_NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b) ${ANIMATED_NS}.setVideo(b, o[0], eventsFunctionContext.getArgument("URL"), eventsFunctionContext.getArgument("Loop"), eventsFunctionContext.getArgument("Muted"));\n` +
    `}\n`, { group: 'Video' }),
  afn('PlayVideo', 'Play video texture', 'Play _PARAM0_ video texture', 'Resume the current video texture.', 'Action', [],
    `var o = eventsFunctionContext.getObjects("Object");\n` +
    `if (o.length && ${ANIMATED_NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b) ${ANIMATED_NS}.playVideo(b);\n` +
    `}\n`, { group: 'Video' }),
  afn('PauseVideo', 'Pause video texture', 'Pause _PARAM0_ video texture', 'Pause the current video texture.', 'Action', [],
    `var o = eventsFunctionContext.getObjects("Object");\n` +
    `if (o.length && ${ANIMATED_NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b) ${ANIMATED_NS}.pauseVideo(b);\n` +
    `}\n`, { group: 'Video' }),

  afn('IsReady', 'Animated material is ready', '_PARAM0_ animated material is ready', 'Contributor is attached to Core.', 'Condition', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = false;\n` +
    `if (o.length && ${ANIMATED_NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  r = !!b && ${ANIMATED_NS}.stateOf(b).state === "Ready";\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Diagnostics' }),
  afn('IsFlipbookPlaying', 'Flipbook is playing', '_PARAM0_ flipbook is playing', 'Flipbook is advancing.', 'Condition', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = false;\n` +
    `if (o.length && ${ANIMATED_NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  r = !!b && ${ANIMATED_NS}.stateOf(b).playing;\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Diagnostics' }),
  afn('IsCorePresent', 'Material 3D Core is present', '_PARAM0_ has Material 3D Core active',
    'True when Material 3D Core is attached to this object.', 'Condition', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = false;\n` +
    `if (o.length) {\n` +
    `  var root = (typeof o[0].get3DRendererObject === "function") ? o[0].get3DRendererObject() : null;\n` +
    `  r = !!(root && gdjs.__materialController3D && gdjs.__materialController3D.hasCore(o[0], root));\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Diagnostics' }),

  afn('CurrentFrame', 'Current frame', '', 'Current zero-based frame.', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = 0;\n` +
    `if (o.length && ${ANIMATED_NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b) r = ${ANIMATED_NS}.stateOf(b).frame;\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Diagnostics' }),
  afn('State', 'Animated material state', '', 'Ready, WaitingForCore, or Uninitialized.', 'StringExpression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = "Uninitialized";\n` +
    `if (o.length && ${ANIMATED_NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b) r = ${ANIMATED_NS}.stateOf(b).state;\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Diagnostics' }),

  afn('SetTargetMode', 'Set target mode', 'Set _PARAM0_ target mode to _PARAM2_', 'Which materials to drive.', 'Action',
    [choiceParam('Value', 'Target mode', TARGET_MODES)],
    `if (!${ANIMATED_NS}) return;\n` +
    `var o = eventsFunctionContext.getObjects("Object"), n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < o.length; i++) {\n` +
    `  var b = o[i].getBehavior(n);\n` +
    `  if (b) {\n` +
    `    if (b._setTargetMode) b._setTargetMode(eventsFunctionContext.getArgument("Value"));\n` +
    `    ${ANIMATED_NS}.sync(b, o[i]);\n` +
    `  }\n` +
    `}\n`, { group: 'Targeting' }),
  afn('SetMaterialIndex', 'Set material index', 'Set _PARAM0_ material index to _PARAM2_', 'Slot to target when Target Mode is "Material index".', 'Action',
    [num('Value', 'Material index')],
    `if (!${ANIMATED_NS}) return;\n` +
    `var o = eventsFunctionContext.getObjects("Object"), n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < o.length; i++) {\n` +
    `  var b = o[i].getBehavior(n);\n` +
    `  if (b) {\n` +
    `    if (b._setMaterialIndex) b._setMaterialIndex(eventsFunctionContext.getArgument("Value"));\n` +
    `    ${ANIMATED_NS}.sync(b, o[i]);\n` +
    `  }\n` +
    `}\n`, { group: 'Targeting' }),
  afn('SetMaterialName', 'Set material name', 'Set _PARAM0_ material name to _PARAM2_', 'Name to match when Target Mode is "Material name".', 'Action',
    [str('Value', 'Material name')],
    `if (!${ANIMATED_NS}) return;\n` +
    `var o = eventsFunctionContext.getObjects("Object"), n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < o.length; i++) {\n` +
    `  var b = o[i].getBehavior(n);\n` +
    `  if (b) {\n` +
    `    if (b._setMaterialName) b._setMaterialName(eventsFunctionContext.getArgument("Value"));\n` +
    `    ${ANIMATED_NS}.sync(b, o[i]);\n` +
    `  }\n` +
    `}\n`, { group: 'Targeting' }),
  afn('SetMeshName', 'Set mesh name', 'Set _PARAM0_ mesh name to _PARAM2_', 'Name to match when Target Mode is "Mesh name".', 'Action',
    [str('Value', 'Mesh name')],
    `if (!${ANIMATED_NS}) return;\n` +
    `var o = eventsFunctionContext.getObjects("Object"), n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < o.length; i++) {\n` +
    `  var b = o[i].getBehavior(n);\n` +
    `  if (b) {\n` +
    `    if (b._setMeshName) b._setMeshName(eventsFunctionContext.getArgument("Value"));\n` +
    `    ${ANIMATED_NS}.sync(b, o[i]);\n` +
    `  }\n` +
    `}\n`, { group: 'Targeting' }),

  afn('TargetMode', 'Target mode', '', 'Active targeting mode.', 'StringExpression', [],
    `var o = eventsFunctionContext.getObjects("Object"), out = "All materials";\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getTargetMode) out = String(b._getTargetMode());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = out;\n`, { group: 'Diagnostics' }),
  afn('MaterialIndex', 'Target material index', '', 'Target slot index.', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), out = 0;\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getMaterialIndex) out = Number(b._getMaterialIndex());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = out;\n`, { group: 'Diagnostics' }),
  afn('MaterialName', 'Target material name', '', 'Target material name.', 'StringExpression', [],
    `var o = eventsFunctionContext.getObjects("Object"), out = "";\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getMaterialName) out = String(b._getMaterialName());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = out;\n`, { group: 'Diagnostics' }),
  afn('MeshName', 'Target mesh name', '', 'Target mesh name.', 'StringExpression', [],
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
  ...[
    ['TilingX', 'Tiling X', '1'], ['TilingY', 'Tiling Y', '1'],
    ['OffsetX', 'Offset X', '0'], ['OffsetY', 'Offset Y', '0'],
    ['RotationAngle', 'Rotation (degrees)', '0'],
    ['RotationCenterX', 'Rotation centre X', '0.5'], ['RotationCenterY', 'Rotation centre Y', '0.5'],
    ['ScrollSpeedX', 'Scroll speed X', '0'], ['ScrollSpeedY', 'Scroll speed Y', '0'],
    ['ScrollRotationSpeed', 'Scroll rotation speed', '0'],
    ['FlipbookColumns', 'Flipbook columns', '1'], ['FlipbookRows', 'Flipbook rows', '1'],
    ['FlipbookFPS', 'Flipbook FPS', '12'], ['FlipbookTotalFrames', 'Flipbook frames', '0']
  ].map(x => prop(x[0], 'Number', x[1], x[1], x[2], { group: x[0].startsWith('Flipbook') ? 'Flipbook' : 'UV Transform' })),

  prop('EnableScroll', 'Boolean', 'Enable scrolling', 'Continuously scroll UV coordinates.', 'false', { group: 'UV Scrolling' }),
  prop('EnableFlipbook', 'Boolean', 'Enable flipbook', 'Animate a texture atlas.', 'false', { group: 'Flipbook' }),
  prop('FlipbookLoop', 'Boolean', 'Loop flipbook', 'Loop at the final frame.', 'true', { group: 'Flipbook' }),

  prop('TargetMode', 'Choice', 'Target mode', 'Which materials on the object this behavior manages.', 'All materials', { extraInformation: TARGET_MODES, group: 'Targeting' }),
  prop('MaterialIndex', 'Number', 'Material index', 'Slot index to target when Target Mode is "Material index" (0-based).', '0', { group: 'Targeting' }),
  prop('MaterialName', 'String', 'Material name', 'Material name to match when Target Mode is "Material name".', '', { group: 'Targeting' }),
  prop('MeshName', 'String', 'Mesh name', 'Mesh name to match when Target Mode is "Mesh name".', '', { group: 'Targeting' }),
];

const behavior = {
  name: BEHAVIOR_NAME,
  fullName: 'Animated Material 3D',
  description: 'Adds independent UV transforms, scrolling, flipbooks and video to Material 3D Core.',
  objectType: '',
  propertyDescriptors,
  eventsFunctions: animatedFunctions,
};

const extension = {
  author: 'Christopher Monhollen (Twillion)',
  category: '3D',
  extensionNamespace: '',
  fullName: 'Material 3D: Animated UV & Video',
  name: EXTENSION_NAME,
  version: '1.0.0',
  shortDescription: 'Adds UV transforms, scrolling, flipbook spritesheet animation, and video textures to Material 3D Core.',
  description: `**Material 3D: Animated UV & Video** adds dynamic texture transforms and video playback to 3D surfaces.

### Features
- **UV Transforms:** Tiling, Offset, Rotation, and Rotation Pivot Center.
- **UV Scrolling:** Continuous horizontal, vertical, and rotational UV scrolling for conveyor belts, water, and moving textures.
- **Flipbook Spritesheets:** Grid-based spritesheet animation across 3D surfaces with customizable FPS and looping.
- **Video Textures:** Stream HTML5 video directly onto 3D materials with play, pause, seek, and loop controls.
- Requires **Material 3D: Core** on the target object.`,
  helpPath: '',
  iconUrl: iconUrl,
  previewIconUrl: iconUrl,
  tags: ['3D', 'material', 'UV', 'scroll', 'flipbook', 'video', 'animation'],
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
const out = path.join(here, 'MaterialAnimated3D.json');
fs.writeFileSync(out, json, 'utf8');

const counts = behavior.eventsFunctions.reduce((acc, f) => {
  const k = f.private ? 'lifecycle' : f.functionType;
  acc[k] = (acc[k] || 0) + 1;
  return acc;
}, {});

console.log(`========================================`);
console.log(` Successfully built ${path.basename(out)}`);
console.log(` Output size:        ${(json.length / 1024).toFixed(1)} KB`);
console.log(` AnimatedMaterial3D: ${propertyDescriptors.length} props, ${JSON.stringify(counts)}`);
console.log(`========================================`);
