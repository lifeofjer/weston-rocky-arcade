import * as T from 'three';
import {group,tex,wheel,person,mat,rubber} from './vegas-24-models.js';
import {smooth,clamp} from './vegas-24-kit.js';

// One yellow zone at a time. Reuse the actor and all particle buffers.
export function rescue(parent) {
  const pi=Math.PI;
  const g=group(parent),actor=person(g,0xff7324),loose=wheel(g,0,0,0);
  const coal=mat(0x20202a,.94,.04);
  const flare=tex(64,64,c=>{
    const d=c.createRadialGradient(32,32,2,32,32,32);
    d.addColorStop(0,'#fff');d.addColorStop(.49,'#ffffffc9');d.addColorStop(1,'#ffffff00');
    c.fillStyle=d;c.fillRect(0,0,64,64);
  });
  function cloud(count,size,hot) {
    const geo=new T.BufferGeometry();
    const coords=new T.BufferAttribute(new Float32Array(count*3),3);
    const colors=new T.BufferAttribute(new Float32Array(count*3),3);
    geo.setAttribute('position',coords);geo.setAttribute('color',colors);
    const particles=new T.Points(geo,new T.PointsMaterial({size,map:flare,vertexColors:true,
      toneMapped:false,transparent:true,depthWrite:false,blending:hot?T.AdditiveBlending:T.NormalBlending}));
    particles.frustumCulled=false;g.add(particles);
    particles.renderOrder=hot?3:1;
    return {particles,coords,colors};
  }
  const smoke=cloud(42,3.04,false),fire=cloud(47,2.21,true),sparks=cloud(108,.16,true);
  const bits=new T.InstancedMesh(new T.BoxGeometry(.144,.117,.324),rubber,18);
  const dummy=new T.Object3D();bits.frustumCulled=false;g.add(bits);
  // Overlapping lobes share a hot core, with orange, cooler edges.
  const heat=new T.ShaderMaterial({
    vertexShader:`varying float rim;
      void main(){
        rim=abs((normalMatrix*mat3(instanceMatrix)*normal).z);
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
      }`,
    fragmentShader:`varying float rim;
      void main(){
        float v=clamp(rim*1.45,0.,1.);
        gl_FragColor=vec4(1.,.07+v*v*.88,.01+.3*pow(v,5.),1.);
        #include <colorspace_fragment>
      }`
  });
  const flash=new T.InstancedMesh(new T.SphereGeometry(1,18,14),heat,16);
  g.add(flash);flash.frustumCulled=false;
  const focus=new T.Vector3(),cam=new T.PerspectiveCamera(45,1,.1,1200);
  function animate(r,model,car) {
    g.visible=!!model;
    if(!model)return;
    const a=car.crash,t=r.elapsed-a.hit;
    const pop=a.kind==='puncture',boom=a.kind==='explosion',side=-Math.sign(a.wall);
    g.position.copy(model.position);
    g.rotation.set(0,model.rotation.y-(car.spin||0),model.rotation.z,'YXZ');
    if(boom&&t>=0) {
      for(const part of model.userData.shell.children) {
        if(part.material!==coal){
          part.userData.original=part.material;
          part.material=coal;
        }
      }
      model.userData.wheels[3].visible=false;
    }
    const exit=a.start===a.hit?.75:.21;
    const climb=smooth(exit,exit+.88,t);
    actor.visible=t>exit;
    actor.position.set(side*2.39*climb,.91*Math.sin(climb*Math.PI),climb*.25);
    actor.rotation.y=side*.44;
    actor.scale.y=.43+climb*.57;
    actor.userData.move(t,1-climb);
    actor.userData.wave(t*climb);
    loose.visible=boom&&t>=0;
    loose.scale.x=1.6;
    loose.position.set(side*(.67+Math.min(4.9,t*4.4)),.43+Math.max(0,t*(9.4-6.6*t)),.35-t*.4);
    loose.rotation.set(-t*14,-1.21+t*.24,.28*Math.sin(t*7),'YZX');
    const age=clamp(t,0,2);
    flash.visible=boom&&t>=0&&t<1.22;
    if(flash.visible){
      const spread=Math.sin(pi*age/1.22);
      for(let i=0;i<flash.count;i++){
        const angle=i*2.4;
        const size=(.43+.46*spread)*(.82+.23*Math.sin(i*9))*smooth(1.22,.83,t);
        dummy.position.set(Math.cos(angle)*spread*1.12,1+age*1.53+i%4*.42,Math.sin(angle)*spread-.74);
        dummy.scale.setScalar(size);dummy.updateMatrix();flash.setMatrixAt(i,dummy.matrix);
      }
      flash.instanceMatrix.needsUpdate=true;
      dummy.scale.setScalar(1);
    }
    bits.visible=t>=0;
    if(bits.visible){
      for(let i=0;i<bits.count;i++){
        dummy.position.set(side*age*(1.66+Math.sin(i*27)),.11+Math.max(0,age*(4+3*Math.cos(i)-age*6)),age*Math.cos(71*i)*3);
        dummy.rotation.set(age*i,i,age*4);dummy.updateMatrix();bits.setMatrixAt(i,dummy.matrix);
      }
      bits.instanceMatrix.needsUpdate=true;
    }
    for(const fx of [smoke,fire,sparks]){
      const flame=fx===fire,spark=fx===sparks;
      fx.particles.visible=flame?boom&&t>=0&&t<1.66:spark?t<1.31&&(t>=0||pop):t>=0;
      if(!fx.particles.visible)continue;
      fx.particles.material.opacity=flame?smooth(1.66,.43,t):spark?smooth(1.31,.31,t):.56*smooth(5.4,.48,t);
      for(let i=0;i<fx.coords.count;i++){
        const u=((t+2)*(spark?2.2:.84)+i*.371)%1;
        const w=(spark?5.7:flame?2.04:1.82)*u;
        const x=Math.sin(i*61)*w,z=Math.cos(i*61)*w;
        if(spark){
          fx.coords.setXYZ(i,x,.14+u*(1-u)*(2+i%8),t<0?1.45+u*5:z);
          fx.colors.setXYZ(i,1,.39+u*.6,.08);
        } else if(flame){
          fx.coords.setXYZ(i,x,1.28+age*1.06+u*(1.1+i%3),z-.66);
          fx.colors.setXYZ(i,1.34-u*.41,.48*(1-u)**2,.012);
        } else {
          fx.coords.setXYZ(i,x-side*.74,.74+u*4+age*1.29,z-.62);
          const v=(boom?.049:.27)+.15*u;
          fx.colors.setXYZ(i,v,v,v*1.19);
        }
      }
      fx.coords.needsUpdate=fx.colors.needsUpdate=true;
    }
    // Keep both the fireball and the driver in frame, from the road side.
    const dist=boom?11:8.6;
    cam.position.set(side*dist*.55,3.87,dist*.8).applyQuaternion(g.quaternion).add(g.position);
    focus.set(side*(boom?1.34:.65),boom?2.15:1.09,0).applyQuaternion(g.quaternion).add(g.position);
    cam.lookAt(focus);
    return cam;
  }
  return {animate};
}
