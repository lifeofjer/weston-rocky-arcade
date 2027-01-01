import * as T from 'three';
import {group,tex,wheel,person,mat,mesh,bar,white,bake} from './vegas-24-models.js';
import {smooth,clamp} from './vegas-24-kit.js';
import {flightPose} from './vegas-24-incidents.js';
import {crumple} from './vegas-24-damage.js';

function parachute(actor) {
  const g=group(actor),silk=mat(0xff3636);
  for(let i=0;i<12;i++) {
    const a=i*Math.PI/6;
    const sail=mesh(g,new T.SphereGeometry(1.36,5,6,a,Math.PI/6,0,Math.PI/2),
      i%2?silk:white,0,3.22,0);
    sail.scale.y=.64;
    const x=-Math.cos(a),z=Math.sin(a);
    bar(g,white,[x*.31,1.21,z*.17],[x*1.36,3.22,z*1.36],.014);
  }
  return bake(g);
}

// Created only for retired cars. Debris and the driver stay at the wall,
// even when the empty car flies away or another yellow begins.
export function rescue(parent,color) {
  const pi=Math.PI;
  const g=group(parent),actor=person(g,0xff7324),loose=wheel(g,0,0,0);
  const blast=group(parent),trail=group(parent);
  const chute=parachute(actor);
  let detach;
  const coal=mat(0x363441,.66,.3,{side:T.DoubleSide});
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
    particles.frustumCulled=false;blast.add(particles);
    particles.renderOrder=hot?3:1;
    return {particles,coords,colors};
  }
  const smoke=cloud(42,3.04,false),fire=cloud(47,2.21,true),sparks=cloud(108,.16,true);
  const embers=cloud(64,.94,true);
  trail.add(embers.particles);
  // Lightweight paint chips remain on the shoulder after the yellow clears.
  const bits=new T.InstancedMesh(new T.BoxGeometry(.144,.095,.324),white,18);
  for(let i=0;i<bits.count;i++)bits.setColorAt(i,new T.Color([color,0x181823,0x586275][i%3]));
  bits.boundingSphere=new T.Sphere(new T.Vector3(),9);
  const dummy=new T.Object3D();parent.add(bits);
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
  blast.add(flash);flash.frustumCulled=false;
  const focus=new T.Vector3(),follow=new T.Vector3(),up=new T.Vector3(0,1,0);
  const cam=new T.PerspectiveCamera(45,1,.1,1200);
  function animate(r,model,car,pose) {
    g.visible=blast.visible=trail.visible=!!model;
    if(!model)return;
    const a=car.crash,t=r.elapsed-a.hit;
    const pop=a.kind==='puncture',boom=a.kind==='explosion',side=-Math.sign(a.wall);
    const {shell,wheels,shade}=model.userData;
    const base=pose(car.dist,car.lane);
    g.position.set(base.x,base.y+.029,base.z);
    g.rotation.set(0,base.yaw,base.bank,'YXZ');
    const flight=a.flight&&t>=0&&flightPose(a,r.elapsed,pose);
    const landed=flight&&r.elapsed>=a.flight.land;
    if(boom&&t>=0) {
      for(const part of shell.children) {
        if(part.material!==coal){
          part.userData.original=part.material;
          part.material=coal;
        }
      }
      wheels[3].visible=false;
    } else if(t>=0) {
      detach??=crumple(model,car,g);
      detach(t);
    }
    trail.visible=!!flight&&flight.u>0&&!landed;
    if(flight&&flight.u>0) {
      const {x,y,z,bank,yaw,u}=flight;
      model.position.set(x,y+.029,z);
      model.rotation.set(2*pi*u,yaw+car.spin+side*4*pi*u,bank+side*2*pi*u,'YXZ');
      shade.visible=landed;
      if(trail.visible) {
        for(let i=0;i<embers.coords.count;i++) {
          const w=i/embers.coords.count;
          const p=flightPose(a,r.elapsed-w*.51,pose);
          embers.coords.setXYZ(i,p.x+Math.cos(i*37)*w,p.y+.48+Math.sin(i*7)*w,p.z+w*Math.sin(i*63));
          embers.colors.setXYZ(i,1-w,.34*(1-w)**2,.026*(1-w));
        }
        embers.coords.needsUpdate=embers.colors.needsUpdate=true;
      }
    }
    const exit=a.start===a.hit?.75:.21;
    const climb=smooth(exit,exit+.88,t);
    actor.visible=boom?t>=0:t>exit;
    // Explosions always reveal an empty cockpit and a safe, waving driver.
    const height=flight?4.2*smooth(0,.58,t)*smooth(4.25,.6,t):0;
    actor.userData.shade.visible=!height;
    chute.visible=height>.08;
    chute.scale.setScalar(smooth(.08,.8,height));
    actor.position.set(side*(boom?3.25:2.56*climb),boom?height:.91*Math.sin(climb*pi),boom?-1.24:-1.4*climb);
    actor.rotation.y=side*.55;
    actor.scale.y=boom?1:.43+climb*.57;
    actor.userData.move(t,boom?0:1-climb);
    actor.userData.wave(t);
    loose.visible=boom&&t>=0;
    loose.scale.x=1.6;
    loose.position.set(side*(.67+Math.min(4.9,t*4.4)),.43+Math.max(0,t*(9.4-6.6*t)),1.4-t*.21);
    loose.rotation.set(-t*14,-1.21+t*.24,.28*Math.sin(t*7),'YZX');
    bits.visible=t>=0;
    if(bits.visible){
      bits.position.copy(g.position);bits.quaternion.copy(g.quaternion);
      const age=Math.min(2,t);
      for(let i=0;i<bits.count;i++){
        dummy.position.set(side*age*(1.21+.93*Math.sin(i*27)),.034+Math.max(0,age*(4+3*Math.cos(i)-age*6)),age*Math.cos(71*i)*3);
        dummy.scale.set(.7+i%3*.3,.55,i%3===0?1.57:.8);
        const tumble=age*smooth(1.36,.72,age);
        dummy.rotation.set(tumble*i,i,tumble*4);dummy.updateMatrix();bits.setMatrixAt(i,dummy.matrix);
      }
      bits.instanceMatrix.needsUpdate=true;
      dummy.scale.setScalar(1);
    }
    // Reuse the fireball buffers for a second, smaller landing puff.
    blast.position.copy(landed?model.position:g.position);
    blast.rotation.set(0,base.yaw,landed?0:base.bank,'YXZ');
    blast.scale.setScalar(landed?.62:1);
    if(!boom&&t>=0) {
      // Steam from the hood of a stock car or the engine behind the rocket seat.
      blast.position.set(a.impact.side*.31,.16,car.rocket?.96:-1.43)
        .applyQuaternion(model.quaternion).add(model.position);
    }
    burst(landed?(r.elapsed-a.flight.land)*1.33:t,boom,pop,side);

    // The road-side camera follows the flight, then cuts back to the wave.
    const dist=boom?11:8.2;
    cam.position.set(side*dist*.64,flight?4.95:3.44,dist*.76).applyQuaternion(g.quaternion).add(g.position);
    focus.set(side*(boom?1.34:.7),flight?3.3:boom?2.15:1.04,0).applyQuaternion(g.quaternion).add(g.position);
    if(flight&&flight.u>0&&r.elapsed<a.flight.land+1.72){
      const blend=smooth(0,.16,flight.u);
      follow.set(-Math.sign(a.flight.lane)*6,4.1,9.4).applyAxisAngle(up,flight.yaw).add(model.position);
      cam.position.lerp(follow,blend);
      focus.lerp(model.position,blend);
      focus.y+=blend*(landed?1.3:.84);
    } else if(flight&&landed) {
      focus.copy(actor.position).applyQuaternion(g.quaternion).add(g.position);
      focus.y+=1.15;
      cam.position.set(side*5.2,2.5,5).applyQuaternion(g.quaternion).add(g.position);
    }
    cam.lookAt(focus);
    return cam;
  }
  function burst(t,boom,pop,side) {
    const age=clamp(t,0,2);
    dummy.rotation.set(0,0,0);
    smoke.particles.material.size=boom?3.04*blast.scale.x:1.24;
    fire.particles.material.size=2.21*blast.scale.x;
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
    for(const fx of [smoke,fire,sparks]){
      const flame=fx===fire,spark=fx===sparks;
      fx.particles.visible=flame?boom&&t>=0&&t<1.66:spark?t<1.31&&(t>=0||pop):t>=0;
      if(!fx.particles.visible)continue;
      fx.particles.material.opacity=flame?smooth(1.66,.43,t):spark?smooth(1.31,.31,t):(boom?.56:.36)*smooth(6.6,.48,t);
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
          if(boom)fx.coords.setXYZ(i,x-side*.74,.74+u*4+age*1.29,z-.62);
          else fx.coords.setXYZ(i,x*.38,.67+u*3.2,z*.38);
          const v=(boom?.049:.52)+.15*u;
          fx.colors.setXYZ(i,v,v,v*1.19);
        }
      }
      fx.coords.needsUpdate=fx.colors.needsUpdate=true;
    }
  }
  return {animate,actor,chute,flash,smoke:smoke.particles,bits};
}
