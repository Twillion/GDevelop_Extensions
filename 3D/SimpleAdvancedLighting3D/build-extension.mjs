/**
 * build-extension.mjs
 * Compiles SimpleAdvancedLighting3D.json manifest for GDevelop 5.
 *
 * Run: node 3D/SimpleAdvancedLighting3D/build-extension.mjs
 */

import fs from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const rawRuntime = fs.readFileSync(path.join(here, 'SimpleAdvancedLighting3D.runtime.js'), 'utf8');

// Embed ShaderChain ahead of runtime
const rawChainRuntime = fs.readFileSync(
  path.join(here, '..', 'MaterialMaster', 'ShaderChain.runtime.js'),
  'utf8'
);
const runtime = rawChainRuntime + '\n' + rawRuntime;

// Control character validation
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
  console.error(`Control character U+${code} in ${where} at line ${line}, column ${col}.`);
  process.exit(1);
};
checkControlChars(rawRuntime, 'SimpleAdvancedLighting3D.runtime.js');
checkControlChars(rawChainRuntime, 'ShaderChain.runtime.js');

// Icon SVG
let iconUrl = '';
const iconPath = path.join(here, 'icon.svg');
if (fs.existsSync(iconPath)) {
  const iconSvg = fs.readFileSync(iconPath, 'utf8');
  iconUrl = 'data:image/svg+xml;base64,' + Buffer.from(iconSvg, 'utf8').toString('base64');
}

// Helpers for property declarations
const num = (name, description, value = '') => ({
  name,
  type: 'expression',
  description,
  ...(value ? { defaultValue: value } : {}),
});
const str = (name, description, value = '') => ({
  name,
  type: 'string',
  description,
  ...(value ? { defaultValue: value } : {}),
});
const bool = (name, description) => ({ name, type: 'yesorno', description });
const col = (name, description, value = '') => ({
  name,
  type: 'color',
  description,
  ...(value ? { defaultValue: value } : {}),
});
const choice = (name, description, options) => ({
  name,
  type: 'stringWithSelector',
  description,
  supplementaryInformation: JSON.stringify(options),
});

const prop = (name, type, label, description, value, group = 'Lighting', extraInformation = []) => ({
  name,
  type,
  value,
  label,
  description,
  group,
  ...(extraInformation && extraInformation.length > 0 ? { extraInformation } : {}),
});

/* =========================================================================
 * CUSTOM 3D OBJECT PROPERTY DESCRIPTORS
 * ========================================================================= */

const spotLightProps = [
  prop('Intensity', 'Number', 'Intensity', 'Brightness multiplier using GDevelop r160 scale', '20', 'Lighting'),
  prop('Radius', 'Number', 'Radius (m)', 'Visible reach and attenuation radius in meters', '2', 'Lighting'),
  prop('SpotAngle', 'Number', 'Spot Half-Angle', 'Angle from the light axis to the outer cone edge in degrees (1 to 89)', '45', 'Lighting'),
  prop('Penumbra', 'Number', 'Penumbra Softness', 'Cone falloff softness (0.0 to 1.0)', '0.2', 'Lighting'),
  prop('ColorMode', 'Choice', 'Color Mode', 'Direct RGB color picker or physical Kelvin temperature', 'RGB', 'Lighting', ['RGB', 'Kelvin']),
  prop('Colour', 'Color', 'Colour', 'Light colour in RGB format', '255;244;230', 'Lighting'),
  prop('TemperatureK', 'Number', 'Color Temperature (K)', 'Temperature in Kelvin (1000K to 12000K)', '6500', 'Lighting'),
  prop('CastShadows', 'Boolean', 'Cast Shadows (pending)', 'Reserved for the spot shadow pass; currently direct light only', 'false', 'Shadows'),
  prop('ShadowBias', 'Number', 'Shadow Bias (pending)', 'Reserved for the spot shadow pass; does not affect direct light', '0.001', 'Shadows'),
  prop('ShadowFilter', 'Choice', 'Shadow Filter (pending)', 'Reserved for PCF/VSM spot shadow filtering; not active yet', 'Inherit', 'Shadows', ['Inherit', 'PCF', 'VSM']),
  prop('Mobility', 'Choice', 'Mobility', 'Authoring hint for future transform/shadow caching; direct lighting updates every frame', 'Movable', 'Performance', ['Movable', 'Static']),
];

const spotLightPropertiesFolderStructure = {
  folderName: '__ROOT',
  children: [
    {
      folderName: 'Lighting',
      children: [
        { propertyName: 'Intensity' },
        { propertyName: 'Radius' },
        { propertyName: 'SpotAngle' },
        { propertyName: 'Penumbra' },
        { propertyName: 'ColorMode' },
        { propertyName: 'Colour' },
        { propertyName: 'TemperatureK' },
      ],
    },
    {
      folderName: 'Shadows',
      children: [
        { propertyName: 'CastShadows' },
        { propertyName: 'ShadowBias' },
        { propertyName: 'ShadowFilter' },
      ],
    },
    {
      folderName: 'Performance',
      children: [
        { propertyName: 'Mobility' },
      ],
    },
  ],
};

const pointLightProps = [
  prop('Intensity', 'Number', 'Intensity', 'Brightness multiplier', '20', 'Lighting'),
  prop('Radius', 'Number', 'Radius (m)', 'Visible reach and attenuation radius in meters', '2', 'Lighting'),
  prop('ColorMode', 'Choice', 'Color Mode', 'Direct RGB color picker or physical Kelvin temperature', 'RGB', 'Lighting', ['RGB', 'Kelvin']),
  prop('Colour', 'Color', 'Colour', 'Light colour in RGB format', '255;244;230', 'Lighting'),
  prop('TemperatureK', 'Number', 'Color Temperature (K)', 'Temperature in Kelvin (1000K to 12000K)', '6500', 'Lighting'),
  prop('ShadowBias', 'Number', 'Shadow Bias (unused)', 'Point-light shadow maps are intentionally not supported', '0.001', 'Shadows'),
  prop('Mobility', 'Choice', 'Mobility', 'Authoring hint; direct lighting updates every frame', 'Movable', 'Performance', ['Movable', 'Static']),
];

const pointLightPropertiesFolderStructure = {
  folderName: '__ROOT',
  children: [
    {
      folderName: 'Lighting',
      children: [
        { propertyName: 'Intensity' },
        { propertyName: 'Radius' },
        { propertyName: 'ColorMode' },
        { propertyName: 'Colour' },
        { propertyName: 'TemperatureK' },
      ],
    },
    {
      folderName: 'Shadows',
      children: [
        { propertyName: 'ShadowBias' },
      ],
    },
    {
      folderName: 'Performance',
      children: [
        { propertyName: 'Mobility' },
      ],
    },
  ],
};

const directionalLightProps = [
  prop('Intensity', 'Number', 'Intensity', 'Sun brightness multiplier', '1.0', 'Lighting'),
  prop('ColorMode', 'Choice', 'Color Mode', 'Direct RGB color picker or physical Kelvin temperature', 'RGB', 'Lighting', ['RGB', 'Kelvin']),
  prop('Colour', 'Color', 'Colour', 'Sun colour in RGB format', '255;250;240', 'Lighting'),
  prop('TemperatureK', 'Number', 'Color Temperature (K)', 'Temperature in Kelvin (e.g. 5500K daylight)', '5500', 'Lighting'),
  prop('CastShadows', 'Boolean', 'Cast Shadows (experimental)', 'Uses native Three.js directional shadow mapping when available; CSM is not implemented', 'false', 'Shadows'),
  prop('ShadowBias', 'Number', 'Shadow Bias', 'Native directional shadow bias; CSM is not implemented', '0.0005', 'Shadows'),
  prop('CSMCascades', 'Choice', 'CSM Cascades (pending)', 'Reserved for future cascaded shadows; currently ignored', 'Auto', 'Shadows', ['Auto', '1', '2', '3', '4']),
  prop('MaxDistance', 'Number', 'Shadow Camera Far (m)', 'Native directional shadow camera far plane in meters; CSM is not implemented', '100', 'Shadows'),
];

const directionalLightPropertiesFolderStructure = {
  folderName: '__ROOT',
  children: [
    {
      folderName: 'Lighting',
      children: [
        { propertyName: 'Intensity' },
        { propertyName: 'ColorMode' },
        { propertyName: 'Colour' },
        { propertyName: 'TemperatureK' },
      ],
    },
    {
      folderName: 'Shadows',
      children: [
        { propertyName: 'CastShadows' },
        { propertyName: 'ShadowBias' },
        { propertyName: 'CSMCascades' },
        { propertyName: 'MaxDistance' },
      ],
    },
  ],
};

/* =========================================================================
 * BEHAVIOR PROPERTIES
 * ========================================================================= */

const shadowObjectProps = [
  prop('castShadows', 'Boolean', 'Cast Native Shadows', 'Participates in native Three.js shadows when a native shadow-casting light is present; spot/CSM owned maps are pending', 'true'),
  prop('receiveShadows', 'Boolean', 'Receive Native Shadows', 'Receives native Three.js shadows when enabled; spot/CSM owned maps are pending', 'true'),
  prop('shadowBias', 'Number', 'Shadow Bias Offset', 'Additional receiver/caster bias offset for this mesh', '0.0', 'Shadows'),
  prop('mobility', 'Choice', 'Mobility', 'Static promises fixed transform for cached maps', 'Movable', 'Performance', ['Movable', 'Static']),
];

const managerProps = [
  prop('quality', 'Choice', 'Quality Preset', 'Scalability preset owning budgets', 'Balanced', 'General', ['Low', 'Balanced', 'High', 'Custom']),
  prop('globalIntensity', 'Number', 'Global Intensity', 'Scene-wide lighting multiplier', '1.0'),
  prop('defaultFilter', 'Choice', 'Default Shadow Filter (pending)', 'Reserved for owned spot/CSM shadows; currently does not affect direct lighting', 'PCF', 'Shadows', ['PCF', 'VSM']),
  prop('defaultShadowBias', 'Number', 'Default Shadow Bias', 'Global shadow acne bias fallback for lights (default: 0.001)', '0.001', 'Shadows'),
  prop('directionalCSM', 'Choice', 'Directional CSM (pending)', 'Reserved for future cascaded sun shadows', 'Disabled', 'Shadows', ['Auto', 'Enabled', 'Disabled']),
  prop('adoptNativeSun', 'Boolean', 'Adopt Native Sun (pending)', 'Reserved for future native sun adoption; does not upgrade the scene sun yet', 'false', 'Shadows'),
  prop('customMaxLights', 'Number', 'Custom Max Lights', 'Max lights in Custom mode (32-256)', '128', 'Custom Presets'),
  prop('customLightsPerCluster', 'Number', 'Custom Lights / Cluster', 'Max lights per cluster in Custom mode (8-32)', '24', 'Custom Presets'),
  prop('customShadowSlots', 'Number', 'Custom Shadow Slots', 'Active shadow spot slots in Custom mode (0-4)', '2', 'Custom Presets'),
  prop('customShadowMapSize', 'Number', 'Custom Shadow Map Size', 'Resolution of shadow maps (256, 512, 1024)', '512', 'Custom Presets'),
  prop('customCSMCascades', 'Number', 'Custom CSM Cascades', 'Number of CSM cascades in Custom mode (1-4)', '2', 'Custom Presets'),
  prop('customCSMMapSize', 'Number', 'Custom CSM Map Size', 'Resolution of CSM atlas (512, 1024, 2048)', '1024', 'Custom Presets'),
];

/* =========================================================================
 * OBJECT EVENT INSTRUCTION & FUNCTION HELPERS
 * ========================================================================= */

const ev = (inlineCode, { withRuntime = false } = {}) => [
  {
    type: 'BuiltinCommonInstructions::JsCode',
    inlineCode: (withRuntime ? runtime + '\n' : '') + inlineCode,
    parameterObjects: 'Object',
    useStrict: true,
    eventsSheetExpanded: true,
  },
];

const objFn = (objectName, name, fullName, sentence, description, functionType, parameters, code, opts = {}) => ({
  name,
  fullName,
  sentence,
  description,
  functionType,
  ...(opts.group ? { group: opts.group } : {}),
  ...(opts.private ? { private: true } : {}),
  parameters: [
    {
      name: 'Object',
      type: 'object',
      description: fullName || name,
      supplementaryInformation: `SimpleAdvancedLighting3D::${objectName}`,
    },
    ...parameters,
  ],
  events: ev(
    `const object = (typeof objects !== 'undefined' && objects && objects.length)\n` +
    `  ? objects[0]\n` +
    `  : (eventsFunctionContext.getObjects ? eventsFunctionContext.getObjects('Object')[0] : null);\n` +
    `if (!object) return;\n` +
    code,
    opts
  ),
  ...(opts.expressionType ? { expressionType: { type: opts.expressionType } } : {}),
});

/* =========================================================================
 * CUSTOM 3D OBJECT FUNCTIONS
 * ========================================================================= */

// 1. ClusteredSpotLight3D
const spotLightFunctions = [
  // Lifecycle
  objFn('ClusteredSpotLight3D', 'onCreated', '', '', '', 'Action', [], `if (gdjs.__simpleAdvancedLighting3D && gdjs.__simpleAdvancedLighting3D.initHostLight) {\n  gdjs.__simpleAdvancedLighting3D.initHostLight(object, 'Spot', object.getInstanceContainer());\n}\n`, { withRuntime: true }),
  objFn('ClusteredSpotLight3D', 'onHotReloading', '', '', '', 'Action', [], `if (gdjs.__simpleAdvancedLighting3D && gdjs.__simpleAdvancedLighting3D.initHostLight) {\n  gdjs.__simpleAdvancedLighting3D.initHostLight(object, 'Spot', object.getInstanceContainer());\n}\n`, { withRuntime: true }),
  objFn('ClusteredSpotLight3D', 'doStepPreEvents', '', '', '', 'Action', [], `if (gdjs.__simpleAdvancedLighting3D && gdjs.__simpleAdvancedLighting3D.syncHostLight) {\n  gdjs.__simpleAdvancedLighting3D.syncHostLight(object);\n}\n`),
  objFn('ClusteredSpotLight3D', 'onDestroy', '', '', '', 'Action', [], `if (gdjs.__simpleAdvancedLighting3D && gdjs.__simpleAdvancedLighting3D.destroyHostLight) {\n  gdjs.__simpleAdvancedLighting3D.destroyHostLight(object);\n}\n`),

  // Actions
  objFn('ClusteredSpotLight3D', 'SetIntensity', 'Set intensity', 'Set intensity of _PARAM0_ to _PARAM1_', 'Change the light intensity.', 'Action', [num('Intensity', 'Intensity', '20')], `const state = gdjs.__simpleAdvancedLighting3D ? gdjs.__simpleAdvancedLighting3D.getHostLight(object) : null;\nif (state) state.setIntensity(eventsFunctionContext.getArgument("Intensity"));\n`, { group: 'Lighting' }),
  objFn('ClusteredSpotLight3D', 'SetRadius', 'Set radius', 'Set radius of _PARAM0_ to _PARAM1_', 'Change the light radius in meters.', 'Action', [num('Radius', 'Radius (m)', '2')], `const state = gdjs.__simpleAdvancedLighting3D ? gdjs.__simpleAdvancedLighting3D.getHostLight(object) : null;\nif (state) state.setRadius(eventsFunctionContext.getArgument("Radius"));\n`, { group: 'Lighting' }),
  objFn('ClusteredSpotLight3D', 'SetSpotAngle', 'Set spot half-angle', 'Set spot half-angle of _PARAM0_ to _PARAM1_', 'Change the angle from the axis to the outer cone edge (1 to 89 degrees).', 'Action', [num('Angle', 'Spot half-angle (°)', '45')], `const state = gdjs.__simpleAdvancedLighting3D ? gdjs.__simpleAdvancedLighting3D.getHostLight(object) : null;\nif (state) state.setSpotAngle(eventsFunctionContext.getArgument("Angle"));\n`, { group: 'Lighting' }),
  objFn('ClusteredSpotLight3D', 'SetColour', 'Set colour', 'Set colour of _PARAM0_ to _PARAM1_', 'Change the light colour (RGB).', 'Action', [col('Colour', 'Colour', '255;244;230')], `const state = gdjs.__simpleAdvancedLighting3D ? gdjs.__simpleAdvancedLighting3D.getHostLight(object) : null;\nif (state) state.setColour(eventsFunctionContext.getArgument("Colour"));\n`, { group: 'Lighting' }),
  objFn('ClusteredSpotLight3D', 'SetTemperatureK', 'Set temperature (Kelvin)', 'Set color temperature of _PARAM0_ to _PARAM1_ K', 'Change the light color temperature in Kelvin (1000 to 12000).', 'Action', [num('TemperatureK', 'Temperature (K)', '6500')], `const state = gdjs.__simpleAdvancedLighting3D ? gdjs.__simpleAdvancedLighting3D.getHostLight(object) : null;\nif (state) state.setTemperatureK(eventsFunctionContext.getArgument("TemperatureK"));\n`, { group: 'Lighting' }),
  objFn('ClusteredSpotLight3D', 'SetCastShadows', 'Enable or disable shadows', 'Set cast shadows of _PARAM0_ to _PARAM1_', 'Enable or disable real-time shadow casting for this light.', 'Action', [bool('CastShadows', 'Cast shadows')], `const state = gdjs.__simpleAdvancedLighting3D ? gdjs.__simpleAdvancedLighting3D.getHostLight(object) : null;\nif (state) state.setCastShadows(eventsFunctionContext.getArgument("CastShadows"));\n`, { group: 'Shadows' }),
  objFn('ClusteredSpotLight3D', 'SetShadowBias', 'Set shadow bias', 'Set shadow bias of _PARAM0_ to _PARAM1_', 'Adjust shadow bias offset to eliminate shadow acne or Peter Panning artifacts.', 'Action', [num('Bias', 'Shadow bias (e.g. 0.001)', '0.001')], `const state = gdjs.__simpleAdvancedLighting3D ? gdjs.__simpleAdvancedLighting3D.getHostLight(object) : null;\nif (state) state.setShadowBias(eventsFunctionContext.getArgument("Bias"));\n`, { group: 'Shadows' }),
  objFn('ClusteredSpotLight3D', 'SetShadowFilter', 'Set shadow filter', 'Set shadow filter of _PARAM0_ to _PARAM1_', 'Change the shadow filtering technique (Inherit, PCF, or VSM). Recommended: Use PCF for sharp shadows, or VSM for smooth soft penumbras.', 'Action', [choice('Filter', 'Shadow filter', ['Inherit', 'PCF', 'VSM'])], `const state = gdjs.__simpleAdvancedLighting3D ? gdjs.__simpleAdvancedLighting3D.getHostLight(object) : null;\nif (state) state.setShadowFilter(eventsFunctionContext.getArgument("Filter"));\n`, { group: 'Shadows' }),

  // Conditions
  objFn('ClusteredSpotLight3D', 'IsCastingShadows', 'Is actually casting shadows', '_PARAM0_ is casting shadows', 'Currently always false: the owned spot shadow pass is pending.', 'Condition', [], `eventsFunctionContext.returnValue = false;\n`, { group: 'Shadows' }),

  // Expressions
  objFn('ClusteredSpotLight3D', 'Intensity', 'Intensity', '_PARAM0_.Intensity()', 'Return the light intensity.', 'Expression', [], `const state = gdjs.__simpleAdvancedLighting3D ? gdjs.__simpleAdvancedLighting3D.getHostLight(object) : null;\neventsFunctionContext.returnValue = state ? state.getIntensity() : 0;\n`, { group: 'Lighting', expressionType: 'number' }),
  objFn('ClusteredSpotLight3D', 'Radius', 'Radius', '_PARAM0_.Radius()', 'Return the light radius in meters.', 'Expression', [], `const state = gdjs.__simpleAdvancedLighting3D ? gdjs.__simpleAdvancedLighting3D.getHostLight(object) : null;\neventsFunctionContext.returnValue = state ? state.getRadius() : 0;\n`, { group: 'Lighting', expressionType: 'number' }),
  objFn('ClusteredSpotLight3D', 'SpotAngle', 'Spot angle', '_PARAM0_.SpotAngle()', 'Return the spot cone angle in degrees.', 'Expression', [], `const state = gdjs.__simpleAdvancedLighting3D ? gdjs.__simpleAdvancedLighting3D.getHostLight(object) : null;\neventsFunctionContext.returnValue = state ? state.getSpotAngle() : 45;\n`, { group: 'Lighting', expressionType: 'number' }),
  objFn('ClusteredSpotLight3D', 'ShadowBias', 'Shadow bias', '_PARAM0_.ShadowBias()', 'Return the light shadow bias offset.', 'Expression', [], `const state = gdjs.__simpleAdvancedLighting3D ? gdjs.__simpleAdvancedLighting3D.getHostLight(object) : null;\neventsFunctionContext.returnValue = state ? state.getShadowBias() : 0.001;\n`, { group: 'Shadows', expressionType: 'number' }),
  objFn('ClusteredSpotLight3D', 'TemperatureK', 'Temperature (Kelvin)', '_PARAM0_.TemperatureK()', 'Return the light color temperature in Kelvin.', 'Expression', [], `const state = gdjs.__simpleAdvancedLighting3D ? gdjs.__simpleAdvancedLighting3D.getHostLight(object) : null;\neventsFunctionContext.returnValue = state ? state.getTemperatureK() : 6500;\n`, { group: 'Lighting', expressionType: 'number' }),
];

// 2. ClusteredPointLight3D
const pointLightFunctions = [
  // Lifecycle
  objFn('ClusteredPointLight3D', 'onCreated', '', '', '', 'Action', [], `if (gdjs.__simpleAdvancedLighting3D && gdjs.__simpleAdvancedLighting3D.initHostLight) {\n  gdjs.__simpleAdvancedLighting3D.initHostLight(object, 'Point', object.getInstanceContainer());\n}\n`, { withRuntime: true }),
  objFn('ClusteredPointLight3D', 'onHotReloading', '', '', '', 'Action', [], `if (gdjs.__simpleAdvancedLighting3D && gdjs.__simpleAdvancedLighting3D.initHostLight) {\n  gdjs.__simpleAdvancedLighting3D.initHostLight(object, 'Point', object.getInstanceContainer());\n}\n`, { withRuntime: true }),
  objFn('ClusteredPointLight3D', 'doStepPreEvents', '', '', '', 'Action', [], `if (gdjs.__simpleAdvancedLighting3D && gdjs.__simpleAdvancedLighting3D.syncHostLight) {\n  gdjs.__simpleAdvancedLighting3D.syncHostLight(object);\n}\n`),
  objFn('ClusteredPointLight3D', 'onDestroy', '', '', '', 'Action', [], `if (gdjs.__simpleAdvancedLighting3D && gdjs.__simpleAdvancedLighting3D.destroyHostLight) {\n  gdjs.__simpleAdvancedLighting3D.destroyHostLight(object);\n}\n`),

  // Actions
  objFn('ClusteredPointLight3D', 'SetIntensity', 'Set intensity', 'Set intensity of _PARAM0_ to _PARAM1_', 'Change the light intensity.', 'Action', [num('Intensity', 'Intensity', '20')], `const state = gdjs.__simpleAdvancedLighting3D ? gdjs.__simpleAdvancedLighting3D.getHostLight(object) : null;\nif (state) state.setIntensity(eventsFunctionContext.getArgument("Intensity"));\n`, { group: 'Lighting' }),
  objFn('ClusteredPointLight3D', 'SetRadius', 'Set radius', 'Set radius of _PARAM0_ to _PARAM1_', 'Change the light radius in meters.', 'Action', [num('Radius', 'Radius (m)', '2')], `const state = gdjs.__simpleAdvancedLighting3D ? gdjs.__simpleAdvancedLighting3D.getHostLight(object) : null;\nif (state) state.setRadius(eventsFunctionContext.getArgument("Radius"));\n`, { group: 'Lighting' }),
  objFn('ClusteredPointLight3D', 'SetColour', 'Set colour', 'Set colour of _PARAM0_ to _PARAM1_', 'Change the light colour (RGB).', 'Action', [col('Colour', 'Colour', '255;244;230')], `const state = gdjs.__simpleAdvancedLighting3D ? gdjs.__simpleAdvancedLighting3D.getHostLight(object) : null;\nif (state) state.setColour(eventsFunctionContext.getArgument("Colour"));\n`, { group: 'Lighting' }),
  objFn('ClusteredPointLight3D', 'SetTemperatureK', 'Set temperature (Kelvin)', 'Set color temperature of _PARAM0_ to _PARAM1_ K', 'Change the light color temperature in Kelvin (1000 to 12000).', 'Action', [num('TemperatureK', 'Temperature (K)', '6500')], `const state = gdjs.__simpleAdvancedLighting3D ? gdjs.__simpleAdvancedLighting3D.getHostLight(object) : null;\nif (state) state.setTemperatureK(eventsFunctionContext.getArgument("TemperatureK"));\n`, { group: 'Lighting' }),
  objFn('ClusteredPointLight3D', 'SetShadowBias', 'Set shadow bias', 'Set shadow bias of _PARAM0_ to _PARAM1_', 'Adjust shadow bias offset to eliminate shadow acne.', 'Action', [num('Bias', 'Shadow bias (e.g. 0.001)', '0.001')], `const state = gdjs.__simpleAdvancedLighting3D ? gdjs.__simpleAdvancedLighting3D.getHostLight(object) : null;\nif (state) state.setShadowBias(eventsFunctionContext.getArgument("Bias"));\n`, { group: 'Shadows' }),

  // Expressions
  objFn('ClusteredPointLight3D', 'Intensity', 'Intensity', '_PARAM0_.Intensity()', 'Return the light intensity.', 'Expression', [], `const state = gdjs.__simpleAdvancedLighting3D ? gdjs.__simpleAdvancedLighting3D.getHostLight(object) : null;\neventsFunctionContext.returnValue = state ? state.getIntensity() : 0;\n`, { group: 'Lighting', expressionType: 'number' }),
  objFn('ClusteredPointLight3D', 'Radius', 'Radius', '_PARAM0_.Radius()', 'Return the light radius in meters.', 'Expression', [], `const state = gdjs.__simpleAdvancedLighting3D ? gdjs.__simpleAdvancedLighting3D.getHostLight(object) : null;\neventsFunctionContext.returnValue = state ? state.getRadius() : 0;\n`, { group: 'Lighting', expressionType: 'number' }),
  objFn('ClusteredPointLight3D', 'ShadowBias', 'Shadow bias', '_PARAM0_.ShadowBias()', 'Return the light shadow bias offset.', 'Expression', [], `const state = gdjs.__simpleAdvancedLighting3D ? gdjs.__simpleAdvancedLighting3D.getHostLight(object) : null;\neventsFunctionContext.returnValue = state ? state.getShadowBias() : 0.001;\n`, { group: 'Shadows', expressionType: 'number' }),
  objFn('ClusteredPointLight3D', 'TemperatureK', 'Temperature (Kelvin)', '_PARAM0_.TemperatureK()', 'Return the light color temperature in Kelvin.', 'Expression', [], `const state = gdjs.__simpleAdvancedLighting3D ? gdjs.__simpleAdvancedLighting3D.getHostLight(object) : null;\neventsFunctionContext.returnValue = state ? state.getTemperatureK() : 6500;\n`, { group: 'Lighting', expressionType: 'number' }),
];

// 3. ClusteredDirectionalLight3D
const directionalLightFunctions = [
  // Lifecycle
  objFn('ClusteredDirectionalLight3D', 'onCreated', '', '', '', 'Action', [], `if (gdjs.__simpleAdvancedLighting3D && gdjs.__simpleAdvancedLighting3D.initHostLight) {\n  gdjs.__simpleAdvancedLighting3D.initHostLight(object, 'Directional', object.getInstanceContainer());\n}\n`, { withRuntime: true }),
  objFn('ClusteredDirectionalLight3D', 'onHotReloading', '', '', '', 'Action', [], `if (gdjs.__simpleAdvancedLighting3D && gdjs.__simpleAdvancedLighting3D.initHostLight) {\n  gdjs.__simpleAdvancedLighting3D.initHostLight(object, 'Directional', object.getInstanceContainer());\n}\n`, { withRuntime: true }),
  objFn('ClusteredDirectionalLight3D', 'doStepPreEvents', '', '', '', 'Action', [], `if (gdjs.__simpleAdvancedLighting3D && gdjs.__simpleAdvancedLighting3D.syncHostLight) {\n  gdjs.__simpleAdvancedLighting3D.syncHostLight(object);\n}\n`),
  objFn('ClusteredDirectionalLight3D', 'onDestroy', '', '', '', 'Action', [], `if (gdjs.__simpleAdvancedLighting3D && gdjs.__simpleAdvancedLighting3D.destroyHostLight) {\n  gdjs.__simpleAdvancedLighting3D.destroyHostLight(object);\n}\n`),

  // Actions
  objFn('ClusteredDirectionalLight3D', 'SetIntensity', 'Set intensity', 'Set intensity of _PARAM0_ to _PARAM1_', 'Change the sun intensity multiplier.', 'Action', [num('Intensity', 'Intensity', '1.0')], `const state = gdjs.__simpleAdvancedLighting3D ? gdjs.__simpleAdvancedLighting3D.getHostLight(object) : null;\nif (state) state.setIntensity(eventsFunctionContext.getArgument("Intensity"));\n`, { group: 'Lighting' }),
  objFn('ClusteredDirectionalLight3D', 'SetColour', 'Set colour', 'Set colour of _PARAM0_ to _PARAM1_', 'Change the sun colour (RGB).', 'Action', [col('Colour', 'Colour', '255;250;240')], `const state = gdjs.__simpleAdvancedLighting3D ? gdjs.__simpleAdvancedLighting3D.getHostLight(object) : null;\nif (state) state.setColour(eventsFunctionContext.getArgument("Colour"));\n`, { group: 'Lighting' }),
  objFn('ClusteredDirectionalLight3D', 'SetTemperatureK', 'Set temperature (Kelvin)', 'Set color temperature of _PARAM0_ to _PARAM1_ K', 'Change the sun color temperature in Kelvin (1000 to 12000).', 'Action', [num('TemperatureK', 'Temperature (K)', '5500')], `const state = gdjs.__simpleAdvancedLighting3D ? gdjs.__simpleAdvancedLighting3D.getHostLight(object) : null;\nif (state) state.setTemperatureK(eventsFunctionContext.getArgument("TemperatureK"));\n`, { group: 'Lighting' }),
  objFn('ClusteredDirectionalLight3D', 'SetCastShadows', 'Enable or disable cascaded shadows', 'Set cast cascaded shadows of _PARAM0_ to _PARAM1_', 'Enable or disable Cascaded Shadow Maps (CSM) for this sun light.', 'Action', [bool('CastShadows', 'Cast shadows')], `const state = gdjs.__simpleAdvancedLighting3D ? gdjs.__simpleAdvancedLighting3D.getHostLight(object) : null;\nif (state) state.setCastShadows(eventsFunctionContext.getArgument("CastShadows"));\n`, { group: 'Shadows' }),
  objFn('ClusteredDirectionalLight3D', 'SetShadowBias', 'Set shadow bias', 'Set shadow bias of _PARAM0_ to _PARAM1_', 'Adjust shadow bias offset to eliminate shadow acne or Peter Panning in CSM cascades.', 'Action', [num('Bias', 'Shadow bias (e.g. 0.0005)', '0.0005')], `const state = gdjs.__simpleAdvancedLighting3D ? gdjs.__simpleAdvancedLighting3D.getHostLight(object) : null;\nif (state) state.setShadowBias(eventsFunctionContext.getArgument("Bias"));\n`, { group: 'Shadows' }),
  objFn('ClusteredDirectionalLight3D', 'SetMaxDistance', 'Set max shadow distance', 'Set max shadow distance of _PARAM0_ to _PARAM1_ m', 'Change the maximum shadow draw distance in meters.', 'Action', [num('MaxDistance', 'Max Distance (m)', '100')], `const state = gdjs.__simpleAdvancedLighting3D ? gdjs.__simpleAdvancedLighting3D.getHostLight(object) : null;\nif (state) state.setMaxDistance(eventsFunctionContext.getArgument("MaxDistance"));\n`, { group: 'Shadows' }),

  // Conditions
  objFn('ClusteredDirectionalLight3D', 'IsCastingShadows', 'Is configured to cast native shadows', '_PARAM0_ requests native shadows', 'Reports the native Three.js shadow flag; CSM is not implemented.', 'Condition', [], `const state = gdjs.__simpleAdvancedLighting3D ? gdjs.__simpleAdvancedLighting3D.getHostLight(object) : null;\neventsFunctionContext.returnValue = !!(state && state.light && state.light.castShadow);\n`, { group: 'Shadows' }),

  // Expressions
  objFn('ClusteredDirectionalLight3D', 'Intensity', 'Intensity', '_PARAM0_.Intensity()', 'Return the sun intensity.', 'Expression', [], `const state = gdjs.__simpleAdvancedLighting3D ? gdjs.__simpleAdvancedLighting3D.getHostLight(object) : null;\neventsFunctionContext.returnValue = state ? state.getIntensity() : 1.0;\n`, { group: 'Lighting', expressionType: 'number' }),
  objFn('ClusteredDirectionalLight3D', 'MaxDistance', 'Max shadow distance', '_PARAM0_.MaxDistance()', 'Return the max shadow distance in meters.', 'Expression', [], `const state = gdjs.__simpleAdvancedLighting3D ? gdjs.__simpleAdvancedLighting3D.getHostLight(object) : null;\neventsFunctionContext.returnValue = state ? state.getMaxDistance() : 100;\n`, { group: 'Shadows', expressionType: 'number' }),
  objFn('ClusteredDirectionalLight3D', 'ShadowBias', 'Shadow bias', '_PARAM0_.ShadowBias()', 'Return the sun shadow bias offset.', 'Expression', [], `const state = gdjs.__simpleAdvancedLighting3D ? gdjs.__simpleAdvancedLighting3D.getHostLight(object) : null;\neventsFunctionContext.returnValue = state ? state.getShadowBias() : 0.0005;\n`, { group: 'Shadows', expressionType: 'number' }),
  objFn('ClusteredDirectionalLight3D', 'TemperatureK', 'Temperature (Kelvin)', '_PARAM0_.TemperatureK()', 'Return the sun color temperature in Kelvin.', 'Expression', [], `const state = gdjs.__simpleAdvancedLighting3D ? gdjs.__simpleAdvancedLighting3D.getHostLight(object) : null;\neventsFunctionContext.returnValue = state ? state.getTemperatureK() : 5500;\n`, { group: 'Lighting', expressionType: 'number' }),
];

/* =========================================================================
 * CUSTOM 3D OBJECT DEFINITIONS
 * ========================================================================= */

const createCustom3DObject = ({
  name,
  fullName,
  defaultName,
  description,
  propertyDescriptors,
  propertiesFolderStructure,
  eventsFunctions,
}) => {
  const stableUuid = (kind) => {
    const hex = createHash('sha256').update(`${name}:${kind}`).digest('hex');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
  };
  return {
    name,
    fullName,
    defaultName,
    description,
    is3D: true,
    isAnimatable: false,
    isUsingLegacyInstancesRenderer: false,
    areaMinX: -20,
    areaMaxX: 20,
    areaMinY: -20,
    areaMaxY: 20,
    areaMinZ: -20,
    areaMaxZ: 20,
    iconUrl: iconUrl,
    previewIconUrl: iconUrl,
    objects: [
      {
        name: 'LightGizmo3D',
        persistentUuid: stableUuid('placeholder'),
        type: 'Scene3D::Cube3DObject',
        assetStoreId: '',
        variables: [],
        effects: [],
        behaviors: [],
        content: {
          width: 80,
          height: 80,
          depth: 80,
          enableTextureTransparency: false,
          facesOrientation: 'Z',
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
          materialType: 'Basic',
          tint: '255;255;255',
          isCastingShadow: false,
          isReceivingShadow: false,
        },
      },
    ],
    objectsFolderStructure: {
      folderName: '__ROOT',
      children: [
        {
          objectName: 'LightGizmo3D',
        },
      ],
    },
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
          {
            defaultSize: true,
            defaultViewport: true,
            height: 0,
            viewportBottom: 1,
            viewportLeft: 0,
            viewportRight: 1,
            viewportTop: 0,
            width: 0,
          },
        ],
        effects: [],
      },
    ],
    instances: [
      {
        angle: 0,
        customSize: true,
        depth: 40,
        height: 40,
        layer: '',
        locked: false,
        name: 'LightGizmo3D',
        persistentUuid: stableUuid('instance'),
        rotationX: 0,
        rotationY: 0,
        width: 40,
        x: -20,
        y: -20,
        z: -20,
        zOrder: 1,
        numberProperties: [],
        stringProperties: [],
        initialVariables: [],
      },
    ],
    editionSettings: [],
    propertyDescriptors,
    propertiesFolderStructure,
    eventsFunctions,
    eventsFunctionsFolderStructure: {
      folderName: '__ROOT',
      children: eventsFunctions.map((f) => ({ functionName: f.name })),
    },
  };
};

const spotLightObject = createCustom3DObject({
  name: 'ClusteredSpotLight3D',
  fullName: '3D Clustered Spot Light',
  defaultName: 'ClusteredSpotLight',
  description:
    'Object-based clustered spotlight with a focused cone, radius, RGB/Kelvin colour, and live editor gizmo. Recommended: use this for direct light; owned spot shadows are pending.',
  propertyDescriptors: spotLightProps,
  propertiesFolderStructure: spotLightPropertiesFolderStructure,
  eventsFunctions: spotLightFunctions,
});

const pointLightObject = createCustom3DObject({
  name: 'ClusteredPointLight3D',
  fullName: '3D Clustered Point Light',
  defaultName: 'ClusteredPointLight',
  description:
    'Omnidirectional point light radiating light in all directions with smooth distance attenuation.',
  propertyDescriptors: pointLightProps,
  propertiesFolderStructure: pointLightPropertiesFolderStructure,
  eventsFunctions: pointLightFunctions,
});

const directionalLightObject = createCustom3DObject({
  name: 'ClusteredDirectionalLight3D',
  fullName: '3D Clustered Directional Sun Light',
  defaultName: 'ClusteredDirectionalLight',
  description:
    'Experimental native directional sun object. Cascaded Shadow Maps and native-sun suppression are pending; avoid mixing with the scene sun.',
  propertyDescriptors: directionalLightProps,
  propertiesFolderStructure: directionalLightPropertiesFolderStructure,
  eventsFunctions: directionalLightFunctions,
});

/* =========================================================================
 * SCENE FUNCTIONS & ACTIONS
 * ========================================================================= */

const functions = [];

const sceneFn = (name, fullName, sentence, description, type, params, code, opts = {}) => ({
  name,
  fullName,
  description,
  sentence,
  functionType: type,
  events: [
    {
      type: 'BuiltinCommonInstructions::JsCode',
      disabled: false,
      inlineCode: code,
    },
  ],
  parameters: [
    {
      name: 'eventsFunctionContext',
      type: 'eventsFunctionContext',
      description: 'Internal context',
    },
    ...params,
  ],
  ...(opts.expressionType ? { expressionType: { type: opts.expressionType } } : {}),
});

functions.push(
  sceneFn(
    'SetQuality',
    'Set lighting quality preset',
    'Set SimpleAdvancedLighting3D quality preset to _PARAM1_',
    'Switches between Low, Balanced, High, or Custom quality presets.',
    'Action',
    [choice('Quality', 'Quality Preset', ['Low', 'Balanced', 'High', 'Custom'])],
    `const q = eventsFunctionContext.getArgument("Quality");\nif (gdjs.__simpleAdvancedLighting3D) {\n  gdjs.__simpleAdvancedLighting3D.setQuality(runtimeScene, q);\n}`
  )
);

functions.push(
  sceneFn(
    'SetGlobalIntensity',
    'Set global lighting intensity',
    'Set global lighting intensity to _PARAM1_',
    'Multiplies the brightness of all clustered lights across the scene.',
    'Action',
    [num('Intensity', 'Intensity multiplier', '1.0')],
    `const val = eventsFunctionContext.getArgument("Intensity");\nif (gdjs.__simpleAdvancedLighting3D) {\n  gdjs.__simpleAdvancedLighting3D.setGlobalIntensity(runtimeScene, val);\n}`
  )
);

functions.push(
  sceneFn(
    'SetGlobalShadowFilter',
    'Set global shadow filter',
    'Set global shadow filter to _PARAM1_',
    'Sets the default shadow filtering method (PCF for crisp, VSM for smooth soft penumbra).',
    'Action',
    [choice('Filter', 'Shadow Filter', ['PCF', 'VSM'])],
    `const f = eventsFunctionContext.getArgument("Filter");\nif (gdjs.__simpleAdvancedLighting3D) {\n  gdjs.__simpleAdvancedLighting3D.setGlobalShadowFilter(runtimeScene, f);\n}`
  )
);

functions.push(
  sceneFn(
    'SetGlobalShadowBias',
    'Set global shadow bias',
    'Set global shadow bias to _PARAM1_',
    'Sets the default shadow acne bias offset for all clustered lights.',
    'Action',
    [num('Bias', 'Shadow Bias', '0.001')],
    `const b = eventsFunctionContext.getArgument("Bias");\nif (gdjs.__simpleAdvancedLighting3D) {\n  gdjs.__simpleAdvancedLighting3D.setGlobalShadowBias(runtimeScene, b);\n}`
  )
);

functions.push(
  sceneFn(
    'ExplainLighting',
    'Explain lighting and shadow status in console',
    'Explain SimpleAdvancedLighting3D status in console',
    'Logs active light counts, quality profile, shadow slot assignments, and reason codes.',
    'Action',
    [],
    `if (gdjs.__simpleAdvancedLighting3D) {\n  console.log(gdjs.__simpleAdvancedLighting3D.explainLighting(runtimeScene));\n}`
  )
);

functions.push(
  sceneFn(
    'IsSupported',
    'Is clustered lighting supported',
    'SimpleAdvancedLighting3D is supported',
    'Returns true if WebGL2 is available and lighting runtime is active.',
    'Condition',
    [],
    `eventsFunctionContext.returnValue = gdjs.__simpleAdvancedLighting3D ? gdjs.__simpleAdvancedLighting3D.isSupported(runtimeScene) : false;`
  )
);

functions.push(
  sceneFn(
    'ActiveLightCount',
    'Active light count',
    'Active light count',
    'Returns the total number of currently registered clustered lights.',
    'Expression',
    [],
    `const s = gdjs.__simpleAdvancedLighting3D ? gdjs.__simpleAdvancedLighting3D.getSceneState(runtimeScene) : null;\neventsFunctionContext.returnValue = s ? s.lights.size : 0;`,
    { expressionType: 'number' }
  )
);

functions.push(
  sceneFn(
    'GlobalShadowBias',
    'Global shadow bias',
    'Global shadow bias',
    'Returns the default shadow acne bias offset.',
    'Expression',
    [],
    `eventsFunctionContext.returnValue = gdjs.__simpleAdvancedLighting3D ? gdjs.__simpleAdvancedLighting3D.getGlobalShadowBias(runtimeScene) : 0.001;`,
    { expressionType: 'number' }
  )
);

/* =========================================================================
 * MANIFEST ASSEMBLY
 * ========================================================================= */

const manifest = {
  $schema: 'https://raw.githubusercontent.com/4ian/GDevelop/master/newIDE/app/src/fixtures/extension-validator/extension-schema.json',
  name: 'SimpleAdvancedLighting3D',
  fullName: 'Simple Advanced Lighting 3D',
  version: '1.0.1',
  description:
    'Simplified object-based clustered direct lighting for GDevelop 5. Working point and spot light objects provide radius, cone, penumbra, and RGB/Kelvin color. Owned spot shadows, VSM/PCF filtering, and directional CSM remain pending.',
  shortDescription: 'Object-based 3D clustered point/spot lights with RGB/Kelvin color; shadows pending.',
  author: 'Twillion',
  license: 'MIT',
  category: '3D',
  tags: ['3d', 'light', 'lighting', 'shadow', 'csm', 'vsm', 'pcf', 'clustered', 'spotlight', 'pointlight', 'sun', 'threejs'],
  iconUrl: iconUrl,
  previewIconUrl: iconUrl,
  helpPath: '',
  allInOneScript: runtime,
  eventsBasedObjects: [
    spotLightObject,
    pointLightObject,
    directionalLightObject,
  ],
  eventsBasedBehaviors: [
    {
      name: 'SimpleShadowObject3D',
      fullName: 'Simple 3D Shadow Object',
      description: 'Attach to 3D meshes that cast or receive shadows.',
      defaultName: 'SimpleShadowObject3D',
      category: '3D',
      propertyDescriptors: shadowObjectProps,
      eventsFunctions: [],
    },
    {
      name: 'SimpleLightingManager3D',
      fullName: 'Simple 3D Lighting Manager',
      description: 'One optional manager per scene for quality presets and global shadow controls.',
      defaultName: 'SimpleLightingManager3D',
      category: '3D',
      propertyDescriptors: managerProps,
      eventsFunctions: [],
    },
    {
      name: 'ClusteredLight3D',
      fullName: 'Clustered Light 3D (Companion Behavior)',
      description: 'Optional companion behavior allowing any standard 3D mesh object to act as a clustered light.',
      defaultName: 'ClusteredLight3D',
      category: '3D',
      propertyDescriptors: spotLightProps,
      eventsFunctions: [],
    },
  ],
  eventsFunctions: functions,
};

fs.writeFileSync(
  path.join(here, 'SimpleAdvancedLighting3D.json'),
  JSON.stringify(manifest, null, 2),
  'utf8'
);
console.log('Built SimpleAdvancedLighting3D.json successfully with eventsBasedObjects!');
