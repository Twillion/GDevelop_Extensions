import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const html = `<!doctype html><canvas id="c" width="480" height="320"></canvas>
<script src="/three.js"></script><script>var gdjs={};</script><script src="/runtime.js"></script><script>
window.run = function () {
  const SAL = gdjs.__simpleAdvancedLighting3D;
  const canvas = document.getElementById('c');
  const renderer = new THREE.WebGLRenderer({canvas, preserveDrawingBuffer:true, antialias:false});
  renderer.setSize(480,320); renderer.setClearColor(0x050505); renderer.toneMapping = THREE.NoToneMapping;
  const world = new THREE.Scene(); world.scale.y = -1;
  const camera = new THREE.PerspectiveCamera(55,480/320,1,5000);
  camera.up.set(0,0,1); camera.position.set(0,-1100,700); camera.lookAt(0,0,0); camera.updateMatrixWorld(true);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(1600,1600),new THREE.MeshStandardMaterial({color:0xb4b4b4,roughness:0.75}));
  floor.position.z=0; world.add(floor);
  world.add(new THREE.AmbientLight(0xffffff,0.01));
  const scene={getGame:()=>({getRenderer:()=>({getThreeRenderer:()=>renderer,getCanvas:()=>canvas})}),
    getLayer:()=>({getRenderer:()=>({getThreeScene:()=>world,getThreeCamera:()=>camera})})};
  function host(x,y,z,properties){
    const group=new THREE.Group();group.position.set(x,y,z);world.add(group);
    return {get3DRendererObject:()=>group,getInstanceContainer:()=>scene,
      getX:()=>x,getY:()=>y,getZ:()=>z,getAngle:()=>0,getRotationX:()=>0,getRotationY:()=>0,
      ...properties};
  }
  const point=host(-260,0,370,{_getIntensity:()=>25,_getRadius:()=>7,_getColour:()=> '255;255;255',_getColorMode:()=> 'RGB'});
  const spot=host(300,0,650,{_getIntensity:()=>25,_getRadius:()=>8,_getSpotAngle:()=>45,
    _getPenumbra:()=>0.2,_getColour:()=> '255;220;180',_getColorMode:()=> 'RGB'});
  spot.get3DRendererObject().rotation.y=Math.PI;
  const ps=SAL.initHostLight(point,'Point',{getInstanceContainer:()=>scene});
  const ss=SAL.initHostLight(spot,'Spot',{getInstanceContainer:()=>scene});
  function draw(){SAL.updateFrame(scene);renderer.render(world,camera);const p=new Uint8Array(480*320*4);
    const gl=renderer.getContext();gl.readPixels(0,0,480,320,gl.RGBA,gl.UNSIGNED_BYTE,p);return {pixels:p,error:gl.getError()};}
  ps.setIntensity(0);ss.setIntensity(0);draw();const off=draw();
  ps.setIntensity(25);draw();const pointOn=draw();
  ps.setRadius(4);draw();const pointSmall=draw();
  ps.setRadius(7);ps.setColorMode('Kelvin');ps.setTemperatureK(1900);draw();const pointWarm=draw();
  ps.setIntensity(0);ss.setIntensity(25);draw();const spotOn=draw();
  spot.get3DRendererObject().rotation.y=0;draw();const spotAway=draw();
  const changed=(a,b)=>{let n=0,sum=0;for(let i=0;i<a.length;i+=4){const d=Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2]);if(d>8)n++;sum+=d;}return {count:n,sum};};
  const state=SAL.getSceneState(scene);
  let warmRed=0,warmBlue=0;
  for(let i=0;i<pointWarm.pixels.length;i+=4){warmRed+=Math.max(0,pointWarm.pixels[i]-off.pixels[i]);warmBlue+=Math.max(0,pointWarm.pixels[i+2]-off.pixels[i+2]);}
  return {revision:THREE.REVISION,supported:SAL.isSupported(scene),point:changed(off.pixels,pointOn.pixels),spot:changed(off.pixels,spotOn.pixels),
    pointSmall:changed(off.pixels,pointSmall.pixels),spotAway:changed(off.pixels,spotAway.pixels),warmRed,warmBlue,
    active:state.uniforms.u_salActiveLights.value,clusters:state.binCounts.filter(v=>v>0).length,
    errors:[off.error,pointOn.error,pointSmall.error,pointWarm.error,spotOn.error,spotAway.error],glError:renderer.getContext().getError()};
};</script>`;

const server = http.createServer((req,res) => {
  const files = {'/three.js':path.join(root,'tools/gdjs-harness/runtime/pixi-renderers/three.js')};
  res.setHeader('Content-Type',req.url==='/'?'text/html':'text/javascript');
  if(req.url==='/')res.end(html);
  else if(req.url==='/runtime.js')res.end(fs.readFileSync(path.join(root,'3D/MaterialMaster/ShaderChain.runtime.js'),'utf8')+'\n'+
    fs.readFileSync(path.join(here,'SimpleAdvancedLighting3D.runtime.js'),'utf8'));
  else if(files[req.url])res.end(fs.readFileSync(files[req.url]));
  else {res.statusCode=404;res.end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'sal-direct-light-'));
const chrome=spawn(process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',[
  '--headless=new','--remote-debugging-port=0','--user-data-dir='+profile,'--use-gl=angle','--use-angle=swiftshader',
  '--enable-unsafe-swiftshader','--no-first-run','--no-default-browser-check','about:blank'],{windowsHide:true,stdio:'ignore'});
let ws;
try {
  let port;
  for(let i=0;i<100;i++){try{port=Number(fs.readFileSync(path.join(profile,'DevToolsActivePort'),'utf8').split('\n')[0]);break;}catch{}await new Promise(r=>setTimeout(r,100));}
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
  for(let i=0;i<100;i++){const r=await send('Runtime.evaluate',{expression:'typeof window.run'});if(r.result.value==='function')break;await new Promise(resolve=>setTimeout(resolve,100));}
  const result=await send('Runtime.evaluate',{expression:'window.run()',returnByValue:true});
  if(result.exceptionDetails)throw Error(JSON.stringify(result.exceptionDetails));
  const data=result.result.value;
  console.log(JSON.stringify({...data,errors},null,2));
  assert.equal(errors.length,0,'No browser shader or runtime errors');
  assert.deepEqual(data.errors,[0,0,0,0,0,0]);
  assert.equal(data.supported,true,'Three renderer must expose WebGL2 support');
  assert.ok(data.point.count>100,'Point light must visibly illuminate the floor');
  assert.ok(data.spot.count>100,'Spot light must visibly illuminate the floor');
  assert.ok(data.pointSmall.count<data.point.count,'Shorter radius must illuminate fewer pixels');
  assert.ok(data.spotAway.count<data.spot.count/10,'A spotlight aimed away must stop lighting the floor');
  assert.ok(data.warmRed>data.warmBlue*2,'1900K point light must appear warm');
  assert.ok(data.clusters>1,'Light must be binned across visible clusters');
} finally {if(ws)ws.close();chrome.kill();server.close();}
