// Phase 0 rendering harness: boots headless Chrome with SwiftShader, builds a named scene, and
// renders single frames along a scripted camera path at a requested resolution.
//
// Frames come back ONE AT A TIME as base64 luminance. The whole sequence at reference resolution is
// tens of megabytes, and the alternative — downsampling in the browser — would put untested code in
// the measurement path. Node owns every metric, using the functions unit-tested in test-metrics.mjs.

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../..');
const threePath = path.join(repoRoot, 'tools/gdjs-harness/runtime/pixi-renderers/three.js');
// EffectComposer, RenderPass, SMAAPass and OutputPass. Phase 7 has to measure MSAA and SMAA through
// the same chain GDevelop actually builds for a 3D layer, not through a hand-rolled substitute.
const addonsPath = path.join(repoRoot, 'tools/gdjs-harness/runtime/pixi-renderers/ThreeAddons.js');
// Phase 5 measures the sampling inside GTAO and SSR, which only exist in CinematicPostFX3D. The
// bench runs the SHIPPED pipeline rather than a reimplementation of the passes, for the reason
// test-msaa-webgl.mjs gives: a copy would pass against the very differences being measured.
const postFxPath = path.join(repoRoot, 'Effects/CinematicPostFX3D/CinematicPostFX3D.runtime.js');

export const SCENES = fs.readFileSync(path.join(here, 'scenes.js'), 'utf8');

function buildPage() {
  const chain = fs.readFileSync(path.join(repoRoot, 'Materials/MaterialMaster/ShaderChain.runtime.js'), 'utf8');
  const specAA = fs.readFileSync(path.join(repoRoot, 'Materials/MaterialMaster/sub_extensions/MaterialSpecularAA3D/SpecularAA3D.runtime.js'), 'utf8');
  const postFx = fs.readFileSync(postFxPath, 'utf8');
  return `<canvas id=c></canvas>
<script src="/three.js"></script>
<script src="/ThreeAddons.js"></script>
<script>var gdjs = {};</script>
<script>${chain}</script>
<script>${specAA}</script>
<script>${postFx}</script>
<script>${SCENES}</script>`;
}

export async function openHarness() {
  const page = buildPage();
  const server = http.createServer((req, res) => {
    if (req.url === '/three.js') { res.setHeader('Content-Type', 'text/javascript'); res.end(fs.readFileSync(threePath)); }
    else if (req.url === '/ThreeAddons.js') { res.setHeader('Content-Type', 'text/javascript'); res.end(fs.readFileSync(addonsPath)); }
    else { res.setHeader('Content-Type', 'text/html'); res.end(page); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));

  // SwiftShader by default: deterministic, and every number recorded before Phase 7 came from it.
  // CHROME_ANGLE=d3d11 runs the same page on the real GPU instead. That matters for anything
  // measuring COST, because a software rasteriser pays for multisampling in proportion to the
  // sample count in a way hardware does not — a SwiftShader MSAA timing is not a GPU MSAA timing
  // and the two must never be put in the same column.
  const angle = process.env.CHROME_ANGLE || 'swiftshader';
  const backendFlags = angle === 'swiftshader'
    ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
    : ['--use-angle=' + angle, '--enable-gpu-rasterization', '--ignore-gpu-blocklist'];
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'gd-bench-'));
  const chrome = spawn(process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + profile, '--use-gl=angle',
     ...backendFlags, '--no-first-run',
     '--no-default-browser-check', '--max-old-space-size=4096', 'about:blank'],
    { windowsHide: true, stdio: 'ignore' });

  let port;
  for (let i = 0; i < 200; i++) {
    try { port = Number(fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]); break; }
    catch { await new Promise((r) => setTimeout(r, 100)); }
  }
  if (!port) { chrome.kill(); server.close(); throw new Error('Chrome debugging endpoint unavailable'); }

  const tabs = await (await fetch('http://127.0.0.1:' + port + '/json')).json();
  const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((r) => { ws.onopen = r; });

  let id = 0;
  const pending = new Map();
  const errors = [];
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(m.error) : p.resolve(m.result); }
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push(m.params.entry.text);
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.text);
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    pending.set(++id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });

  await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
  await send('Page.navigate', { url: 'http://127.0.0.1:' + server.address().port + '/' });
  let ready = false;
  for (let i = 0; i < 200; i++) {
    const r = await send('Runtime.evaluate', { expression: 'typeof window.benchBuild' });
    if (r.result.value === 'function') { ready = true; break; }
    await new Promise((r) => setTimeout(r, 100));
  }
  if (!ready) { ws.close(); chrome.kill(); server.close(); throw new Error('bench page never became ready: ' + errors.join(' | ')); }

  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
    return r.result.value;
  };

  return {
    errors,
    /** Escape hatch for ad-hoc diagnostics during development. */
    evaluateRaw: (expr) => evaluate(expr),
    /** Which ANGLE backend this harness booted. Recorded with every number it produces. */
    backend: angle,
    /** The GPU string the driver reports, so a result can never be attributed to the wrong one. */
    gpu: () => evaluate(`(function(){var c=document.createElement('canvas');` +
      `var g=c.getContext('webgl2');if(!g)return 'none';` +
      `var e=g.getExtension('WEBGL_debug_renderer_info');` +
      `return e?g.getParameter(e.UNMASKED_RENDERER_WEBGL):'unknown';})()`),
    /** Build a scene at a resolution. Returns diagnostic info including timer-query availability. */
    build: (scene, size, options = {}) =>
      evaluate(`window.benchBuild(${JSON.stringify(scene)}, ${size}, ${JSON.stringify(options)})`),
    /** Render one frame of the scripted path; returns base64 luminance, one byte per pixel. */
    frame: async (index, total) => {
      const b64 = await evaluate(`window.benchFrame(${index}, ${total})`);
      return Buffer.from(b64, 'base64');
    },
    /** Timing samples in ms for the current scene, with the method that produced them. */
    time: (frames) => evaluate(`window.benchTime(${frames})`),
    /**
     * Fraction of camera rays that hit scene geometry, on a grid across the frustum.
     * Geometry, not pixels: it is how an INTERIOR is proved to be enclosed without inferring it
     * from a background colour that a dark corner could imitate.
     */
    coverage: (index, total, grid = 8) =>
      evaluate(`window.benchRaycastCoverage(${index}, ${total}, ${grid})`),
    /** Pixel position of the scene's declared point of interest, or null if it declares none. */
    marker: (index, total, point) =>
      evaluate(`window.benchProjectMarker(${index}, ${total}, ${point ? JSON.stringify(point) : 'null'})`),
    /** One frame as RGB, 3 bytes per pixel. Only scene 1 needs chroma; see benchFrameRGB. */
    frameRGB: async (index, total) => {
      const b64 = await evaluate(`window.benchFrameRGB(${index}, ${total})`);
      return Buffer.from(b64, 'base64');
    },
    /** Every mesh in the built scene with its world bounding box. See benchSceneDump. */
    dump: () => evaluate(`window.benchSceneDump()`),
    /** The reference-parity manifest an offline renderer must match, or null. */
    spec: (index, total) => evaluate(`window.benchSceneSpec(${index}, ${total})`),
    close: () => { try { ws.close(); } catch (e) {} chrome.kill(); server.close(); },
  };
}
