/**
 * build-extension.mjs
 * Compiles GraphicBlack3D.json from GraphicBlack3D.runtime.js + behavior/function declarations.
 *
 * Run: node Effects/GraphicBlack3D/build-extension.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const here = path.dirname(fileURLToPath(import.meta.url));
const runtime = fs.readFileSync(path.join(here, 'GraphicBlack3D.runtime.js'), 'utf8');

let iconUrl = '';
const iconPath = path.join(here, 'icon.svg');
if (fs.existsSync(iconPath)) {
  const iconSvg = fs.readFileSync(iconPath, 'utf8');
  iconUrl = 'data:image/svg+xml;base64,' + Buffer.from(iconSvg, 'utf8').toString('base64');
}

const NS = 'gdjs.__graphicBlack3D';

/* ------------------------------------------------------------- Helpers */

const OB = [
  { name: 'Object', type: 'object', description: 'Object' },
  { name: 'Behavior', type: 'behavior', description: 'Behavior' },
];

const num = (name, description, value = '') => ({
  name, type: 'expression', description, ...(value !== '' ? { defaultValue: value } : {}),
});
const bool = (name, description) => ({ name, type: 'yesorno', description });
const str = (name, description, value = '') => ({
  name, type: 'string', description, ...(value !== '' ? { defaultValue: value } : {}),
});
const objList = (name, description) => ({ name, type: 'objectList', description });
const col = (name, description, value = '') => ({
  name, type: 'color', description, ...(value !== '' ? { defaultValue: value } : {}),
});
const choice = (name, description, options) => ({
  name, type: 'stringWithSelector', description,
  supplementaryInformation: JSON.stringify(options),
});
const prop = (name, type, label, description, value, extra = {}) => ({
  name, type, value, label, description, ...extra,
});

const ev = (inlineCode, { withRuntime = false } = {}) => [{
  type: 'BuiltinCommonInstructions::JsCode',
  inlineCode: (withRuntime ? runtime + '\n' : '') + inlineCode,
  parameterObjects: 'Object',
}];

const BEHAVIOR_PREAMBLE = `const __gbObjects = eventsFunctionContext.getObjects("Object");
const object = __gbObjects.length ? __gbObjects[0] : null;
if (!object) return;
const behavior = object.getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));
if (!behavior) return;
if (!${NS}) return;
const GB = ${NS};
`;

const fn = (name, fullName, sentence, description, functionType, parameters, code, opts = {}) => ({
  name,
  fullName,
  sentence,
  description,
  functionType,
  ...(opts.group ? { group: opts.group } : {}),
  private: false,
  parameters: [...OB, ...parameters],
  events: ev(BEHAVIOR_PREAMBLE + code, opts),
  ...(opts.expressionType ? { expressionType: opts.expressionType } : {}),
});

/* ------------------------------------------------------------- Lifecycle */

const gbLifecycle = [
  {
    name: 'onCreated', fullName: 'onCreated', description: '', functionType: 'Action',
    private: true, parameters: [...OB],
    events: ev(BEHAVIOR_PREAMBLE + `GB.registerBehavior(runtimeScene, object, behavior);\n`, { withRuntime: true }),
  },
  {
    name: 'doStepPreEvents', fullName: 'doStepPreEvents', description: '', functionType: 'Action',
    private: true, parameters: [...OB],
    events: ev(BEHAVIOR_PREAMBLE + `
try {
  GB.syncBehaviorProperties(runtimeScene, object, behavior);
  GB.stepBehavior(runtimeScene, object, behavior);
} catch (e) {}
`),
  },
  {
    name: 'onDestroy', fullName: 'onDestroy', description: '', functionType: 'Action',
    private: true, parameters: [...OB],
    events: ev(BEHAVIOR_PREAMBLE + `GB.destroyBehavior(runtimeScene, behavior);\n`),
  },
];

const G_MASTER = 'Master & Presets';
const G_GB = 'Stage 1: Graphic Black (Shadow Crush)';
const G_SSLINES = 'Stage 2: Screen Space Lines (SSLines)';
const G_NPR = 'Stage 3: NPR Banding & Hatching';
const G_BRUSH = 'Stage 4: FX Brush & Paper';
const G_GRADE = 'Stage 5: Split Tonemap & Graduated Tint';

const PRESET_NAMES = [
  'Season4FinalSeason',
  'DefinitiveRemaster',
  'HeavyComicNoir',
  'MeatLockerHorror',
  'SubtleInkWash',
  'DebugInkLinesOnly',
];

const DEBUG_MODES = [
  'FinalComposite',
  'InkLinesOnly',
  'GraphicBlackMask',
  'NormalsAndLightWeight',
];

const setNum = (name, fullName, sentence, desc, group, key, setter, argName, defVal) =>
  fn(name, fullName, sentence, desc, 'Action', [num(argName, desc, defVal)],
    `const val = eventsFunctionContext.getArgument("${argName}");
if (behavior.${setter}) behavior.${setter}(val);
GB.updateSettings(runtimeScene, behavior, { ${key}: val });
`, { group });

const setBool = (name, fullName, sentence, desc, group, key, setter) =>
  fn(name, fullName, sentence, desc, 'Action', [bool('Enable', desc)],
    `const val = !!eventsFunctionContext.getArgument("Enable");
if (behavior.${setter}) behavior.${setter}(val);
GB.updateSettings(runtimeScene, behavior, { ${key}: val });
`, { group });

const setCol = (name, fullName, sentence, desc, group, key, setter, defVal) =>
  fn(name, fullName, sentence, desc, 'Action', [col('Color', desc, defVal)],
    `const val = eventsFunctionContext.getArgument("Color");
if (behavior.${setter}) behavior.${setter}(val);
GB.updateSettings(runtimeScene, behavior, { ${key}: val });
`, { group });

/* ------------------------------------------------------------- Actions */

const gbActions = [
  // Master & Presets
  fn('ApplyPreset', 'Apply Graphic Black preset',
    'Apply Graphic Black preset _PARAM2_ on _PARAM0_',
    'Apply one of the Telltale-style Graphic Black presets (Season4FinalSeason, DefinitiveRemaster, HeavyComicNoir, MeatLockerHorror, SubtleInkWash, DebugInkLinesOnly).',
    'Action',
    [choice('Preset', 'Preset name', PRESET_NAMES)],
    `const val = eventsFunctionContext.getArgument("Preset");
GB.applyPreset(runtimeScene, behavior, val);
`, { group: G_MASTER }),

  fn('SetDebugViewMode', 'Set debug visualization mode',
    'Set Graphic Black debug mode on _PARAM0_ to _PARAM2_',
    'Switch between FinalComposite, InkLinesOnly (white paper ink inspection), GraphicBlackMask (crush & depth weight), or NormalsAndLightWeight.',
    'Action',
    [choice('Mode', 'Debug view mode', DEBUG_MODES)],
    `const val = eventsFunctionContext.getArgument("Mode");
if (behavior._setDebugViewMode) behavior._setDebugViewMode(val);
GB.updateSettings(runtimeScene, behavior, { debugViewMode: val });
`, { group: G_MASTER }),

  setNum('SetMasterIntensity', 'Set master intensity',
    'Set Graphic Black master intensity on _PARAM0_ to _PARAM2_',
    'Blend between the untouched scene (0) and the full 5-stage Graphic Black pipeline (1).',
    G_MASTER, 'masterIntensity', '_setMasterIntensity', 'Intensity', '1.0'),

  fn('SaveCustomPreset', 'Save custom preset slot',
    'Save current Graphic Black settings as custom preset _PARAM2_ on _PARAM0_',
    'Store all active Graphic Black settings under a named custom preset slot in memory.',
    'Action',
    [str('SlotName', 'Custom preset slot name', '"PlayerCustom"')],
    `const name = eventsFunctionContext.getArgument("SlotName");
GB.saveCustomPreset(runtimeScene, behavior, name);
`, { group: G_MASTER }),

  fn('ApplyCustomPreset', 'Apply custom preset slot',
    'Apply custom Graphic Black preset _PARAM2_ on _PARAM0_',
    'Recall and apply a previously saved custom preset slot.',
    'Action',
    [str('SlotName', 'Custom preset slot name', '"PlayerCustom"')],
    `const name = eventsFunctionContext.getArgument("SlotName");
GB.applyCustomPreset(runtimeScene, behavior, name);
`, { group: G_MASTER }),

  fn('ApplySettingsFromJSON', 'Apply settings from JSON',
    'Apply Graphic Black settings from JSON _PARAM2_ on _PARAM0_',
    'Load and apply Graphic Black pipeline settings from a serialized JSON string.',
    'Action',
    [str('JSONString', 'JSON settings string')],
    `const json = eventsFunctionContext.getArgument("JSONString");
GB.applySettingsJSON(runtimeScene, behavior, json);
`, { group: G_MASTER }),

  // Stage 1: Graphic Black Shadow Crush
  setBool('SetGraphicBlackEnabled', 'Enable Graphic Black shadow crushing',
    'Enable Graphic Black shadow crushing on _PARAM0_: _PARAM2_',
    'Toggle Stage 1 distance-gated shadow crushing into pure comic ink black.',
    G_GB, 'enableGraphicBlack', '_setEnableGraphicBlack'),

  setNum('SetGraphicBlackThreshold', 'Set Graphic Black luminance threshold',
    'Set Graphic Black threshold on _PARAM0_ to _PARAM2_',
    'Source luminance cutoff for local shadow ink (0 disables the fill).',
    G_GB, 'graphicBlackThreshold', '_setGraphicBlackThreshold', 'Threshold', '0.14'),

  setNum('SetGraphicBlackSoftness', 'Set Graphic Black edge softness',
    'Set Graphic Black softness on _PARAM0_ to _PARAM2_',
    'Feathering width around the luminance threshold before shadows snap to black (0.01 = hard ink).',
    G_GB, 'graphicBlackSoftness', '_setGraphicBlackSoftness', 'Softness', '0.06'),

  setNum('SetGraphicBlackAlpha', 'Set Graphic Black opacity (alpha)',
    'Set Graphic Black alpha on _PARAM0_ to _PARAM2_',
    'Maximum ink opacity of crushed shadows (0.0 to 1.0).',
    G_GB, 'graphicBlackAlpha', '_setGraphicBlackAlpha', 'Alpha', '0.74'),

  fn('SetGraphicBlackDistanceRange', 'Set Graphic Black near/far depth range',
    'Set Graphic Black near _PARAM2_ and far _PARAM3_ distance on _PARAM0_',
    'Distance gate in GDevelop world units over which shadow crushing fades out cleanly.',
    'Action',
    [num('NearDistance', 'Near distance (world units)', '450'),
     num('FarDistance', 'Far distance (world units)', '1800')],
    `const nearVal = eventsFunctionContext.getArgument("NearDistance");
const farVal = eventsFunctionContext.getArgument("FarDistance");
if (behavior._setGraphicBlackNear) behavior._setGraphicBlackNear(nearVal);
if (behavior._setGraphicBlackFar) behavior._setGraphicBlackFar(farVal);
GB.updateSettings(runtimeScene, behavior, { graphicBlackNear: nearVal, graphicBlackFar: farVal });
`, { group: G_GB }),

  setCol('SetGraphicBlackInkColor', 'Set Graphic Black ink color',
    'Set Graphic Black ink color on _PARAM0_ to _PARAM2_',
    'Color used for crushed shadow pockets (usually near-black 4;4;6).',
    G_GB, 'graphicBlackInkColor', '_setGraphicBlackInkColor', '"4;4;6"'),

  // Stage 2: Screen-Space Lines (SSLines)
  setBool('SetSSLinesEnabled', 'Enable Screen Space Lines',
    'Enable Screen Space Lines on _PARAM0_: _PARAM2_',
    'Toggle Stage 2 light-modulated depth & crease screen-space ink outlines.',
    G_SSLINES, 'enableSSLines', '_setEnableSSLines'),

  setCol('SetSSLineColor', 'Set Screen Space Line color',
    'Set Screen Space Line color on _PARAM0_ to _PARAM2_',
    'RGB color of screen-space contour lines.',
    G_SSLINES, 'ssLineColor', '_setSSLineColor', '"6;6;8"'),

  setNum('SetSSLineThickness', 'Set Screen Space Line thickness',
    'Set Screen Space Line thickness on _PARAM0_ to _PARAM2_',
    'Base pixel radius for Screen Space Lines at 1080p reference resolution.',
    G_SSLINES, 'ssLineThickness', '_setSSLineThickness', 'Thickness', '1.8'),

  setNum('SetSSLineOpacity', 'Set Screen Space Line opacity',
    'Set Screen Space Line opacity on _PARAM0_ to _PARAM2_',
    'Overall opacity of screen-space ink outlines (0.0 to 1.0).',
    G_SSLINES, 'ssLineOpacity', '_setSSLineOpacity', 'Opacity', '0.95'),

  fn('SetSSLineDepthFade', 'Set Screen Space Line depth fade range',
    'Set Screen Space Line depth fade near _PARAM2_ and far _PARAM3_ on _PARAM0_',
    'Distance window in world units where screen-space contour lines fade into background fog.',
    'Action',
    [num('FadeNear', 'Depth fade near (world units)', '0'),
     num('FadeFar', 'Depth fade far (world units)', '1650')],
    `const nVal = eventsFunctionContext.getArgument("FadeNear");
const fVal = eventsFunctionContext.getArgument("FadeFar");
if (behavior._setSSLineDepthFadeNear) behavior._setSSLineDepthFadeNear(nVal);
if (behavior._setSSLineDepthFadeFar) behavior._setSSLineDepthFadeFar(fVal);
GB.updateSettings(runtimeScene, behavior, { ssLineDepthFadeNear: nVal, ssLineDepthFadeFar: fVal });
`, { group: G_SSLINES }),

  fn('SetSSLineDepthParams', 'Set Screen Space Line depth sensitivity',
    'Set Screen Space Line depth magnitude _PARAM2_ exponent _PARAM3_ normal sensitivity _PARAM4_ on _PARAM0_',
    'Configure depth jump sensitivity (Telltale default magnitude ~5000), response curve exponent, and surface crease sensitivity.',
    'Action',
    [num('DepthMagnitude', 'Depth magnitude (e.g. 5000)', '5000'),
     num('DepthExponent', 'Depth exponent', '1.15'),
     num('NormalSensitivity', 'Normal crease sensitivity', '1.35')],
    `const mag = eventsFunctionContext.getArgument("DepthMagnitude");
const exp = eventsFunctionContext.getArgument("DepthExponent");
const normS = eventsFunctionContext.getArgument("NormalSensitivity");
if (behavior._setSSLineDepthMagnitude) behavior._setSSLineDepthMagnitude(mag);
if (behavior._setSSLineDepthExponent) behavior._setSSLineDepthExponent(exp);
if (behavior._setSSLineNormalSensitivity) behavior._setSSLineNormalSensitivity(normS);
GB.updateSettings(runtimeScene, behavior, {
  ssLineDepthMagnitude: mag,
  ssLineDepthExponent: exp,
  ssLineNormalSensitivity: normS,
});
`, { group: G_SSLINES }),

  fn('SetSSLineLightModulation', 'Set Screen Space Line directional light modulation',
    'Set Screen Space Line light direction (_PARAM2_, _PARAM3_, _PARAM4_) magnitude _PARAM5_ exponent _PARAM6_ influence _PARAM7_ on _PARAM0_',
    'Configure directional comic line weighting so contours thicken on the shadowed side of objects.',
    'Action',
    [num('DirX', 'World light travel X', '0'),
     num('DirY', 'World light travel Y', '-1'),
     num('DirZ', 'World light travel Z', '-1'),
     num('LightMagnitude', 'Light weight magnitude', '1.15'),
     num('LightExponent', 'Light weight exponent', '1.1'),
     num('LightInfluence', 'Light modulation influence (0 to 1)', '0.7')],
    `const x = eventsFunctionContext.getArgument("DirX");
const y = eventsFunctionContext.getArgument("DirY");
const z = eventsFunctionContext.getArgument("DirZ");
const mag = eventsFunctionContext.getArgument("LightMagnitude");
const exp = eventsFunctionContext.getArgument("LightExponent");
const inf = eventsFunctionContext.getArgument("LightInfluence");
if (behavior._setSSLineLightDirectionX) behavior._setSSLineLightDirectionX(x);
if (behavior._setSSLineLightDirectionY) behavior._setSSLineLightDirectionY(y);
if (behavior._setSSLineLightDirectionZ) behavior._setSSLineLightDirectionZ(z);
if (behavior._setSSLineLightMagnitude) behavior._setSSLineLightMagnitude(mag);
if (behavior._setSSLineLightExponent) behavior._setSSLineLightExponent(exp);
if (behavior._setSSLineLightInfluence) behavior._setSSLineLightInfluence(inf);
GB.updateSettings(runtimeScene, behavior, {
  ssLineLightDirectionX: x,
  ssLineLightDirectionY: y,
  ssLineLightDirectionZ: z,
  ssLineLightMagnitude: mag,
  ssLineLightExponent: exp,
  ssLineLightInfluence: inf,
});
`, { group: G_SSLINES }),

  // Stage 3: NPR Banding, Crosshatching & Per-Object Mesh Outlines
  setBool('SetNPRBandingEnabled', 'Enable NPR cel-banding',
    'Enable NPR cel-banding on _PARAM0_: _PARAM2_',
    'Toggle quantized cel-lighting luminance steps across the scene.',
    G_NPR, 'enableNPRBanding', '_setEnableNPRBanding'),

  fn('SetNPRBandingParams', 'Set NPR cel-banding parameters',
    'Set NPR bands _PARAM2_ softness _PARAM3_ influence _PARAM4_ on _PARAM0_',
    'Configure discrete luminance band count, step transition softness, and blend weight.',
    'Action',
    [num('Bands', 'Band count (2 to 8)', '4'),
     num('Softness', 'Band transition softness', '0.16'),
     num('Influence', 'Band blend weight (0 to 1)', '0.45')],
    `const b = eventsFunctionContext.getArgument("Bands");
const s = eventsFunctionContext.getArgument("Softness");
const i = eventsFunctionContext.getArgument("Influence");
if (behavior._setNPRBands) behavior._setNPRBands(b);
if (behavior._setNPRBandSoftness) behavior._setNPRBandSoftness(s);
if (behavior._setNPRBandInfluence) behavior._setNPRBandInfluence(i);
GB.updateSettings(runtimeScene, behavior, { nprBands: b, nprBandSoftness: s, nprBandInfluence: i });
`, { group: G_NPR }),

  setBool('SetCrosshatchingEnabled', 'Enable penumbra comic crosshatching',
    'Enable penumbra crosshatching on _PARAM0_: _PARAM2_',
    'Toggle comic pen-and-ink crosshatching in the shadow transition band above Graphic Black.',
    G_NPR, 'enableCrosshatching', '_setEnableCrosshatching'),

  fn('SetCrosshatchParams', 'Set crosshatch intensity and density',
    'Set crosshatch intensity _PARAM2_ and line density _PARAM3_ on _PARAM0_',
    'Configure ink hatch opacity and screen-space line frequency.',
    'Action',
    [num('Intensity', 'Hatch opacity (0 to 1)', '0.12'),
     num('Density', 'Line frequency (40 to 300)', '140')],
    `const inten = eventsFunctionContext.getArgument("Intensity");
const dens = eventsFunctionContext.getArgument("Density");
if (behavior._setHatchIntensity) behavior._setHatchIntensity(inten);
if (behavior._setHatchDensity) behavior._setHatchDensity(dens);
GB.updateSettings(runtimeScene, behavior, { hatchIntensity: inten, hatchDensity: dens });
`, { group: G_NPR }),

  fn('StyleObjectsWithNPRInk', 'Apply mesh NPR hull and crease ink to 3D objects',
    'Apply NPR mesh ink profile _PARAM3_ (thickness _PARAM4_ px, crease angle _PARAM5_ deg) to _PARAM2_ via _PARAM0_',
    'Optionally attach geometry-space backface hull outlines, EdgesGeometry crease lines, and stepped cel material hooks to picked 3D objects (similar to Telltale Generate NPR Lines).',
    'Action',
    [objList('TargetObjects', '3D objects to stylize'),
     choice('Profile', 'Mesh ink profile', ['Character', 'PropWithHull', 'SceneryCreases', 'Full', 'OutlinesOnly']),
     num('InkThickness', 'Hull silhouette thickness (px)', '1.6'),
     num('CreaseAngle', 'Crease threshold angle (deg)', '32')],
    `const objs = eventsFunctionContext.getObjects('TargetObjects');
const profile = eventsFunctionContext.getArgument('Profile');
const thick = eventsFunctionContext.getArgument('InkThickness');
const angle = eventsFunctionContext.getArgument('CreaseAngle');
GB.applyObjectNPRStyle(runtimeScene, objs, profile, thick, angle);
`, { group: G_NPR }),

  // Stage 4: FX Brush
  setBool('SetFXBrushEnabled', 'Enable FX Brush painterly distortion',
    'Enable FX Brush filter on _PARAM0_: _PARAM2_',
    'Toggle Stage 4 dual-scale dry-brush UV breakup and paper grain.',
    G_BRUSH, 'enableFXBrush', '_setEnableFXBrush'),

  fn('SetFXBrushParams', 'Set FX Brush distortion & scale parameters',
    'Set FX Brush distortion _PARAM2_ near scale _PARAM3_ far scale _PARAM4_ far plane _PARAM5_ grain _PARAM6_ on _PARAM0_',
    'Configure hand-inked outline roughness across near and far depth ranges.',
    'Action',
    [num('Distortion', 'Outline UV distortion', '0.95'),
     num('NearScale', 'Near brush frequency', '24'),
     num('FarScale', 'Far brush frequency', '9'),
     num('FarPlane', 'Brush far transition plane (world units)', '1400'),
     num('PaperGrain', 'Paper tooth grain intensity', '0.012')],
    `const dist = eventsFunctionContext.getArgument("Distortion");
const ns = eventsFunctionContext.getArgument("NearScale");
const fsVal = eventsFunctionContext.getArgument("FarScale");
const fp = eventsFunctionContext.getArgument("FarPlane");
const gr = eventsFunctionContext.getArgument("PaperGrain");
if (behavior._setBrushOutlineDistortion) behavior._setBrushOutlineDistortion(dist);
if (behavior._setBrushNearScale) behavior._setBrushNearScale(ns);
if (behavior._setBrushFarScale) behavior._setBrushFarScale(fsVal);
if (behavior._setBrushFarPlane) behavior._setBrushFarPlane(fp);
if (behavior._setBrushPaperGrain) behavior._setBrushPaperGrain(gr);
GB.updateSettings(runtimeScene, behavior, {
  brushOutlineDistortion: dist,
  brushNearScale: ns,
  brushFarScale: fsVal,
  brushFarPlane: fp,
  brushPaperGrain: gr,
});
`, { group: G_BRUSH }),

  // Stage 5: Split Filmic Tonemap & Graduated Filter
  setBool('SetSplitTonemapEnabled', 'Enable depth-split filmic tonemapping',
    'Enable depth-split filmic tonemapping on _PARAM0_: _PARAM2_',
    'Toggle Telltale Near/Far piecewise rational filmic curve.',
    G_GRADE, 'enableSplitTonemap', '_setEnableSplitTonemap'),

  fn('SetNearFilmicCurve', 'Set near-plane filmic tonemap parameters',
    'Set near filmic black _PARAM2_ white _PARAM3_ pivot _PARAM4_ toe _PARAM5_ shoulder _PARAM6_ on _PARAM0_',
    'Configure foreground filmic contrast curve.',
    'Action',
    [num('BlackPoint', 'Near black point', '0.025'),
     num('WhitePoint', 'Near white point', '0.96'),
     num('Pivot', 'Near filmic pivot', '0.26'),
     num('Toe', 'Near toe intensity', '0.58'),
     num('Shoulder', 'Near shoulder intensity', '0.42')],
    `const bp = eventsFunctionContext.getArgument("BlackPoint");
const wp = eventsFunctionContext.getArgument("WhitePoint");
const pv = eventsFunctionContext.getArgument("Pivot");
const toe = eventsFunctionContext.getArgument("Toe");
const sh = eventsFunctionContext.getArgument("Shoulder");
if (behavior._setNearBlackPoint) behavior._setNearBlackPoint(bp);
if (behavior._setNearWhitePoint) behavior._setNearWhitePoint(wp);
if (behavior._setNearFilmicPivot) behavior._setNearFilmicPivot(pv);
if (behavior._setNearFilmicToe) behavior._setNearFilmicToe(toe);
if (behavior._setNearFilmicShoulder) behavior._setNearFilmicShoulder(sh);
GB.updateSettings(runtimeScene, behavior, {
  nearBlackPoint: bp,
  nearWhitePoint: wp,
  nearFilmicPivot: pv,
  nearFilmicToe: toe,
  nearFilmicShoulder: sh,
});
`, { group: G_GRADE }),

  fn('SetFarFilmicCurve', 'Set far-plane filmic tonemap parameters',
    'Set far filmic black _PARAM2_ white _PARAM3_ pivot _PARAM4_ toe _PARAM5_ shoulder _PARAM6_ on _PARAM0_',
    'Configure background filmic contrast curve.',
    'Action',
    [num('BlackPoint', 'Far black point', '0.05'),
     num('WhitePoint', 'Far white point', '1.02'),
     num('Pivot', 'Far filmic pivot', '0.34'),
     num('Toe', 'Far toe intensity', '0.22'),
     num('Shoulder', 'Far shoulder intensity', '0.25')],
    `const bp = eventsFunctionContext.getArgument("BlackPoint");
const wp = eventsFunctionContext.getArgument("WhitePoint");
const pv = eventsFunctionContext.getArgument("Pivot");
const toe = eventsFunctionContext.getArgument("Toe");
const sh = eventsFunctionContext.getArgument("Shoulder");
if (behavior._setFarBlackPoint) behavior._setFarBlackPoint(bp);
if (behavior._setFarWhitePoint) behavior._setFarWhitePoint(wp);
if (behavior._setFarFilmicPivot) behavior._setFarFilmicPivot(pv);
if (behavior._setFarFilmicToe) behavior._setFarFilmicToe(toe);
if (behavior._setFarFilmicShoulder) behavior._setFarFilmicShoulder(sh);
GB.updateSettings(runtimeScene, behavior, {
  farBlackPoint: bp,
  farWhitePoint: wp,
  farFilmicPivot: pv,
  farFilmicToe: toe,
  farFilmicShoulder: sh,
});
`, { group: G_GRADE }),

  setBool('SetGraduatedFilterEnabled', 'Enable graduated color filter',
    'Enable graduated color filter on _PARAM0_: _PARAM2_',
    'Toggle module_post_effect vertical graduated color wash.',
    G_GRADE, 'enableGraduatedFilter', '_setEnableGraduatedFilter'),

  fn('SetGraduatedFilterColors', 'Set graduated color filter tint and intensity',
    'Set graduated filter top _PARAM2_ bottom _PARAM3_ intensity _PARAM4_ vignette _PARAM5_ on _PARAM0_',
    'Configure top/bottom screen wash colors, blend intensity, and corner vignette.',
    'Action',
    [col('TopColor', 'Top graduated tint', '"176;194;178"'),
     col('BottomColor', 'Bottom graduated tint', '"132;118;96"'),
     num('Intensity', 'Graduated filter strength', '0.32'),
     num('Vignette', 'Comic corner vignette strength', '0.34')],
    `const topC = eventsFunctionContext.getArgument("TopColor");
const botC = eventsFunctionContext.getArgument("BottomColor");
const inten = eventsFunctionContext.getArgument("Intensity");
const vig = eventsFunctionContext.getArgument("Vignette");
if (behavior._setGraduatedTopColor) behavior._setGraduatedTopColor(topC);
if (behavior._setGraduatedBottomColor) behavior._setGraduatedBottomColor(botC);
if (behavior._setGraduatedIntensity) behavior._setGraduatedIntensity(inten);
if (behavior._setVignetteIntensity) behavior._setVignetteIntensity(vig);
GB.updateSettings(runtimeScene, behavior, {
  graduatedTopColor: topC,
  graduatedBottomColor: botC,
  graduatedIntensity: inten,
  vignetteIntensity: vig,
});
`, { group: G_GRADE }),
];

/* ------------------------------------------------------------- Conditions */

const gbConditions = [
  fn('IsPassActive', 'Is Graphic Black pass attached',
    '_PARAM0_ has an active Graphic Black 3D pass',
    'True if GraphicBlack3D successfully attached to the target 3D layer EffectComposer.',
    'Condition', [],
    `eventsFunctionContext.returnValue = GB.isPassActive(runtimeScene, behavior);
`, { group: G_MASTER }),

  fn('IsDepthAvailable', 'Is scene depth texture attached',
    '_PARAM0_ has real scene depth attached',
    'True once the layer composer ping-pong targets have a valid THREE.DepthTexture.',
    'Condition', [],
    `eventsFunctionContext.returnValue = GB.isDepthAvailable(runtimeScene, behavior);
`, { group: G_MASTER }),

  fn('IsGraphicBlackEnabled', 'Is Graphic Black shadow crush enabled',
    'Graphic Black shadow crushing is enabled on _PARAM0_',
    'True when Stage 1 shadow crushing is enabled.',
    'Condition', [],
    `eventsFunctionContext.returnValue = !!GB.getSetting(runtimeScene, behavior, 'enableGraphicBlack', false);
`, { group: G_GB }),

  fn('IsSSLinesEnabled', 'Is Screen Space Lines enabled',
    'Screen Space Lines are enabled on _PARAM0_',
    'True when Stage 2 screen-space ink outlines are enabled.',
    'Condition', [],
    `eventsFunctionContext.returnValue = !!GB.getSetting(runtimeScene, behavior, 'enableSSLines', false);
`, { group: G_SSLINES }),
];

/* ------------------------------------------------------------- Expressions */

const numExpr = (name, fullName, desc, group, key, defVal) =>
  fn(name, fullName, '', desc, 'NumberExpression', [],
    `eventsFunctionContext.returnValue = Number(GB.getSetting(runtimeScene, behavior, '${key}', ${defVal})) || 0;
`, { group, expressionType: 'number' });

const gbExpressions = [
  numExpr('MasterIntensity', 'Master intensity', 'Current master pipeline intensity (0 to 1).', G_MASTER, 'masterIntensity', 1.0),
  fn('ActivePreset', 'Active preset name', '', 'Name of the currently selected Graphic Black preset.', 'StringExpression', [],
    `eventsFunctionContext.returnValue = String(GB.getSetting(runtimeScene, behavior, 'preset', 'Custom'));
`, { group: G_MASTER, expressionType: 'string' }),
  fn('ExportSettingsJSON', 'Export settings as JSON', '', 'Serialize all current Graphic Black settings as a JSON string.', 'StringExpression', [],
    `eventsFunctionContext.returnValue = GB.exportSettingsJSON(runtimeScene, behavior);
`, { group: G_MASTER, expressionType: 'string' }),

  numExpr('GraphicBlackThreshold', 'Graphic Black threshold', 'Current luminance shadow crush threshold.', G_GB, 'graphicBlackThreshold', 0.14),
  numExpr('GraphicBlackSoftness', 'Graphic Black softness', 'Current shadow crush transition softness.', G_GB, 'graphicBlackSoftness', 0.06),
  numExpr('GraphicBlackAlpha', 'Graphic Black alpha', 'Current shadow crush opacity (0 to 1).', G_GB, 'graphicBlackAlpha', 0.74),
  numExpr('GraphicBlackNear', 'Graphic Black near distance', 'Near distance in world units.', G_GB, 'graphicBlackNear', 450.0),
  numExpr('GraphicBlackFar', 'Graphic Black far distance', 'Far distance in world units.', G_GB, 'graphicBlackFar', 1800.0),

  numExpr('SSLineThickness', 'SSLine thickness', 'Current Screen Space Line pixel thickness.', G_SSLINES, 'ssLineThickness', 1.8),
  numExpr('SSLineOpacity', 'SSLine opacity', 'Current Screen Space Line opacity.', G_SSLINES, 'ssLineOpacity', 0.95),
  numExpr('SSLineDepthFadeNear', 'SSLine depth fade near', 'Screen Space Line depth fade near distance.', G_SSLINES, 'ssLineDepthFadeNear', 0.0),
  numExpr('SSLineDepthFadeFar', 'SSLine depth fade far', 'Screen Space Line depth fade far distance.', G_SSLINES, 'ssLineDepthFadeFar', 1650.0),
  numExpr('SSLineDepthMagnitude', 'SSLine depth magnitude', 'Screen Space Line depth discontinuity magnitude.', G_SSLINES, 'ssLineDepthMagnitude', 5000.0),
  numExpr('SSLineLightInfluence', 'SSLine light influence', 'Screen Space Line directional light weight influence.', G_SSLINES, 'ssLineLightInfluence', 0.7),

  numExpr('NPRBands', 'NPR band count', 'Current cel-banding luminance step count.', G_NPR, 'nprBands', 4.0),
  numExpr('HatchIntensity', 'Crosshatch intensity', 'Current penumbra crosshatch opacity.', G_NPR, 'hatchIntensity', 0.12),
  numExpr('BrushOutlineDistortion', 'FX Brush outline distortion', 'Current FX Brush UV distortion strength.', G_BRUSH, 'brushOutlineDistortion', 0.95),
  numExpr('GraduatedIntensity', 'Graduated filter intensity', 'Current graduated tint filter intensity.', G_GRADE, 'graduatedIntensity', 0.15),
  numExpr('VignetteIntensity', 'Vignette intensity', 'Current comic corner vignette intensity.', G_GRADE, 'vignetteIntensity', 0.12),
];

/* ------------------------------------------------------------- Behavior Properties */

const graphicBlackBehavior = {
  name: 'GraphicBlack3D',
  fullName: 'Graphic Black 3D (Telltale Style)',
  description: 'Recreates Telltale Games 5-stage Graphic Black rendering style: distance-gated shadow crushing, light-modulated screen-space ink lines, NPR cel banding & crosshatching, dry-brush edge distortion, and depth-split filmic grading.',
  objectType: '',
  private: false,
  quickCustomizationVisbility: 'visible',
  propertyDescriptors: [
    // Master & Presets
    prop('Preset', 'Choice', 'Style Preset',
      '1-click Telltale Graphic Black preset loaded on creation. Select "Custom" to use the inspector properties below verbatim.',
      'Season4FinalSeason',
      { group: G_MASTER, extraInformation: ['Custom', ...PRESET_NAMES] }),
    prop('MasterIntensity', 'Number', 'Master Intensity',
      'Crossfade between untouched scene (0) and full Graphic Black pipeline (1).',
      '1.0', { group: G_MASTER }),
    prop('TargetLayer', 'Layer', 'Target 3D Layer',
      'Name of the 3D layer whose EffectComposer receives Graphic Black (leave empty for base layer).',
      '', { group: G_MASTER }),
    prop('DebugViewMode', 'Choice', 'Debug View',
      'Visualize FinalComposite, InkLinesOnly on parchment white, GraphicBlackMask, or NormalsAndLightWeight.',
      'FinalComposite', { group: G_MASTER, extraInformation: DEBUG_MODES }),
    prop('Diagnostics', 'Boolean', 'Log Diagnostics Once',
      'Log EffectComposer attachment, depth buffer availability, camera planes, and Graphic Black scale once to console.',
      'false', { group: G_MASTER }),

    // Stage 1: Graphic Black
    prop('EnableGraphicBlack', 'Boolean', 'Enable Graphic Black',
      'Stage 1: Darken local shadow pockets with comic ink and distance fade.',
      'true', { group: G_GB }),
    prop('GraphicBlackThreshold', 'Number', 'Graphic Black Threshold',
      'Source luminance cutoff for local shadow ink.',
      '0.14', { group: G_GB }),
    prop('GraphicBlackSoftness', 'Number', 'Graphic Black Softness',
      'Transition ramp width around Threshold (Telltale Scene: Graphic Black Softness).',
      '0.06', { group: G_GB }),
    prop('GraphicBlackAlpha', 'Number', 'Graphic Black Alpha',
      'Maximum shadow crush ink opacity 0..1 (Telltale Scene: Graphic Black Alpha).',
      '0.74', { group: G_GB }),
    prop('GraphicBlackNear', 'Number', 'Graphic Black Near (world units)',
      'Distance in GDevelop world units where distance attenuation begins (Telltale Scene: Graphic Black Near).',
      '450', { group: G_GB }),
    prop('GraphicBlackFar', 'Number', 'Graphic Black Far (world units)',
      'Distance in GDevelop world units where shadow crushing fades out (Telltale Scene: Graphic Black Far).',
      '1800', { group: G_GB }),
    prop('GraphicBlackInkColor', 'Color', 'Graphic Black Ink Color',
      'Fill color for crushed dark areas (typically near-black comic ink).',
      '4;4;6', { group: G_GB }),

    // Stage 2: Screen Space Lines
    prop('EnableSSLines', 'Boolean', 'Enable Screen Space Lines',
      'Stage 2: Light-modulated depth and crease ink contours (Telltale Scene: Screen Space Lines - Enabled).',
      'true', { group: G_SSLINES }),
    prop('SSLineColor', 'Color', 'SSLine Color',
      'Contour ink color (Telltale Scene: Screen Space Lines - Color).',
      '6;6;8', { group: G_SSLINES }),
    prop('SSLineOpacity', 'Number', 'SSLine Opacity',
      'Ink contour opacity 0..1.',
      '0.95', { group: G_SSLINES }),
    prop('SSLineThickness', 'Number', 'SSLine Thickness (px @ 1080p)',
      'Resolution-normalized line radius (Telltale Scene: Screen Space Lines - Thickness).',
      '1.8', { group: G_SSLINES }),
    prop('SSLineDepthFadeNear', 'Number', 'SSLine Depth Fade Near',
      'World distance where line distance fade begins.',
      '0', { group: G_SSLINES }),
    prop('SSLineDepthFadeFar', 'Number', 'SSLine Depth Fade Far',
      'World distance where distant ink lines fade out completely.',
      '1650', { group: G_SSLINES }),
    prop('SSLineDepthMagnitude', 'Number', 'SSLine Depth Magnitude',
      'Sensitivity to relative depth jumps (Telltale default ~5000).',
      '5000', { group: G_SSLINES }),
    prop('SSLineDepthExponent', 'Number', 'SSLine Depth Exponent',
      'Power curve shaping contour edge roll-off.',
      '1.15', { group: G_SSLINES }),
    prop('SSLineNormalSensitivity', 'Number', 'SSLine Crease Sensitivity',
      'Sensitivity to interior geometric angle creases.',
      '1.35', { group: G_SSLINES }),
    prop('SSLineLightDirectionX', 'Number', 'SSLine Light Dir X',
      'World incoming key light travel direction X (Telltale default 0).',
      '0', { group: G_SSLINES }),
    prop('SSLineLightDirectionY', 'Number', 'SSLine Light Dir Y',
      'World incoming key light travel direction Y (Telltale default -1).',
      '-1', { group: G_SSLINES }),
    prop('SSLineLightDirectionZ', 'Number', 'SSLine Light Dir Z',
      'World incoming key light travel direction Z (Telltale default -1).',
      '-1', { group: G_SSLINES }),
    prop('SSLineLightMagnitude', 'Number', 'SSLine Light Magnitude',
      'Strength of shadowed-side line emphasis.',
      '1.15', { group: G_SSLINES }),
    prop('SSLineLightExponent', 'Number', 'SSLine Light Exponent',
      'Sharpness of shadow-to-lit line weight transition.',
      '1.1', { group: G_SSLINES }),
    prop('SSLineLightInfluence', 'Number', 'SSLine Light Modulation Influence',
      '0 = uniform lines around entire silhouette, 1 = full comic light-direction thinning on lit edges.',
      '0.7', { group: G_SSLINES }),

    // Stage 3: NPR Banding & Crosshatching
    prop('EnableNPRBanding', 'Boolean', 'Enable NPR Cel-Banding',
      'Stage 3: Quantize lighting luminance into soft comic steps (Telltale EnvLight - NPR Banding).',
      'false', { group: G_NPR }),
    prop('NPRBands', 'Number', 'NPR Luminance Bands',
      'Number of cel value steps across 0..1.',
      '4', { group: G_NPR }),
    prop('NPRBandSoftness', 'Number', 'NPR Band Softness',
      'Feathering width at cel band boundaries (0.01 = sharp anime, 0.2 = painterly Telltale).',
      '0.16', { group: G_NPR }),
    prop('NPRBandInfluence', 'Number', 'NPR Band Influence',
      'Blend factor toward quantized cel lighting (0..1).',
      '0.20', { group: G_NPR }),
    prop('EnableCrosshatching', 'Boolean', 'Enable Penumbra Crosshatching',
      'Draw directional ink pen strokes in the transition zone just above Graphic Black Threshold.',
      'false', { group: G_NPR }),
    prop('HatchIntensity', 'Number', 'Hatch Intensity',
      'Opacity of penumbra crosshatch lines (0..1).',
      '0.12', { group: G_NPR }),
    prop('HatchDensity', 'Number', 'Hatch Line Density',
      'Screen-space spacing frequency of pen strokes.',
      '140', { group: G_NPR }),

    // Stage 4: FX Brush
    prop('EnableFXBrush', 'Boolean', 'Enable FX Brush Filter',
      'Stage 4: Dual-scale near/far dry-brush UV breakup on ink contours and color boundaries.',
      'true', { group: G_BRUSH }),
    prop('BrushOutlineDistortion', 'Number', 'FX Brush Outline Distortion',
      'Pixel perturbation strength breaking straight digital edges into organic brush ink.',
      '0.95', { group: G_BRUSH }),
    prop('BrushNearScale', 'Number', 'FX Brush Near Scale',
      'Brush noise frequency in the foreground.',
      '24', { group: G_BRUSH }),
    prop('BrushFarScale', 'Number', 'FX Brush Far Scale',
      'Brush noise frequency in the distance.',
      '9', { group: G_BRUSH }),
    prop('BrushFarPlane', 'Number', 'FX Brush Far Plane (world units)',
      'World distance over which Near Brush transitions to Far Brush scale.',
      '1400', { group: G_BRUSH }),
    prop('BrushPaperGrain', 'Number', 'Paper Tooth Grain',
      'Fine paper texture in midtones (0..0.35).',
      '0.012', { group: G_BRUSH }),

    // Stage 5: Split Filmic Tonemap & Graduated Filter
    prop('EnableSplitTonemap', 'Boolean', 'Enable Split Near/Far Filmic Tonemap',
      'Stage 5: Telltale C1 rational Toe-Pivot-Shoulder curve interpolated between Near and Far depth.',
      'false', { group: G_GRADE }),
    prop('NearBlackPoint', 'Number', 'Near Black Point',
      'Foreground curve black floor (0..0.4).',
      '0.025', { group: G_GRADE }),
    prop('NearWhitePoint', 'Number', 'Near White Point',
      'Foreground highlight ceiling.',
      '0.96', { group: G_GRADE }),
    prop('NearFilmicPivot', 'Number', 'Near Filmic Pivot',
      'Foreground toe-to-shoulder midpoint.',
      '0.26', { group: G_GRADE }),
    prop('NearFilmicToe', 'Number', 'Near Filmic Toe Intensity',
      'Foreground shadow contrast crush (0..1).',
      '0.58', { group: G_GRADE }),
    prop('NearFilmicShoulder', 'Number', 'Near Filmic Shoulder Intensity',
      'Foreground highlight roll-off (0..0.99).',
      '0.42', { group: G_GRADE }),
    prop('FarBlackPoint', 'Number', 'Far Black Point',
      'Background curve black floor (keeps distant silhouettes distinct from blacks).',
      '0.05', { group: G_GRADE }),
    prop('FarWhitePoint', 'Number', 'Far White Point',
      'Background highlight ceiling.',
      '1.02', { group: G_GRADE }),
    prop('FarFilmicPivot', 'Number', 'Far Filmic Pivot',
      'Background toe-to-shoulder midpoint.',
      '0.34', { group: G_GRADE }),
    prop('FarFilmicToe', 'Number', 'Far Filmic Toe Intensity',
      'Background shadow contrast (0..1).',
      '0.22', { group: G_GRADE }),
    prop('FarFilmicShoulder', 'Number', 'Far Filmic Shoulder Intensity',
      'Background highlight roll-off (0..0.99).',
      '0.25', { group: G_GRADE }),

    prop('EnableGraduatedFilter', 'Boolean', 'Enable Graduated Filter',
      'Toggle Telltale module_post_effect vertical screen tint wash.',
      'true', { group: G_GRADE }),
    prop('GraduatedTopColor', 'Color', 'Graduated Top Color',
      'Upper screen wash tint (e.g. muted sage 176;194;178).',
      '176;194;178', { group: G_GRADE }),
    prop('GraduatedBottomColor', 'Color', 'Graduated Bottom Color',
      'Lower screen wash tint (e.g. warm earth 132;118;96).',
      '132;118;96', { group: G_GRADE }),
    prop('GraduatedIntensity', 'Number', 'Graduated Filter Intensity',
      'Blend strength of the graduated tint (0..1).',
      '0.15', { group: G_GRADE }),
    prop('VignetteIntensity', 'Number', 'Comic Vignette Intensity',
      'Corner vignette darkening (Telltale FX Vignette Tint).',
      '0.12', { group: G_GRADE }),
  ],
  eventsFunctions: [
    ...gbLifecycle,
    ...gbActions,
    ...gbConditions,
    ...gbExpressions,
  ],
};

/* ------------------------------------------------------------- Extension Manifest */

const extension = {
  name: 'GraphicBlack3D',
  fullName: 'Graphic Black 3D (Telltale Comic Style)',
  version: '1.1.1',
  description: 'Recreates Telltale Games 5-stage Graphic Black rendering pipeline from The Walking Dead: The Final Season & Definitive Series: distance-gated shadow crushing, light-modulated Screen-Space Ink Lines (SSLines), NPR cel-banding & penumbra crosshatching (plus optional mesh crease/hull outlines), dual-scale FX Brush distortion, depth-split Near/Far piecewise filmic tonemapping, and graduated color washes.',
  shortDescription: 'Telltale-style 5-stage Graphic Black comic shader: ink contours, crushed blacks, hatching, brush warp & split tonemap.',
  category: '3D',
  author: 'Twillion',
  previewIconUrl: iconUrl,
  iconUrl: iconUrl,
  helpPath: '',
  tags: [
    '3d',
    'graphic black',
    'telltale',
    'comic',
    'ink',
    'outlines',
    'cel shading',
    'npr',
    'post-processing',
    'shader',
    'crosshatch',
  ],
  authorIds: [],
  dependencies: [],
  globalVariables: [],
  sceneVariables: [],
  eventsFunctions: [],
  eventsBasedBehaviors: [
    graphicBlackBehavior,
  ],
};

/* ------------------------------------------------------------- Safety Checks & Build */

console.log('Running pre-build safety assertions for GraphicBlack3D...');

let parsedBlocks = 0;
for (const f of graphicBlackBehavior.eventsFunctions) {
  for (const evItem of f.events || []) {
    if (evItem.type === 'BuiltinCommonInstructions::JsCode' && evItem.inlineCode) {
      try {
        new Function('eventsFunctionContext', 'runtimeScene', 'objects', evItem.inlineCode);
        parsedBlocks++;
      } catch (err) {
        console.error(`\nJS parse error in ${graphicBlackBehavior.name}.${f.name}: ${err.message}\n`);
        process.exit(1);
      }
    }
  }
}

const seenNames = new Set();
for (const f of graphicBlackBehavior.eventsFunctions) {
  if (seenNames.has(f.name)) {
    console.error(`\nDuplicate function name: ${f.name}\n`);
    process.exit(1);
  }
  seenNames.add(f.name);
  const count = (f.parameters || []).length;
  const text = `${f.description || ''} ${f.sentence || ''}`;
  for (const m of text.matchAll(/_PARAM(\d+)_/g)) {
    if (Number(m[1]) >= count) {
      console.error(`\n${f.name} refers to _PARAM${m[1]}_ but only declares ${count} parameters.\n`);
      process.exit(1);
    }
  }
}

const VALID_PARAM_TYPES = new Set([
  'object', 'behavior', 'objectList', 'expression', 'string', 'yesorno',
  'model3DResource', 'imageResource', 'stringWithSelector', 'color', 'layer',
  'scenevar', 'globalvar',
]);
for (const f of graphicBlackBehavior.eventsFunctions) {
  for (const p of f.parameters || []) {
    if (!VALID_PARAM_TYPES.has(p.type)) {
      console.error(`\nUnknown parameter type "${p.type}" on ${f.name}.${p.name}\n`);
      process.exit(1);
    }
  }
  (f.parameters || []).forEach((p, idx) => {
    if (p.type === 'object' && !(idx === 0 && p.name === 'Object')) {
      console.error(`\n${f.name}: parameter "${p.name}" at index ${idx} cannot have type "object" (use "objectList").\n`);
      process.exit(1);
    }
  });
}

const json = JSON.stringify(extension, null, 2);
for (const [needle, why] of [
  ['"properties"', 'behaviors must use "propertyDescriptors"'],
  ['"extraInfo"', 'properties use "extraInformation"'],
  ['"type": "resource"', '"resource" is invalid in GDevelop schemas'],
]) {
  if (json.includes(needle)) {
    console.error(`\nSchema lint failed: found ${needle} — ${why}\n`);
    process.exit(1);
  }
}

// Verify static shader integrity
try {
  execFileSync(process.execPath, [path.join(here, 'check-shaders.mjs')], {
    cwd: here,
    stdio: 'inherit',
  });
} catch (err) {
  console.error('\nShader static checks failed.\n');
  process.exit(1);
}

// Verify runtime is embedded once
const runtimeSignature = 'gdjs.__graphicBlack3D = {';
let runtimeCopies = 0;
for (const f of graphicBlackBehavior.eventsFunctions) {
  for (const evItem of f.events || []) {
    if (evItem.inlineCode && evItem.inlineCode.includes(runtimeSignature)) runtimeCopies++;
  }
}
if (runtimeCopies !== 1) {
  console.error(`\nExpected runtime embedded once, found ${runtimeCopies}.\n`);
  process.exit(1);
}

// Verify every non-Preset property has a matching getter in PROPERTY_MAP
for (const pd of graphicBlackBehavior.propertyDescriptors) {
  if (pd.name === 'Preset') continue;
  const getter = '_get' + pd.name;
  if (!runtime.includes("'" + getter + "'")) {
    console.error(`\nProperty "${pd.name}" missing getter "${getter}" in PROPERTY_MAP.\n`);
    process.exit(1);
  }
}

const outPath = path.join(here, 'GraphicBlack3D.json');
fs.writeFileSync(outPath, json, 'utf8');

const counts = graphicBlackBehavior.eventsFunctions.reduce((acc, f) => {
  const k = f.private ? 'lifecycle' : f.functionType;
  acc[k] = (acc[k] || 0) + 1;
  return acc;
}, {});

console.log(`\nSuccessfully built ${path.basename(outPath)} (${(json.length / 1024).toFixed(1)} KB)`);
console.log(`  ${parsedBlocks} JS blocks parsed clean`);
console.log(`  Properties: ${graphicBlackBehavior.propertyDescriptors.length}`);
console.log(`  Functions: ${JSON.stringify(counts)}`);
