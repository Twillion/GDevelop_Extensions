/**
 * build-extension.mjs — Builds MaterialSpecularAA3D.json
 * Run: node 3D/MaterialSpecularAA3D/build-extension.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

const rawRuntime = fs.readFileSync(path.join(here, 'SpecularAA3D.runtime.js'), 'utf8');
const iconSvg = fs.readFileSync(path.join(here, 'icon.svg'), 'utf8');
const iconUrl = 'data:image/svg+xml;base64,' + Buffer.from(iconSvg, 'utf8').toString('base64');

const EXTENSION_NAME = 'MaterialSpecularAA3D';
const BEHAVIOR_NAME = 'SpecularAA3D';
const SPECAA_BEHAVIOR_TYPE = `${EXTENSION_NAME}::${BEHAVIOR_NAME}`;
const SPECAA_NS = 'gdjs.__m3dSpecularAA';

const SPECAA_OB = [
  { name: 'Object', type: 'object', description: 'Object' },
  { name: 'Behavior', type: 'behavior', description: 'Behavior', supplementaryInformation: SPECAA_BEHAVIOR_TYPE },
];

const num = (name, description, value = '') => ({
  name, type: 'expression', description, ...(value ? { defaultValue: value } : {}),
});

const bool = (name, description) => ({ name, type: 'yesorno', description });

const safn = (name, fullName, sentence, description, functionType, parameters, code, opts = {}) => ({
  name, fullName, sentence, description, functionType,
  ...(opts.group ? { group: opts.group } : {}),
  private: opts.private === true,
  parameters: [...SPECAA_OB, ...parameters],
  events: [{
    type: 'BuiltinCommonInstructions::JsCode',
    inlineCode: (opts.withRuntime ? rawRuntime + '\n' : '') + code,
    parameterObjects: 'Object',
  }],
});

const specaaFunctions = [
  safn('doStepPreEvents', 'doStepPreEvents', '', '', 'Action', [],
    `var o = eventsFunctionContext.getObjects("Object");\n` +
    `if (!o.length || !${SPECAA_NS}) return;\n` +
    `var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `if (b) ${SPECAA_NS}.tick(b, o[0]);\n`,
    { withRuntime: true, private: true }),
  safn('onDestroy', 'onDestroy', '', '', 'Action', [],
    `var o = eventsFunctionContext.getObjects("Object");\n` +
    `if (!o.length || !${SPECAA_NS}) return;\n` +
    `var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `if (b) ${SPECAA_NS}.dispose(b, o[0]);\n`, { private: true }),

  safn('SetEnabled', 'Set enabled', 'Set specular AA enabled on _PARAM0_ to _PARAM2_',
    'Enable or disable specular anti-aliasing on this object.',
    'Action', [bool('Enabled', 'Enabled')],
    `if (!${SPECAA_NS}) return;\n` +
    `var o = eventsFunctionContext.getObjects("Object");\n` +
    `var n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < o.length; i++) {\n` +
    `  var b = o[i].getBehavior(n);\n` +
    `  if (b) {\n` +
    `    b._setEnabled(eventsFunctionContext.getArgument("Enabled"));\n` +
    `    ${SPECAA_NS}.tick(b, o[i]);\n` +
    `  }\n` +
    `}\n`, { group: 'Specular AA' }),

  safn('SetFilterWidth', 'Set filter width', 'Set specular AA filter width on _PARAM0_ to _PARAM2_',
    'Set variance of the pixel filter kernel (default 0.02).',
    'Action', [num('Value', 'Filter width (0 to 4)', '0.02')],
    `if (!${SPECAA_NS}) return;\n` +
    `var o = eventsFunctionContext.getObjects("Object");\n` +
    `var n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < o.length; i++) {\n` +
    `  var b = o[i].getBehavior(n);\n` +
    `  if (b) {\n` +
    `    b._setFilterWidth(eventsFunctionContext.getArgument("Value"));\n` +
    `    ${SPECAA_NS}.tick(b, o[i]);\n` +
    `  }\n` +
    `}\n`, { group: 'Specular AA' }),

  safn('SetClampThreshold', 'Set clamp threshold', 'Set specular AA clamp threshold on _PARAM0_ to _PARAM2_',
    'Upper bound on added roughness in alpha-squared domain (default 0.18).',
    'Action', [num('Value', 'Clamp threshold (0 to 1)', '0.18')],
    `if (!${SPECAA_NS}) return;\n` +
    `var o = eventsFunctionContext.getObjects("Object");\n` +
    `var n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < o.length; i++) {\n` +
    `  var b = o[i].getBehavior(n);\n` +
    `  if (b) {\n` +
    `    b._setClampThreshold(eventsFunctionContext.getArgument("Value"));\n` +
    `    ${SPECAA_NS}.tick(b, o[i]);\n` +
    `  }\n` +
    `}\n`, { group: 'Specular AA' }),

  safn('SetIncludeGeometricCurvature', 'Set geometric curvature filtering', 'Set geometric curvature filtering on _PARAM0_ to _PARAM2_',
    'Additionally filter geometric normal curvature.',
    'Action', [bool('Enabled', 'Also filter geometric curvature')],
    `if (!${SPECAA_NS}) return;\n` +
    `var o = eventsFunctionContext.getObjects("Object");\n` +
    `var n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < o.length; i++) {\n` +
    `  var b = o[i].getBehavior(n);\n` +
    `  if (b) {\n` +
    `    b._setIncludeGeometricCurvature(eventsFunctionContext.getArgument("Enabled"));\n` +
    `    ${SPECAA_NS}.tick(b, o[i]);\n` +
    `  }\n` +
    `}\n`, { group: 'Specular AA' }),

  safn('IsEnabled', 'Is enabled', '_PARAM0_ specular AA is enabled',
    'True if specular anti-aliasing is enabled on this object.',
    'Condition', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = false;\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getEnabled) r = !!b._getEnabled();\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Specular AA' }),

  safn('FilterWidth', 'Filter width', '', 'Current filter width variance value.', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = 0.02;\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getFilterWidth) r = Number(b._getFilterWidth());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Specular AA' }),

  safn('ClampThreshold', 'Clamp threshold', '', 'Current roughness clamping threshold value.', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = 0.18;\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getClampThreshold) r = Number(b._getClampThreshold());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Specular AA' }),

  safn('IsFiltering', 'Specular AA is active', '_PARAM0_ specular anti-aliasing is active',
    'True when the shader filter is actively filtering specular highlights.',
    'Condition', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = false;\n` +
    `if (o.length && ${SPECAA_NS}) {\n` +
    `  var root = o[0].get3DRendererObject ? o[0].get3DRendererObject() : null;\n` +
    `  if (root && root.traverse) {\n` +
    `    root.traverse(function(nd) {\n` +
    `      if (r || !nd.isMesh || !nd.material) return;\n` +
    `      var ms = Array.isArray(nd.material) ? nd.material : [nd.material];\n` +
    `      for (var i = 0; i < ms.length; i++) {\n` +
    `        var s = ${SPECAA_NS}.settingsOf(ms[i]);\n` +
    `        if (s && s.enabled) r = true;\n` +
    `      }\n` +
    `    });\n` +
    `  }\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Diagnostics' }),

  safn('IsCorePresent', 'Material 3D Core is present', '_PARAM0_ has Material 3D Core active',
    'True when Material 3D Core is active on this object.', 'Condition', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = false;\n` +
    `if (o.length) {\n` +
    `  var root = (typeof o[0].get3DRendererObject === "function") ? o[0].get3DRendererObject() : null;\n` +
    `  r = !!(root && gdjs.__materialController3D && gdjs.__materialController3D.hasCore(o[0], root));\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Diagnostics' }),
];

const prop = (name, type, label, description, defaultValue, extra = {}) => ({
  name, type, label, description, value: String(defaultValue),
  ...(extra.extraInformation ? { extraInformation: extra.extraInformation } : {}),
  ...(extra.group ? { group: extra.group } : {}),
});

const propertyDescriptors = [
  prop('Enabled', 'Boolean', 'Enabled', 'Filter specular highlights on this object.', 'true', { group: 'Specular AA' }),
  prop('FilterWidth', 'Number', 'Filter width', 'Pixel filter kernel variance (default 0.02).', '0.02', { group: 'Specular AA' }),
  prop('ClampThreshold', 'Number', 'Clamp threshold', 'Upper bound on added roughness in alpha-squared domain (default 0.18).', '0.18', { group: 'Specular AA' }),
  prop('IncludeGeometricCurvature', 'Boolean', 'Also filter geometric curvature', 'Additionally run the filter on the geometric normal.', 'false', { group: 'Specular AA' }),
];

const behavior = {
  name: BEHAVIOR_NAME,
  fullName: 'Specular Anti-Aliasing 3D',
  description: 'Removes specular sparkle and shimmer from rough and normal-mapped surfaces using Tokuyoshi & Kaplanyan 2019 filtering.',
  objectType: '',
  propertyDescriptors,
  eventsFunctions: specaaFunctions,
};

const extension = {
  author: 'Christopher Monhollen (Twillion)',
  category: '3D',
  extensionNamespace: '',
  fullName: 'Material 3D: Specular AA',
  name: EXTENSION_NAME,
  version: '1.0.0',
  shortDescription: 'Filters specular highlights and geometric roughness to eliminate shimmering and fireflies on Material 3D Core.',
  description: `**Material 3D: Specular AA** implements Tokuyoshi & Kaplanyan 2019 geometric specular anti-aliasing for Three.js PBR surfaces.

### Features
- **Eliminates High-Frequency Sparkle:** Filters sub-pixel normal map roughness to remove moiré and flickering specular reflections.
- **Filters Clearcoat & Metal:** Smooths grazing specular fireflies without blurring the base texture.
- **Geometric Normal Curvature:** Optional geometric curvature guard for sharp polygonal edges.
- Injects directly into the **Material 3D: Core** shader chain.`,
  helpPath: '',
  iconUrl: iconUrl,
  previewIconUrl: iconUrl,
  tags: ['3D', 'material', 'anti-aliasing', 'specular', 'shimmer', 'normal map', 'shader'],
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
const out = path.join(here, 'MaterialSpecularAA3D.json');
fs.writeFileSync(out, json, 'utf8');

const counts = behavior.eventsFunctions.reduce((acc, f) => {
  const k = f.private ? 'lifecycle' : f.functionType;
  acc[k] = (acc[k] || 0) + 1;
  return acc;
}, {});

console.log(`========================================`);
console.log(` Successfully built ${path.basename(out)}`);
console.log(` Output size:        ${(json.length / 1024).toFixed(1)} KB`);
console.log(` SpecularAA3D:       ${propertyDescriptors.length} props, ${JSON.stringify(counts)}`);
console.log(`========================================`);
