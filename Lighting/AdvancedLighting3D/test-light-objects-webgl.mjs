import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1'));
const repo = path.resolve(decodeURIComponent(here), '../..');
const harness = path.join(repo, 'tools', 'gdjs-harness');
const runtimeDir = path.join(harness, 'runtime');

if (!fs.existsSync(path.join(runtimeDir, 'FILES.json'))) {
  console.error('Harness runtime missing. Run: node "tools/gdjs-harness/setup.mjs"');
  process.exit(2);
}
const RUNTIME_FILES = JSON.parse(fs.readFileSync(path.join(runtimeDir, 'FILES.json'), 'utf8'));

const cube = (w, h, d, matType, tint) => ({
  width: w, height: h, depth: d,
  enableTextureOnFaceFront: false, enableTextureOnFaceBack: false,
  enableTextureOnFaceLeft: false, enableTextureOnFaceRight: false,
  enableTextureOnFaceTop: false, enableTextureOnFaceBottom: false,
  faceUpTexture: '', faceDownTexture: '', faceLeftTexture: '',
  faceRightTexture: '', faceFrontTexture: '', faceBackTexture: '',
  backFaceUpThroughWhichAxisRotation: 'X', facesOrientation: 'Y',
  // Face VISIBILITY is separate from face textures, and it is not optional: Cube3D hands an
  // invisible face a transparent MeshBasicMaterial placeholder instead of a real one. Leave these
  // out and every face of every cube is an unlit stub, so nothing renders and nothing is injected.
  frontFaceVisible: true, backFaceVisible: true, leftFaceVisible: true,
  rightFaceVisible: true, topFaceVisible: true, bottomFaceVisible: true,
  materialType: matType, tint: tint || '255;255;255',
  isCastingShadow: true, isReceivingShadow: true,
});

const projectData = {
  firstLayout: 'Scene',
  gdVersion: { build: 0, major: 5, minor: 0, revision: 0 },
  properties: {
    adaptGameResolutionAtRuntime: false, folderProject: false, orientation: 'landscape',
    packageName: 'com.harness.shadowmaps', projectFile: '', scaleMode: 'linear',
    pixelsRounding: false, antialiasingMode: 'none', antialisingEnabledOnMobile: false,
    sizeOnStartupMode: '', version: '1.0.0', name: 'Shadow map check', author: '',
    authorIds: [], authorUsernames: [], windowWidth: 640, windowHeight: 400,
    latestCompilationDirectory: '', maxFPS: 60, minFPS: 10, verticalSync: false,
    loadingScreen: { showGDevelopSplash: false, gdevelopLogoStyle: 'light',
      backgroundImageResourceName: '', backgroundColor: 0, backgroundFadeInDuration: 0,
      minDuration: 0, logoAndProgressFadeInDuration: 0, logoAndProgressLogoFadeInDelay: 0,
      showProgressBar: false, progressBarMinWidth: 0, progressBarMaxWidth: 0,
      progressBarWidthPercent: 0, progressBarHeight: 0, progressBarColor: 16777215 },
    watermark: { showWatermark: false, placement: 'bottom-left' },
    useDeprecatedZeroAsDefaultZOrder: false, projectUuid: 'harness', extensionProperties: [],
  },
  resources: { resources: [] },
  usedResources: [],
  objects: [],
  variables: [],
  layouts: [{
    name: 'Scene', mangledName: 'Scene', r: 0, v: 0, b: 0,
    stopSoundsOnStartup: true, title: '', variables: [], instances: [],
    usedResources: [],
    objectsGroups: [], events: [], behaviorsSharedData: [],
    layers: [{
      name: '',
      // Without renderingType '3d' the layer renderer builds no Three scene or camera at all,
      // and getThreeCamera() comes back null.
      renderingType: '3d',
      cameraType: 'perspective',
      visibility: true,
      cameras: [{ defaultSize: true, defaultViewport: true, height: 0,
        viewportBottom: 1, viewportLeft: 0, viewportRight: 1, viewportTop: 0, width: 0 }],
      effects: [],
      // Low ambient so the clustered light, and the hole its shadow leaves, are what we measure.
      ambientLightColorR: 24, ambientLightColorG: 24, ambientLightColorB: 24,
      camera3DFieldOfView: 45,
      camera3DFarPlaneDistance: 300000,
      camera3DNearPlaneDistance: 3,
      isLightingLayer: false, followBaseLayerCamera: false,
    }],
    objects: [
      { name: 'Ground', type: 'Scene3D::Cube3DObject', variables: [], behaviors: [], effects: [],
        content: cube(1000, 1000, 40, 'StandardWithoutMetalness', '200;200;200') },
      { name: 'GrassBlock', type: 'Scene3D::Cube3DObject', variables: [], behaviors: [], effects: [],
        content: cube(60, 60, 150, 'StandardWithoutMetalness', '255;255;255') },
      { name: 'New3DBox', type: 'Scene3D::Cube3DObject', variables: [], behaviors: [], effects: [],
        content: cube(100, 100, 100, 'Basic', '255;255;255') },
    ],
  }],
  externalLayouts: [], eventsFunctionsExtensions: [], externalSourceFiles: [],
};
// Instances mirror the reported project's placement, keeping the same light-to-caster geometry.
projectData.layouts[0].instances = [
  { name: 'Ground', x: 1300, y: 200, z: -62, angle: 0, rotationX: 0, rotationY: 0,
    zOrder: 0, layer: '', customSize: true, width: 1200, height: 1200, depth: 40,
    numberProperties: [], stringProperties: [], initialVariables: [] },
  { name: 'GrassBlock', x: 1766, y: 710, z: -22, angle: 0, rotationX: 0, rotationY: 0,
    zOrder: 1, layer: '', customSize: true, width: 60, height: 60, depth: 150,
    numberProperties: [], stringProperties: [], initialVariables: [] },
  { name: 'New3DBox', x: 1500, y: 450, z: 180, angle: 0, rotationX: 180, rotationY: 0,
    zOrder: 2, layer: '', customSize: true, width: 100, height: 100, depth: 100,
    numberProperties: [], stringProperties: [], initialVariables: [] },
];


const manifest = JSON.parse(fs.readFileSync(new URL('AdvancedLighting3D.json', import.meta.url), 'utf8'));
projectData.eventsFunctionsExtensions = [manifest];
const defs = manifest.eventsBasedObjects;
function lightData(name, kind, properties) {
 const def = defs.find(o => o.name === kind);
 return { name, type: 'AdvancedLighting3D::'+kind, variables: [], behaviors: [], effects: [],
  content: Object.assign(Object.fromEntries(def.propertyDescriptors.map(p => [p.name,
   p.type === 'Number' ? Number(p.value) : p.type === 'Boolean' ? p.value === 'true' : p.value])), properties) };
}
const layout = projectData.layouts[0];
layout.objects[2] = lightData('New3DBox','ClusteredSpotLight3D', {
 Intensity:55, Radius:12, SpotAngle:75, Penumbra:0.33, Colour:'255;255;255', ShadowTechnique:'ShadowMap' });
layout.objects.push(lightData('Point','ClusteredPointLight3D',{Intensity:0,Radius:12,Colour:'255;255;255'}));
layout.instances.push({...layout.instances[2],name:'Point',x:1800,y:700,z:250});
const page = `<!doctype html><html><head><meta charset="utf-8"></head>
<body style="margin:0"><div id="host"></div>
<script>window.__projectData = ${JSON.stringify(projectData)};</script>
<script>var gdjs = gdjs || {};</script>
${RUNTIME_FILES.map((f) => `<script src="/runtime/${f}"></script>`).join('\n')}
<script src="/ext/Materials/MaterialMaster/ShaderChain.runtime.js"></script>
<script src="/ext/Lighting/AdvancedLighting3D/AdvancedLighting3D.runtime.js"></script>
<script src="/ext/Lighting/AdvancedLighting3D/LightObjects3D.runtime.js"></script>
<script>

// Bind the manifest's actual event blocks to the real CustomRuntimeObject3D class.
// This exercises GDJS containers/renderers and shipped events without launching the desktop editor.
for (const definition of window.__projectData.eventsFunctionsExtensions[0].eventsBasedObjects) {
 class LightObject extends gdjs.CustomRuntimeObject3D {
  constructor(container,data) { super(container,data); this.__properties={...data.content}; this.onCreated(); }
 }
 for (const p of definition.propertyDescriptors) {
  LightObject.prototype['_get'+p.name] = function(){return this.__properties[p.name];};
  LightObject.prototype['_set'+p.name] = function(v){this.__properties[p.name]=v;};
 }
 for (const fn of definition.eventsFunctions) {
  const blocks=fn.events.map(e=>new Function('runtimeScene','eventsFunctionContext',e.inlineCode));
  LightObject.prototype[fn.name]=function(value){
   const context={getObjects:()=>[this],getArgument:()=>value};
   for(const block of blocks)block(this.getRuntimeScene(),context);
   return context.returnValue;
  };
 }
 gdjs.registerObject('AdvancedLighting3D::'+definition.name,LightObject);
}
gdjs.projectData = window.__projectData;
window.__result = null;
window.boot = function () {
  // Fail fast rather than hang: if loadAllAssets never calls back, or a runtime file is missing,
  // a silent stall is far worse to debug than a named error.
  return new Promise(function (resolve) {
    var done = false;
    var finish = function (v) { if (!done) { done = true; resolve(v); } };
    setTimeout(function () { finish({ fatal: 'boot timed out after 25s', stage: window.__stage }); }, 25000);
    try {
      window.__stage = 'new RuntimeGame';
      var game = new gdjs.RuntimeGame(gdjs.projectData, {});
      window.__stage = 'createStandardCanvas';
      game.getRenderer().createStandardCanvas(document.getElementById('host'));
      window.__stage = 'loadAllAssets';
      game.loadAllAssets(function () {
        try {
          window.__stage = 'startGameLoop';
          game.startGameLoop();
          setTimeout(function () {
            try { window.__stage = 'runChecks'; finish(runChecks(game)); }
            catch (e) { finish({ fatal: e.message, stack: String(e.stack).slice(0, 900), stage: window.__stage }); }
          }, 300);
        } catch (e) { finish({ fatal: e.message, stack: String(e.stack).slice(0, 900), stage: window.__stage }); }
      });
    } catch (e) { finish({ fatal: e.message, stack: String(e.stack).slice(0, 900), stage: window.__stage }); }
  });
};


function runChecks(game) {
 const AL=gdjs.__advancedLighting3D, api=AL.lightObjects;
 const scene=game.getSceneStack().getCurrentScene();
 const layer=scene.getLayer('').getRenderer(), world=layer.getThreeScene(), camera=layer.getThreeCamera();
 const renderer=game.getRenderer().getThreeRenderer(), W=renderer.domElement.width,H=renderer.domElement.height;
 const spot=scene.getObjects('New3DBox')[0],point=scene.getObjects('Point')[0],block=scene.getObjects('GrassBlock')[0];
 const scale=Math.abs(world.scale.x);
 camera.position.set(2350*scale,-1150*scale,330*scale);camera.up.set(0,0,1);camera.lookAt(1880*scale,-820*scale,10*scale);camera.updateMatrixWorld(true);
 AL.setShadowMode(scene,'Auto');
 function frames(n=5){for(let i=0;i<n;i++){AL.doStepPostEvents(scene);renderer.render(world,camera);}}
 function pixels(){const gl=renderer.getContext(),p=new Uint8Array(W*H*4);gl.readPixels(0,0,W,H,gl.RGBA,gl.UNSIGNED_BYTE,p);return p;}
 function changed(a,b,dark=false){let n=0;for(let i=0;i<a.length;i+=4){const d=(a[i]+a[i+1]+a[i+2]-b[i]-b[i+1]-b[i+2])/3;if(dark?d>8:Math.abs(d)>8)n++;}return n;}
 const results={revision:THREE.REVISION,spotClass:spot instanceof gdjs.CustomRuntimeObject3D,
  pointClass:point instanceof gdjs.CustomRuntimeObject3D,registered:AL.stateOf(scene).lights.size,
  placeholderHidden:!spot._instanceContainer.getObjects('LightGizmo3D')[0].isVisible()};
 spot.SetIntensity(0);frames();const off=pixels();
 spot.SetIntensity(55);frames();const direct=pixels();results.spotLit=changed(off,direct);
 spot.SetCastShadows(true);frames(10);const shadow=pixels();
 results.shadowedPixels=changed(direct,shadow,true);results.maps=AL.getShadowMappedLightCount(scene);
 results.shadowBackend=AL.__internals.localShadowStateOf(scene).backend;
 results.casting=spot.IsCastingShadows();
 spot.SetCastShadows(false);spot.setRotationX(0);frames();results.aimAway=changed(off,pixels());
 spot.SetIntensity(0);point.SetIntensity(55);frames();results.pointLit=changed(off,pixels());
 point.hide(true);frames();results.hiddenPoint=changed(off,pixels());
 point.hide(false);frames();results.shownPoint=changed(off,pixels());
 const objectState=api.getState(spot),gizmo=objectState.gizmo;
 results.gizmoVisible=gizmo.visible;
 results.gizmoPosition=gizmo.getWorldPosition(new THREE.Vector3()).toArray();
 results.lightPosition=objectState.__alLight.worldPosition.toArray();
 spot.onHotReloading();results.afterReload=AL.stateOf(scene).lights.size;
 spot.deleteFromScene(scene);scene._updateObjectsPreEvents();frames();
 results.deleted=api.getState(spot)===undefined;results.afterDelete=AL.stateOf(scene).lights.size;
 scene.unloadScene();results.cleaned=api.getState(point)===undefined;
 results.glError=renderer.getContext().getError();return results;
}
</script></body></html>`;
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  const send = (file, type) => {
    try { res.setHeader('Content-Type', type); res.end(fs.readFileSync(file)); }
    catch { res.statusCode = 404; res.end(''); }
  };
  if (url === '/') { res.setHeader('Content-Type', 'text/html'); return res.end(page); }
  if (url.startsWith('/runtime/')) return send(path.join(runtimeDir, url.slice('/runtime/'.length)), url.endsWith('.wasm') ? 'application/wasm' : 'text/javascript');
  if (url.startsWith('/ext/')) return send(path.join(repo, url.slice('/ext/'.length)), 'text/javascript');
  res.statusCode = 204; res.end();
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'al-gdjs-'));
const chrome = spawn(process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + profile, '--use-gl=angle',
   '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-first-run',
   '--no-default-browser-check', 'about:blank'], { windowsHide: true, stdio: 'ignore' });


let ws;
try {
 let port;
 for(let i=0;i<150;i++){try{port=Number(fs.readFileSync(path.join(profile,'DevToolsActivePort'),'utf8').split(/\r?\n/)[0]);break;}catch{}await new Promise(r=>setTimeout(r,100));}
 if(!port)throw Error('Chrome debugging endpoint unavailable');
 const tabs=await(await fetch('http://127.0.0.1:'+port+'/json')).json();
 ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);
 await new Promise(resolve=>ws.onopen=resolve);
 let id=0;const pending=new Map(),errors=[];
 ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);if(m.error)p.reject(m.error);else p.resolve(m.result);}
  if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);
  if(m.method==='Runtime.consoleAPICalled'&&m.params.type==='error')errors.push(m.params.args.map(a=>a.value||a.description).join(' '));};
 const send=(method,params={})=>new Promise((resolve,reject)=>{pending.set(++id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
 await send('Runtime.enable');await send('Page.enable');await send('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/'});
 for(let i=0;i<150;i++){const r=await send('Runtime.evaluate',{expression:'typeof window.boot'});if(r.result.value==='function')break;await new Promise(resolve=>setTimeout(resolve,100));}
 const result=await send('Runtime.evaluate',{expression:'window.boot()',awaitPromise:true,returnByValue:true});
 if(result.exceptionDetails)throw Error(JSON.stringify(result.exceptionDetails));
 const data=result.result.value;console.log(JSON.stringify({data,errors},null,2));
 const assert=(await import('node:assert/strict')).default;
 assert.ok(!data.fatal,data.fatal);assert.equal(errors.length,0);
 assert.ok(data.spotClass&&data.pointClass&&data.placeholderHidden);
 assert.equal(data.registered,2);assert.equal(data.afterReload,2);
 assert.ok(data.spotLit>1000);assert.ok(data.pointLit>1000);
 assert.ok(data.shadowedPixels>100 && data.shadowedPixels<data.spotLit*0.8,
  'shadows must darken part of the illuminated surface, not black out the scene');
 assert.equal(data.shadowBackend,'Owned');assert.equal(data.maps,1);assert.equal(data.casting,true);
 assert.ok(data.aimAway<data.spotLit/10);assert.ok(data.hiddenPoint<data.pointLit/10);
 assert.ok(data.shownPoint>1000);assert.equal(data.gizmoVisible,false);
 assert.ok(data.deleted&&data.cleaned);assert.equal(data.afterDelete,1);assert.equal(data.glError,0);
 console.log('PASS real GDJS custom objects + manifest events: illumination, shadow maps, aim, visibility, reload, deletion and unload');
} finally {if(ws)ws.close();chrome.kill();server.close();}
