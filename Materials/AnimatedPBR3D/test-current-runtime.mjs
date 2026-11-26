/** Read-only comparison of the shipped AnimatedPBR3D JSON and MaterialAnimated3D.
 * Uses the installed Three.js, including its real Texture/Material clone semantics.
 * Video elements are DOM fixtures: this does not certify browser media decoding.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
const here=path.dirname(fileURLToPath(import.meta.url));
const suite=path.join(here,'../MaterialMaster');
const installed=process.env.GDEVELOP_RUNTIME_PATH||path.join(process.env.LOCALAPPDATA,'Programs/GDevelop/resources/GDJS/Runtime');
const legacy=JSON.parse(fs.readFileSync(path.join(here,'AnimatedPBR3D.json'),'utf8'));
const animated=JSON.parse(fs.readFileSync(path.join(suite,'sub_extensions/MaterialAnimated3D/MaterialAnimated3D.json'),'utf8'));
const core=JSON.parse(fs.readFileSync(path.join(suite,'Material3DCore.json'),'utf8'));
const videos=[];
const document={createElement(type){assert.equal(type,'video');const video={readyState:0,HAVE_CURRENT_DATA:2,playCount:0,pauseCount:0,loadCount:0,
  requestVideoFrameCallback(){return 1},cancelVideoFrameCallback(){},addEventListener(){},removeEventListener(){},
  play(){this.playCount++;return Promise.resolve()},pause(){this.pauseCount++},load(){this.loadCount++},removeAttribute(n){delete this[n]}};videos.push(video);return video;}};
const context=vm.createContext({console,document,gdjs:{}});
vm.runInContext(fs.readFileSync(path.join(installed,'pixi-renderers/three.js'),'utf8'),context);
const {THREE:T,gdjs}=context;
const source=new T.Texture({width:8,height:8});source.needsUpdate=true;
const game={getImageManager:()=>({getThreeTexture:()=>source}),getResourceLoader:()=>({getResource:n=>n==='clip.webm'?{file:'assets/hashed-clip.webm'}:null,getFullUrl:f=>'https://game.invalid/'+f})};
const scene={getGame:()=>game,getTimeManager:()=>({getElapsedTime:()=>100}),getElapsedTime:()=>100};
function behavior(def,values={}){
 const b={};for(const p of def.eventsBasedBehaviors[0].propertyDescriptors){let v=values[p.name]??(p.type==='Number'?Number(p.value):p.type==='Boolean'?p.value==='true':p.value);b['_get'+p.name]=()=>v;b['_set'+p.name]=x=>{v=x};}return b;
}
function object(b,texture=null){
 const original=new T.MeshStandardMaterial();original.map=texture;const mesh=new T.Mesh(new T.BoxGeometry(),original);
 const o={root:mesh,get3DRendererObject(){return this.root},getBehavior:()=>b,hasBehavior:()=>false};return {o,mesh,original};
}
function call(def,name,b,o,args={}){
 const f=def.eventsBasedBehaviors[0].eventsFunctions.find(f=>f.name===name);assert.ok(f,'function '+name+' exists');
 context.scene=scene;context.eventContext={getObjects:()=>o?[o]:[],getBehaviorName:()=>'',getArgument:n=>args[n]};
 for(const e of f.events){const c=Array.isArray(e.inlineCode)?e.inlineCode.join('\n'):e.inlineCode;vm.runInContext('(function(runtimeScene,eventsFunctionContext){'+c+'})(scene,eventContext)',context);}
 return context.eventContext.returnValue;
}
call(legacy,'doStepPreEvents',null,null);
const L=gdjs.__animatedPBR3D;
let pass=0;
function check(condition,label){assert.ok(condition,label);pass++;}
const observations=[];

// Legacy resource-map animation and no redundant uploads on each UV tick.
const lb=behavior(legacy,{AlbedoMap:'sheet.png',EnableScroll:true,ScrollSpeedX:.5,EnableFlipbook:true,FlipbookColumns:2,FlipbookRows:2,FlipbookFPS:10,FlipbookLoop:false});
const lf=object(lb);call(legacy,'doStepPreEvents',lb,lf.o);
check(L.getBehaviorState(lb).state==='Ready','legacy standalone material initializes');
const lt=lf.mesh.material.map,version=lt.version,materialVersion=lf.mesh.material.version;
call(legacy,'doStepPreEvents',lb,lf.o);
check(L.getBehaviorState(lb).flipbook.currentFrame===1,'legacy flipbook advances');
check(lt.offset.x>.5,'legacy supplied image scrolls');
check(lt.version===version&&lf.mesh.material.version===materialVersion,'UV animation avoids texture upload/material version changes');
for(let i=0;i<5;i++)call(legacy,'doStepPreEvents',lb,lf.o);
check(call(legacy,'IsFlipbookFinished',lb,lf.o)===true,'legacy nonlooping finish condition');
call(legacy,'SetFlipbookFrame',lb,lf.o,{FrameIndex:0});
check(!L.getBehaviorState(lb).flipbook.isFinished,'frame jump clears finished state');
let disposed=0;lt.addEventListener('dispose',()=>disposed++);call(legacy,'onDestroy',lb,lf.o);
check(lf.mesh.material===lf.original&&disposed===1,'legacy teardown restores original and disposes private texture');

// Imported GLB maps are retained, but only explicitly assigned maps enter the
// legacy animation list. Detect the gap without changing the imported source.
const eb=behavior(legacy,{EnableScroll:true,ScrollSpeedX:.5});const ef=object(eb,source);
call(legacy,'doStepPreEvents',eb,ef.o);call(legacy,'doStepPreEvents',eb,ef.o);
check(L.getBehaviorState(eb).uvOffset.x>0,'legacy scrolling clock advances');
if(ef.mesh.material.map===source&&source.offset.x===0)observations.push('Legacy: an inherited GLB map is retained but does not scroll unless assigned again as an image resource.');

// A render root replaced after initialization must be rediscovered by a model
// material behavior. Record whether the shipped implementation does so.
const replacement=new T.Mesh(new T.BoxGeometry(),new T.MeshStandardMaterial());const replacementMaterial=replacement.material;ef.o.root=replacement;
call(legacy,'doStepPreEvents',eb,ef.o);
if(replacement.material===replacementMaterial&&L.getBehaviorState(eb).targetMaterials.includes(ef.mesh.material))observations.push('Legacy: replacing the renderer/model root leaves animation targeting the old material.');
// onDestroy now receives only the replacement root, as native model reload does.
const detachedMaterial=ef.mesh.material;let detachedDisposed=false;detachedMaterial.addEventListener('dispose',()=>detachedDisposed=true);call(legacy,'onDestroy',eb,ef.o);
if(detachedDisposed&&ef.mesh.material===detachedMaterial)observations.push('Legacy: teardown after a root replacement disposes a material still attached to the detached old mesh.');

const vb=behavior(legacy);const vf=object(vb);call(legacy,'doStepPreEvents',vb,vf.o);
call(legacy,'SetVideoTextureFromResource',vb,vf.o,{VideoResource:'clip.webm',Loop:true,Muted:true});
const vs=L.getBehaviorState(vb);check(vs.videoElement.src==='https://game.invalid/assets/hashed-clip.webm','legacy project video resolves exported resource path');
check(vs.videoElement.loop&&vs.videoElement.muted,'legacy video options applied');
const ve=vs.videoElement;call(legacy,'PauseVideo',vb,vf.o);check(ve.pauseCount>0,'legacy video pause');call(legacy,'onDestroy',vb,vf.o);check(!('src'in ve)&&ve.loadCount>0,'legacy video teardown releases its source');

// Load the successor sources without modifying or rebuilding MaterialMaster.
for(const file of ['ShaderChain.runtime.js','MaterialController3D.runtime.js','MaterialCore3D.runtime.js','sub_extensions/MaterialAnimated3D/AnimatedMaterial3D.runtime.js'])vm.runInContext(fs.readFileSync(path.join(suite,file),'utf8'),context,{filename:file});
const A=gdjs.__animatedMaterial3D,C=gdjs.__material3D;
const cb=behavior(core),ab=behavior(animated,{EnableScroll:true,ScrollSpeedX:.5,EnableFlipbook:true,FlipbookColumns:2,FlipbookRows:2,FlipbookFPS:10});
const sf=object(cb,source);sf.o.hasBehavior=n=>n==='MaterialCore3D';C.applyToBehavior(cb,sf.o,game);A.sync(ab,sf.o);
const at=sf.mesh.material.map;
check(at!==source&&at.source===source.source,'successor clones inherited GLB map while sharing image source');A.tick(ab,sf.o,.1);
check(A.stateOf(ab).frame===1&&at.offset.x>.5,'successor animates inherited-map flipbook and scroll');
let successorDisposed=0;at.addEventListener('dispose',()=>successorDisposed++);A.dispose(ab);
check(successorDisposed===1&&sf.mesh.material.map===source,'successor delegated cleanup disposes private texture and restores original');
const avb=behavior(animated);A.sync(avb,sf.o);check(A.setVideo(avb,sf.o,'https://example.invalid/video.webm',true,true),'successor video assignment');
const avs=A.stateOf(avb),av=avs.video,vt=avs.videoTexture;let videoDisposed=0;vt.addEventListener('dispose',()=>videoDisposed++);A.pauseVideo(avb);A.playVideo(avb);A.dispose(avb);
check(videoDisposed===1&&av.pauseCount>0&&!('src'in av),'successor controller cleans up video texture and element');
const successorFunctionNames=animated.eventsBasedBehaviors[0].eventsFunctions.map(f=>f.name);
if(!successorFunctionNames.includes('SetVideoTextureFromResource'))observations.push('Successor gap: no videoResource action; only URL-based video assignment is exposed.');
console.log(`PASS ${pass} compatibility assertions against installed Three.js r${T.REVISION}.`);
console.log('Verified observations:\n'+observations.map(s=>'- '+s).join('\n'));
console.log('Scope: actual shipped JS blocks/materials/textures; video DOM fixture only, no browser playback or live GDevelop Preview.');
