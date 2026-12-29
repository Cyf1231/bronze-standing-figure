import * as THREE from 'three';

// Sample the GLB texture in its own UV transform and colour space, never a replacement image.
export function sampleTexture(reader, uv, material, out) {
  const {tex,data,w,h}=reader;tex.transformUv(uv);
  const x=THREE.MathUtils.clamp(uv.x*w-.5,0,w-1),y=THREE.MathUtils.clamp(uv.y*h-.5,0,h-1),x0=Math.floor(x),y0=Math.floor(y),x1=Math.min(x0+1,w-1),y1=Math.min(y0+1,h-1),fx=x-x0,fy=y-y0;
  const channel=k=>((data[(y0*w+x0)*4+k]*(1-fx)+data[(y0*w+x1)*4+k]*fx)*(1-fy)+(data[(y1*w+x0)*4+k]*(1-fx)+data[(y1*w+x1)*4+k]*fx)*fy)/255;
  out.setRGB(channel(0),channel(1),channel(2),tex.colorSpace===THREE.SRGBColorSpace?THREE.SRGBColorSpace:THREE.LinearSRGBColorSpace);
  if(material?.color)out.multiply(material.color);return out;
}

export class DetailQuality {
  constructor({source,triangles,normalization,cloud,config,uniforms}) {
    Object.assign(this,{source,triangles,normalization,cloud,config,uniforms});
    this.cache=new Map();this.active=null;this.request=0;this.builds=0;this.hits=0;this.blend=0;this.last=performance.now();this.materials=[];
    this.center=uniforms.uDetailCenter;this.radii=uniforms.uDetailRadii;this.inverse={value:new THREE.Matrix4()};
    this.surface=new THREE.Group();this.surface.scale.setScalar(normalization.scale);this.surface.position.copy(normalization.center).multiplyScalar(-normalization.scale);this.surface.add(source);cloud.add(this.surface);this.surface.visible=false;
    source.traverse(o=>{if(!o.isMesh)return;const original=Array.isArray(o.material)?o.material:[o.material];const clones=original.map(m=>{
      const copy=m.clone();copy.transparent=true;copy.depthWrite=true;copy.polygonOffset=true;copy.polygonOffsetFactor=1;copy.polygonOffsetUnits=1;copy.envMapIntensity=1.5;
      copy.onBeforeCompile=shader=>{
        shader.uniforms.uDetailBlend=uniforms.uDetailBlend;shader.uniforms.uDetailCenter=this.center;shader.uniforms.uDetailRadii=this.radii;shader.uniforms.uDetailInverse=this.inverse;
        shader.vertexShader='varying vec3 vDetailPosition;uniform mat4 uDetailInverse;\n'+shader.vertexShader;
        shader.vertexShader=shader.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\nvDetailPosition=(uDetailInverse*modelMatrix*vec4(transformed,1.)).xyz;');
        shader.fragmentShader='varying vec3 vDetailPosition;uniform float uDetailBlend;uniform vec3 uDetailCenter,uDetailRadii;\n'+shader.fragmentShader;
        shader.fragmentShader=shader.fragmentShader.replace('#include <alphatest_fragment>','float roi=length((vDetailPosition-uDetailCenter)/uDetailRadii);diffuseColor.a*=.96*uDetailBlend*(1.-smoothstep(.66,1.,roi));if(diffuseColor.a<.003)discard;\n#include <alphatest_fragment>');
      };copy.customProgramCacheKey=()=> 'original-glb-local-surface-v3';this.materials.push(copy);return copy;
    });o.userData.originalMaterials=original;o.material=Array.isArray(o.material)?clones:clones[0];o.renderOrder=1;});
    this.pointMaterial=new THREE.ShaderMaterial({transparent:true,depthWrite:false,vertexColors:true,uniforms:{uBlend:uniforms.uDetailBlend,uScale:uniforms.uViewportScale,uDpr:uniforms.uPixelRatio,uSize:{value:config.localQuality.pointSize}},vertexShader:`uniform float uBlend,uScale,uDpr,uSize;varying vec3 vColor;void main(){vec4 mv=modelViewMatrix*vec4(position+normal*.00035,1.);gl_Position=projectionMatrix*mv;gl_PointSize=uSize*uScale*uDpr;vColor=color;}`,fragmentShader:`uniform float uBlend;varying vec3 vColor;void main(){float r=length(gl_PointCoord-.5)*2.;if(r>1.)discard;gl_FragColor=vec4(vColor*1.65,(1.-smoothstep(.65,1.,r))*.72*uBlend);}`});
  }
  normalize(v){return v.sub(this.normalization.center).multiplyScalar(this.normalization.scale)}
  async focus(id){
    const token=++this.request;this.active=id;if(!id)return;this.blend=0;this.uniforms.uDetailBlend.value=0;this.surface.visible=false;
    for(const item of this.cache.values())item.points.visible=false;
    const d=this.config.details.find(d=>d.id===id);this.center.value.copy(new THREE.Vector3(...d.target).applyEuler(this.normalization.rotation));this.normalize(this.center.value);this.radii.value.set(...d.localRadii);
    let item=this.cache.get(id);
    if(item){this.cache.delete(id);this.cache.set(id,item);this.hits++;}
    else {
      item=await this.build(d,token);if(!item||token!==this.request){item?.geometry.dispose();return;}
      const points=new THREE.Points(item.geometry,this.pointMaterial);points.frustumCulled=false;points.renderOrder=3;points.visible=false;item.points=points;this.cloud.add(points);this.cache.set(id,item);this.builds++;
      while(this.cache.size>this.config.localQuality.cacheLimit){const oldest=this.cache.keys().next().value,old=this.cache.get(oldest);this.cloud.remove(old.points);old.geometry.dispose();this.cache.delete(oldest);}
    }
    if(token===this.request){item.points.visible=true;this.surface.visible=true;}
  }
  async build(d,token){
    const center=this.center.value.clone(),radii=this.radii.value.clone(),va=new THREE.Vector3(),vb=new THREE.Vector3(),vc=new THREE.Vector3(),p=new THREE.Vector3(),n=new THREE.Vector3(),uv=new THREE.Vector2(),col=new THREE.Color(),tmp=new THREE.Vector3();
    const candidates=[],cdf=[];let area=0;
    for(const t of this.triangles){const pos=t.g.attributes.position;const vertices=[va,vb,vc];for(let i=0;i<3;i++)this.normalize(vertices[i].fromBufferAttribute(pos,[t.a,t.b,t.c][i]).applyMatrix4(t.matrix));
      const min=new THREE.Vector3().copy(va).min(vb).min(vc),max=new THREE.Vector3().copy(va).max(vb).max(vc);let sq=0;for(const axis of ['x','y','z'])sq+=Math.pow(Math.max(min[axis]-center[axis],0,center[axis]-max[axis])/radii[axis],2);
      if(sq>1)continue;area+=t.area;candidates.push(t);cdf.push(area);
    }
    if(!candidates.length)throw Error('局部区域没有真实模型表面');
    const count=d.localCount,positions=new Float32Array(count*3),normals=new Float32Array(count*3),colors=new Float32Array(count*3);let accepted=0,attempts=0;
    while(accepted<count){
      if(token!==this.request)return null;
      let lo=0,hi=cdf.length-1,r=Math.random()*area;while(lo<hi){const m=(lo+hi)>>1;if(cdf[m]<r)lo=m+1;else hi=m;}
      const t=candidates[lo],{g,a,b,c}=t,pos=g.attributes.position,norm=g.attributes.normal,texuv=g.attributes.uv,s=Math.sqrt(Math.random()),q=Math.random(),wa=1-s,wb=s*(1-q),wc=s*q;
      va.fromBufferAttribute(pos,a);vb.fromBufferAttribute(pos,b);vc.fromBufferAttribute(pos,c);this.normalize(p.copy(va).multiplyScalar(wa).addScaledVector(vb,wb).addScaledVector(vc,wc).applyMatrix4(t.matrix));
      attempts++;if(tmp.copy(p).sub(center).divide(radii).lengthSq()>1)continue;
      if(norm)n.fromBufferAttribute(norm,a).multiplyScalar(wa).addScaledVector(tmp.fromBufferAttribute(norm,b),wb).addScaledVector(tmp.fromBufferAttribute(norm,c),wc).applyMatrix3(t.nmat).normalize();else n.crossVectors(vb.sub(va),vc.sub(va)).applyMatrix3(t.nmat).normalize();
      col.copy(t.material.color);if(t.reader&&texuv){uv.set(texuv.getX(a)*wa+texuv.getX(b)*wb+texuv.getX(c)*wc,texuv.getY(a)*wa+texuv.getY(b)*wb+texuv.getY(c)*wc);sampleTexture(t.reader,uv,t.material,col);}
      p.toArray(positions,accepted*3);n.toArray(normals,accepted*3);col.toArray(colors,accepted*3);accepted++;
      if(accepted%12000===0)await new Promise(requestAnimationFrame);
      if(attempts>count*100)throw Error('局部采样效率异常');
    }
    const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.BufferAttribute(positions,3));geometry.setAttribute('normal',new THREE.BufferAttribute(normals,3));geometry.setAttribute('color',new THREE.BufferAttribute(colors,3));geometry.computeBoundingSphere();return {geometry,count,bytes:positions.byteLength+normals.byteLength+colors.byteLength,candidateTriangles:candidates.length};
  }
  update(now,interaction){
    const dt=Math.min(.1,(now-this.last)/1000);this.last=now;const ready=this.active&&this.cache.has(this.active),progress=interaction.transition?(now-interaction.transition.start)/interaction.transition.duration:1,target=ready?THREE.MathUtils.smoothstep(progress,.35,.95):0;
    this.blend=THREE.MathUtils.damp(this.blend,target,9,dt);this.uniforms.uDetailBlend.value=this.blend;
    if(!this.active&&this.blend<.003){this.surface.visible=false;for(const x of this.cache.values())x.points.visible=false;}
    this.cloud.updateMatrixWorld(true);this.inverse.value.copy(this.cloud.matrixWorld).invert();
  }
  snapshot(){return {active:this.active,blend:this.blend,activePointCount:this.active?this.cache.get(this.active)?.count||0:0,cache:[...this.cache.entries()].map(([id,x])=>({id,count:x.count,bytes:x.bytes,triangles:x.candidateTriangles})),cacheBytes:[...this.cache.values()].reduce((s,x)=>s+x.bytes,0),builds:this.builds,cacheHits:this.hits,materialSource:'original GLB baseColor + normal + metalness/roughness',surfaceVisible:this.surface.visible};}
  dispose(){++this.request;for(const x of this.cache.values()){this.cloud.remove(x.points);x.geometry.dispose();}this.cache.clear();this.pointMaterial.dispose();for(const m of this.materials)m.dispose();this.source.traverse(o=>{if(o.userData.originalMaterials)o.material=Array.isArray(o.material)?o.userData.originalMaterials:o.userData.originalMaterials[0];});}
}
