import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

// Separate enter/exit angles make the front-angle decision hysteretic.
export function frontGate(previous, horizontal, vertical, options) {
  const limits = previous ? options.frontExit : options.frontEnter;
  return Math.abs(horizontal) <= limits.horizontal && Math.abs(vertical) <= limits.vertical;
}

export class ExhibitionInteraction {
  constructor({ camera, cloud, canvas, config, normalization, uniforms, onChange, onAutoReady }) {
    this.camera=camera;this.cloud=cloud;this.C=config;this.I=config.interaction;this.uniforms=uniforms;
    this.onChange=onChange;this.onAutoReady=onAutoReady;this.mode='auto';this.detail=null;this.transition=null;
    this.dragging=false;this.front=false;this.visible=false;this.lastMotion=performance.now();this.lastUpdate=performance.now();
    this.frontDirection=new THREE.Vector3(...this.I.frontDirection).applyEuler(normalization.rotation).normalize();
    this.up=new THREE.Vector3(...this.I.upDirection).applyEuler(normalization.rotation).normalize();
    this.right=new THREE.Vector3().crossVectors(this.up,this.frontDirection).normalize();
    this.normalize = xyz => new THREE.Vector3(...xyz).applyEuler(normalization.rotation).sub(normalization.center).multiplyScalar(normalization.scale);
    this.anchors=config.details.map(d=>this.normalize(d.anchor));this.targets=config.details.map(d=>this.normalize(d.target));
    this.overviewDistance=camera.position.length();
    this.controls=new OrbitControls(camera,canvas);const ctl=this.controls;
    ctl.target.set(...this.I.overviewTarget);ctl.enabled=false;ctl.enableDamping=true;ctl.dampingFactor=this.I.dampingFactor;ctl.enablePan=false;
    ctl.rotateSpeed=this.I.rotateSpeed;ctl.zoomSpeed=this.I.zoomSpeed;ctl.minDistance=this.I.minDistance;ctl.maxDistance=this.I.maxDistance;
    [ctl.minAzimuthAngle,ctl.maxAzimuthAngle]=this.I.horizontalRange;[ctl.minPolarAngle,ctl.maxPolarAngle]=this.I.verticalRange;
    ctl.addEventListener('start',()=>{this.dragging=true;this.lastMotion=performance.now();this.setVisible(false);document.getElementById('exhibition').classList.add('dragging')});
    ctl.addEventListener('end',()=>{this.dragging=false;this.lastMotion=performance.now();document.getElementById('exhibition').classList.remove('dragging')});
    this.previousPosition=camera.position.clone();this.previousQuaternion=camera.quaternion.clone();this.direction=new THREE.Vector3();this.worldPoint=new THREE.Vector3();this.ndc=new THREE.Vector3();
    this.hotspotRoot=document.getElementById('hotspots');this.hotspotRoot.inert=true;this.hotspotRoot.setAttribute('aria-hidden','true');
    this.hotspots=config.details.map((d,i)=>this.createHotspot(d,i));
  }
  createHotspot(detail,index) {
    const ns='http://www.w3.org/2000/svg',node=document.createElement('div');node.className='hotspot';node.dataset.detail=detail.id;
    const svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 180 85');svg.setAttribute('aria-hidden','true');
    const line=document.createElementNS(ns,'path'),[x,y]=detail.labelOffset;line.setAttribute('d',`M0 0 L${x*.65} ${y} L${x} ${y}`);svg.append(line);node.append(svg);
    for(const kind of ['anchor','label']){const button=document.createElement('button');button.type='button';button.className=kind;button.disabled=true;button.tabIndex=-1;button.setAttribute('aria-label',`探索${detail.name}`);
      if(kind==='label'){button.textContent=detail.name;button.style.left=`calc(${x}px * var(--layout-scale))`;button.style.top=`calc(${y}px * var(--layout-scale))`}
      button.addEventListener('click',()=>{this.selectDetail(detail.id);document.getElementById('return-overview').focus({preventScroll:true})});node.append(button)}
    this.hotspotRoot.append(node);return node;
  }
  setVisible(value) {
    if(this.visible===value)return;this.visible=value;this.hotspotRoot.classList.toggle('visible',value);
    // Remove hidden markers from keyboard navigation and hit testing immediately, even during the fade.
    if(!value&&this.hotspotRoot.contains(document.activeElement))document.getElementById('return-overview').focus({preventScroll:true});
    this.hotspotRoot.inert=!value;this.hotspotRoot.setAttribute('aria-hidden',String(!value));
    for(const node of this.hotspots)for(const button of node.querySelectorAll('button')){button.disabled=!value;button.tabIndex=value?0:-1}
  }
  setMode(mode) {
    if(!this.C.modes.some(m=>m.id===mode))return;
    if(this.mode===mode&&!this.detail)return;
    this.move(mode,null);
  }
  selectDetail(id) {const index=this.C.details.findIndex(d=>d.id===id);if(index<0)return;if(this.detail===id&&this.transition)return;this.move('explore',id)}
  overview() {this.move(this.mode==='auto'?'explore':this.mode,null)}
  move(mode,detail) {
    const ctl=this.controls;ctl.enabled=false;ctl.enableDamping=false;
    // Clear damping without clamping a partly completed transition to its previous distance limits.
    ctl.minDistance=0;ctl.maxDistance=Infinity;ctl.update();this.setVisible(false);this.dragging=false;document.getElementById('exhibition').classList.remove('dragging');
    this.mode=mode;this.detail=detail;const index=this.C.details.findIndex(d=>d.id===detail),target=index<0?new THREE.Vector3(...this.I.overviewTarget):this.targets[index].clone();
    const distance=index<0?this.overviewDistance:this.C.details[index].distance;
    const endPosition=target.clone().addScaledVector(this.frontDirection,distance);
    const auto=mode==='auto',motion=this.uniforms.uReduced.value>.5?0:1,endCloud=auto?new THREE.Vector3(this.C.motion.slideIn*motion,0,0):new THREE.Vector3();
    const autoAngle=Math.sin(-5.2*.32)*this.C.motion.rotation*motion;
    this.transition={start:performance.now(),duration:this.I.transitionDuration*1000,position:this.camera.position.clone(),target:ctl.target.clone(),endPosition,endTarget:target,cloudPosition:this.cloud.position.clone(),endCloud,quaternion:this.cloud.quaternion.clone(),endQuaternion:new THREE.Quaternion().setFromEuler(new THREE.Euler(0,auto?autoAngle:0,0)),assembly:this.uniforms.uInteractive.value,endAssembly:auto?0:1};
    ctl.minDistance=detail?this.I.minDetailDistance:this.I.minDistance;ctl.maxDistance=detail?this.I.maxDetailDistance:this.I.maxDistance;
    this.front=false;this.lastMotion=performance.now();this.onChange(mode,detail);
  }
  update(now) {
    if(this.transition){const tr=this.transition,u=THREE.MathUtils.clamp((now-tr.start)/tr.duration,0,1),s=u*u*(3-2*u);
      this.camera.position.lerpVectors(tr.position,tr.endPosition,s);this.controls.target.lerpVectors(tr.target,tr.endTarget,s);this.camera.lookAt(this.controls.target);
      this.cloud.position.lerpVectors(tr.cloudPosition,tr.endCloud,s);this.cloud.quaternion.slerpQuaternions(tr.quaternion,tr.endQuaternion,s);this.uniforms.uInteractive.value=THREE.MathUtils.lerp(tr.assembly,tr.endAssembly,s);
      this.lastMotion=now;this.setVisible(false);
      if(u>=1){this.transition=null;this.controls.update();this.controls.enableDamping=true;this.controls.enabled=this.mode!=='auto';if(this.mode==='auto')this.onAutoReady()}
    }else if(this.mode!=='auto'){this.controls.update();
      const dt=Math.max((now-this.lastUpdate)/1000,.001),speed=this.camera.position.distanceTo(this.previousPosition)/dt,angular=2*Math.acos(Math.min(1,Math.abs(this.camera.quaternion.dot(this.previousQuaternion))))/dt;
      if(speed>this.I.linearSpeedThreshold||angular>this.I.angularSpeedThreshold)this.lastMotion=now;
      this.direction.subVectors(this.camera.position,this.controls.target).normalize();
      const h=THREE.MathUtils.radToDeg(Math.atan2(this.direction.dot(this.right),this.direction.dot(this.frontDirection))),v=THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(this.direction.dot(this.up),-1,1)));
      this.angles={horizontal:h,vertical:v};this.front=frontGate(this.front,h,v,this.I);
      this.setVisible(this.front&&!this.dragging&&!this.detail&&now-this.lastMotion>this.I.stableDelay*1000);
    }else this.setVisible(false);
    this.previousPosition.copy(this.camera.position);this.previousQuaternion.copy(this.camera.quaternion);this.lastUpdate=now;
    if(this.visible){this.cloud.updateMatrixWorld(true);this.camera.updateMatrixWorld();for(let i=0;i<this.hotspots.length;i++){
      this.worldPoint.copy(this.anchors[i]).applyMatrix4(this.cloud.matrixWorld);this.ndc.copy(this.worldPoint).project(this.camera);
      const x=(this.ndc.x*.5+.5)*innerWidth,y=(-this.ndc.y*.5+.5)*innerHeight,valid=this.ndc.z>-1&&this.ndc.z<1&&x>0&&x<innerWidth&&y>0&&y<innerHeight;
      this.hotspots[i].style.transform=`translate(${x}px,${y}px)`;this.hotspots[i].hidden=!valid;
    }}
  }
  snapshot(){return {mode:this.mode,detail:this.detail,transitioning:!!this.transition,controlsEnabled:this.controls.enabled,dragging:this.dragging,hotspotsVisible:this.visible,front:this.front,angles:this.angles,cameraPosition:this.camera.position.toArray(),cameraTarget:this.controls.target.toArray(),distance:this.camera.position.distanceTo(this.controls.target),frontDirection:this.frontDirection.toArray(),anchors:this.anchors.map(v=>v.toArray())}}
  dispose(){this.controls.dispose();this.hotspotRoot.replaceChildren()}
}
