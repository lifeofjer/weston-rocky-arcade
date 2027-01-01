// One-way changes to this car's baked, car-local geometry on retirement.
// Local +X is right and -Z is the nose. Never edit the shared box/wheel meshes.
import * as T from 'three';
import {mesh,mat,tex,red,light} from './vegas-24-models.js';
import {clamp,smooth} from './vegas-24-kit.js';

function tornPanel(shell,car,side,end) {
  // Cracked paint over bare metal. The top stays pinned under the wheel arch,
  // the ragged lower edge folds away from the body.
  const map=tex(256,128,(ctx,w,h)=>{
    ctx.fillStyle=car.color;ctx.fillRect(0,0,w,h);
    const soot=ctx.createRadialGradient(178,66,9,178,66,131);
    soot.addColorStop(0,'#16121b');soot.addColorStop(.56,'#2a2023ad');soot.addColorStop(1,'#35221d00');
    ctx.fillStyle=soot;ctx.fillRect(0,0,w,h);
    for(let i=0;i<60;i++){
      ctx.fillStyle=['#e0e8efa6','#16151deb','#747580b0'][i%3];
      ctx.fillRect(80+71*Math.sin(i*36),14+i*37%105,12+i*23%100,i%5===0?4:1);
    }
    ctx.lineJoin='bevel';
    for(const [width,color] of [[10,'#c4c9ce'],[6,'#10111c']]){
      ctx.lineWidth=width;ctx.strokeStyle=color;
      ctx.beginPath();ctx.moveTo(112,0);ctx.lineTo(151,40);ctx.lineTo(115,53);
      ctx.lineTo(161,77);ctx.lineTo(137,88);ctx.lineTo(178,128);
      ctx.moveTo(151,40);ctx.lineTo(186,51);ctx.lineTo(208,33);ctx.stroke();
    }
  });
  const geo=new T.PlaneGeometry(1,1,8,2),p=geo.attributes.position;
  for(let i=0;i<p.count;i++){
    const u=p.getX(i)+.5,v=.5-p.getY(i);
    const x=(car.rocket?.58:.96)+v*(.14+.31*u)+.055*Math.sin(u*16);
    const y=(car.rocket?.57:.77)-.12*u-v*(car.rocket?.31:.49)+.045*Math.cos(i*3);
    p.setXYZ(i,side*x,y,end*(.38+u*1.11));
  }
  geo.computeVertexNormals();
  mesh(shell,geo.toNonIndexed(),mat(0xffffff,.74,.19,{map,side:T.DoubleSide}));
}

export function crumple(model,car,debris) {
  const {shell,wheels,paint,frontLip,spoiler}=model.userData;
  const {side,end,x=side*.91,z=end*1.85}=car.crash.impact;
  // The bake expands triangles. Give coincident vertices identical offsets so
  // the fender creases without opening holes at seams or splitting its decals.
  for(const part of shell.children) {
    if(part===frontLip||part===spoiler)continue;
    const geo=part.geometry,p=geo.attributes.position;
    const colors=part.material===paint?new Float32Array(p.count*3).fill(1):null;
    const lamp=part.material===red||part.material===light;
    for(let i=0;i<p.count;i++){
      const px=p.getX(i),py=p.getY(i),pz=p.getZ(i);
      // Extinguish the broken LED by collapsing just its triangles into the housing.
      if(lamp&&px*side>0&&pz*end>0){
        p.setXYZ(i,side*.5,.4,end*1.9);continue;
      }
      const d=Math.hypot((px-x)*.92,(pz-z)*.66,(py-.49)*1.15);
      const dent=smooth(1.12,.14,d);
      const corner=smooth(-.2,.85,px*side)*smooth(.72,2.12,pz*end);
      const amount=Math.max(dent,corner*.77);
      if(!amount)continue;
      const fold=Math.sin(pz*17+py*7+px*6)*.074+Math.cos(pz*9-px*13)*.058;
      p.setXYZ(i,px-side*amount*(.26+fold),
        Math.max(.075,py+amount*(fold*1.36+.09*Math.cos(px*7))),
        pz-end*amount*(.32+fold));
      if(colors)colors.fill(1-.88*amount,i*3,i*3+3);
    }
    if(colors){
      geo.setAttribute('color',new T.BufferAttribute(colors,3));
      paint.vertexColors=true;paint.needsUpdate=true;
    }
    p.needsUpdate=true;geo.computeVertexNormals();geo.computeBoundingSphere();
  }
  tornPanel(shell,car,side,end);
  const tire=wheels.find(w=>w.position.x*side>0&&w.position.z*end>0);
  tire.position.x+=side*.18;
  tire.position.z-=end*.18;
  tire.rotation.order='YZX';
  tire.rotation.z=side*.75;
  tire.rotation.y=side*end*.43;
  const loose=end>0?spoiler:frontLip;
  debris.add(loose);
  const from=loose.position.clone();
  return t=>{
    const u=clamp(t/1.18,0,1);
    loose.position.set(-Math.sign(car.crash.wall)*u*3.24,
      .067+(1-u)*(from.y+u*4),from.z*(1-u)+u*1.29);
    loose.rotation.set(Math.PI*2*u,u*2.24,.06*Math.sin(u*13));
  };
}
