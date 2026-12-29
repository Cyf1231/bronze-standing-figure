import { loadExhibitionGLB } from './asset-loader.js';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { DetailQuality, sampleTexture } from './detail-quality.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { config as C } from './showcase-config.js';
import { ExhibitionInteraction } from './interaction-control.js';

const $ = id => document.getElementById(id), root = document.documentElement;
const smooth = (a,b,x) => {const u=THREE.MathUtils.clamp((x-a)/(b-a),0,1);return u*u*(3-2*u)};
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
for (const [id,text] of Object.entries({category:C.categoryEn,title:C.titleZh,alias:C.aliasEn,intro:C.introZh,'body-reserve':C.bodyZh,restart:C.labels.restart,'return-overview':C.interaction.returnLabel})) $(id).textContent=text;
for(const [name,value] of Object.entries(C.theme))root.style.setProperty('--'+name,value);
for(const [label,text] of C.archive){const row=document.createElement('div'),dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=label;dd.textContent=text;row.append(dt,dd);$('archive').append(row)}
for(const mode of C.modes){let button=$('modes').querySelector(`[data-mode="${mode.id}"]`);if(!button){button=document.createElement('button');button.type='button';button.dataset.mode=mode.id;$('modes').append(button)}button.textContent=mode.label;button.disabled=true;button.setAttribute('aria-pressed',String(mode.id==='auto'));button.addEventListener('click',()=>interaction?.setMode(mode.id))}
for(const detail of C.details){const button=document.createElement('button'),number=document.createElement('span'),name=document.createElement('span');button.type='button';button.className='detail-option';button.dataset.detail=detail.id;button.disabled=true;button.setAttribute('aria-pressed','false');number.className='detail-number';number.textContent=detail.number;name.textContent=detail.name;button.append(number,name);button.addEventListener('click',()=>interaction?.selectDetail(detail.id));$('detail-menu').append(button)}
const reveal=[...document.querySelectorAll('.reveal')];
const diagnostics={ready:false,errors:[],requests:[],fps:0,fpsSamples:[],samplingCalls:0,modelLoads:0,config:{particleCount:C.particleCount,referenceViewport:C.referenceViewport}};
window.addEventListener('error',e=>diagnostics.errors.push(e.message));
window.addEventListener('unhandledrejection',e=>diagnostics.errors.push(String(e.reason)));
let renderer,scene,camera,composer,environment,quality,surfaceTriangles,cloud,geometry,material,depthMaterial,sourceScene,draco,raf,modelBox,modelNormalization,interaction;
let start=0,frozen=null,lastChars=-1,frames=0,frameStart=0,cycle=-1,disposed=false,lastDiagnosticTime=0;
const projected=new THREE.Vector3(),corner=new THREE.Vector3();
const uniforms={uDetailBlend:{value:0},uDetailCenter:{value:new THREE.Vector3()},uDetailRadii:{value:new THREE.Vector3(1,1,1)},uTime:{value:0},uElapsed:{value:0},uInteractive:{value:0},uViewportScale:{value:1},uPixelRatio:{value:1},uPointSize:{value:C.referencePointSize},uDepthReference:{value:1},uReduced:{value:reduced.matches?1:0},uOpacity:{value:C.appearance.opacity},uBrightness:{value:C.appearance.brightness},uDepthCutoff:{value:C.appearance.depthAlphaCutoff},uEdgeBoost:{value:C.appearance.edgeBoost},uRise:{value:new THREE.Vector2(C.timeline.riseStart,C.timeline.riseEnd)},uDissolve:{value:new THREE.Vector2(C.timeline.dissolveStart,C.timeline.dissolveEnd)},uFade:{value:new THREE.Vector2(C.timeline.fadeStart,C.timeline.fadeEnd)},uBreathing:{value:C.motion.breathing}};
function layout(){
 const w=innerWidth,h=innerHeight,s=Math.min(w/C.referenceViewport.width,h/C.referenceViewport.height),safeW=C.referenceViewport.width*s,ox=(w-safeW)/2,L=C.referenceTextLayout;
 root.style.setProperty('--layout-scale',s);
 for(const [key,val] of Object.entries(C.referenceTypography))root.style.setProperty('--font-'+key,`${val*s}px`);
 for(const key of ['categoryGap','aliasGap','introGap','bodyGap','featuresGap','metadataGap','archiveGap'])root.style.setProperty('--gap-'+key,`${L[key]*s}px`);
 for(const [key,val] of Object.entries({'text-left':ox+L.left*s,'text-top':L.top*s,'text-width':L.width*s,'footer-inset':ox+L.footerInset*s,'footer-bottom':L.footerBottom*s,'button-width':L.buttonWidth*s,'button-height':L.buttonHeight*s}))root.style.setProperty('--'+key,val+'px');
 root.style.setProperty('--body-line-height',L.lineHeight);
 for(const [name,value] of Object.entries({'model-center':C.camera.centerX*100+'%','hotspot-fade':C.interaction.hotspotFade+'s','stage-left':ox+(L.left+L.width+24)*s+'px'}))root.style.setProperty('--'+name,value);
 if(!renderer)return;
 renderer.setPixelRatio(Math.min(devicePixelRatio,C.camera.pixelRatioMax));renderer.setSize(w,h,false);camera.aspect=w/h;camera.setViewOffset(w,h,-(C.camera.centerX-.5)*w,0,w,h);camera.updateProjectionMatrix();composer.setPixelRatio(renderer.getPixelRatio());composer.setSize(w,h);
 uniforms.uViewportScale.value=h/C.referenceViewport.height;uniforms.uPixelRatio.value=renderer.getPixelRatio();
 diagnostics.layoutScale=s;diagnostics.canvas={width:w,height:h};diagnostics.particleViewportScale=uniforms.uViewportScale.value;diagnostics.pixelRatio=renderer.getPixelRatio();diagnostics.referencePointSize=C.referencePointSize;diagnostics.effectiveCssPointSize=C.referencePointSize*uniforms.uViewportScale.value;diagnostics.effectivePhysicalPointSize=diagnostics.effectiveCssPointSize*renderer.getPixelRatio();
 if(cloud&&interaction?.mode==='auto'&&!interaction.transition)positionCloud(uniforms.uTime.value);
 console.info('Viewport diagnostics',snapshot());
}
function projectedBounds(){
 if(!cloud||!modelBox)return null;
 cloud.updateMatrixWorld(true);let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
 for(let i=0;i<8;i++){corner.set(i&1?modelBox.max.x:modelBox.min.x,i&2?modelBox.max.y:modelBox.min.y,i&4?modelBox.max.z:modelBox.min.z);projected.copy(corner).applyMatrix4(cloud.matrixWorld).project(camera);let x=(projected.x*.5+.5)*innerWidth,y=(-projected.y*.5+.5)*innerHeight;minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y)}
 return {left:minX,top:minY,right:maxX,bottom:maxY,width:maxX-minX,height:maxY-minY};
}
function snapshot(){const b=$('catalogue').getBoundingClientRect(),body=$('body-reserve'),cs=getComputedStyle(body),mb=projectedBounds();return {...diagnostics,quality:quality?.snapshot(),gpu:renderer?.info.memory,drawCalls:renderer?.info.render.calls,time:uniforms.uTime.value,assembly:uniforms.uInteractive.value,positionCount:geometry?.attributes.position.count,geometryId:geometry?.uuid,interaction:interaction?.snapshot(),textBounds:{left:b.left,top:b.top,width:b.width,height:b.height},titleSize:parseFloat(getComputedStyle($('title')).fontSize),bodySize:parseFloat(cs.fontSize),bodyLines:Math.round(body.getBoundingClientRect().height/parseFloat(cs.lineHeight)),scroll:{width:root.scrollWidth,height:root.scrollHeight},modelScreenBounds:mb,safeGap:mb?mb.left-b.right:null,reducedMotion:reduced.matches}}
function textureReader(tex){
 if(!tex)return null;
 try{const image=tex.image,cv=document.createElement('canvas');cv.width=image.width;cv.height=image.height;const ctx=cv.getContext('2d',{willReadFrequently:true});ctx.drawImage(image,0,0);const data=ctx.getImageData(0,0,cv.width,cv.height).data;tex.updateMatrix();return {tex,data,w:cv.width,h:cv.height}}catch(e){console.warn('Texture fallback:',e);return null}
}
function pick(cdf,total,unit=Math.random()){let r=unit*total,lo=0,hi=cdf.length-1;while(lo<hi){let m=(lo+hi)>>1;if(cdf[m]<r)lo=m+1;else hi=m}return lo}
async function sample(gltf){
 diagnostics.samplingCalls++;
 sourceScene=gltf.scene;sourceScene.rotation.set(...C.modelRotation);sourceScene.updateMatrixWorld(true);
 const bbox=new THREE.Box3().setFromObject(sourceScene),size=bbox.getSize(new THREE.Vector3()),center=bbox.getCenter(new THREE.Vector3()),scale=C.camera.modelHeight/Math.max(size.x,size.y,size.z);
 if(!Number.isFinite(scale))throw Error('模型为空或包围盒无效');
 modelNormalization={center:center.clone(),scale,rotation:sourceScene.rotation.clone()};
 const meshes=[];sourceScene.traverse(o=>{if(o.isMesh&&o.geometry.attributes.position)meshes.push(o)});
 const tris=[],areaCDF=[],detailCDF=[],meshStats=[],va=new THREE.Vector3(),vb=new THREE.Vector3(),vc=new THREE.Vector3(),ab=new THREE.Vector3(),ac=new THREE.Vector3(),face=new THREE.Vector3(),na=new THREE.Vector3(),nb=new THREE.Vector3(),nc=new THREE.Vector3();
 let totalArea=0,totalDetail=0,uvCount=0,textureCount=0;
 for(const mesh of meshes){const g=mesh.geometry,pos=g.attributes.position,normal=g.attributes.normal,idx=g.index,uv=g.attributes.uv,colors=g.attributes.color,nmat=new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld),materials=Array.isArray(mesh.material)?mesh.material:[mesh.material],readers=materials.map(m=>textureReader(m.map));if(uv)uvCount++;textureCount+=readers.filter(Boolean).length;
 let meshArea=0,triCount=0;const count=idx?idx.count:pos.count;
 for(let k=0;k+2<count;k+=3){const a=idx?idx.getX(k):k,b=idx?idx.getX(k+1):k+1,c=idx?idx.getX(k+2):k+2;va.fromBufferAttribute(pos,a).applyMatrix4(mesh.matrixWorld);vb.fromBufferAttribute(pos,b).applyMatrix4(mesh.matrixWorld);vc.fromBufferAttribute(pos,c).applyMatrix4(mesh.matrixWorld);ab.subVectors(vb,va);ac.subVectors(vc,va);face.crossVectors(ab,ac);const area=face.length()*.5;if(area<1e-14)continue;face.normalize();let curvature=0;if(normal){na.fromBufferAttribute(normal,a).applyMatrix3(nmat).normalize();nb.fromBufferAttribute(normal,b).applyMatrix3(nmat).normalize();nc.fromBufferAttribute(normal,c).applyMatrix3(nmat).normalize();curvature=(3-na.dot(nb)-nb.dot(nc)-nc.dot(na))/3}
 const height=(va.y+vb.y+vc.y)/3;const anatomical=height>.88?1.7:height>.61&&height<.75?1.8:height<.24?1.45:1.1;const detail=(.22+Math.min(1,curvature*5))*anatomical,group=g.groups.find(gr=>k>=gr.start&&k<gr.start+gr.count),mi=group?.materialIndex||0;
 tris.push({mesh,matrix:mesh.matrixWorld.clone(),g,a,b,c,nmat,area,detail,material:materials[mi],reader:readers[mi]});totalArea+=area;totalDetail+=area*detail;areaCDF.push(totalArea);detailCDF.push(totalDetail);meshArea+=area;triCount++;
 }meshStats.push({name:mesh.name,triangles:triCount,surfaceArea:meshArea});}
 if(!tris.length||!totalArea)throw Error('模型没有可供采样的有效三角形');
 surfaceTriangles=tris;
 const N=C.particleCount,positions=new Float32Array(N*3),normals=new Float32Array(N*3),colors=new Float32Array(N*3),scatter=new Float32Array(N*3),seeds=new Float32Array(N),delays=new Float32Array(N),edges=new Float32Array(N),uvs=new Float32Array(N*2),col=new THREE.Color(),tempUV=new THREE.Vector2(),tmpColor=new THREE.Color();
 const themeColor=new THREE.Color(C.palette[0].color);
 for(let i=0;i<N;i++){
 const detail=i>=N*(1-C.detailSamplingRatio),t=tris[pick(detail?detailCDF:areaCDF,detail?totalDetail:totalArea,detail?Math.random():(i+Math.random())/(N*(1-C.detailSamplingRatio)))],{g,a,b,c}=t,pos=g.attributes.position,norm=g.attributes.normal,uv=g.attributes.uv;
 let r=Math.sqrt(Math.random()),s=Math.random(),wa=1-r,wb=r*(1-s),wc=r*s,j=i*3;
 va.fromBufferAttribute(pos,a);vb.fromBufferAttribute(pos,b);vc.fromBufferAttribute(pos,c);ab.copy(va).multiplyScalar(wa).addScaledVector(vb,wb).addScaledVector(vc,wc).applyMatrix4(t.mesh.matrixWorld).sub(center).multiplyScalar(scale);ab.toArray(positions,j);
 if(norm){na.fromBufferAttribute(norm,a);nb.fromBufferAttribute(norm,b);nc.fromBufferAttribute(norm,c);face.copy(na).multiplyScalar(wa).addScaledVector(nb,wb).addScaledVector(nc,wc).applyMatrix3(t.nmat).normalize()}else face.crossVectors(vb.sub(va),vc.sub(va)).applyMatrix3(t.nmat).normalize();face.toArray(normals,j);
 col.copy(themeColor);
 if(uv){tempUV.set(uv.getX(a)*wa+uv.getX(b)*wb+uv.getX(c)*wc,uv.getY(a)*wa+uv.getY(b)*wb+uv.getY(c)*wc);uvs[i*2]=tempUV.x;uvs[i*2+1]=tempUV.y}
 if(t.reader&&uv){sampleTexture(t.reader,tempUV,t.material,col)}
 else if(g.attributes.color){const ca=g.attributes.color;col.setRGB(ca.getX(a)*wa+ca.getX(b)*wb+ca.getX(c)*wc,ca.getY(a)*wa+ca.getY(b)*wb+ca.getY(c)*wc,ca.getZ(a)*wa+ca.getZ(b)*wb+ca.getZ(c)*wc)}else if(t.material?.color)col.copy(t.material.color);
 // Keep the sampled patina; provide enough low light to read recessed surfaces.
 col.lerp(tmpColor.setRGB(.13,.22,.18),.025);col.toArray(colors,j);
 const rand=Math.random();seeds[i]=rand;edges[i]=Math.min(1,t.detail*2);delays[i]=Math.max(0,Math.min(.8,((ab.y+1)/2)*.42+Math.random()*.28+(detail?.1:0)));
 scatter[j]=ab.x+face.x*(.12+rand*.45)+(Math.random()-.5)*.28;scatter[j+1]=ab.y+face.y*(.12+rand*.45)+(Math.random()-.5)*.3;scatter[j+2]=ab.z+face.z*(.12+rand*.45)+(Math.random()-.5)*.3;
 if(i%24000===0)await new Promise(requestAnimationFrame);
 }
 geometry=new THREE.BufferGeometry();for(const [name,arr,sz] of [['position',positions,3],['normal',normals,3],['color',colors,3],['aScatter',scatter,3],['aSeed',seeds,1],['aDelay',delays,1],['aEdge',edges,1],['uv',uvs,2]])geometry.setAttribute(name,new THREE.BufferAttribute(arr,sz));geometry.computeBoundingBox();modelBox=geometry.boundingBox.clone();
 Object.assign(diagnostics,{meshCount:meshes.length,triangleCount:tris.length,surfaceArea:totalArea,meshes:meshStats,originalBounds:{min:bbox.min.toArray(),max:bbox.max.toArray()},normalizedBounds:{min:modelBox.min.toArray(),max:modelBox.max.toArray()},uvMeshes:uvCount,readableBaseColorTextures:textureCount,dracoEnabled:gltf.parser.json.extensionsUsed?.includes('KHR_draco_mesh_compression')||false});
 console.info('Surface sampling complete:',{positionCount:geometry.attributes.position.count,...diagnostics});
}
const vertex=`
 uniform float uTime,uElapsed,uInteractive,uViewportScale,uPixelRatio,uPointSize,uDepthReference,uReduced,uBreathing,uEdgeBoost,uDetailBlend;
 uniform vec3 uDetailCenter,uDetailRadii;
 uniform vec2 uRise,uDissolve,uFade;
 attribute vec3 aScatter;attribute float aSeed,aDelay,aEdge;
 varying vec3 vColor;varying float vAlpha;
 void main(){
 float localMask=(1.-smoothstep(.66,1.,length((position-uDetailCenter)/uDetailRadii)))*uDetailBlend;
 float t=uTime,arrival=smoothstep(uRise.x+aDelay,uRise.y-.3+aDelay*.35,t);
 if(uReduced>.5)arrival=smoothstep(.08,.48,t);
 vec3 ground=vec3(position.x*2.3+(aSeed-.5)*1.7,-1.05+(aSeed-.5)*.08,position.z*2.+sin(aSeed*83.)*.3);
 vec3 p=mix(ground,position,arrival);
 float drift=sin(arrival*3.14159265)*(1.-uReduced);
 p.x+=sin(arrival*7.+aSeed*35.)*.065*drift;p.z+=cos(arrival*8.+aSeed*43.)*.09*drift;
 p+=normal*sin(uElapsed*1.7+aSeed*40.)*uBreathing*(1.-localMask)*arrival*(1.-uReduced);
 float endDelay=aDelay*.22+(1.-aEdge)*.15-(position.y+1.)*.08;
 float dissolve=smoothstep(uDissolve.x+endDelay,uDissolve.y+endDelay,t)*(1.-uReduced);
 p=mix(p,aScatter,dissolve);p.y-=dissolve*dissolve*.2;
 vec3 assembled=position+normal*sin(uElapsed*1.7+aSeed*40.)*uBreathing*(1.-localMask)*(1.-uReduced);
 p=mix(p,assembled,uInteractive);
 vec4 mv=modelViewMatrix*vec4(p,1.);gl_Position=projectionMatrix*mv;
 vec3 n=normalize(normalMatrix*normal);float rim=pow(1.-abs(dot(n,normalize(-mv.xyz))),1.5);
 float depthScale=clamp(pow(uDepthReference/max(.1,-mv.z),.32),.7,1.5);float edgeScale=1.+uEdgeBoost*max(rim,aEdge);
 gl_PointSize=mix(uPointSize*depthScale*edgeScale,.7,localMask)*uViewportScale*uPixelRatio;
 vColor=color;float shimmer=.91+.09*sin(uElapsed*2.+aSeed*71.);
 float light=.65+.7*max(dot(n,normalize(vec3(-.4,.7,1.))),0.);
 vColor*=mix(.94,1.06,aSeed)*shimmer*light*(1.+rim*.12);
 vAlpha=(1.-smoothstep(uFade.x+aSeed*.12,uFade.y+aSeed*.12,t))*smoothstep(0.,.18,t);
 vAlpha*=mix(.32,1.,arrival);
 vAlpha=mix(vAlpha,1.,uInteractive);vAlpha*=1.-localMask*.48;
 }
`;
const fragment=`
 uniform float uOpacity,uBrightness,uDepthCutoff;varying vec3 vColor;varying float vAlpha;
 void main(){float r=length(gl_PointCoord-.5)*2.;if(r>1.)discard;float alpha=(1.-smoothstep(.65,1.,r))*uOpacity*vAlpha;if(alpha<uDepthCutoff)discard;gl_FragColor=vec4(vColor*uBrightness,alpha);}
`;
function positionCloud(t){const m=reduced.matches?0:1;cloud.position.set((C.motion.slideIn*(1-smooth(.08,2.9,t))+C.motion.slideOut*smooth(7.6,9.4,t))*m,Math.sin(t*.65)*C.motion.float*m,0);cloud.rotation.y=(Math.sin((t-5.2)*.32)*C.motion.rotation)*m;}
function show(el,t,at,outOffset=0){const a=smooth(at,at+C.timeline.textDuration,t),b=smooth(C.timeline.textOut+outOffset,C.timeline.textOut+outOffset+C.timeline.textOutDuration,t);el.style.opacity=a*(1-b);el.style.transform=`translateY(${(1-a)*18*diagnostics.layoutScale+b*16*diagnostics.layoutScale}px)`}
function drawUI(t){
 const automatic=interaction?.mode==='auto',times=[0,.08,.15,.24,.35];
 for(let i=0;i<reveal.length;i++)automatic?show(reveal[i],t,C.timeline.textStart+times[i],i*.055):reveal[i].style.cssText='opacity:1;transform:none';
 for(const [el,at] of [[$('body-wrap'),C.timeline.typeStart],[$('exploration'),2.1]])automatic?show(el,t,at,.17):el.style.cssText='opacity:1;transform:none';
 const count=automatic?Math.floor(C.bodyZh.length*THREE.MathUtils.clamp((t-C.timeline.typeStart)/(C.timeline.typeEnd-C.timeline.typeStart),0,1)):C.bodyZh.length;
 if(count!==lastChars){$('body-text').textContent=C.bodyZh.slice(0,count);lastChars=count}
 $('cursor').style.display=automatic?'':'none';$('progress-fill').style.transform=`scaleX(${automatic?t/C.duration:1})`;$('progress').setAttribute('aria-valuenow',automatic?t.toFixed(1):'10');
 const state=interaction?.transition?C.interaction.movingStatus:interaction?.detail?C.interaction.detailStatus:interaction?.visible?C.interaction.readyStatus:automatic?'':C.interaction.movingStatus;
 if($('view-status').textContent!==state)$('view-status').textContent=state;
}
function modeChanged(mode,detail){
 $('runtime-diagnostics').dataset.qualityReady='false';
 quality?.focus(detail).catch(e=>{console.error(e);diagnostics.errors.push(String(e))});
 $('exhibition').dataset.mode=mode;$('exhibition').classList.toggle('has-detail',!!detail);
 $('index').textContent=`0${C.modes.findIndex(m=>m.id===mode)+1} / 03`;
 for(const button of $('modes').children)button.setAttribute('aria-pressed',String(button.dataset.mode===mode));
 for(const button of $('detail-menu').children)button.setAttribute('aria-pressed',String(button.dataset.detail===detail));
 $('detail-copy').hidden=!detail;
 if(detail){const d=C.details.find(d=>d.id===detail);$('detail-kicker').textContent=`DETAIL / ${d.number}`;$('detail-title').textContent=d.name;$('detail-description').textContent=d.description}
 $('hint-text').textContent=mode==='auto'?C.interaction.autoHint:detail?C.interaction.detailHint:C.interaction.freeHint;
 if(mode==='auto'){frozen=null;uniforms.uTime.value=0}
}
function render(now){
 if(disposed)return;const automatic=interaction.mode==='auto';
 if(automatic&&!interaction.transition)uniforms.uTime.value=frozen===null?((now-start)/1000)%C.duration:frozen;
 uniforms.uElapsed.value=now/1000;
 if(automatic&&!interaction.transition)positionCloud(uniforms.uTime.value);
 interaction.update(now);quality?.update(now,interaction);drawUI(uniforms.uTime.value);composer.render();frames++;
 if(now-frameStart>1500){diagnostics.fps=frames*1000/(now-frameStart);diagnostics.fpsSamples.push(diagnostics.fps);if(diagnostics.fpsSamples.length>80)diagnostics.fpsSamples.shift();frames=0;frameStart=now}
 if(automatic&&!interaction.transition){const cy=Math.floor((now-start)/(C.duration*1000));if(cy!==cycle){cycle=cy;diagnostics.cycle=cycle}}
 if(now-lastDiagnosticTime>750){$('runtime-diagnostics').textContent=JSON.stringify(snapshot());$('runtime-diagnostics').dataset.qualityReady=String(!!quality?.active&&quality.blend>.98);$('runtime-diagnostics').dataset.stable=String(!interaction.transition);lastDiagnosticTime=now}
 raf=requestAnimationFrame(render);
}
function resetClock(){frozen=null;start=performance.now();lastChars=-1;uniforms.uTime.value=0;cycle=-1}
function restart(){if(!diagnostics.ready)return;if(interaction.mode!=='auto'||interaction.transition)interaction.move('auto',null);else resetClock()}
$('restart').addEventListener('click',restart);$('return-overview').addEventListener('click',()=>interaction?.overview());
window.addEventListener('keydown',e=>{if((e.code==='Space'||e.code==='Enter')&&!e.repeat&&(e.target===document.body||e.target===$('stage'))){e.preventDefault();restart()}});
reduced.addEventListener('change',()=>uniforms.uReduced.value=reduced.matches?1:0);window.addEventListener('resize',layout);
window.exhibition={diagnostics:snapshot,seek(t){frozen=THREE.MathUtils.clamp(t,0,C.duration-.001);return snapshot()},play(){if(frozen!==null)start=performance.now()-frozen*1000;frozen=null},restart,setMode:m=>interaction?.setMode(m),detail:id=>interaction?.selectDetail(id),overview:()=>interaction?.overview(),get geometry(){return geometry},get controls(){return interaction?.controls}};
function dispose(){disposed=true;cancelAnimationFrame(raf);interaction?.dispose();quality?.dispose();environment?.dispose();geometry?.dispose();material?.dispose();depthMaterial?.dispose();composer?.dispose();renderer?.dispose();draco?.dispose();sourceScene?.traverse(o=>{o.geometry?.dispose();for(const m of (Array.isArray(o.material)?o.material:[o.material])){if(!m)continue;for(const v of Object.values(m))if(v?.isTexture)v.dispose();m.dispose()}})}
window.addEventListener('pagehide',dispose,{once:true});
async function main(){
 layout();$('status-text').textContent=C.labels.loading;
 renderer=new THREE.WebGLRenderer({canvas:$('stage'),antialias:false,alpha:true,preserveDrawingBuffer:true,powerPreference:'high-performance'});renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.setClearColor(0x000000,0);
 scene=new THREE.Scene();camera=new THREE.PerspectiveCamera(C.camera.fov,innerWidth/innerHeight,.01,100);camera.position.z=(C.camera.modelHeight/2)/(Math.tan(THREE.MathUtils.degToRad(C.camera.fov/2))*C.camera.screenHeight);camera.updateMatrixWorld();

 const target=new THREE.WebGLRenderTarget(innerWidth,innerHeight,{type:THREE.HalfFloatType,samples:4});composer=new EffectComposer(renderer,target);composer.addPass(new RenderPass(scene,camera));composer.addPass(new OutputPass());
 const pmrem=new THREE.PMREMGenerator(renderer),room=new RoomEnvironment();environment=pmrem.fromScene(room,.04);scene.environment=environment.texture;room.dispose();pmrem.dispose();scene.add(new THREE.HemisphereLight(0xd5e9df,0x494538,2.2));const key=new THREE.DirectionalLight(0xffe6bc,3);key.position.set(2,3,4);scene.add(key);const fill=new THREE.DirectionalLight(0xa8d8d0,1.5);fill.position.set(-3,1,-2);scene.add(fill);
 draco=new DRACOLoader();draco.setDecoderPath('./vendor/examples/jsm/libs/draco/gltf/');const loader=new GLTFLoader();loader.setDRACOLoader(draco);diagnostics.modelLoads++;const gltf=await loadExhibitionGLB(loader,C.modelPath);$('status-text').textContent=C.labels.sampling;await sample(gltf);
 // Fit the complete depth extent as well as height, keeping the crown and plinth inside the safe frame.
 camera.position.z+=(modelBox.max.z-modelBox.min.z)*.5;camera.updateMatrixWorld();uniforms.uDepthReference.value=camera.position.z;
 material=new THREE.ShaderMaterial({uniforms,vertexShader:vertex,fragmentShader:fragment,transparent:true,depthWrite:false,vertexColors:true,blending:THREE.NormalBlending});cloud=new THREE.Points(geometry,material);cloud.frustumCulled=false;cloud.renderOrder=2;
 // The exact same point geometry first writes depth only, preventing rear surfaces from bleeding through the hands/face.
 // No mesh substitute, additional samples or duplicated position buffers are created.
 depthMaterial=material.clone();depthMaterial.uniforms=uniforms;depthMaterial.transparent=false;depthMaterial.colorWrite=false;depthMaterial.depthWrite=true;
 const depthPoints=new THREE.Points(geometry,depthMaterial);depthPoints.frustumCulled=false;cloud.add(depthPoints);scene.add(cloud);
 quality=new DetailQuality({source:sourceScene,triangles:surfaceTriangles,normalization:modelNormalization,cloud,config:C,uniforms});
 diagnostics.ready=true;layout();$('status').classList.add('hidden');start=frameStart=performance.now();raf=requestAnimationFrame(render);
 interaction=new ExhibitionInteraction({camera,cloud,canvas:$('stage'),config:C,normalization:modelNormalization,uniforms,onChange:modeChanged,onAutoReady:resetClock});modeChanged('auto',null);
 for(const button of [...$('modes').children,...$('detail-menu').children])button.disabled=false;
 new PerformanceObserver(list=>{for(const e of list.getEntries())diagnostics.requests.push({name:e.name.split('/').pop(),duration:e.duration,transferSize:e.transferSize})}).observe({type:'resource',buffered:true});
}
main().catch(e=>{console.error(e);diagnostics.errors.push(String(e));$('status').classList.add('error');$('status-text').textContent=`${C.labels.error}：${e.message}。请确认通过本地 HTTP 服务器访问，且模型文件完整。`});

