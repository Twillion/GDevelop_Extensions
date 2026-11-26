/** GPU smoke audit of the shipped manifests; use the focused suites for feature acceptance. */
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const manifests = [JSON.parse(fs.readFileSync(path.join(here, 'Material3DCore.json'), 'utf8'))];
for (const folder of fs.readdirSync(path.join(here, 'sub_extensions')).sort()) {
  const file = path.join(here, 'sub_extensions', folder, folder + '.json');
  if (fs.existsSync(file)) manifests.push(JSON.parse(fs.readFileSync(file, 'utf8')));
}
async function runCase(names, physical, overrides = {}) {
  window.gdjs = { registerRuntimeSceneUnloadedCallback() {}, registerRuntimeScenePostEventsCallback() {} };
  const manifestList = await (await fetch('/manifests')).json();
  const selected = [manifestList[0], ...names.map(name => manifestList.find(m => m.name === name))];
  const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
  renderer.setSize(96, 96); renderer.toneMapping = THREE.NoToneMapping;
  renderer.setClearColor(0x181818);
  const errors = [], warnings = [];
  renderer.debug.onShaderError = (gl, program, vs, fs) => {
    errors.push([gl.getProgramInfoLog(program), gl.getShaderInfoLog(vs), gl.getShaderInfoLog(fs)].join('\n'));
  };
  const oldError = console.error, oldWarn = console.warn;
  console.error = (...args) => errors.push(args.join(' '));
  console.warn = (...args) => warnings.push(args.join(' '));
  const world = new THREE.Scene(), camera = new THREE.PerspectiveCamera(45, 1, 0.1, 20);
  camera.position.set(0, 0.3, 3.5); camera.lookAt(0,0,0);
  const sun = new THREE.DirectionalLight(0xffffff, 3); sun.position.set(2,3,4);
  world.add(sun, new THREE.AmbientLight(0xffffff, 0.4));
  const textures = [];
  function texture(data, w = 2, h = 2) {
    const t = new THREE.DataTexture(new Uint8Array(data), w, h);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true; textures.push(t); return t;
  }
  const albedo = texture([220,80,40,255,30,150,220,255,40,180,60,255,220,200,90,255]);
  albedo.colorSpace = THREE.SRGBColorSpace;
  const normal = texture([128,128,255,255],1,1);
  const game = { getImageManager: () => ({ getThreeTexture: name => name === 'Normal' ? normal : albedo }),
    getRenderer: () => ({ getThreeRenderer: () => renderer }) };
  const scene = { getGame: () => game, getTimeManager: () => ({ getElapsedTime: () => 16.666 }),
    getElapsedTime: () => 16.666 };
  const material = physical ? new THREE.MeshPhysicalMaterial({ color: 0xb08050, roughness: 0.28 }) :
    new THREE.MeshStandardMaterial({ color: 0xb08050, roughness: 0.28 });
  material.map = albedo; material.normalMap = normal;
  const geometry = new THREE.SphereGeometry(1, 32, 24), mesh = new THREE.Mesh(geometry, material);
  const root = new THREE.Group(); root.add(mesh); world.add(root);
  const behaviors = new Map();
  const object = { get3DRendererObject: () => root, getBehavior: name => behaviors.get(name),
    hasBehavior: name => behaviors.has(name), getBehaviorNames: () => Array.from(behaviors.keys()),
    getWidth: () => 2, getHeight: () => 2, getDepth: () => 2 };
  function makeBehavior(m) {
    const def = m.eventsBasedBehaviors[0], values = Object.fromEntries(def.propertyDescriptors.map(p =>
      [p.name, p.type === 'Number' ? Number(p.value) : p.type === 'Boolean' ? p.value === 'true' : p.value]));
    Object.assign(values, {
      ...(m.name === 'Material3DCore' ? { ShaderType: physical ? 'Physical' : 'Standard' } : {}),
      ...(m.name === 'MaterialAnimated3D' ? { EnableScroll: true, ScrollSpeedX: 0.4, TilingX: 2 } : {}),
      ...(m.name === 'MaterialDecalDamage3D' ? { DamageAmount: 0.7 } : {}),
      ...(m.name === 'MaterialDissolve3D' ? { Threshold: 0.4 } : {}),
      ...(m.name === 'MaterialWetness3D' ? { Wetness: 0.8 } : {}),
      ...(m.name === 'MaterialPhysical3D' ? { Clearcoat: 0.8, Sheen: 0.3, Transmission: 0.2 } : {}),
      ...(m.name === 'MaterialTextureMaps3D' ? { AlbedoMap: 'Albedo', NormalMap: 'Normal' } : {}),
      ...(m.name === 'MaterialTriplanar3D' ? { TextureMap: 'Albedo', TileScale: 2 } : {}),
      ...(overrides[m.name] || {}),
    });
    const b = { getName: () => def.name, activated: () => true };
    for (const key of Object.keys(values)) { b['_get'+key] = () => values[key]; b['_set'+key] = v => { values[key] = v; }; }
    behaviors.set(def.name, b);
    function invoke(fn) {
      const ctx = { getObjects: () => [object], getBehaviorName: () => def.name,
        getArgument: () => undefined, getRuntimeScene: () => scene };
      for (const e of fn.events || []) if (e.inlineCode)
        new Function('runtimeScene', 'eventsFunctionContext', e.inlineCode)(scene,ctx);
    }
    return { m, b, values, def, invoke };
  }
  const core = makeBehavior(selected[0]);
  const invokeLifecycle = (binding, name) => {
    const f = binding.def.eventsFunctions.find(f => f.name === name); if (f) binding.invoke(f);
  };
  function render() {
    renderer.render(world,camera);
    const gl = renderer.getContext(), pixels = new Uint8Array(96*96*4);
    gl.readPixels(0,0,96,96,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
    if (gl.getError()) errors.push('WebGL error');
    return pixels;
  }
  const changed = (a,b) => { let count=0; for(let i=0;i<a.length;i+=4)
    if(Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2])>8)count++; return count; };
  let result;
  try {
    invokeLifecycle(core,'doStepPreEvents'); const baseline = render();
    const bindings = selected.slice(1).map(makeBehavior);
    for (const b of bindings) invokeLifecycle(b,'onCreated');
    for (let frame=0;frame<4;frame++) {
      for (const b of bindings) invokeLifecycle(b,'doStepPreEvents');
      invokeLifecycle(core,'doStepPreEvents'); render();
    }
    const enabled = render();
    result = { names, physical, overrides, revision: THREE.REVISION,
      materialClass: mesh.material.type, injected: gdjs.__m3dShaderChain.injectedIds(mesh.material),
      changedPixels: changed(baseline,enabled), errors, warnings };
    for (const b of bindings.slice().reverse()) invokeLifecycle(b,'onDestroy');
    invokeLifecycle(core,'onDestroy');
  } catch (e) { result = { names,physical,overrides,errors:[...errors,String(e.stack)],warnings }; }
  finally {
    console.error = oldError; console.warn = oldWarn;
    geometry.dispose(); material.dispose(); if(mesh.material!==material)mesh.material.dispose();
    textures.forEach(t=>t.dispose()); renderer.dispose(); renderer.forceContextLoss();
  }
  return result;
}
const server = http.createServer((req,res) => {
  res.setHeader('Content-Type',req.url==='/'?'text/html':req.url==='/manifests'?'application/json':'text/javascript');
  if(req.url==='/')res.end('<script src="/three.js"></script><script>window.runCase='+runCase.toString()+'</script>');
  else if(req.url==='/manifests')res.end(JSON.stringify(manifests));
  else if(req.url==='/three.js')res.end(fs.readFileSync(path.resolve(here,'../../tools/gdjs-harness/runtime/pixi-renderers/three.js')));
  else {res.statusCode=404;res.end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'material-gpu-smoke-'));
const chrome=spawn(process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',[
  '--headless=new','--remote-debugging-port=0','--user-data-dir='+profile,'--use-gl=angle','--use-angle=swiftshader',
  '--enable-unsafe-swiftshader','--no-first-run','--no-default-browser-check','about:blank'],{windowsHide:true,stdio:'ignore'});
let ws;
try {
  let port;
  for(let i=0;i<150;i++){try{port=Number(fs.readFileSync(path.join(profile,'DevToolsActivePort'),'utf8').split('\n')[0]);break;}catch{}await new Promise(r=>setTimeout(r,100));}
  if(!port)throw Error('Chrome did not start');
  const tabs=await(await fetch('http://127.0.0.1:'+port+'/json')).json();
  ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject;});
  let id=0;const pending=new Map();
  ws.onmessage=e=>{const m=JSON.parse(e.data);const p=pending.get(m.id);if(p){pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result);}};
  const send=(method,params={})=>new Promise((resolve,reject)=>{const n=++id;const timer=setTimeout(()=>reject(Error('CDP timeout: '+method)),30000);pending.set(n,{resolve,reject,timer});ws.send(JSON.stringify({id:n,method,params}));});
  await send('Page.enable');await send('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/'});
  for(let i=0;i<100;i++){const r=await send('Runtime.evaluate',{expression:'typeof window.runCase'});if(r.result.value==='function')break;await new Promise(r=>setTimeout(r,100));}
  const cases=[];
  for(const m of manifests)for(const physical of [false,true])cases.push({names:m===manifests[0]?[]:[m.name],physical});
  for(const names of [
    ['MaterialBRDF3D','MaterialToonRamp3D','MaterialSubsurface3D'],
    ['MaterialPatterns3D','MaterialWetness3D','MaterialDecalDamage3D','MaterialDistortion3D'],
    ['MaterialRetroPSX3D','MaterialPosterize3D'],
    ['MaterialHologram3D','MaterialRimGlow3D','MaterialEmissivePulse3D','MaterialDissolve3D'],
  ])for(const order of [names,names.slice().reverse()])cases.push({names:order,physical:true});
  const results=[];
  for(const c of cases){
    const r=await send('Runtime.evaluate',{expression:'window.runCase('+JSON.stringify(c.names)+','+c.physical+')',awaitPromise:true,returnByValue:true});
    const result=r.exceptionDetails?{...c,errors:[r.exceptionDetails.text]}:r.result.value;
    results.push(result);console.log(JSON.stringify(result));
  }
  fs.writeFileSync(path.join(here,'material-gpu-smoke-results.json'),JSON.stringify(results,null,2)+'\n');
  const failed=results.filter(r=>r.errors.length);
  console.log(`${results.length} GPU cases; ${failed.length} with runtime or shader errors. Pixel changes are smoke evidence, not feature-quality acceptance.`);
  process.exitCode=failed.length?1:0;
} finally {if(ws)ws.close();chrome.kill();server.close();}
