/** Flat floors must not acquire brush-noise contours at grazing camera angles. */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const here = path.dirname(fileURLToPath(import.meta.url));
async function runCase(angle, brush, withBox, sceneScale = 1) {
  window.gdjs = { registerRuntimeSceneUnloadedCallback() {} };
  (0,eval)(await (await fetch('/runtime.js')).text());
  const GB = gdjs.__graphicBlack3D, W=640,H=360;
  const renderer = new THREE.WebGLRenderer({antialias:false,preserveDrawingBuffer:true});
  renderer.setSize(W,H);renderer.setClearColor(0xa0c0df);renderer.toneMapping=THREE.NoToneMapping;
  const errors=[];
  renderer.debug.onShaderError=(gl,p,v,f)=>errors.push([gl.getProgramInfoLog(p),gl.getShaderInfoLog(v),gl.getShaderInfoLog(f)].join('\n'));
  const world = new THREE.Scene(), camera = new THREE.PerspectiveCamera(55,W/H,0.01,500);
  camera.position.set(0,0.4,3);camera.lookAt(0,0.4-Math.tan(angle*Math.PI/180)*4,-1);camera.updateMatrixWorld(true);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(1000,1000),new THREE.MeshBasicMaterial({color:0xb58a56}));
  floor.rotation.x=-Math.PI/2;world.add(floor);
  const box=new THREE.Mesh(new THREE.BoxGeometry(0.8,0.8,0.8),new THREE.MeshBasicMaterial({color:0xb58a56}));
  box.position.set(0,0.4,0);if(withBox)world.add(box);
  const input=new THREE.WebGLRenderTarget(W,H,{minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter});
  input.depthTexture=new THREE.DepthTexture(W,H,THREE.UnsignedIntType);
  input.depthTexture.minFilter=input.depthTexture.magFilter=THREE.NearestFilter;
  const output=new THREE.WebGLRenderTarget(W,H);
  const pipeline=new GB.GraphicBlackPipeline(renderer);
  pipeline._runtimeScene={getRenderer3DInverseWorldScale:()=>sceneScale};
  Object.assign(pipeline.settings,GB.PRESETS.Season4FinalSeason,{
    masterIntensity:1,debugViewMode:'InkLinesOnly',enableSSLines:true,enableGraphicBlack:false,
    enableCrosshatching:false,enableNPRBanding:false,enableSplitTonemap:false,enableGraduatedFilter:false,
    vignetteIntensity:0,enableFXBrush:brush,brushOutlineDistortion:0.95,brushPaperGrain:0,
    ssLineLightInfluence:0,ssLineDepthFadeNear:10000,ssLineDepthFadeFar:20000,
  });
  renderer.setRenderTarget(input);renderer.clear();renderer.render(world,camera);
  pipeline.executeCompositing(renderer,input,output,false,camera,input.depthTexture);
  const pixels=new Uint8Array(W*H*4);renderer.readRenderTargetPixels(output,0,0,W,H,pixels);
  // Interior floor only: below the horizon, away from image and geometry boundaries.
  let n=0,sum=0,max=0,dark=0;
  for(let y=25;y<125;y++)for(let x=40;x<W-40;x++){
    const i=(y*W+x)*4,l=(pixels[i]+pixels[i+1]+pixels[i+2])/3;
    const ink=Math.max(0,1-l/240);sum+=ink;max=Math.max(max,ink);if(ink>0.04)dark++;n++;
  }
  let boxInk=0;
  if(withBox)for(let y=130;y<300;y++)for(let x=200;x<440;x++){
    const i=(y*W+x)*4;if((pixels[i]+pixels[i+1]+pixels[i+2])/3<210)boxInk++;
  }
  const result={angle,brush,withBox,sceneScale,meanInk:sum/n,maxInk:max,darkPixels:dark,total:n,boxInk,errors,glError:renderer.getContext().getError()};
  pipeline.dispose();input.dispose();output.dispose();floor.geometry.dispose();floor.material.dispose();box.geometry.dispose();box.material.dispose();renderer.dispose();renderer.forceContextLoss();
  return result;
}
const server=http.createServer((req,res)=>{
  res.setHeader('Content-Type',req.url==='/'?'text/html':'text/javascript');
  if(req.url==='/')res.end('<script src="/three.js"></script><script>window.runCase='+runCase.toString()+'</script>');
  else if(req.url==='/runtime.js')res.end(fs.readFileSync(path.join(here,'GraphicBlack3D.runtime.js')));
  else if(req.url==='/three.js')res.end(fs.readFileSync(path.resolve(here,'../../tools/gdjs-harness/runtime/pixi-renderers/three.js')));
  else {res.statusCode=404;res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'graphic-black-grazing-'));
const chrome=spawn(process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',[
  '--headless=new','--remote-debugging-port=0','--user-data-dir='+profile,'--use-gl=angle','--use-angle=swiftshader',
  '--enable-unsafe-swiftshader','--no-first-run','--no-default-browser-check','about:blank'],{windowsHide:true,stdio:'ignore'});
let ws;
try {
  let port;for(let i=0;i<150;i++){try{port=Number(fs.readFileSync(path.join(profile,'DevToolsActivePort'),'utf8').split('\n')[0]);break;}catch{}await new Promise(r=>setTimeout(r,100));}
  assert.ok(port,'Headless Chrome starts');
  const tabs=await(await fetch('http://127.0.0.1:'+port+'/json')).json();
  ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);
  await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});
  let id=0;const pending=new Map();
  ws.onmessage=e=>{const m=JSON.parse(e.data),p=pending.get(m.id);if(p){pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result);}};
  const send=(method,params={})=>new Promise((resolve,reject)=>{const n=++id,timer=setTimeout(()=>reject(Error('CDP timed out')),20000);pending.set(n,{resolve,reject,timer});ws.send(JSON.stringify({id:n,method,params}));});
  await send('Page.enable');await send('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/'});
  for(let i=0;i<100;i++){const r=await send('Runtime.evaluate',{expression:'typeof window.runCase'});if(r.result.value==='function')break;await new Promise(r=>setTimeout(r,100));}
  const results=[];
  for(const sceneScale of [1,100])for(const angle of [0.5,2,10,30])for(const brush of [false,true]){
    const r=await send('Runtime.evaluate',{expression:`window.runCase(${angle},${brush},false,${sceneScale})`,awaitPromise:true,returnByValue:true});
    assert.ok(!r.exceptionDetails,JSON.stringify(r.exceptionDetails));results.push(r.result.value);console.log(JSON.stringify(r.result.value));
  }
  const r=await send('Runtime.evaluate',{expression:'window.runCase(2,true,true)',awaitPromise:true,returnByValue:true});
  assert.ok(!r.exceptionDetails,JSON.stringify(r.exceptionDetails));results.push(r.result.value);console.log(JSON.stringify(r.result.value));
  for(const row of results){assert.deepEqual(row.errors,[]);assert.equal(row.glError,0);}
  for(const row of results.filter(r=>!r.withBox))assert.ok(row.maxInk<0.04 && row.darkPixels===0,
    'A flat plane must stay free of false ink contours: '+JSON.stringify(row));
  assert.ok(results.at(-1).boxInk>100,'Real box contours remain visible');
  console.log('PASS grazing flat floors, brush on/off, four camera angles and preserved box contours');
} finally {if(ws)ws.close();chrome.kill();server.close();}
