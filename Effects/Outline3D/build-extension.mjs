/**
 * build-extension.mjs
 * Compiles Outline3D.json containing actions, conditions, expressions, and the Outline3D behavior.
 *
 * Run: node Effects/Outline3D/build-extension.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const runtime = fs.readFileSync(path.join(here, 'Outline3D.runtime.js'), 'utf8');

let iconUrl = '';
const iconPath = path.join(here, 'icon.svg');
if (fs.existsSync(iconPath)) {
  const iconSvg = fs.readFileSync(iconPath, 'utf8');
  iconUrl = 'data:image/svg+xml;base64,' + Buffer.from(iconSvg, 'utf8').toString('base64');
}

const EXTENSION_NAME = 'Outline3D';
const BEHAVIOR_NAME = 'Outline3D';
const BEHAVIOR_TYPE = `${EXTENSION_NAME}::${BEHAVIOR_NAME}`;
const NS = 'gdjs.__outline3D';

// Parameter builder helpers
const objParam = (description = '3D Object (Model or Cube)') => ({
  name: 'Object',
  type: 'object',
  description
});

const behaviorParam = () => ({
  name: 'Behavior',
  type: 'behavior',
  description: 'Behavior',
  supplementaryInformation: BEHAVIOR_TYPE
});

const num = (name, description, value = '') => ({
  name,
  type: 'expression',
  description,
  ...(value ? { defaultValue: String(value) } : {})
});

const str = (name, description, value = '') => ({
  name,
  type: 'string',
  description,
  ...(value ? { defaultValue: String(value) } : {})
});

const bool = (name, description, value = 'no') => ({
  name,
  type: 'yesorno',
  description,
  defaultValue: value
});

const col = (name, description, value = '255;215;0') => ({
  name,
  type: 'color',
  description,
  defaultValue: value
});

const choiceParam = (name, description, choices, value = choices[0]) => ({
  name,
  type: 'stringWithSelector',
  description,
  supplementaryInformation: JSON.stringify(choices),
  defaultValue: JSON.stringify(value)
});

const STYLES = ['Hull (Silhouette)', 'Edge Wireframe', 'Hull + Edges'];

// Free Functions (Standalone Actions, Conditions, Expressions)
const functions = [];

// Main Action: Add 3D Outline
functions.push({
  name: 'AddOutline3D',
  fullName: 'Add 3D outline',
  sentence: 'Add 3D outline to _PARAM0_ (color: _PARAM1_, thickness: _PARAM2_, opacity: _PARAM3_, style: _PARAM4_, through walls: _PARAM5_, pulse: _PARAM6_)',
  description: 'Add or update a 3D outline on a 3D model or cube with custom visual settings.',
  functionType: 'Action',
  parameters: [
    objParam(),
    col('Color', 'Outline color (e.g. 255;215;0 or #ffd700)', '255;215;0'),
    num('Thickness', 'Outline thickness (pixels or units)', '2'),
    num('Opacity', 'Outline opacity (0 to 1)', '1'),
    choiceParam('Style', 'Outline style (Hull, Wireframe, or Both)', STYLES, 'Hull (Silhouette)'),
    bool('VisibleThroughWalls', 'Visible through walls / X-ray (render on top of occluding geometry)', 'no'),
    num('PulseSpeed', 'Pulse animation speed (0 for static, >0 for pulsating glow)', '0')
  ],
  events: [{
    type: 'BuiltinCommonInstructions::JsCode',
    inlineCode: `${runtime}\n` +
      `if (typeof ${NS} !== 'undefined') {\n` +
      `  var objects = eventsFunctionContext.getObjects("Object");\n` +
      `  for (var i = 0; i < objects.length; i++) {\n` +
      `    ${NS}.addOutline(runtimeScene, objects[i], {\n` +
      `      color: eventsFunctionContext.getArgument("Color"),\n` +
      `      thickness: eventsFunctionContext.getArgument("Thickness"),\n` +
      `      opacity: eventsFunctionContext.getArgument("Opacity"),\n` +
      `      style: eventsFunctionContext.getArgument("Style"),\n` +
      `      visibleThroughWalls: eventsFunctionContext.getArgument("VisibleThroughWalls"),\n` +
      `      pulseSpeed: eventsFunctionContext.getArgument("PulseSpeed"),\n` +
      `      enabled: true\n` +
      `    });\n` +
      `  }\n` +
      `}\n`,
    parameterObjects: 'Object',
    useStrict: true
  }]
});

// Remove Outline
functions.push({
  name: 'RemoveOutline3D',
  fullName: 'Remove 3D outline',
  sentence: 'Remove 3D outline from _PARAM0_',
  description: 'Remove and dispose the active 3D outline from the object.',
  functionType: 'Action',
  parameters: [objParam()],
  events: [{
    type: 'BuiltinCommonInstructions::JsCode',
    inlineCode: `${runtime}\n` +
      `if (typeof ${NS} !== 'undefined') {\n` +
      `  var objects = eventsFunctionContext.getObjects("Object");\n` +
      `  for (var i = 0; i < objects.length; i++) {\n` +
      `    ${NS}.removeOutline(objects[i]);\n` +
      `  }\n` +
      `}\n`,
    parameterObjects: 'Object',
    useStrict: true
  }]
});

// Set Outline Color
functions.push({
  name: 'SetOutlineColor3D',
  fullName: 'Set 3D outline color',
  sentence: 'Set 3D outline color of _PARAM0_ to _PARAM1_',
  description: 'Change the 3D outline color.',
  functionType: 'Action',
  parameters: [objParam(), col('Color', 'Outline color', '255;215;0')],
  events: [{
    type: 'BuiltinCommonInstructions::JsCode',
    inlineCode: `${runtime}\n` +
      `if (typeof ${NS} !== 'undefined') {\n` +
      `  var objects = eventsFunctionContext.getObjects("Object");\n` +
      `  var c = eventsFunctionContext.getArgument("Color");\n` +
      `  for (var i = 0; i < objects.length; i++) {\n` +
      `    ${NS}.setOutlineColor(objects[i], c);\n` +
      `  }\n` +
      `}\n`,
    parameterObjects: 'Object',
    useStrict: true
  }]
});

// Set Outline Thickness
functions.push({
  name: 'SetOutlineThickness3D',
  fullName: 'Set 3D outline thickness',
  sentence: 'Set 3D outline thickness of _PARAM0_ to _PARAM1_',
  description: 'Change the 3D outline thickness in pixels or units.',
  functionType: 'Action',
  parameters: [objParam(), num('Thickness', 'Thickness value', '2')],
  events: [{
    type: 'BuiltinCommonInstructions::JsCode',
    inlineCode: `${runtime}\n` +
      `if (typeof ${NS} !== 'undefined') {\n` +
      `  var objects = eventsFunctionContext.getObjects("Object");\n` +
      `  var t = eventsFunctionContext.getArgument("Thickness");\n` +
      `  for (var i = 0; i < objects.length; i++) {\n` +
      `    ${NS}.setOutlineThickness(objects[i], t);\n` +
      `  }\n` +
      `}\n`,
    parameterObjects: 'Object',
    useStrict: true
  }]
});

functions.push({
  name: 'SetOutlineLightTaper3D',
  fullName: 'Set 3D outline light taper',
  sentence: 'Set 3D outline light taper of _PARAM0_ to _PARAM1_ percent',
  description: 'Thin silhouette ink on the side facing directional, point, or spot lights. 0 keeps a uniform width.',
  functionType: 'Action',
  parameters: [objParam(), num('Taper', 'Maximum thinning percent (0 to 100)', '70')],
  events: [{
    type: 'BuiltinCommonInstructions::JsCode',
    inlineCode: `${runtime}\n` +
      `var objects = eventsFunctionContext.getObjects("Object");\n` +
      `var taper = eventsFunctionContext.getArgument("Taper");\n` +
      `for (var i = 0; i < objects.length; i++) ${NS}.setOutlineLightTaper(objects[i], taper);\n`,
    parameterObjects: 'Object',
    useStrict: true
  }]
});

// Set Outline Opacity
functions.push({
  name: 'SetOutlineOpacity3D',
  fullName: 'Set 3D outline opacity',
  sentence: 'Set 3D outline opacity of _PARAM0_ to _PARAM1_',
  description: 'Change the 3D outline opacity (0 to 1).',
  functionType: 'Action',
  parameters: [objParam(), num('Opacity', 'Opacity value (0 to 1)', '1')],
  events: [{
    type: 'BuiltinCommonInstructions::JsCode',
    inlineCode: `${runtime}\n` +
      `if (typeof ${NS} !== 'undefined') {\n` +
      `  var objects = eventsFunctionContext.getObjects("Object");\n` +
      `  var o = eventsFunctionContext.getArgument("Opacity");\n` +
      `  for (var i = 0; i < objects.length; i++) {\n` +
      `    ${NS}.setOutlineOpacity(objects[i], o);\n` +
      `  }\n` +
      `}\n`,
    parameterObjects: 'Object',
    useStrict: true
  }]
});

// Set Outline Visibility
functions.push({
  name: 'SetOutlineVisible3D',
  fullName: 'Set 3D outline visibility',
  sentence: 'Set 3D outline visibility of _PARAM0_ to _PARAM1_',
  description: 'Show or hide the 3D outline without removing its resources.',
  functionType: 'Action',
  parameters: [objParam(), bool('Visible', 'Visible', 'yes')],
  events: [{
    type: 'BuiltinCommonInstructions::JsCode',
    inlineCode: `${runtime}\n` +
      `if (typeof ${NS} !== 'undefined') {\n` +
      `  var objects = eventsFunctionContext.getObjects("Object");\n` +
      `  var v = eventsFunctionContext.getArgument("Visible");\n` +
      `  for (var i = 0; i < objects.length; i++) {\n` +
      `    ${NS}.setOutlineVisible(objects[i], v);\n` +
      `  }\n` +
      `}\n`,
    parameterObjects: 'Object',
    useStrict: true
  }]
});

// Set Outline Pulse Speed
functions.push({
  name: 'SetOutlinePulseSpeed3D',
  fullName: 'Set 3D outline pulse speed',
  sentence: 'Set 3D outline pulse speed of _PARAM0_ to _PARAM1_',
  description: 'Change the 3D outline pulse animation speed (0 for static).',
  functionType: 'Action',
  parameters: [objParam(), num('PulseSpeed', 'Pulse speed (0 for static)', '0')],
  events: [{
    type: 'BuiltinCommonInstructions::JsCode',
    inlineCode: `${runtime}\n` +
      `if (typeof ${NS} !== 'undefined') {\n` +
      `  var objects = eventsFunctionContext.getObjects("Object");\n` +
      `  var p = eventsFunctionContext.getArgument("PulseSpeed");\n` +
      `  for (var i = 0; i < objects.length; i++) {\n` +
      `    ${NS}.setOutlinePulseSpeed(objects[i], p);\n` +
      `  }\n` +
      `}\n`,
    parameterObjects: 'Object',
    useStrict: true
  }]
});

// Set Outline Style
functions.push({
  name: 'SetOutlineStyle3D',
  fullName: 'Set 3D outline style',
  sentence: 'Set 3D outline style of _PARAM0_ to _PARAM1_',
  description: 'Change the 3D outline style (Hull, Wireframe, or Both).',
  functionType: 'Action',
  parameters: [objParam(), choiceParam('Style', 'Style', STYLES, 'Hull (Silhouette)')],
  events: [{
    type: 'BuiltinCommonInstructions::JsCode',
    inlineCode: `${runtime}\n` +
      `if (typeof ${NS} !== 'undefined') {\n` +
      `  var objects = eventsFunctionContext.getObjects("Object");\n` +
      `  var s = eventsFunctionContext.getArgument("Style");\n` +
      `  for (var i = 0; i < objects.length; i++) {\n` +
      `    ${NS}.setOutlineStyle(objects[i], s);\n` +
      `  }\n` +
      `}\n`,
    parameterObjects: 'Object',
    useStrict: true
  }]
});

// Set Outline Visible Through Walls
functions.push({
  name: 'SetOutlineVisibleThroughWalls3D',
  fullName: 'Set 3D outline visible through walls',
  sentence: 'Set 3D outline visible through walls of _PARAM0_ to _PARAM1_',
  description: 'Enable or disable X-Ray mode (visible through occluding walls).',
  functionType: 'Action',
  parameters: [objParam(), bool('VisibleThroughWalls', 'Visible through walls', 'yes')],
  events: [{
    type: 'BuiltinCommonInstructions::JsCode',
    inlineCode: `${runtime}\n` +
      `if (typeof ${NS} !== 'undefined') {\n` +
      `  var objects = eventsFunctionContext.getObjects("Object");\n` +
      `  var w = eventsFunctionContext.getArgument("VisibleThroughWalls");\n` +
      `  for (var i = 0; i < objects.length; i++) {\n` +
      `    ${NS}.setOutlineVisibleThroughWalls(objects[i], w);\n` +
      `  }\n` +
      `}\n`,
    parameterObjects: 'Object',
    useStrict: true
  }]
});

// Condition: Has Outline
functions.push({
  name: 'HasOutline3D',
  fullName: '3D outline is active',
  sentence: '_PARAM0_ has a 3D outline',
  description: 'Check if a 3D outline is currently active on the object.',
  functionType: 'Condition',
  parameters: [objParam()],
  events: [{
    type: 'BuiltinCommonInstructions::JsCode',
    inlineCode: `${runtime}\n` +
      `var objects = eventsFunctionContext.getObjects("Object");\n` +
      `var res = false;\n` +
      `if (typeof ${NS} !== 'undefined' && objects.length > 0) {\n` +
      `  res = ${NS}.hasOutline(objects[0]);\n` +
      `}\n` +
      `eventsFunctionContext.returnValue = res;\n`,
    parameterObjects: 'Object',
    useStrict: true
  }]
});

// Condition: Is Outline Visible
functions.push({
  name: 'IsOutlineVisible3D',
  fullName: '3D outline is visible',
  sentence: '3D outline of _PARAM0_ is visible',
  description: 'Check if the 3D outline on the object is currently visible.',
  functionType: 'Condition',
  parameters: [objParam()],
  events: [{
    type: 'BuiltinCommonInstructions::JsCode',
    inlineCode: `${runtime}\n` +
      `var objects = eventsFunctionContext.getObjects("Object");\n` +
      `var res = false;\n` +
      `if (typeof ${NS} !== 'undefined' && objects.length > 0) {\n` +
      `  res = ${NS}.isOutlineVisible(objects[0]);\n` +
      `}\n` +
      `eventsFunctionContext.returnValue = res;\n`,
    parameterObjects: 'Object',
    useStrict: true
  }]
});

// Expression: Outline Thickness
functions.push({
  name: 'OutlineThickness3D',
  fullName: '3D outline thickness',
  sentence: '',
  description: 'Get current 3D outline thickness.',
  functionType: 'Expression',
  expressionType: 'number',
  parameters: [objParam()],
  events: [{
    type: 'BuiltinCommonInstructions::JsCode',
    inlineCode: `${runtime}\n` +
      `var objects = eventsFunctionContext.getObjects("Object");\n` +
      `eventsFunctionContext.returnValue = (typeof ${NS} !== 'undefined' && objects.length > 0) ? ${NS}.getOutlineThickness(objects[0]) : 0;\n`,
    parameterObjects: 'Object',
    useStrict: true
  }]
});

// Expression: Outline Opacity
functions.push({
  name: 'OutlineOpacity3D',
  fullName: '3D outline opacity',
  sentence: '',
  description: 'Get current 3D outline opacity (0 to 1).',
  functionType: 'Expression',
  expressionType: 'number',
  parameters: [objParam()],
  events: [{
    type: 'BuiltinCommonInstructions::JsCode',
    inlineCode: `${runtime}\n` +
      `var objects = eventsFunctionContext.getObjects("Object");\n` +
      `eventsFunctionContext.returnValue = (typeof ${NS} !== 'undefined' && objects.length > 0) ? ${NS}.getOutlineOpacity(objects[0]) : 0;\n`,
    parameterObjects: 'Object',
    useStrict: true
  }]
});

// Expression: Outline Pulse Speed
functions.push({
  name: 'OutlinePulseSpeed3D',
  fullName: '3D outline pulse speed',
  sentence: '',
  description: 'Get current 3D outline pulse animation speed.',
  functionType: 'Expression',
  expressionType: 'number',
  parameters: [objParam()],
  events: [{
    type: 'BuiltinCommonInstructions::JsCode',
    inlineCode: `${runtime}\n` +
      `var objects = eventsFunctionContext.getObjects("Object");\n` +
      `eventsFunctionContext.returnValue = (typeof ${NS} !== 'undefined' && objects.length > 0) ? ${NS}.getOutlinePulseSpeed(objects[0]) : 0;\n`,
    parameterObjects: 'Object',
    useStrict: true
  }]
});

// Expression: Outline Color
functions.push({
  name: 'OutlineColor3D',
  fullName: '3D outline color',
  sentence: '',
  description: 'Get current 3D outline color (RGB string format).',
  functionType: 'StringExpression',
  expressionType: 'string',
  parameters: [objParam()],
  events: [{
    type: 'BuiltinCommonInstructions::JsCode',
    inlineCode: `${runtime}\n` +
      `var objects = eventsFunctionContext.getObjects("Object");\n` +
      `eventsFunctionContext.returnValue = (typeof ${NS} !== 'undefined' && objects.length > 0) ? ${NS}.getOutlineColor(objects[0]) : "";\n`,
    parameterObjects: 'Object',
    useStrict: true
  }]
});

// ------------------------------------------------------------- Events-Based Behavior
const behaviorParams = [objParam(), behaviorParam()];
const behaviorStart =
  `var object = eventsFunctionContext.getObjects('Object')[0];\n` +
  `if (!object) return;\n` +
  `var behavior = object.getBehavior(eventsFunctionContext.getBehaviorName('Behavior'));\n` +
  `if (!behavior) return;\n`;

const behaviorFunctions = [];

// Lifecycle: onCreated
behaviorFunctions.push({
  name: 'onCreated',
  fullName: 'onCreated',
  sentence: '',
  description: 'Initialize 3D outline on object creation.',
  functionType: 'Action',
  private: true,
  parameters: behaviorParams,
  events: [{
    type: 'BuiltinCommonInstructions::JsCode',
    inlineCode: `${runtime}\n` +
      behaviorStart +
      `if (typeof ${NS} !== 'undefined') {\n` +
      `  ${NS}.addOutline(runtimeScene, object, {\n` +
      `    color: behavior._getColor(),\n` +
      `    thickness: behavior._getThickness(),\n` +
      `    lightTaper: behavior._getLightTaper(),\n` +
      `    opacity: behavior._getOpacity(),\n` +
      `    style: behavior._getStyle(),\n` +
      `    visibleThroughWalls: behavior._getVisibleThroughWalls(),\n` +
      `    pulseSpeed: behavior._getPulseSpeed(),\n` +
      `    enabled: behavior._getEnabled()\n` +
      `  });\n` +
      `}\n`,
    parameterObjects: 'Object',
    useStrict: true
  }]
});

// Lifecycle: onDestroy
behaviorFunctions.push({
  name: 'onDestroy',
  fullName: 'onDestroy',
  sentence: '',
  description: 'Clean up outline when object is destroyed.',
  functionType: 'Action',
  private: true,
  parameters: behaviorParams,
  events: [{
    type: 'BuiltinCommonInstructions::JsCode',
    inlineCode: `${runtime}\n` +
      behaviorStart +
      `if (typeof ${NS} !== 'undefined') {\n` +
      `  ${NS}.removeOutline(object);\n` +
      `}\n`,
    parameterObjects: 'Object',
    useStrict: true
  }]
});

// Lifecycle: onActivate
behaviorFunctions.push({
  name: 'onActivate',
  fullName: 'onActivate',
  sentence: '',
  description: 'Enable outline when behavior is activated.',
  functionType: 'Action',
  private: true,
  parameters: behaviorParams,
  events: [{
    type: 'BuiltinCommonInstructions::JsCode',
    inlineCode: `${runtime}\n` +
      behaviorStart +
      `if (typeof ${NS} !== 'undefined') {\n` +
      `  ${NS}.setOutlineVisible(object, true);\n` +
      `}\n`,
    parameterObjects: 'Object',
    useStrict: true
  }]
});

// Lifecycle: onDeActivate
behaviorFunctions.push({
  name: 'onDeActivate',
  fullName: 'onDeActivate',
  sentence: '',
  description: 'Hide outline when behavior is deactivated.',
  functionType: 'Action',
  private: true,
  parameters: behaviorParams,
  events: [{
    type: 'BuiltinCommonInstructions::JsCode',
    inlineCode: `${runtime}\n` +
      behaviorStart +
      `if (typeof ${NS} !== 'undefined') {\n` +
      `  ${NS}.setOutlineVisible(object, false);\n` +
      `}\n`,
    parameterObjects: 'Object',
    useStrict: true
  }]
});

// Behavior Property Descriptors
const propertyDescriptors = [
  {
    name: 'Enabled',
    type: 'Boolean',
    value: 'true',
    label: 'Enabled',
    description: 'Whether the 3D outline is visible.',
    group: 'General'
  },
  {
    name: 'Color',
    type: 'Color',
    value: '255;215;0',
    label: 'Outline color',
    description: 'Outline color (RGB or hex).',
    group: 'Visual'
  },
  {
    name: 'Thickness',
    type: 'Number',
    value: '2',
    label: 'Thickness',
    description: 'Outline thickness (pixels or units).',
    group: 'Visual'
  },
  {
    name: 'LightTaper',
    type: 'Number',
    value: '0',
    label: 'Light taper (%)',
    description: 'Maximum thinning on the lit side of a silhouette. Try 70 for comic ink. 0 keeps a uniform width.',
    group: 'Visual'
  },
  {
    name: 'Opacity',
    type: 'Number',
    value: '1',
    label: 'Opacity',
    description: 'Outline opacity from 0 (transparent) to 1 (opaque).',
    group: 'Visual'
  },
  {
    name: 'Style',
    type: 'Choice',
    value: 'Hull (Silhouette)',
    extraInformation: STYLES,
    label: 'Style',
    description: 'Outline rendering technique.',
    group: 'Visual'
  },
  {
    name: 'VisibleThroughWalls',
    type: 'Boolean',
    value: 'false',
    label: 'Visible through walls',
    description: 'X-Ray mode: render outline on top of occluding 3D geometry.',
    group: 'Visual'
  },
  {
    name: 'PulseSpeed',
    type: 'Number',
    value: '0',
    label: 'Pulse speed',
    description: 'Pulsing glow animation speed (0 for static).',
    group: 'Animation'
  }
];

const behaviorObject = {
  name: BEHAVIOR_NAME,
  fullName: '3D Outline',
  description: 'Adds a customizable 3D outline to this 3D model or cube.',
  objectType: '',
  propertyDescriptors: propertyDescriptors,
  sharedPropertyDescriptors: [],
  eventsFunctions: behaviorFunctions
};

// Assemble full Extension
const extension = {
  name: EXTENSION_NAME,
  fullName: '3D Outline (Model & Cube)',
  version: '1.1.1',
  author: 'Twillion',
  authorIds: [],
  category: '3D',
  shortDescription: 'Add 3D silhouettes, light-tapered comic ink, and selection highlights to 3D models and cubes.',
  description: 'Adds customizable 3D outlines to 3D Models (Scene3D::Model3DObject, static and animated) and 3D Cubes (Scene3D::Cube3DObject). Supports silhouette inverted-hull extrusion with smooth corner normals (no corner tearing on cubes), edge wireframe contours, custom colors, thickness, opacity, visible through walls (X-Ray), and pulsing animation.',
  tags: ['3D', 'outline', 'highlight', 'selection', 'silhouette', 'cel-shading', 'wireframe', 'xray'],
  iconUrl: iconUrl,
  previewIconUrl: iconUrl,
  helpPath: '',
  extensionNamespace: '',
  dependencies: [],
  globalVariables: [],
  sceneVariables: [],
  eventsFunctions: functions,
  eventsBasedBehaviors: [behaviorObject],
  eventsBasedObjects: []
};

// Validate all JavaScript blocks
let blocks = 0;
for (const f of [...functions, ...behaviorFunctions]) {
  for (const e of f.events) {
    if ([...e.inlineCode].some(c => {
      const n = c.charCodeAt(0);
      return n < 9 || n === 11 || n === 12 || (n >= 14 && n < 32);
    })) {
      throw Error('Control character in ' + f.name);
    }
    new Function('runtimeScene', 'eventsFunctionContext', e.inlineCode);
    blocks++;
  }
}

const outputPath = path.join(here, `${EXTENSION_NAME}.json`);
fs.writeFileSync(outputPath, JSON.stringify(extension, null, 2) + '\n');
console.log(`Successfully compiled ${EXTENSION_NAME}.json! ${blocks} JavaScript blocks validated.`);
