/**
 * GraphicBlack3D — Telltale Games "Graphic Black" 5-Stage Shader Suite for GDevelop 5
 *
 * Comic rendering inspired by The Walking Dead: The Final Season and
 * The Telltale Definitive Series.
 *
 *  Stage 1 — Graphic Black Core: distance-gated ink in local shadow pockets
 *            (Threshold, Softness, Alpha, Near, Far, Ink Color).
 *  Stage 2 — Light-Modulated Screen-Space Ink Lines (SSLines): depth/normal
 *            discontinuity detection modulated by directional light shadow side
 *            and faded over DepthFadeNear..DepthFadeFar.
 *  Stage 3 — NPR Cel-Banding & Penumbra Crosshatching: quantized lighting ramp
 *            with directional ink hatching in the shadow transition band, plus
 *            optional per-object EdgesGeometry creases & backface hull outlines.
 *  Stage 4 — FX Brush Distortion & Paper Grain: dual-scale Near/Far dry-brush
 *            UV displacement breaking up digital edges into hand-inked strokes.
 *  Stage 5 — Split Near/Far Filmic Tonemapper & Graduated Color Filter: C1-continuous
 *            rational Toe-Pivot-Shoulder curve blended by depth, plus top/bottom
 *            graduated wash (module_post_effect) and comic vignette.
 *
 * UNITS: world-space distances (Graphic Black Near/Far, SSLine Depth Fade Near/Far,
 * FX Brush Far Plane) are in GDevelop 3D world units. A default GDevelop 3D layer places
 * the camera around ~724 units from z = 0 (at 45 deg FOV), so distance defaults live in
 * the hundreds/thousands rather than Telltale Tool's meter units.
 */
(function () {
  if (typeof gdjs === 'undefined') return;
  if (gdjs.__graphicBlack3D) return;

  var THREE_OK = typeof THREE !== 'undefined';

  /* ------------------------------------------------------------- Helpers & Math */

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  function saturate(val) {
    return Math.max(0.0, Math.min(1.0, val));
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function finiteNum(val, fallback) {
    if (val === '' || val === null || val === undefined) return fallback;
    var n = Number(val);
    return isNaN(n) ? fallback : n;
  }

  function smoothstep(edge0, edge1, x) {
    var span = edge1 - edge0;
    if (Math.abs(span) < 1e-6) return x >= edge1 ? 1.0 : 0.0;
    var t = saturate((x - edge0) / span);
    return t * t * (3.0 - 2.0 * t);
  }

  function parseColor(input, fallback) {
    if (Array.isArray(input) && input.length >= 3) {
      return [Number(input[0]) || 0, Number(input[1]) || 0, Number(input[2]) || 0];
    }
    if (typeof input === 'number' && !isNaN(input)) {
      return [(input >> 16) & 255, (input >> 8) & 255, input & 255];
    }
    if (typeof input === 'string') {
      var trimmed = input.trim();
      if (trimmed.indexOf(';') >= 0) {
        var parts = trimmed.split(';').map(function (v) { return parseFloat(v); });
        if (parts.length >= 3 && !isNaN(parts[0]) && !isNaN(parts[1]) && !isNaN(parts[2])) {
          return [clamp(parts[0], 0, 255), clamp(parts[1], 0, 255), clamp(parts[2], 0, 255)];
        }
      }
      if (trimmed.charAt(0) === '#') {
        var hex = trimmed.slice(1);
        if (hex.length === 3) {
          hex = hex.charAt(0) + hex.charAt(0) + hex.charAt(1) + hex.charAt(1) + hex.charAt(2) + hex.charAt(2);
        }
        if (hex.length === 6) {
          var n = parseInt(hex, 16);
          if (!isNaN(n)) return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
        }
      }
    }
    return fallback || [0, 0, 0];
  }

  function warnOnce(key, message) {
    if (!warnOnce._seen) warnOnce._seen = {};
    if (warnOnce._seen[key]) return;
    warnOnce._seen[key] = true;
    console.warn('[GraphicBlack3D] ' + message);
  }

  /* ------------------------------------------------------------- Presets */

  var PRESETS = {
    Season4FinalSeason: {
      masterIntensity: 1.0,
      debugViewMode: 'FinalComposite',
      enableGraphicBlack: true,
      graphicBlackThreshold: 0.14,
      graphicBlackSoftness: 0.06,
      graphicBlackAlpha: 0.74,
      graphicBlackNear: 450.0,
      graphicBlackFar: 1800.0,
      graphicBlackInkColor: '4;4;6',
      enableSSLines: true,
      ssLineColor: '6;6;8',
      ssLineOpacity: 0.95,
      ssLineThickness: 1.8,
      ssLineDepthFadeNear: 0.0,
      ssLineDepthFadeFar: 1650.0,
      ssLineDepthMagnitude: 5000.0,
      ssLineDepthExponent: 1.15,
      ssLineNormalSensitivity: 1.35,
      ssLineLightDirectionX: 0.0,
      ssLineLightDirectionY: -1.0,
      ssLineLightDirectionZ: -1.0,
      ssLineLightMagnitude: 1.15,
      ssLineLightExponent: 1.1,
      ssLineLightInfluence: 0.7,
      enableNPRBanding: false,
      nprBands: 4.0,
      nprBandSoftness: 0.16,
      nprBandInfluence: 0.20,
      enableCrosshatching: false,
      hatchIntensity: 0.12,
      hatchDensity: 140.0,
      enableFXBrush: true,
      brushOutlineDistortion: 0.95,
      brushNearScale: 24.0,
      brushFarScale: 9.0,
      brushFarPlane: 1400.0,
      brushPaperGrain: 0.012,
      enableSplitTonemap: false,
      nearBlackPoint: 0.025,
      nearWhitePoint: 0.96,
      nearFilmicPivot: 0.26,
      nearFilmicToe: 0.58,
      nearFilmicShoulder: 0.42,
      farBlackPoint: 0.05,
      farWhitePoint: 1.02,
      farFilmicPivot: 0.34,
      farFilmicToe: 0.22,
      farFilmicShoulder: 0.25,
      enableGraduatedFilter: true,
      graduatedTopColor: '176;194;178',
      graduatedBottomColor: '132;118;96',
      graduatedIntensity: 0.15,
      vignetteIntensity: 0.12,
    },
    DefinitiveRemaster: {
      masterIntensity: 1.0,
      debugViewMode: 'FinalComposite',
      enableGraphicBlack: true,
      graphicBlackThreshold: 0.12,
      graphicBlackSoftness: 0.08,
      graphicBlackAlpha: 0.63,
      graphicBlackNear: 600.0,
      graphicBlackFar: 2200.0,
      graphicBlackInkColor: '8;8;10',
      enableSSLines: true,
      ssLineColor: '10;10;12',
      ssLineOpacity: 0.88,
      ssLineThickness: 1.5,
      ssLineDepthFadeNear: 0.0,
      ssLineDepthFadeFar: 1900.0,
      ssLineDepthMagnitude: 4600.0,
      ssLineDepthExponent: 1.2,
      ssLineNormalSensitivity: 1.15,
      ssLineLightDirectionX: 0.0,
      ssLineLightDirectionY: -1.0,
      ssLineLightDirectionZ: -1.0,
      ssLineLightMagnitude: 1.0,
      ssLineLightExponent: 1.0,
      ssLineLightInfluence: 0.55,
      enableNPRBanding: false,
      nprBands: 5.0,
      nprBandSoftness: 0.22,
      nprBandInfluence: 0.30,
      enableCrosshatching: false,
      hatchIntensity: 0.25,
      hatchDensity: 130.0,
      enableFXBrush: true,
      brushOutlineDistortion: 0.65,
      brushNearScale: 22.0,
      brushFarScale: 8.0,
      brushFarPlane: 1600.0,
      brushPaperGrain: 0.008,
      enableSplitTonemap: false,
      nearBlackPoint: 0.015,
      nearWhitePoint: 0.98,
      nearFilmicPivot: 0.28,
      nearFilmicToe: 0.42,
      nearFilmicShoulder: 0.36,
      farBlackPoint: 0.03,
      farWhitePoint: 1.04,
      farFilmicPivot: 0.36,
      farFilmicToe: 0.18,
      farFilmicShoulder: 0.20,
      enableGraduatedFilter: true,
      graduatedTopColor: '198;205;194',
      graduatedBottomColor: '158;144;122',
      graduatedIntensity: 0.12,
      vignetteIntensity: 0.08,
    },
    HeavyComicNoir: {
      masterIntensity: 1.0,
      debugViewMode: 'FinalComposite',
      enableGraphicBlack: true,
      graphicBlackThreshold: 0.19,
      graphicBlackSoftness: 0.03,
      graphicBlackAlpha: 0.90,
      graphicBlackNear: 800.0,
      graphicBlackFar: 2600.0,
      graphicBlackInkColor: '0;0;0',
      enableSSLines: true,
      ssLineColor: '0;0;0',
      ssLineOpacity: 1.0,
      ssLineThickness: 2.5,
      ssLineDepthFadeNear: 0.0,
      ssLineDepthFadeFar: 2200.0,
      ssLineDepthMagnitude: 6200.0,
      ssLineDepthExponent: 1.0,
      ssLineNormalSensitivity: 1.75,
      ssLineLightDirectionX: 0.3,
      ssLineLightDirectionY: -1.0,
      ssLineLightDirectionZ: -0.7,
      ssLineLightMagnitude: 1.35,
      ssLineLightExponent: 1.25,
      ssLineLightInfluence: 0.85,
      enableNPRBanding: true,
      nprBands: 3.0,
      nprBandSoftness: 0.07,
      nprBandInfluence: 0.16,
      enableCrosshatching: true,
      hatchIntensity: 0.26,
      hatchDensity: 155.0,
      enableFXBrush: true,
      brushOutlineDistortion: 1.35,
      brushNearScale: 26.0,
      brushFarScale: 10.0,
      brushFarPlane: 1800.0,
      brushPaperGrain: 0.025,
      enableSplitTonemap: false,
      nearBlackPoint: 0.05,
      nearWhitePoint: 0.90,
      nearFilmicPivot: 0.25,
      nearFilmicToe: 0.75,
      nearFilmicShoulder: 0.55,
      farBlackPoint: 0.06,
      farWhitePoint: 0.96,
      farFilmicPivot: 0.32,
      farFilmicToe: 0.45,
      farFilmicShoulder: 0.38,
      enableGraduatedFilter: true,
      graduatedTopColor: '170;175;180',
      graduatedBottomColor: '115;108;98',
      graduatedIntensity: 0.32,
      vignetteIntensity: 0.37,
    },
    MeatLockerHorror: {
      masterIntensity: 1.0,
      debugViewMode: 'FinalComposite',
      enableGraphicBlack: true,
      graphicBlackThreshold: 0.16,
      graphicBlackSoftness: 0.05,
      graphicBlackAlpha: 0.78,
      graphicBlackNear: 280.0,
      graphicBlackFar: 1150.0,
      graphicBlackInkColor: '2;6;6',
      enableSSLines: true,
      ssLineColor: '4;10;10',
      ssLineOpacity: 0.96,
      ssLineThickness: 2.0,
      ssLineDepthFadeNear: 0.0,
      ssLineDepthFadeFar: 1200.0,
      ssLineDepthMagnitude: 5400.0,
      ssLineDepthExponent: 1.05,
      ssLineNormalSensitivity: 1.45,
      ssLineLightDirectionX: 0.0,
      ssLineLightDirectionY: -1.0,
      ssLineLightDirectionZ: -0.4,
      ssLineLightMagnitude: 1.25,
      ssLineLightExponent: 1.15,
      ssLineLightInfluence: 0.80,
      enableNPRBanding: true,
      nprBands: 4.0,
      nprBandSoftness: 0.14,
      nprBandInfluence: 0.12,
      enableCrosshatching: true,
      hatchIntensity: 0.20,
      hatchDensity: 145.0,
      enableFXBrush: true,
      brushOutlineDistortion: 1.0,
      brushNearScale: 24.0,
      brushFarScale: 9.0,
      brushFarPlane: 1000.0,
      brushPaperGrain: 0.018,
      enableSplitTonemap: false,
      nearBlackPoint: 0.03,
      nearWhitePoint: 0.94,
      nearFilmicPivot: 0.24,
      nearFilmicToe: 0.64,
      nearFilmicShoulder: 0.45,
      farBlackPoint: 0.06,
      farWhitePoint: 1.0,
      farFilmicPivot: 0.30,
      farFilmicToe: 0.35,
      farFilmicShoulder: 0.28,
      enableGraduatedFilter: true,
      graduatedTopColor: '134;179;150',
      graduatedBottomColor: '76;104;94',
      graduatedIntensity: 0.38,
      vignetteIntensity: 0.24,
    },
    SubtleInkWash: {
      masterIntensity: 1.0,
      debugViewMode: 'FinalComposite',
      enableGraphicBlack: true,
      graphicBlackThreshold: 0.10,
      graphicBlackSoftness: 0.10,
      graphicBlackAlpha: 0.38,
      graphicBlackNear: 650.0,
      graphicBlackFar: 2400.0,
      graphicBlackInkColor: '16;14;18',
      enableSSLines: true,
      ssLineColor: '24;20;24',
      ssLineOpacity: 0.72,
      ssLineThickness: 1.35,
      ssLineDepthFadeNear: 0.0,
      ssLineDepthFadeFar: 2000.0,
      ssLineDepthMagnitude: 4000.0,
      ssLineDepthExponent: 1.25,
      ssLineNormalSensitivity: 1.0,
      ssLineLightDirectionX: 0.0,
      ssLineLightDirectionY: -1.0,
      ssLineLightDirectionZ: -1.0,
      ssLineLightMagnitude: 1.0,
      ssLineLightExponent: 1.0,
      ssLineLightInfluence: 0.45,
      enableNPRBanding: false,
      nprBands: 6.0,
      nprBandSoftness: 0.28,
      nprBandInfluence: 0.25,
      enableCrosshatching: true,
      hatchIntensity: 0.08,
      hatchDensity: 120.0,
      enableFXBrush: true,
      brushOutlineDistortion: 1.25,
      brushNearScale: 18.0,
      brushFarScale: 7.0,
      brushFarPlane: 1800.0,
      brushPaperGrain: 0.006,
      enableSplitTonemap: false,
      nearBlackPoint: 0.0,
      nearWhitePoint: 1.0,
      nearFilmicPivot: 0.30,
      nearFilmicToe: 0.20,
      nearFilmicShoulder: 0.20,
      farBlackPoint: 0.0,
      farWhitePoint: 1.0,
      farFilmicPivot: 0.35,
      farFilmicToe: 0.15,
      farFilmicShoulder: 0.15,
      enableGraduatedFilter: true,
      graduatedTopColor: '220;214;198',
      graduatedBottomColor: '185;172;152',
      graduatedIntensity: 0.18,
      vignetteIntensity: 0.08,
    },
    DebugInkLinesOnly: {
      masterIntensity: 1.0,
      debugViewMode: 'InkLinesOnly',
      enableGraphicBlack: false,
      graphicBlackThreshold: 0.22,
      graphicBlackSoftness: 0.05,
      graphicBlackAlpha: 0.90,
      graphicBlackNear: 450.0,
      graphicBlackFar: 1800.0,
      graphicBlackInkColor: '0;0;0',
      enableSSLines: true,
      ssLineColor: '0;0;0',
      ssLineOpacity: 1.0,
      ssLineThickness: 2.0,
      ssLineDepthFadeNear: 0.0,
      ssLineDepthFadeFar: 1800.0,
      ssLineDepthMagnitude: 5000.0,
      ssLineDepthExponent: 1.0,
      ssLineNormalSensitivity: 1.4,
      ssLineLightDirectionX: 0.0,
      ssLineLightDirectionY: -1.0,
      ssLineLightDirectionZ: -1.0,
      ssLineLightMagnitude: 1.1,
      ssLineLightExponent: 1.0,
      ssLineLightInfluence: 0.75,
      enableNPRBanding: false,
      nprBands: 4.0,
      nprBandSoftness: 0.16,
      nprBandInfluence: 0.0,
      enableCrosshatching: false,
      hatchIntensity: 0.50,
      hatchDensity: 140.0,
      enableFXBrush: true,
      brushOutlineDistortion: 0.90,
      brushNearScale: 24.0,
      brushFarScale: 9.0,
      brushFarPlane: 1400.0,
      brushPaperGrain: 0.02,
      enableSplitTonemap: false,
      nearBlackPoint: 0.0,
      nearWhitePoint: 1.0,
      nearFilmicPivot: 0.30,
      nearFilmicToe: 0.20,
      nearFilmicShoulder: 0.20,
      farBlackPoint: 0.0,
      farWhitePoint: 1.0,
      farFilmicPivot: 0.35,
      farFilmicToe: 0.15,
      farFilmicShoulder: 0.15,
      enableGraduatedFilter: false,
      graduatedTopColor: '255;255;255',
      graduatedBottomColor: '255;255;255',
      graduatedIntensity: 0.0,
      vignetteIntensity: 0.0,
    },
  };

  var DEBUG_MODE_MAP = {
    FinalComposite: 0,
    InkLinesOnly: 1,
    GraphicBlackMask: 2,
    NormalsAndLightWeight: 3,
  };

  function debugModeIndex(name) {
    if (typeof name === 'number') return clamp(name | 0, 0, 3);
    return DEBUG_MODE_MAP[name] !== undefined ? DEBUG_MODE_MAP[name] : 0;
  }

  var DEFAULT_SETTINGS = Object.assign({
    preset: 'Custom',
    targetLayer: '',
    diagnostics: false,
  }, PRESETS.Season4FinalSeason);

  /* ------------------------------------------------------------- CPU Mirrors of GLSL Math
   * Exposed publicly so every shader stage can be unit-tested deterministically off-GPU.
   */

  function linearizeDepth(rawDepth, near, far, isOrtho) {
    if (isOrtho) return near + rawDepth * (far - near);
    var zNdc = rawDepth * 2.0 - 1.0;
    return (2.0 * near * far) / Math.max(far + near - zNdc * (far - near), 1e-6);
  }

  function computeGraphicBlackFactor(luma, threshold, softness, alpha, linearZ, nearDist, farDist, nearbyLuma) {
    if (alpha <= 0.0 || threshold <= 0.0) return 0.0;
    var s = Math.max(softness, 0.0001);
    var lo = Math.max(0.0, threshold - 0.5 * s);
    var hi = threshold + 0.5 * s;
    var shadowMask = 1.0 - smoothstep(lo, hi, luma);
    var localLuma = finiteNum(nearbyLuma, luma);
    var deficit = Math.max(localLuma - luma, 0.0);
    var pocket = smoothstep(0.025, 0.28, deficit / Math.max(localLuma, 0.035));
    var span = Math.max(farDist - nearDist, 0.01);
    var distFade = 1.0 - smoothstep(nearDist, nearDist + span, linearZ);
    return saturate(alpha * shadowMask * lerp(0.12, 1.0, pocket) * distFade);
  }

  function computeSSLineWeight(depthGrad, normalGrad, depthMag, depthExp, normalDotToLight, lightMag, lightExp, lightInfluence, linearZ, fadeNear, fadeFar) {
    var rawEdge = saturate(Math.max(depthGrad, 0.0) * Math.max(depthMag, 0.0) * 0.001 + Math.max(normalGrad, 0.0));
    var edge = Math.pow(rawEdge, Math.max(depthExp, 0.05));
    var shadowSide = saturate((1.0 - normalDotToLight) * 0.5);
    var lightTerm = Math.pow(saturate(shadowSide * Math.max(lightMag, 0.0)), Math.max(lightExp, 0.05));
    var lightMod = lerp(1.0, lightTerm, saturate(lightInfluence));
    var span = Math.max(fadeFar - fadeNear, 0.01);
    var fade = 1.0 - smoothstep(fadeNear, fadeNear + span, linearZ);
    return saturate(edge * lightMod * fade);
  }

  function quantizeNPRLuma(luma, bands, softness) {
    var b = Math.max(bands, 1.0);
    var scaled = Math.max(luma, 0.0) * b;
    var idx = Math.floor(scaled);
    var frac = scaled - idx;
    var s = clamp(softness, 0.005, 0.48);
    var st = smoothstep(0.5 - s, 0.5 + s, frac);
    return clamp((idx + st) / b, 0.0, 2.0);
  }

  // Exact C1-continuous rational piecewise Toe-Pivot-Shoulder curve matching T3EffectPostUtil::GetFilmicResult
  function evalTelltaleFilmic(x, blackPoint, whitePoint, pivot, toeIntensity, shoulderIntensity) {
    var b = Math.max(blackPoint, 0.0);
    var p = Math.max(pivot, b + 0.02);
    var w = Math.max(whitePoint, p + 0.02);
    if (x <= b) return 0.0;
    if (x >= w) return 1.0;

    var s = clamp(shoulderIntensity, 0.0, 0.99);
    var t1 = clamp(1.0 - clamp(toeIntensity, 0.0, 1.0), 0.01, 0.99);

    var tau = ((1.0 - t1) * (p - b)) / Math.max(((w - p) * (1.0 - s)) + ((1.0 - t1) * (p - b)), 0.0001);
    if (x <= p) {
      var numT = (1.0 - t1) * tau * (x - b);
      var denT = -t1 * x + p - b * (1.0 - t1);
      return saturate(numT / Math.max(denT, 0.0001));
    }
    var numS = (tau * s + (1.0 - tau)) * x + tau * w * (1.0 - s) - p;
    var denS = s * x + (1.0 - s) * w - p;
    return saturate(numS / Math.max(denS, 0.0001));
  }

  function evalSplitFilmicTonemap(r, g, b, linearZ, nearDist, farDist, nearParams, farParams) {
    var np = nearParams || DEFAULT_SETTINGS;
    var fp = farParams || DEFAULT_SETTINGS;
    var depthT = smoothstep(nearDist, Math.max(farDist, nearDist + 0.01), linearZ);
    var nr = evalTelltaleFilmic(r, np.nearBlackPoint, np.nearWhitePoint, np.nearFilmicPivot, np.nearFilmicToe, np.nearFilmicShoulder);
    var ng = evalTelltaleFilmic(g, np.nearBlackPoint, np.nearWhitePoint, np.nearFilmicPivot, np.nearFilmicToe, np.nearFilmicShoulder);
    var nb = evalTelltaleFilmic(b, np.nearBlackPoint, np.nearWhitePoint, np.nearFilmicPivot, np.nearFilmicToe, np.nearFilmicShoulder);
    var fr = evalTelltaleFilmic(r, fp.farBlackPoint, fp.farWhitePoint, fp.farFilmicPivot, fp.farFilmicToe, fp.farFilmicShoulder);
    var fg = evalTelltaleFilmic(g, fp.farBlackPoint, fp.farWhitePoint, fp.farFilmicPivot, fp.farFilmicToe, fp.farFilmicShoulder);
    var fb = evalTelltaleFilmic(b, fp.farBlackPoint, fp.farWhitePoint, fp.farFilmicPivot, fp.farFilmicToe, fp.farFilmicShoulder);
    return [lerp(nr, fr, depthT), lerp(ng, fg, depthT), lerp(nb, fb, depthT)];
  }

  /* ------------------------------------------------------------- GLSL Shaders */

  var commonVertexShader = [
    'varying vec2 vUv;',
    'void main() {',
    '  vUv = uv;',
    '  gl_Position = vec4(position.xy, 0.0, 1.0);',
    '}'
  ].join('\n');

  var graphicBlackFragmentShader = [
    'precision highp float;',
    'varying vec2 vUv;',
    '',
    'uniform sampler2D tDiffuse;',
    'uniform sampler2D tDepth;',
    'uniform int uHasDepth;',
    'uniform vec2 uResolution;',
    'uniform float uNear;',
    'uniform float uFar;',
    'uniform float uRendererToScene;',
    'uniform int uIsOrtho;',
    'uniform mat4 uInverseProjectionMatrix;',
    'uniform mat4 uViewMatrix;',
    'uniform float uMasterIntensity;',
    'uniform int uDebugViewMode;',
    '',
    // Stage 1: Graphic Black Shadow Crush
    'uniform int uEnableGraphicBlack;',
    'uniform float uGBThreshold;',
    'uniform float uGBSoftness;',
    'uniform float uGBAlpha;',
    'uniform float uGBNear;',
    'uniform float uGBFar;',
    'uniform vec3 uGBInkColor;',
    '',
    // Stage 2: Light-Modulated Screen-Space Lines (SSLines)
    'uniform int uEnableSSLines;',
    'uniform vec3 uSSLineColor;',
    'uniform float uSSLineOpacity;',
    'uniform float uSSLineThickness;',
    'uniform float uSSLineDepthFadeNear;',
    'uniform float uSSLineDepthFadeFar;',
    'uniform float uSSLineDepthMagnitude;',
    'uniform float uSSLineDepthExponent;',
    'uniform float uSSLineNormalSensitivity;',
    'uniform vec3 uSSLineLightDirection;',
    'uniform float uSSLineLightMagnitude;',
    'uniform float uSSLineLightExponent;',
    'uniform float uSSLineLightInfluence;',
    '',
    // Stage 3: NPR Cel-Banding & Penumbra Crosshatching
    'uniform int uEnableNPRBanding;',
    'uniform float uNPRBands;',
    'uniform float uNPRBandSoftness;',
    'uniform float uNPRBandInfluence;',
    'uniform int uEnableCrosshatching;',
    'uniform float uHatchIntensity;',
    'uniform float uHatchDensity;',
    '',
    // Stage 4: FX Brush Painterly Distortion & Grain
    'uniform int uEnableFXBrush;',
    'uniform float uBrushOutlineDistortion;',
    'uniform float uBrushNearScale;',
    'uniform float uBrushFarScale;',
    'uniform float uBrushFarPlane;',
    'uniform float uBrushPaperGrain;',
    '',
    // Stage 5: Split Near/Far Filmic Tonemap & Graduated Filter
    'uniform int uEnableSplitTonemap;',
    'uniform vec3 uNearTonemapA;', // blackPoint, whitePoint, pivot
    'uniform vec2 uNearTonemapB;', // toeIntensity, shoulderIntensity
    'uniform vec3 uFarTonemapA;',  // farBlackPoint, farWhitePoint, farPivot
    'uniform vec2 uFarTonemapB;',  // farToeIntensity, farShoulderIntensity
    'uniform int uEnableGraduatedFilter;',
    'uniform vec3 uGraduatedTopColor;',
    'uniform vec3 uGraduatedBottomColor;',
    'uniform float uGraduatedIntensity;',
    'uniform float uVignetteIntensity;',
    '',
    'float hash21(vec2 p) {',
    '  vec3 p3 = fract(vec3(p.xyx) * 0.1031);',
    '  p3 += dot(p3, p3.yzx + 33.33);',
    '  return fract((p3.x + p3.y) * p3.z);',
    '}',
    '',
    'float valueNoise(vec2 p) {',
    '  vec2 i = floor(p);',
    '  vec2 f = fract(p);',
    '  f = f * f * (3.0 - 2.0 * f);',
    '  float a = hash21(i);',
    '  float b = hash21(i + vec2(1.0, 0.0));',
    '  float c = hash21(i + vec2(0.0, 1.0));',
    '  float d = hash21(i + vec2(1.0, 1.0));',
    '  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);',
    '}',
    '',
    'vec2 evalBrushOffset(vec2 uv, float linearZ, vec2 texel) {',
    '  if (uEnableFXBrush == 0) return vec2(0.0);',
    '  float farBlend = (uHasDepth == 1) ? smoothstep(0.0, max(uBrushFarPlane, 1.0), linearZ) : 0.0;',
    '  float scale = mix(max(uBrushNearScale, 1.0), max(uBrushFarScale, 1.0), farBlend);',
    '  float aspect = uResolution.x / max(uResolution.y, 1.0);',
    '  vec2 st = vec2(uv.x * aspect, uv.y) * scale;',
    '  float nX = valueNoise(st) - 0.5;',
    '  float nY = valueNoise(st + vec2(17.3, 41.7)) - 0.5;',
    '  return vec2(nX, nY) * uBrushOutlineDistortion * 2.0 * texel;',
    '}',
    '',
    'float rawToLinear(float rawDepth) {',
    '  if (uIsOrtho == 1) return (uNear + rawDepth * (uFar - uNear)) * uRendererToScene;',
    '  float zNdc = rawDepth * 2.0 - 1.0;',
    '  return (2.0 * uNear * uFar) / max(uFar + uNear - zNdc * (uFar - uNear), 0.000001) * uRendererToScene;',
    '}',
    '',
    'float nearbyLuma(vec2 uv, float centerLuma, float centerZ) {',
    '  vec4 sampleColor = texture2D(tDiffuse, uv);',
    '  if (sampleColor.a <= 0.0) return centerLuma;',
    '  float luma = dot(sampleColor.rgb / sampleColor.a, vec3(0.2126, 0.7152, 0.0722));',
    '  if (uHasDepth == 0) return luma;',
    '  float sampleZ = rawToLinear(texture2D(tDepth, uv).r);',
    '  float tolerance = max(centerZ * 0.035, 2.0);',
    '  return mix(luma, centerLuma, smoothstep(tolerance, tolerance * 2.0, abs(sampleZ - centerZ)));',
    '}',
    '',
    'vec3 getViewPosition(vec2 uv, float rawDepth) {',
    '  vec2 ndc = uv * 2.0 - 1.0;',
    '  float zNdc = rawDepth * 2.0 - 1.0;',
    '  vec4 clip = vec4(ndc, zNdc, 1.0);',
    '  vec4 view = uInverseProjectionMatrix * clip;',
    '  float w = abs(view.w) < 0.00001 ? 0.00001 : view.w;',
    '  return (view.xyz / w) * uRendererToScene;',
    '}',
    '',
    'vec2 depthTexelCenter(vec2 uv, vec2 texel) {',
    '  return clamp((floor(uv * uResolution) + 0.5) * texel, texel * 0.5, 1.0 - texel * 0.5);',
    '}',
    '',
    'vec3 depthViewPosition(vec2 uv, vec2 texel) {',
    '  vec2 sampleUv = depthTexelCenter(uv, texel);',
    '  return getViewPosition(sampleUv, texture2D(tDepth, sampleUv).r);',
    '}',
    '',
    'vec3 reconstructNormal(vec2 uv, float rawDepth, vec3 pC, vec2 texel) {',
    '  float zR = texture2D(tDepth, uv + vec2(texel.x, 0.0)).r;',
    '  float zL = texture2D(tDepth, uv - vec2(texel.x, 0.0)).r;',
    '  float zT = texture2D(tDepth, uv + vec2(0.0, texel.y)).r;',
    '  float zB = texture2D(tDepth, uv - vec2(0.0, texel.y)).r;',
    '',
    '  vec3 pR = getViewPosition(uv + vec2(texel.x, 0.0), zR);',
    '  vec3 pL = getViewPosition(uv - vec2(texel.x, 0.0), zL);',
    '  vec3 pT = getViewPosition(uv + vec2(0.0, texel.y), zT);',
    '  vec3 pB = getViewPosition(uv - vec2(0.0, texel.y), zB);',
    '',
    '  vec3 dX = (abs(zR - rawDepth) < abs(zL - rawDepth)) ? (pR - pC) : (pC - pL);',
    '  vec3 dY = (abs(zT - rawDepth) < abs(zB - rawDepth)) ? (pT - pC) : (pC - pB);',
    '  vec3 n = cross(dX, dY);',
    '  float normalLengthSq = dot(n, n);',
    '  float derivativeScale = dot(dX, dX) * dot(dY, dY);',
    '  if (normalLengthSq <= max(derivativeScale * 1e-10, 1e-30)) return vec3(0.0, 0.0, 1.0);',
    '  n = normalize(n);',
    '  if (dot(n, -pC) < 0.0) n = -n;',
    '  return n;',
    '}',
    '',
    'float evalFilmicScalar(float x, vec3 paramA, vec2 paramB) {',
    '  float b = max(paramA.x, 0.0);',
    '  float p = max(paramA.z, b + 0.02);',
    '  float w = max(paramA.y, p + 0.02);',
    '  if (x <= b) return 0.0;',
    '  if (x >= w) return 1.0;',
    '  float s = clamp(paramB.y, 0.0, 0.99);',
    '  float t1 = clamp(1.0 - clamp(paramB.x, 0.0, 1.0), 0.01, 0.99);',
    '  float tau = ((1.0 - t1) * (p - b)) / max(((w - p) * (1.0 - s)) + ((1.0 - t1) * (p - b)), 0.0001);',
    '  float numT = (1.0 - t1) * tau * (x - b);',
    '  float denT = max(-t1 * x + p - b * (1.0 - t1), 0.0001);',
    '  float toeVal = numT / denT;',
    '  float numS = (tau * s + (1.0 - tau)) * x + tau * w * (1.0 - s) - p;',
    '  float denS = max(s * x + (1.0 - s) * w - p, 0.0001);',
    '  float shVal = numS / denS;',
    '  return clamp(mix(toeVal, shVal, step(p, x)), 0.0, 1.0);',
    '}',
    '',
    'vec3 evalFilmicRGB(vec3 col, vec3 paramA, vec2 paramB) {',
    '  return vec3(',
    '    evalFilmicScalar(col.r, paramA, paramB),',
    '    evalFilmicScalar(col.g, paramA, paramB),',
    '    evalFilmicScalar(col.b, paramA, paramB)',
    '  );',
    '}',
    '',
    'float quantizeLuma(float luma) {',
    '  float b = max(uNPRBands, 1.0);',
    '  float scaled = max(luma, 0.0) * b;',
    '  float idx = floor(scaled);',
    '  float frac = scaled - idx;',
    '  float s = clamp(uNPRBandSoftness, 0.005, 0.48);',
    '  float st = smoothstep(0.5 - s, 0.5 + s, frac);',
    '  return clamp((idx + st) / b, 0.0, 2.0);',
    '}',
    '',
    'float evalHatchPattern(vec2 uv, float luma, float skyWeight) {',
    '  if (uEnableCrosshatching == 0 || uHatchIntensity <= 0.001) return 0.0;',
    '  float lo = max(0.0, uGBThreshold - 0.02);',
    '  float hi = max(uGBThreshold + max(uGBSoftness * 2.5, 0.14), lo + 0.05);',
    '  float zone = (1.0 - smoothstep(lo, hi, luma)) * smoothstep(lo * 0.4, lo + 0.02, luma);',
    '  float aspect = uResolution.x / max(uResolution.y, 1.0);',
    '  vec2 p = vec2(uv.x * aspect, uv.y) * max(uHatchDensity, 10.0);',
    '  // +38 deg and -52 deg orthogonal comic pen strokes',
    '  float h1 = 0.7880 * p.x + 0.6157 * p.y;',
    '  float h2 = 0.6157 * p.x - 0.7880 * p.y;',
    '  float line1 = 1.0 - smoothstep(0.18, 0.42, abs(fract(h1) - 0.5));',
    '  float line2 = 1.0 - smoothstep(0.18, 0.42, abs(fract(h2) - 0.5));',
    '  float stroke = max(line1, line2 * (1.0 - smoothstep(lo, (lo + hi) * 0.5, luma)));',
    '  return clamp(zone * stroke * uHatchIntensity * skyWeight, 0.0, 1.0);',
    '}',
    '',
    'void main() {',
    '  vec2 texel = 1.0 / max(uResolution, vec2(1.0));',
    '  vec4 source = texture2D(tDiffuse, vUv);',
    '  if (source.a <= 0.0) { gl_FragColor = source; return; }',
    '',
    '  float rawDepthC = (uHasDepth == 1) ? texture2D(tDepth, vUv).r : 0.5;',
    '  float linZ = (uHasDepth == 1) ? rawToLinear(rawDepthC) : ((uGBNear + uGBFar) * 0.5);',
    '  float farInScene = uFar * uRendererToScene;',
    '  float skyMask = (uHasDepth == 1) ? (1.0 - smoothstep(farInScene * 0.96, farInScene * 0.995, linZ)) : 1.0;',
    '',
    '  vec2 brushOffset = evalBrushOffset(vUv, linZ, texel);',
    '  vec2 sampleUv = clamp(vUv + brushOffset * 0.45, texel * 0.5, 1.0 - texel * 0.5);',
    '  vec4 brushed = texture2D(tDiffuse, sampleUv);',
    '  vec3 workColor = brushed.a > 0.0 ? brushed.rgb / brushed.a : source.rgb / source.a;',
    '  float sourceLuma = dot(source.rgb / source.a, vec3(0.2126, 0.7152, 0.0722));',
    '',
    '  // Normal reconstruction (shared between SSLines & Debug view)',
    '  vec3 viewNormal = vec3(0.0, 0.0, 1.0);',
    '  if (uHasDepth == 1 && (uEnableSSLines == 1 || uDebugViewMode == 3)) {',
    '    vec3 pC = getViewPosition(vUv, rawDepthC);',
    '    viewNormal = reconstructNormal(vUv, rawDepthC, pC, texel);',
    '  }',
    '',
    '  // Stage 5a: Depth-Split Near/Far Filmic Tonemapper',
    '  if (uEnableSplitTonemap == 1) {',
    '    vec3 nearGraded = evalFilmicRGB(workColor, uNearTonemapA, uNearTonemapB);',
    '    vec3 farGraded = evalFilmicRGB(workColor, uFarTonemapA, uFarTonemapB);',
    '    float depthSplitT = (uHasDepth == 1) ? smoothstep(uGBNear, max(uGBFar, uGBNear + 0.01), linZ) : 0.0;',
    '    workColor = mix(nearGraded, farGraded, depthSplitT);',
    '  }',
    '',
    '  float luma = dot(workColor, vec3(0.2126, 0.7152, 0.0722));',
    '',
    '  // Stage 3a: NPR Cel-Banding (hue-preserving)',
    '  if (uEnableNPRBanding == 1 && skyMask > 0.0) {',
    '    float qLuma = quantizeLuma(luma);',
    '    float blendedLuma = mix(luma, qLuma, clamp(uNPRBandInfluence, 0.0, 1.0));',
    '    float ratio = blendedLuma / max(luma, 0.001);',
    '    workColor *= mix(1.0, ratio, skyMask * smoothstep(0.002, 0.02, luma));',
    '  }',
    '',
    '  // Stage 3b: Penumbra Comic Crosshatching',
    '  // Classify shadows from scene color before grading or banding.',
    '  float gbFactor = 0.0;',
    '  float gbDistFade = 1.0;',
    '  float pocket = 0.0;',
    '  if (skyMask > 0.0 && (uEnableGraphicBlack == 1 || uEnableCrosshatching == 1)) {',
    '    vec2 radius = texel * max(3.0, uResolution.y / 95.0);',
    '    float localLuma = (nearbyLuma(vUv + vec2(radius.x, 0.0), sourceLuma, linZ)',
    '                     + nearbyLuma(vUv - vec2(radius.x, 0.0), sourceLuma, linZ)',
    '                     + nearbyLuma(vUv + vec2(0.0, radius.y), sourceLuma, linZ)',
    '                     + nearbyLuma(vUv - vec2(0.0, radius.y), sourceLuma, linZ)) * 0.25;',
    '    float deficit = max(localLuma - sourceLuma, 0.0);',
    '    pocket = smoothstep(0.025, 0.28, deficit / max(localLuma, 0.035));',
    '  }',
    '  float hatchAlpha = evalHatchPattern(sampleUv, sourceLuma, skyMask) * pocket;',
    '  workColor = mix(workColor, min(workColor, uGBInkColor), hatchAlpha);',
    '  if (uEnableGraphicBlack == 1 && uGBAlpha > 0.0 && uGBThreshold > 0.0) {',
    '    float s = max(uGBSoftness, 0.0001);',
    '    float shadowMask = 1.0 - smoothstep(max(0.0, uGBThreshold - 0.5 * s), uGBThreshold + 0.5 * s, sourceLuma);',
    '    gbDistFade = (uHasDepth == 1) ? (1.0 - smoothstep(uGBNear, max(uGBFar, uGBNear + 0.01), linZ)) : 1.0;',
    '    gbFactor = clamp(uGBAlpha * shadowMask * mix(0.12, 1.0, pocket) * gbDistFade * skyMask, 0.0, 1.0);',
    '    workColor = mix(workColor, min(workColor, uGBInkColor), gbFactor);',
    '  }',
    '',
    '  // Stage 2: Light-Modulated Screen-Space Ink Lines (SSLines)',
    '  float lineAlpha = 0.0;',
    '  float lightMod = 1.0;',
    '  if (uEnableSSLines == 1 || uDebugViewMode == 3) {',
    '    vec3 worldLightDir = normalize(uSSLineLightDirection + vec3(0.00001, -0.00001, 0.0));',
    '    vec3 toLightView = normalize((uViewMatrix * vec4(-worldLightDir, 0.0)).xyz + vec3(0.0, 0.0, 0.00001));',
    '    float nDotL = dot(viewNormal, toLightView);',
    '    float shadowSide = clamp((1.0 - nDotL) * 0.5, 0.0, 1.0);',
    '    float lightTerm = pow(clamp(shadowSide * max(uSSLineLightMagnitude, 0.0), 0.0, 1.0), max(uSSLineLightExponent, 0.05));',
    '    lightMod = mix(1.0, lightTerm, clamp(uSSLineLightInfluence, 0.0, 1.0));',
    '  }',
    '',
    '  if (uEnableSSLines == 1) {',
    '    float pxScale = max(0.65, uResolution.y / 1080.0);',
    '    vec2 stepUv = texel * max(uSSLineThickness, 0.25) * pxScale;',
    '    vec2 baseUv = vUv + brushOffset;',
    '    vec2 nOff0 = clamp(baseUv + vec2( stepUv.x,  stepUv.y), texel * 0.5, 1.0 - texel * 0.5);',
    '    vec2 nOff1 = clamp(baseUv + vec2(-stepUv.x,  stepUv.y), texel * 0.5, 1.0 - texel * 0.5);',
    '    vec2 nOff2 = clamp(baseUv + vec2( stepUv.x, -stepUv.y), texel * 0.5, 1.0 - texel * 0.5);',
    '    vec2 nOff3 = clamp(baseUv + vec2(-stepUv.x, -stepUv.y), texel * 0.5, 1.0 - texel * 0.5);',
    '    float edgeRaw = 0.0;',
    '    if (uHasDepth == 1) {',
    '      // Compare against the local surface plane, not the screen-space depth slope.',
    '      // A flat grazing floor has large depth deltas without containing any crease.',
    '      // Center the plane at the warped location too; otherwise brush noise becomes ink.',
    '      vec2 centerUv = depthTexelCenter(baseUv, texel);',
    '      float centerDepth = texture2D(tDepth, centerUv).r;',
    '      vec3 centerPos = getViewPosition(centerUv, centerDepth);',
    '      vec3 planeNormal = reconstructNormal(centerUv, centerDepth, centerPos, texel);',
    '      vec3 p0 = depthViewPosition(nOff0, texel) - centerPos;',
    '      vec3 p1 = depthViewPosition(nOff1, texel) - centerPos;',
    '      vec3 p2 = depthViewPosition(nOff2, texel) - centerPos;',
    '      vec3 p3 = depthViewPosition(nOff3, texel) - centerPos;',
    '      float d0 = dot(p0, planeNormal), d1 = dot(p1, planeNormal);',
    '      float d2 = dot(p2, planeNormal), d3 = dot(p3, planeNormal);',
    '      float maxDz = max(max(abs(d0), abs(d1)), max(abs(d2), abs(d3)));',
    '      float centerZ = max(abs(centerPos.z), 0.001);',
    '      float relDz = max(0.0, maxDz / centerZ - 0.0001);',
    '      float crease = abs(d0 + d3) + abs(d1 + d2);',
    '      float relCrease = max(0.0, crease / centerZ - 0.0002);',
    '      edgeRaw = clamp(relDz * max(uSSLineDepthMagnitude, 0.0) * 0.001 + relCrease * max(uSSLineNormalSensitivity, 0.0), 0.0, 1.0);',
    '    } else {',
    '      float l0 = dot(texture2D(tDiffuse, nOff0).rgb, vec3(0.2126, 0.7152, 0.0722));',
    '      float l1 = dot(texture2D(tDiffuse, nOff1).rgb, vec3(0.2126, 0.7152, 0.0722));',
    '      float l2 = dot(texture2D(tDiffuse, nOff2).rgb, vec3(0.2126, 0.7152, 0.0722));',
    '      float l3 = dot(texture2D(tDiffuse, nOff3).rgb, vec3(0.2126, 0.7152, 0.0722));',
    '      edgeRaw = clamp((abs(l0 - l3) + abs(l1 - l2)) * max(uSSLineNormalSensitivity, 0.1) * 1.5, 0.0, 1.0);',
    '    }',
    '    float edgePow = pow(edgeRaw, max(uSSLineDepthExponent, 0.05));',
    '    float lineFade = (uHasDepth == 1) ? (1.0 - smoothstep(uSSLineDepthFadeNear, max(uSSLineDepthFadeFar, uSSLineDepthFadeNear + 0.01), linZ)) : 1.0;',
    '    lineAlpha = clamp(edgePow * lightMod * lineFade * clamp(uSSLineOpacity, 0.0, 1.0), 0.0, 1.0);',
    '    workColor = mix(workColor, uSSLineColor, lineAlpha);',
    '  }',
    '',
    '  // Stage 5b: module_post_effect Graduated Filter & Comic Vignette',
    '  if (uEnableGraduatedFilter == 1) {',
    '    vec3 gradTint = mix(uGraduatedBottomColor, uGraduatedTopColor, clamp(vUv.y, 0.0, 1.0));',
    '    vec3 filtered = workColor * mix(vec3(1.0), gradTint * 1.32, 0.72);',
    '    workColor = mix(workColor, filtered, clamp(uGraduatedIntensity, 0.0, 1.0));',
    '  }',
    '',
    '  vec2 vigCentered = vUv - 0.5;',
    '  float vigDist = dot(vigCentered, vigCentered) * 2.2;',
    '  float vigMask = clamp(1.0 - vigDist * clamp(uVignetteIntensity, 0.0, 1.5), 0.0, 1.0);',
    '  workColor *= vigMask;',
    '',
    '  // Stage 4b: Subtle Paper Grain',
    '  if (uEnableFXBrush == 1 && uBrushPaperGrain > 0.0001) {',
    '    float grain = (hash21(gl_FragCoord.xy) - 0.5) * uBrushPaperGrain;',
    '    float paper = smoothstep(0.02, 0.18, sourceLuma) * (1.0 - smoothstep(0.55, 0.92, sourceLuma));',
    '    workColor *= 1.0 + grain * paper * skyMask;',
    '  }',
    '',
    '  // Debug visualizations',
    '  if (uDebugViewMode == 1) {',
    '    float combinedInk = clamp(max(lineAlpha, max(hatchAlpha, gbFactor)), 0.0, 1.0);',
    '    workColor = mix(vec3(0.95, 0.94, 0.90), uSSLineColor, combinedInk);',
    '  } else if (uDebugViewMode == 2) {',
    '    workColor = vec3(gbFactor, gbDistFade * 0.5, lineAlpha);',
    '  } else if (uDebugViewMode == 3) {',
    '    workColor = (viewNormal * 0.5 + 0.5) * mix(0.35, 1.0, lightMod);',
    '  }',
    '',
    '  gl_FragColor = vec4(mix(source.rgb, clamp(workColor, 0.0, 1.0) * source.a, clamp(uMasterIntensity, 0.0, 1.0)), source.a);',
    '}'
  ].join('\n');

  /* ------------------------------------------------------------- Optional Per-Object NPR Ink & Crease Stylizer */

  function makeInkHullMaterial(colorInt, thicknessPx, resolutionVec) {
    if (!THREE_OK || !THREE.MeshBasicMaterial) return null;
    var mat = new THREE.MeshBasicMaterial({
      color: colorInt,
      side: THREE.BackSide,
      toneMapped: false,
    });
    var thickUniform = { value: thicknessPx };
    mat.onBeforeCompile = function (shader) {
      shader.uniforms.inkResolution = resolutionVec;
      shader.uniforms.inkPixels = thickUniform;
      shader.vertexShader = 'uniform vec2 inkResolution;\nuniform float inkPixels;\n' +
        shader.vertexShader.replace('#include <project_vertex>', [
          '#include <project_vertex>',
          '#if !defined( USE_ENVMAP ) && !defined( USE_SKINNING )',
          '  vec3 objectNormal = normal;',
          '#endif',
          'vec3 inkNormal = normalize(normalMatrix * objectNormal);',
          'vec2 inkDir = (projectionMatrix * vec4(inkNormal, 0.0)).xy * max(inkResolution, vec2(1.0));',
          'gl_Position.xy += (inkDir / max(length(inkDir), 0.0001)) * (2.0 * inkPixels / max(inkResolution, vec2(1.0))) * gl_Position.w;',
        ].join('\n'));
    };
    mat.userData.thickUniform = thickUniform;
    mat.customProgramCacheKey = function () { return 'graphic-black-hull-ink-v1'; };
    return mat;
  }

  function applyObjectNPRStyle(runtimeScene, objects, profile, inkThickness, creaseAngle) {
    if (!THREE_OK || !runtimeScene || !objects || !objects.length) return;
    var state = runtimeScene.__graphicBlackObjectCache;
    if (!state) {
      state = {
        resolution: { value: new THREE.Vector2(1280, 720) },
        materials: typeof WeakMap === 'function' ? new WeakMap() : new Map(),
        meshes: typeof WeakMap === 'function' ? new WeakMap() : new Map(),
        edges: typeof WeakMap === 'function' ? new WeakMap() : new Map(),
        edgeLineMaterial: THREE.LineBasicMaterial ? new THREE.LineBasicMaterial({ color: 0x050507, toneMapped: false }) : null,
      };
      runtimeScene.__graphicBlackObjectCache = state;
    }

    var game = runtimeScene.getGame ? runtimeScene.getGame() : null;
    if (game && game.getGameResolutionWidth && game.getGameResolutionHeight) {
      state.resolution.value.set(game.getGameResolutionWidth(), game.getGameResolutionHeight());
    }

    var mode = profile || 'Character';
    var addHull = mode === 'Character' || mode === 'PropWithHull' || mode === 'Full';
    var addCreases = mode === 'SceneryCreases' || mode === 'Full';
    var useCel = mode !== 'OutlinesOnly';
    var px = Math.max(0.2, Number(inkThickness) || 1.6);
    var angleDeg = Math.max(5, Number(creaseAngle) || 32);

    var wrapCelMaterial = function (source) {
      if (!useCel || !source || !source.isMeshStandardMaterial) return source;
      if (source.userData && source.userData.__gbCelWrapped) return source;
      var cached = state.materials.get(source);
      if (cached) return cached;
      var cloned = source.clone();
      cloned.userData = Object.assign({}, cloned.userData || {}, { __gbCelWrapped: true });
      cloned.onBeforeCompile = function (shader) {
        if (shader.fragmentShader.indexOf('#include <lights_fragment_end>') >= 0) {
          shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', [
            '#include <lights_fragment_end>',
            'const vec3 gbLumaW = vec3(0.2126, 0.7152, 0.0722);',
            'float gbAlbedo = max(dot(material.diffuseColor, gbLumaW), 0.015);',
            'float gbDirect = dot(reflectedLight.directDiffuse, gbLumaW) / gbAlbedo;',
            'float gbBand = 0.14 * smoothstep(0.08, 0.12, gbDirect)',
            '             + 0.34 * smoothstep(0.30, 0.35, gbDirect)',
            '             + 0.52 * smoothstep(0.58, 0.63, gbDirect);',
            'reflectedLight.directDiffuse *= gbBand / max(gbDirect, 0.001);',
            'reflectedLight.directSpecular *= 0.22;',
          ].join('\n'));
        }
      };
      cloned.customProgramCacheKey = function () { return 'graphic-black-cel-std-v1'; };
      state.materials.set(source, cloned);
      return cloned;
    };

    var hullMat = addHull ? makeInkHullMaterial(0x050507, px, state.resolution) : null;

    for (var i = 0; i < objects.length; i++) {
      var obj = objects[i];
      var root = obj && obj.get3DRendererObject ? obj.get3DRendererObject() : null;
      if (!root || typeof root.traverse !== 'function') continue;

      root.traverse(function (mesh) {
        if (!mesh.isMesh) return;
        if (mesh.userData && (mesh.userData.__gbInkHull || mesh.userData.__gbInkCrease)) return;
        var entry = state.meshes.get(mesh);
        if (entry) {
          if (entry.hull && entry.hull.geometry !== mesh.geometry) {
            entry.hull.geometry = mesh.geometry;
          }
          if (entry.hull && entry.hull.material && entry.hull.material.userData && entry.hull.material.userData.thickUniform) {
            entry.hull.material.userData.thickUniform.value = px;
          }
          return;
        }

        if (mesh.material) {
          mesh.material = Array.isArray(mesh.material)
            ? mesh.material.map(wrapCelMaterial)
            : wrapCelMaterial(mesh.material);
        }

        var hull = null;
        if (addHull && hullMat && mesh.geometry && mesh.geometry.getAttribute && mesh.geometry.getAttribute('normal')) {
          if (mesh.isSkinnedMesh && THREE.SkinnedMesh) {
            hull = new THREE.SkinnedMesh(mesh.geometry, hullMat);
            hull.bindMode = mesh.bindMode;
            hull.bind(mesh.skeleton, mesh.bindMatrix);
          } else {
            hull = new THREE.Mesh(mesh.geometry, hullMat);
          }
          hull.name = 'GraphicBlack_HullInk';
          hull.userData.__gbInkHull = true;
          hull.frustumCulled = false;
          mesh.add(hull);
        }

        if (addCreases && state.edgeLineMaterial && THREE.EdgesGeometry && THREE.LineSegments && mesh.geometry) {
          var edges = state.edges.get(mesh.geometry);
          if (!edges) {
            edges = new THREE.EdgesGeometry(mesh.geometry, angleDeg);
            state.edges.set(mesh.geometry, edges);
          }
          var segs = new THREE.LineSegments(edges, state.edgeLineMaterial);
          segs.name = 'GraphicBlack_CreaseInk';
          segs.userData.__gbInkCrease = true;
          mesh.add(segs);
        }

        state.meshes.set(mesh, { hull: hull });
      });
    }
  }

  /* ------------------------------------------------------------- Pipeline Engine */

  class GraphicBlackPipeline {
    constructor(renderer) {
      this.renderer = renderer || null;
      this.activeBehavior = null;
      this.customPass = null;
      this.targetLayerRenderer = null;
      this._runtimeScene = null;
      this.depthAttached = false;
      this._loggedDiagnostics = false;
      this._w = 0;
      this._h = 0;

      this.settings = Object.assign({}, DEFAULT_SETTINGS);

      this._scene = null;
      this._camera = null;
      this._quad = null;
      this._sizeVec = null;
      this._invProj = null;
      this._identityMat = null;
      this.compositeMaterial = null;

      if (THREE_OK) {
        this._initPipeline();
      }

      if (renderer) {
        renderer.__graphicBlackProcessor = this;
      }
    }

    _initPipeline() {
      this._scene = new THREE.Scene();
      this._camera = new THREE.Camera();
      this._camera.position.z = 1;

      this._sizeVec = new THREE.Vector2(800, 600);
      this._invProj = new THREE.Matrix4();
      this._identityMat = new THREE.Matrix4().identity();

      this.compositeMaterial = new THREE.ShaderMaterial({
        vertexShader: commonVertexShader,
        fragmentShader: graphicBlackFragmentShader,
        uniforms: {
          tDiffuse: { value: null },
          tDepth: { value: null },
          uHasDepth: { value: 0 },
          uResolution: { value: new THREE.Vector2(800, 600) },
          uNear: { value: 0.1 },
          uFar: { value: 5000.0 },
          uRendererToScene: { value: 1.0 },
          uIsOrtho: { value: 0 },
          uInverseProjectionMatrix: { value: new THREE.Matrix4() },
          uViewMatrix: { value: new THREE.Matrix4() },
          uMasterIntensity: { value: 1.0 },
          uDebugViewMode: { value: 0 },

          uEnableGraphicBlack: { value: 1 },
          uGBThreshold: { value: 0.22 },
          uGBSoftness: { value: 0.06 },
          uGBAlpha: { value: 0.92 },
          uGBNear: { value: 450.0 },
          uGBFar: { value: 1800.0 },
          uGBInkColor: { value: new THREE.Vector3(0.015, 0.015, 0.023) },

          uEnableSSLines: { value: 1 },
          uSSLineColor: { value: new THREE.Vector3(0.023, 0.023, 0.031) },
          uSSLineOpacity: { value: 0.95 },
          uSSLineThickness: { value: 1.8 },
          uSSLineDepthFadeNear: { value: 0.0 },
          uSSLineDepthFadeFar: { value: 1650.0 },
          uSSLineDepthMagnitude: { value: 5000.0 },
          uSSLineDepthExponent: { value: 1.15 },
          uSSLineNormalSensitivity: { value: 1.35 },
          uSSLineLightDirection: { value: new THREE.Vector3(0.0, -1.0, -1.0) },
          uSSLineLightMagnitude: { value: 1.15 },
          uSSLineLightExponent: { value: 1.1 },
          uSSLineLightInfluence: { value: 0.7 },

          uEnableNPRBanding: { value: 1 },
          uNPRBands: { value: 4.0 },
          uNPRBandSoftness: { value: 0.16 },
          uNPRBandInfluence: { value: 0.45 },
          uEnableCrosshatching: { value: 1 },
          uHatchIntensity: { value: 0.42 },
          uHatchDensity: { value: 140.0 },

          uEnableFXBrush: { value: 1 },
          uBrushOutlineDistortion: { value: 0.95 },
          uBrushNearScale: { value: 24.0 },
          uBrushFarScale: { value: 9.0 },
          uBrushFarPlane: { value: 1400.0 },
          uBrushPaperGrain: { value: 0.05 },

          uEnableSplitTonemap: { value: 1 },
          uNearTonemapA: { value: new THREE.Vector3(0.025, 0.96, 0.26) },
          uNearTonemapB: { value: new THREE.Vector2(0.58, 0.42) },
          uFarTonemapA: { value: new THREE.Vector3(0.05, 1.02, 0.34) },
          uFarTonemapB: { value: new THREE.Vector2(0.22, 0.25) },
          uEnableGraduatedFilter: { value: 1 },
          uGraduatedTopColor: { value: new THREE.Vector3(0.69, 0.76, 0.70) },
          uGraduatedBottomColor: { value: new THREE.Vector3(0.52, 0.46, 0.38) },
          uGraduatedIntensity: { value: 0.32 },
          uVignetteIntensity: { value: 0.34 },
        },
        depthTest: false,
        depthWrite: false,
      });

      this._quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.compositeMaterial);
      this._quad.frustumCulled = false;
      this._scene.add(this._quad);
    }

    ensureComposerDepth(composer) {
      if (!composer || !THREE_OK) return false;
      var targets = [composer.renderTarget1, composer.renderTarget2];
      var changed = false;

      for (var i = 0; i < targets.length; i++) {
        var rt = targets[i];
        if (!rt) continue;

        var needsNew = !rt.depthTexture;
        var needsResize = !needsNew && rt.depthTexture.image &&
          (rt.depthTexture.image.width !== rt.width || rt.depthTexture.image.height !== rt.height);

        if (!needsNew && !needsResize) continue;

        try {
          if (rt.depthTexture) {
            try { rt.depthTexture.dispose(); } catch (e) {}
            rt.depthTexture = null;
          }
          rt.dispose();

          var dt = new THREE.DepthTexture(rt.width, rt.height);
          if (THREE.DepthFormat !== undefined) dt.format = THREE.DepthFormat;
          if (THREE.UnsignedIntType !== undefined) dt.type = THREE.UnsignedIntType;
          if (THREE.NearestFilter !== undefined) {
            dt.minFilter = THREE.NearestFilter;
            dt.magFilter = THREE.NearestFilter;
          }
          dt.generateMipmaps = false;

          rt.depthBuffer = true;
          rt.depthTexture = dt;
          changed = true;
        } catch (e) {
          warnOnce('depthAttach', 'Could not attach DepthTexture to EffectComposer: ' +
            e.message + '. Falling back to luminance edge detection.');
          return false;
        }
      }

      if (changed) this.depthAttached = true;
      return this.depthAttached;
    }

    executeCompositing(renderer, inputBuffer, outputTarget, renderToScreen, camera, sceneDepth) {
      if (!renderer || !this.compositeMaterial || !this._scene) return;

      var s = this.settings;
      if (renderer.getDrawingBufferSize && this._sizeVec) {
        renderer.getDrawingBufferSize(this._sizeVec);
      }
      var w = Math.max(1, (inputBuffer && inputBuffer.width) || (this._sizeVec ? this._sizeVec.x : 800));
      var h = Math.max(1, (inputBuffer && inputBuffer.height) || (this._sizeVec ? this._sizeVec.y : 600));
      this._w = w;
      this._h = h;

      var cu = this.compositeMaterial.uniforms;
      var depthTexture = sceneDepth === undefined ? inputBuffer && inputBuffer.depthTexture : sceneDepth;
      var hasDepth = !!depthTexture;
      this.depthAttached = hasDepth;

      cu.tDiffuse.value = inputBuffer ? inputBuffer.texture : null;
      cu.tDepth.value = depthTexture || null;
      cu.uHasDepth.value = hasDepth ? 1 : 0;
      cu.uResolution.value.set(w, h);

      var near = camera && typeof camera.near === 'number' ? camera.near : 0.1;
      var far = camera && typeof camera.far === 'number' ? camera.far : 5000.0;
      var isOrtho = !!(camera && camera.isOrthographicCamera);
      cu.uNear.value = near;
      cu.uFar.value = far;
      var scale = this._runtimeScene?.getRenderer3DInverseWorldScale?.();
      cu.uRendererToScene.value = Number.isFinite(scale) && scale > 0 ? 1 / scale : 1;
      cu.uIsOrtho.value = isOrtho ? 1 : 0;

      if (camera && camera.projectionMatrix) {
        this._invProj.copy(camera.projectionMatrix).invert();
        cu.uInverseProjectionMatrix.value.copy(this._invProj);
      } else {
        cu.uInverseProjectionMatrix.value.copy(this._identityMat);
      }

      if (camera && camera.matrixWorldInverse) {
        cu.uViewMatrix.value.copy(camera.matrixWorldInverse);
      } else {
        cu.uViewMatrix.value.copy(this._identityMat);
      }

      cu.uMasterIntensity.value = clamp(finiteNum(s.masterIntensity, 1.0), 0.0, 1.0);
      cu.uDebugViewMode.value = debugModeIndex(s.debugViewMode);

      // Stage 1: Graphic Black
      cu.uEnableGraphicBlack.value = s.enableGraphicBlack ? 1 : 0;
      cu.uGBThreshold.value = Math.max(0.0, finiteNum(s.graphicBlackThreshold, 0.0));
      cu.uGBSoftness.value = Math.max(0.0, finiteNum(s.graphicBlackSoftness, 0.0));
      cu.uGBAlpha.value = clamp(finiteNum(s.graphicBlackAlpha, 0.0), 0.0, 1.0);
      cu.uGBNear.value = Math.max(0.0, finiteNum(s.graphicBlackNear, 0.0));
      cu.uGBFar.value = Math.max(cu.uGBNear.value + 0.01, finiteNum(s.graphicBlackFar, 1800.0));
      var gbCol = parseColor(s.graphicBlackInkColor, [4, 4, 6]);
      cu.uGBInkColor.value.set(gbCol[0] / 255.0, gbCol[1] / 255.0, gbCol[2] / 255.0);

      // Stage 2: SSLines
      cu.uEnableSSLines.value = s.enableSSLines ? 1 : 0;
      var lineCol = parseColor(s.ssLineColor, [6, 6, 8]);
      cu.uSSLineColor.value.set(lineCol[0] / 255.0, lineCol[1] / 255.0, lineCol[2] / 255.0);
      cu.uSSLineOpacity.value = clamp(finiteNum(s.ssLineOpacity, 0.95), 0.0, 1.0);
      cu.uSSLineThickness.value = Math.max(0.1, finiteNum(s.ssLineThickness, 1.8));
      cu.uSSLineDepthFadeNear.value = Math.max(0.0, finiteNum(s.ssLineDepthFadeNear, 0.0));
      cu.uSSLineDepthFadeFar.value = Math.max(cu.uSSLineDepthFadeNear.value + 0.01, finiteNum(s.ssLineDepthFadeFar, 1650.0));
      cu.uSSLineDepthMagnitude.value = Math.max(0.0, finiteNum(s.ssLineDepthMagnitude, 5000.0));
      cu.uSSLineDepthExponent.value = Math.max(0.05, finiteNum(s.ssLineDepthExponent, 1.0));
      cu.uSSLineNormalSensitivity.value = Math.max(0.0, finiteNum(s.ssLineNormalSensitivity, 1.0));
      cu.uSSLineLightDirection.value.set(
        finiteNum(s.ssLineLightDirectionX, 0.0),
        finiteNum(s.ssLineLightDirectionY, -1.0),
        finiteNum(s.ssLineLightDirectionZ, -1.0)
      );
      cu.uSSLineLightMagnitude.value = Math.max(0.0, finiteNum(s.ssLineLightMagnitude, 1.0));
      cu.uSSLineLightExponent.value = Math.max(0.05, finiteNum(s.ssLineLightExponent, 1.0));
      cu.uSSLineLightInfluence.value = clamp(finiteNum(s.ssLineLightInfluence, 0.7), 0.0, 1.0);

      // Stage 3: NPR Banding & Crosshatching
      cu.uEnableNPRBanding.value = s.enableNPRBanding ? 1 : 0;
      cu.uNPRBands.value = clamp(finiteNum(s.nprBands, 4.0), 1.0, 12.0);
      cu.uNPRBandSoftness.value = clamp(finiteNum(s.nprBandSoftness, 0.16), 0.005, 0.48);
      cu.uNPRBandInfluence.value = clamp(finiteNum(s.nprBandInfluence, 0.0), 0.0, 1.0);
      cu.uEnableCrosshatching.value = s.enableCrosshatching ? 1 : 0;
      cu.uHatchIntensity.value = clamp(finiteNum(s.hatchIntensity, 0.0), 0.0, 1.0);
      cu.uHatchDensity.value = clamp(finiteNum(s.hatchDensity, 140.0), 10.0, 600.0);

      // Stage 4: FX Brush
      cu.uEnableFXBrush.value = s.enableFXBrush ? 1 : 0;
      cu.uBrushOutlineDistortion.value = clamp(finiteNum(s.brushOutlineDistortion, 0.0), 0.0, 6.0);
      cu.uBrushNearScale.value = Math.max(1.0, finiteNum(s.brushNearScale, 24.0));
      cu.uBrushFarScale.value = Math.max(1.0, finiteNum(s.brushFarScale, 9.0));
      cu.uBrushFarPlane.value = Math.max(1.0, finiteNum(s.brushFarPlane, 1400.0));
      cu.uBrushPaperGrain.value = clamp(finiteNum(s.brushPaperGrain, 0.0), 0.0, 0.35);

      // Stage 5: Split Filmic Tonemap & Graduated Filter
      cu.uEnableSplitTonemap.value = s.enableSplitTonemap ? 1 : 0;
      cu.uNearTonemapA.value.set(
        clamp(finiteNum(s.nearBlackPoint, 0.0), 0.0, 0.4),
        Math.max(0.2, finiteNum(s.nearWhitePoint, 1.0)),
        clamp(finiteNum(s.nearFilmicPivot, 0.26), 0.05, 0.9)
      );
      cu.uNearTonemapB.value.set(
        clamp(finiteNum(s.nearFilmicToe, 0.0), 0.0, 1.0),
        clamp(finiteNum(s.nearFilmicShoulder, 0.0), 0.0, 0.99)
      );
      cu.uFarTonemapA.value.set(
        clamp(finiteNum(s.farBlackPoint, 0.0), 0.0, 0.4),
        Math.max(0.2, finiteNum(s.farWhitePoint, 1.0)),
        clamp(finiteNum(s.farFilmicPivot, 0.34), 0.05, 0.9)
      );
      cu.uFarTonemapB.value.set(
        clamp(finiteNum(s.farFilmicToe, 0.0), 0.0, 1.0),
        clamp(finiteNum(s.farFilmicShoulder, 0.0), 0.0, 0.99)
      );

      cu.uEnableGraduatedFilter.value = s.enableGraduatedFilter ? 1 : 0;
      var topCol = parseColor(s.graduatedTopColor, [176, 194, 178]);
      var botCol = parseColor(s.graduatedBottomColor, [132, 118, 96]);
      cu.uGraduatedTopColor.value.set(topCol[0] / 255.0, topCol[1] / 255.0, topCol[2] / 255.0);
      cu.uGraduatedBottomColor.value.set(botCol[0] / 255.0, botCol[1] / 255.0, botCol[2] / 255.0);
      cu.uGraduatedIntensity.value = clamp(finiteNum(s.graduatedIntensity, 0.0), 0.0, 1.0);
      cu.uVignetteIntensity.value = clamp(finiteNum(s.vignetteIntensity, 0.0), 0.0, 1.5);

      this._quad.material = this.compositeMaterial;
      renderer.setRenderTarget(renderToScreen ? null : outputTarget);
      renderer.render(this._scene, this._camera);
    }

    logDiagnostics(composer, camera) {
      if (this._loggedDiagnostics) return;
      this._loggedDiagnostics = true;
      var near = camera && camera.near !== undefined ? camera.near : '?';
      var far = camera && camera.far !== undefined ? camera.far : '?';
      console.info(
        '[GraphicBlack3D] diagnostics\n' +
        '  composer: ' + (composer ? 'found (' + composer.passes.length + ' passes)' : 'MISSING') + '\n' +
        '  depth texture attached: ' + (this.depthAttached ? 'yes' : 'NO') + '\n' +
        '  camera near/far: ' + near + ' / ' + far + '\n' +
        '  buffer: ' + this._w + 'x' + this._h + '\n' +
        '  Graphic Black threshold/alpha: ' + this.settings.graphicBlackThreshold + ' / ' + this.settings.graphicBlackAlpha +
        ' | near/far: ' + this.settings.graphicBlackNear + ' / ' + this.settings.graphicBlackFar + '\n' +
        '  SSLines thickness: ' + this.settings.ssLineThickness + ' | depth fade far: ' + this.settings.ssLineDepthFadeFar
      );
    }

    dispose() {
      if (this.renderer) {
        try { delete this.renderer.__graphicBlackProcessor; } catch (e) {}
      }
      try { if (this.compositeMaterial) this.compositeMaterial.dispose(); } catch (e) {}
      try { if (this._quad && this._quad.geometry) this._quad.geometry.dispose(); } catch (e) {}
      this.activeBehavior = null;
      this.customPass = null;
      this.targetLayerRenderer = null;
    }
  }

  /* ------------------------------------------------------------- EffectComposer Pass Adapter */

  var BasePassClass = (typeof THREE_ADDONS !== 'undefined' && THREE_ADDONS.Pass)
    ? THREE_ADDONS.Pass
    : class {
        constructor() {
          this.enabled = true;
          this.needsSwap = true;
          this.clear = false;
          this.renderToScreen = false;
        }
        setSize(width, height) {}
        render(renderer, writeBuffer, readBuffer, deltaTime, maskActive) {}
        dispose() {}
      };

  class GraphicBlackPass extends BasePassClass {
    constructor(pipeline) {
      super();
      this.pipeline = pipeline;
      this.enabled = true;
      this.needsSwap = true;
      this.clear = false;
      this.renderToScreen = false;
      this._layerRenderer = null;
    }

    _composerOf() {
      if (this._layerRenderer && typeof this._layerRenderer.getThreeEffectComposer === 'function') {
        return this._layerRenderer.getThreeEffectComposer();
      }
      return null;
    }

    setSize(width, height) {
      var composer = this._composerOf();
      if (composer && this.pipeline && !this._usesNativeDepth) {
        this.pipeline.ensureComposerDepth(composer);
      }
    }

    render(renderer, writeBuffer, readBuffer, deltaTime, maskActive) {
      if (!this.pipeline || !this.pipeline.activeBehavior) return;
      var sceneDepth;
      if (this._usesNativeDepth) {
        sceneDepth = this._layerRenderer.getSceneDepthTexture();
      } else if (readBuffer && !readBuffer.depthTexture) {
        var composer = this._composerOf();
        if (composer) this.pipeline.ensureComposerDepth(composer);
      }

      var camera = this._layerRenderer && this._layerRenderer.getThreeCamera
        ? this._layerRenderer.getThreeCamera() : null;

      if (this.pipeline.settings.diagnostics) {
        this.pipeline.logDiagnostics(this._composerOf(), camera);
      }

      this.pipeline.executeCompositing(
        renderer,
        readBuffer,
        writeBuffer,
        this.renderToScreen,
        camera,
        sceneDepth
      );
    }

    dispose() {
      try { if (super.dispose) super.dispose(); } catch (e) {}
    }
  }

  /* ------------------------------------------------------------- Scene & Layer Pass Manager */

  function getLayerRenderer(runtimeScene, layerName) {
    try {
      var name = layerName || '';
      if (runtimeScene.hasLayer && !runtimeScene.hasLayer(name)) {
        warnOnce('missingLayer:' + name, 'Layer "' + name + '" does not exist. ' +
          'Set "TargetLayer" to the 3D layer you want to stylize.');
        return null;
      }
      var layer = runtimeScene.getLayer(name);
      var lr = layer && layer.getRenderer && layer.getRenderer();
      if (!lr || typeof lr.addPostProcessingPass !== 'function') return null;

      if (typeof lr.getThreeEffectComposer === 'function' && !lr.getThreeEffectComposer()) {
        warnOnce('noComposer:' + name, 'Layer "' + (name || '(base layer)') + '" has no 3D ' +
          'EffectComposer, so GraphicBlack3D cannot attach. Set the layer rendering type to 3D.');
        return null;
      }
      return lr;
    } catch (e) {
      return null;
    }
  }

  function threeRendererOf(runtimeScene) {
    if (!runtimeScene) return null;
    var game = runtimeScene.getGame ? runtimeScene.getGame() : null;
    var gameRenderer = game && game.getRenderer ? game.getRenderer() : null;
    return gameRenderer && gameRenderer.getThreeRenderer
      ? gameRenderer.getThreeRenderer()
      : null;
  }

  function getPipeline(runtimeScene) {
    var r = threeRendererOf(runtimeScene);
    return r ? (r.__graphicBlackProcessor || null) : null;
  }

  function attachPassToLayer(pipeline, runtimeScene, layerName) {
    var lr = getLayerRenderer(runtimeScene, layerName);
    if (!lr) return false;

    if (pipeline.customPass && pipeline.targetLayerRenderer === lr) {
      var composer = lr.getThreeEffectComposer?.();
      if (composer && !composer.passes.includes(pipeline.customPass)) {
        lr.updatePostProcessingPassesOrder?.();
        if (!composer.passes.includes(pipeline.customPass)) lr.addPostProcessingPass(pipeline.customPass);
      }
      return true;
    }

    detachPass(pipeline);

    var pass = new GraphicBlackPass(pipeline);
    pass._layerRenderer = lr;
    pass._usesNativeDepth = typeof lr.setSceneDepthTextureNeeded === 'function' &&
      typeof lr.getSceneDepthTexture === 'function';
    if (pass._usesNativeDepth) lr.setSceneDepthTextureNeeded(true);
    pipeline.targetLayerRenderer = lr;
    pipeline.customPass = pass;
    lr.addPostProcessingPass(pass);
    return true;
  }

  function detachPass(pipeline) {
    if (pipeline && pipeline.customPass && pipeline.targetLayerRenderer) {
      var pass = pipeline.customPass;
      var lr = pipeline.targetLayerRenderer;
      pipeline.customPass = null;
      pipeline.targetLayerRenderer = null;
      pipeline.depthAttached = false;
      try {
        lr.removePostProcessingPass(pass);
      } finally {
        if (pass._usesNativeDepth) lr.setSceneDepthTextureNeeded(false);
      }
    }
  }

  function ensurePipeline(runtimeScene, targetLayerName) {
    if (!THREE_OK) {
      warnOnce('noThree', 'THREE is not available — the game is not running a 3D renderer.');
      return null;
    }
    var r = threeRendererOf(runtimeScene);
    if (!r) return null;
    return r.__graphicBlackProcessor || new GraphicBlackPipeline(r);
  }

  /* ------------------------------------------------------------- Behavior Property Sync */

  var PROPERTY_MAP = [
    ['masterIntensity', '_getMasterIntensity', '_setMasterIntensity', 'number'],
    ['targetLayer', '_getTargetLayer', '_setTargetLayer', 'string'],
    ['debugViewMode', '_getDebugViewMode', '_setDebugViewMode', 'string'],
    ['diagnostics', '_getDiagnostics', '_setDiagnostics', 'bool'],

    ['enableGraphicBlack', '_getEnableGraphicBlack', '_setEnableGraphicBlack', 'bool'],
    ['graphicBlackThreshold', '_getGraphicBlackThreshold', '_setGraphicBlackThreshold', 'number'],
    ['graphicBlackSoftness', '_getGraphicBlackSoftness', '_setGraphicBlackSoftness', 'number'],
    ['graphicBlackAlpha', '_getGraphicBlackAlpha', '_setGraphicBlackAlpha', 'number'],
    ['graphicBlackNear', '_getGraphicBlackNear', '_setGraphicBlackNear', 'number'],
    ['graphicBlackFar', '_getGraphicBlackFar', '_setGraphicBlackFar', 'number'],
    ['graphicBlackInkColor', '_getGraphicBlackInkColor', '_setGraphicBlackInkColor', 'string'],

    ['enableSSLines', '_getEnableSSLines', '_setEnableSSLines', 'bool'],
    ['ssLineColor', '_getSSLineColor', '_setSSLineColor', 'string'],
    ['ssLineOpacity', '_getSSLineOpacity', '_setSSLineOpacity', 'number'],
    ['ssLineThickness', '_getSSLineThickness', '_setSSLineThickness', 'number'],
    ['ssLineDepthFadeNear', '_getSSLineDepthFadeNear', '_setSSLineDepthFadeNear', 'number'],
    ['ssLineDepthFadeFar', '_getSSLineDepthFadeFar', '_setSSLineDepthFadeFar', 'number'],
    ['ssLineDepthMagnitude', '_getSSLineDepthMagnitude', '_setSSLineDepthMagnitude', 'number'],
    ['ssLineDepthExponent', '_getSSLineDepthExponent', '_setSSLineDepthExponent', 'number'],
    ['ssLineNormalSensitivity', '_getSSLineNormalSensitivity', '_setSSLineNormalSensitivity', 'number'],
    ['ssLineLightDirectionX', '_getSSLineLightDirectionX', '_setSSLineLightDirectionX', 'number'],
    ['ssLineLightDirectionY', '_getSSLineLightDirectionY', '_setSSLineLightDirectionY', 'number'],
    ['ssLineLightDirectionZ', '_getSSLineLightDirectionZ', '_setSSLineLightDirectionZ', 'number'],
    ['ssLineLightMagnitude', '_getSSLineLightMagnitude', '_setSSLineLightMagnitude', 'number'],
    ['ssLineLightExponent', '_getSSLineLightExponent', '_setSSLineLightExponent', 'number'],
    ['ssLineLightInfluence', '_getSSLineLightInfluence', '_setSSLineLightInfluence', 'number'],

    ['enableNPRBanding', '_getEnableNPRBanding', '_setEnableNPRBanding', 'bool'],
    ['nprBands', '_getNPRBands', '_setNPRBands', 'number'],
    ['nprBandSoftness', '_getNPRBandSoftness', '_setNPRBandSoftness', 'number'],
    ['nprBandInfluence', '_getNPRBandInfluence', '_setNPRBandInfluence', 'number'],
    ['enableCrosshatching', '_getEnableCrosshatching', '_setEnableCrosshatching', 'bool'],
    ['hatchIntensity', '_getHatchIntensity', '_setHatchIntensity', 'number'],
    ['hatchDensity', '_getHatchDensity', '_setHatchDensity', 'number'],

    ['enableFXBrush', '_getEnableFXBrush', '_setEnableFXBrush', 'bool'],
    ['brushOutlineDistortion', '_getBrushOutlineDistortion', '_setBrushOutlineDistortion', 'number'],
    ['brushNearScale', '_getBrushNearScale', '_setBrushNearScale', 'number'],
    ['brushFarScale', '_getBrushFarScale', '_setBrushFarScale', 'number'],
    ['brushFarPlane', '_getBrushFarPlane', '_setBrushFarPlane', 'number'],
    ['brushPaperGrain', '_getBrushPaperGrain', '_setBrushPaperGrain', 'number'],

    ['enableSplitTonemap', '_getEnableSplitTonemap', '_setEnableSplitTonemap', 'bool'],
    ['nearBlackPoint', '_getNearBlackPoint', '_setNearBlackPoint', 'number'],
    ['nearWhitePoint', '_getNearWhitePoint', '_setNearWhitePoint', 'number'],
    ['nearFilmicPivot', '_getNearFilmicPivot', '_setNearFilmicPivot', 'number'],
    ['nearFilmicToe', '_getNearFilmicToe', '_setNearFilmicToe', 'number'],
    ['nearFilmicShoulder', '_getNearFilmicShoulder', '_setNearFilmicShoulder', 'number'],
    ['farBlackPoint', '_getFarBlackPoint', '_setFarBlackPoint', 'number'],
    ['farWhitePoint', '_getFarWhitePoint', '_setFarWhitePoint', 'number'],
    ['farFilmicPivot', '_getFarFilmicPivot', '_setFarFilmicPivot', 'number'],
    ['farFilmicToe', '_getFarFilmicToe', '_setFarFilmicToe', 'number'],
    ['farFilmicShoulder', '_getFarFilmicShoulder', '_setFarFilmicShoulder', 'number'],

    ['enableGraduatedFilter', '_getEnableGraduatedFilter', '_setEnableGraduatedFilter', 'bool'],
    ['graduatedTopColor', '_getGraduatedTopColor', '_setGraduatedTopColor', 'string'],
    ['graduatedBottomColor', '_getGraduatedBottomColor', '_setGraduatedBottomColor', 'string'],
    ['graduatedIntensity', '_getGraduatedIntensity', '_setGraduatedIntensity', 'number'],
    ['vignetteIntensity', '_getVignetteIntensity', '_setVignetteIntensity', 'number'],
  ];

  function readBehaviorProperties(behavior, into) {
    var out = into || {};
    for (var i = 0; i < PROPERTY_MAP.length; i++) {
      var key = PROPERTY_MAP[i][0];
      var getter = PROPERTY_MAP[i][1];
      var kind = PROPERTY_MAP[i][3];
      if (typeof behavior[getter] !== 'function') continue;
      var raw = behavior[getter]();
      if (kind === 'bool') out[key] = !!raw;
      else if (kind === 'number') {
        var v = Number(raw);
        out[key] = (raw === '' || raw === null || isNaN(v)) ? DEFAULT_SETTINGS[key] : v;
      } else {
        out[key] = raw;
      }
    }
    return out;
  }

  function writeBehaviorProperties(behavior, settings) {
    for (var i = 0; i < PROPERTY_MAP.length; i++) {
      var key = PROPERTY_MAP[i][0];
      var setter = PROPERTY_MAP[i][2];
      if (typeof behavior[setter] !== 'function') continue;
      if (settings[key] === undefined) continue;
      behavior[setter](settings[key]);
    }
  }

  var CUSTOM_PRESETS = {};

  function extractSettings(settings) {
    var out = {};
    for (var i = 0; i < PROPERTY_MAP.length; i++) {
      var key = PROPERTY_MAP[i][0];
      if (key === 'targetLayer' || key === 'diagnostics') continue;
      if (settings[key] !== undefined) out[key] = settings[key];
    }
    return out;
  }

  function applyCustomSettings(runtimeScene, behavior, customObj) {
    if (!customObj || typeof customObj !== 'object') return;
    var pipeline = (behavior && behavior.__graphicBlackPipeline) || ensurePipeline(runtimeScene, '');
    if (!pipeline) return;

    for (var i = 0; i < PROPERTY_MAP.length; i++) {
      var key = PROPERTY_MAP[i][0];
      var kind = PROPERTY_MAP[i][3];
      if (customObj[key] !== undefined) {
        var val = customObj[key];
        if (kind === 'bool') pipeline.settings[key] = !!val;
        else if (kind === 'number') {
          var num = Number(val);
          pipeline.settings[key] = isNaN(num) ? DEFAULT_SETTINGS[key] : num;
        } else {
          pipeline.settings[key] = String(val);
        }
      }
    }
    pipeline.settings.preset = 'Custom';
    if (behavior) {
      if (behavior._setPreset) behavior._setPreset('Custom');
      writeBehaviorProperties(behavior, pipeline.settings);
    }
  }

  /* ------------------------------------------------------------- Public API Singleton */

  gdjs.__graphicBlack3D = {
    PRESETS: PRESETS,
    CUSTOM_PRESETS: CUSTOM_PRESETS,
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    GraphicBlackPipeline: GraphicBlackPipeline,
    GraphicBlackPass: GraphicBlackPass,

    linearizeDepth: linearizeDepth,
    computeGraphicBlackFactor: computeGraphicBlackFactor,
    computeSSLineWeight: computeSSLineWeight,
    quantizeNPRLuma: quantizeNPRLuma,
    evalTelltaleFilmic: evalTelltaleFilmic,
    evalSplitFilmicTonemap: evalSplitFilmicTonemap,
    parseColor: parseColor,
    applyObjectNPRStyle: applyObjectNPRStyle,

    registerBehavior: function (runtimeScene, object, behavior) {
      warnOnce._seen = {};
      var props = readBehaviorProperties(behavior, {});
      var pipeline = ensurePipeline(runtimeScene, props.targetLayer || '');
      if (!pipeline) return;

      if (pipeline.activeBehavior && pipeline.activeBehavior !== behavior) {
        warnOnce('multiInstance', 'GraphicBlack3D is attached to more than one object. ' +
          'Only the first instance drives the layer pipeline; duplicates are ignored.');
        behavior.__graphicBlackIgnored = true;
        return;
      }

      pipeline.activeBehavior = behavior;
      behavior.__graphicBlackPipeline = pipeline;
      pipeline._runtimeScene = runtimeScene;
      Object.assign(pipeline.settings, props);

      var presetName = typeof behavior._getPreset === 'function' ? behavior._getPreset() : 'Custom';
      var chosen = (presetName && presetName !== 'Custom')
        ? (PRESETS[presetName] || CUSTOM_PRESETS[presetName])
        : null;
      if (chosen) {
        Object.assign(pipeline.settings, chosen);
        pipeline.settings.preset = presetName;
        writeBehaviorProperties(behavior, pipeline.settings);
      }
      attachPassToLayer(pipeline, runtimeScene, pipeline.settings.targetLayer || '');
    },

    stepBehavior: function (runtimeScene, object, behavior) {
      if (!behavior || behavior.__graphicBlackIgnored) return;
      var pipeline = behavior.__graphicBlackPipeline || getPipeline(runtimeScene);
      if (!pipeline) return;
      pipeline.activeBehavior = behavior;
      pipeline._runtimeScene = runtimeScene;
      attachPassToLayer(pipeline, runtimeScene, pipeline.settings.targetLayer || '');
    },

    syncBehaviorProperties: function (runtimeScene, object, behavior) {
      if (!behavior || behavior.__graphicBlackIgnored) return;
      var pipeline = behavior.__graphicBlackPipeline || getPipeline(runtimeScene);
      if (!pipeline) return;
      readBehaviorProperties(behavior, pipeline.settings);
    },

    destroyBehavior: function (runtimeScene, behavior) {
      if (behavior && behavior.__graphicBlackIgnored) return;
      var pipeline = (behavior && behavior.__graphicBlackPipeline) || getPipeline(runtimeScene);
      if (pipeline && pipeline.activeBehavior === behavior) {
        detachPass(pipeline);
        pipeline.dispose();
      }
    },

    applyPreset: function (runtimeScene, behavior, presetName) {
      var preset = PRESETS[presetName] || CUSTOM_PRESETS[presetName];
      if (!preset) return;
      var pipeline = (behavior && behavior.__graphicBlackPipeline) || ensurePipeline(runtimeScene, '');
      if (!pipeline) return;

      Object.assign(pipeline.settings, preset);
      pipeline.settings.preset = presetName;

      if (behavior) {
        if (behavior._setPreset) behavior._setPreset(presetName);
        writeBehaviorProperties(behavior, pipeline.settings);
      }
    },

    saveCustomPreset: function (runtimeScene, behavior, name) {
      var slot = (name && String(name).trim()) || 'PlayerCustom';
      var pipeline = (behavior && behavior.__graphicBlackPipeline) || getPipeline(runtimeScene);
      var settings = pipeline ? pipeline.settings : DEFAULT_SETTINGS;
      var data = extractSettings(settings);
      CUSTOM_PRESETS[slot] = Object.assign({}, data);
      PRESETS[slot] = Object.assign({}, data);
    },

    applyCustomPreset: function (runtimeScene, behavior, name) {
      var slot = (name && String(name).trim()) || 'PlayerCustom';
      var custom = CUSTOM_PRESETS[slot] || PRESETS[slot];
      if (custom) {
        applyCustomSettings(runtimeScene, behavior, custom);
        var pipeline = (behavior && behavior.__graphicBlackPipeline) || getPipeline(runtimeScene);
        if (pipeline) pipeline.settings.preset = slot;
        if (behavior && behavior._setPreset) behavior._setPreset(slot);
      }
    },

    exportSettingsJSON: function (runtimeScene, behavior) {
      var pipeline = (behavior && behavior.__graphicBlackPipeline) || getPipeline(runtimeScene);
      var settings = pipeline ? pipeline.settings : DEFAULT_SETTINGS;
      return JSON.stringify(extractSettings(settings));
    },

    applySettingsJSON: function (runtimeScene, behavior, jsonString) {
      if (!jsonString) return;
      try {
        var obj = typeof jsonString === 'string' ? JSON.parse(jsonString) : jsonString;
        applyCustomSettings(runtimeScene, behavior, obj);
      } catch (e) {
        warnOnce('jsonParseFail', 'Failed to parse JSON in ApplySettingsFromJSON: ' + e.message);
      }
    },

    updateSettings: function (runtimeScene, behavior, newSettings) {
      var pipeline = (behavior && behavior.__graphicBlackPipeline) || ensurePipeline(runtimeScene, '');
      if (!pipeline) return;
      Object.assign(pipeline.settings, newSettings);
    },

    getSettings: function (runtimeScene, behavior) {
      var pipeline = (behavior && behavior.__graphicBlackPipeline) || getPipeline(runtimeScene);
      return pipeline ? pipeline.settings : DEFAULT_SETTINGS;
    },

    getSetting: function (runtimeScene, behavior, key, fallback) {
      var pipeline = (behavior && behavior.__graphicBlackPipeline) || getPipeline(runtimeScene);
      if (!pipeline || pipeline.settings[key] === undefined) return fallback;
      return pipeline.settings[key];
    },

    isDepthAvailable: function (runtimeScene, behavior) {
      var pipeline = (behavior && behavior.__graphicBlackPipeline) || getPipeline(runtimeScene);
      return !!(pipeline && pipeline.depthAttached);
    },

    isPassActive: function (runtimeScene, behavior) {
      var pipeline = (behavior && behavior.__graphicBlackPipeline) || getPipeline(runtimeScene);
      return !!(pipeline && pipeline.activeBehavior && pipeline.customPass);
    },
  };

  if (typeof gdjs.registerRuntimeSceneUnloadedCallback === 'function') {
    gdjs.registerRuntimeSceneUnloadedCallback(function (runtimeScene) {
      var pipeline = getPipeline(runtimeScene);
      if (pipeline) {
        detachPass(pipeline);
        pipeline.dispose();
      }
    });
  }
})();
