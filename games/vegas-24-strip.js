import * as T from 'three';
import {box,bar,cyl,mesh,group,tex,ink,panel,sign,bake} from './vegas-24-models.js';
import {street,streetPose as point,south} from './vegas-24-street.js';
import {ribbon,checker,barrierEdges} from './vegas-24-track.js';

const length=street.length,pi=Math.PI;
const colors=['#21e9ff','#ff399f','#ffc253','#996bff'];

// One reduced-resolution planar reflection pass. Distort the reflection
// coordinates using the grain and tire marks in the road surface.
function pavement(parent,paint,random) {
  const surface=group(parent);
  const mirror=new T.PerspectiveCamera(),projection=new T.Matrix4(),look=new T.Vector3();
  const target=new T.WebGLRenderTarget(512,288);
  const grain=tex(512,1024,(ctx,w,h)=>{
    const data=ctx.createImageData(w,h);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const i=(y*w+x)*4;
      const line=Math.abs((x+45)%90-45);
      data.data[i]=62+random()*140+Math.sin(x*.127)*14;
      data.data[i+1]=random()*255;
      data.data[i+2]=random()*138+60-(line<13?44:0);
      data.data[i+3]=255;
    }
    ctx.putImageData(data,0,0);
    for(let i=0;i<600;i++){
      ctx.fillStyle='#47496544';ctx.fillRect(random()*w,random()*h,1+random()*2,random()*230);
    }
    ctx.fillStyle='#07081799';ctx.fillRect(0,0,1,h);ctx.fillRect(0,0,w,3);
  });
  grain.colorSpace=T.NoColorSpace;
  const wet=new T.ShaderMaterial({
    uniforms:{reflection:{value:target.texture},project:{value:projection},grain:{value:grain}},
    vertexShader:`uniform mat4 project;
      varying vec4 projected; varying vec2 st;
      void main(){
        st=uv; projected=project*modelMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`uniform sampler2D reflection,grain;
      varying vec4 projected; varying vec2 st;
      void main(){
        vec3 a=texture2D(grain,st).rgb;
        vec3 b=texture2D(grain,st*vec2(1.,2.3)).rgb;
        vec2 q=.5+.5*projected.xy/projected.w;
        vec2 ripple=(a.rg-.5)*vec2(.014,.17)+(b.gr-.5)*vec2(.007,.078);
        vec3 glass=texture2D(reflection,q+ripple).rgb;
        glass+=texture2D(reflection,q-ripple*.64).rgb;
        glass+=texture2D(reflection,q+ripple*.26).rgb;
        vec3 asphalt=vec3(.046,.055,.083)*a.b*(.62+b.r);
        vec3 rgb=asphalt+glass*(.085+.14*a.b);
        gl_FragColor=vec4(rgb,1.);
        #include <colorspace_fragment>
      }`
  });
  ribbon(surface,wet,-10,10,72,0,0,0,length,point);
  box(surface,ink(0x11152b),-170,-.55,0,2200,1,2200);
  box(surface,ink(0x31354b),-18,-.024,0,18,.032,560);
  for(const x of [-12,-17.6,-23])box(surface,paint,x,.008,0,.1,.016,379);
  return {
    reflect(renderer,scene,cam,high) {
      target.setSize(high?576:288,high?324:162);
      mirror.projectionMatrix.copy(cam.projectionMatrix);
      mirror.position.copy(cam.position);mirror.position.y*=-1;
      cam.getWorldDirection(look);look.y*=-1;
      mirror.up.set(0,-1,0);mirror.lookAt(look.add(mirror.position));mirror.updateMatrixWorld();
      projection.multiplyMatrices(mirror.projectionMatrix,mirror.matrixWorldInverse);
      surface.visible=false;
      renderer.setRenderTarget(target);renderer.render(scene,mirror);renderer.setRenderTarget(null);
      surface.visible=true;
    },
    dispose(){target.dispose();grain.dispose();}
  };
}
function marquee(name,color) {
  return ink(0xffffff,tex(512,144,(c,w,h)=>{
    c.fillStyle='#0d0a23';c.fillRect(0,0,w,h);
    c.shadowBlur=22;c.shadowColor=color;c.strokeStyle=color;c.lineWidth=5;
    c.strokeRect(8,9,496,126);
    c.font='italic 900 84px Arial';c.textAlign='center';
    c.fillStyle=color;
    for(let j=0;j<3;j++)c.fillText(name,w/2,102,451);
    c.fillStyle='white';c.fillText(name,w/2,102,451);
  }));
}

export function stripCircuit(parent,cars) {
  const g=group(parent),city=group(g),fittings=group(g);
  let seed=810;
  const random=()=>((seed=seed*16807%2147483647)/2147483647);
  const dark=ink(0x111329),steel=ink(0x485571),lit=ink(0xfafaff),gold=ink(0xffce57);
  const neon=colors.map(c=>ink(c));
  const road=pavement(g,gold,random);
  barrierEdges(g,street,point);
  const lamps=[],tints=[];
  function glow(x,y,z,color) {
    lamps.push(x,y,z);tints.push(...new T.Color(color).toArray());
  }
  const meshFence=ink(0xabbae8,tex(256,256,c=>{
    c.strokeStyle='#a7b8dc';c.lineWidth=1.8;c.beginPath();
    for(let x=-256;x<=512;x+=25){
      c.moveTo(x,0);c.lineTo(x-256,256);c.moveTo(x,0);c.lineTo(x+256,256);
    }
    c.stroke();
  }));
  Object.assign(meshFence,{side:T.DoubleSide,transparent:true,depthWrite:false,opacity:.49,forceSinglePass:true});
  const wall=ink(0xffffff,tex(128,512,c=>{
    c.translate(128,0);c.rotate(pi/2);
    c.fillStyle='#222942';c.fillRect(0,0,512,128);
    c.fillStyle='#666a92';c.fillRect(0,0,512,10);c.fillRect(0,110,512,3);
    c.fillStyle='#e9f0ff';c.font='italic 900 53px Arial';c.fillText('ROCKET RACERS',44,83,412);
  }));
  wall.side=T.DoubleSide;
  const otherWall=wall.clone();
  otherWall.map=wall.map.clone();
  otherWall.map.repeat.set(1,-1);
  const kerb=ink(0xffffff,tex(64,128,c=>{
    c.fillStyle='#ef315b';c.fillRect(0,0,64,128);c.fillStyle='#fff';c.fillRect(0,0,64,64);
  }));
  const band=(m,a,b,n,h,h2=h,from=0,to=length)=>ribbon(g,m,a,b,n,h,h2,from,to,point);
  band(ink(0xffffff,checker),-9.6,9.6,1,.017,.017,-.9,.9);
  const dash=ink(0xc4cdde,tex(16,64,c=>{c.fillStyle='white';c.fillRect(0,0,16,18);}));
  dash.alphaTest=.5;
  // Beyond the fence, a closed side street between the neon hotels. Keep
  // the pit entrance and the fountain plaza clear on the inside straight.
  const boulevard=ink(0xffffff,tex(512,1024,(c,w,h)=>{
    c.fillStyle='#363849';c.fillRect(0,0,w,h);
    for(const x of [0,410]){
      c.fillStyle='#51546d';c.fillRect(x,0,102,h);
      c.fillStyle='#383e5a';
      for(let y=0;y<h;y+=48)c.fillRect(x,y,102,2);
    }
    c.fillStyle='#a5accc';
    for(const x of [96,410])c.fillRect(x,0,6,h);
    for(const x of [178,330])for(let y=0;y<h;y+=160)c.fillRect(x,y,4,64);
    c.fillStyle='#efbe5e';
    for(const x of [250,260])c.fillRect(x,0,3,h);
    c.fillStyle='#393c50';c.fillRect(0,387,w,250);
    c.fillStyle='#b1bad2';
    for(const y of [332,648])for(let x=108;x<410;x+=23)c.fillRect(x,y,13,44);
    for(const x of [0,w]){
      const glow=c.createRadialGradient(x,512,0,x,512,435);
      glow.addColorStop(0,x?'#ff5aa887':'#4dcfff72');glow.addColorStop(1,'#766aff00');
      c.fillStyle=glow;c.fillRect(0,0,w,h);
    }
  }));
  band(boulevard,10,32,48,0);
  band(boulevard,-32,-10,38,0,0,street.pit.leave,length+street.pit.enter);
  for(const side of [-1,1]) {
    const x=side*9.75,from=side<0?street.pit.leave:0,to=side<0?length+street.pit.enter:length;
    const accent=neon[side<0?0:1];accent.side=T.DoubleSide;
    band(side>0?wall:otherWall,x,x,Math.round((to-from)/7),0,1.25,from,to);
    band(accent,x*.997,x*.997,1,1.34,1.47,from,to);
    band(meshFence,x,x,Math.round((to-from)/5),1.31,5.4,from,to);
    band(lit,x*.91,x*.91+.116,1,.012);
    band(dash,side*3.2,side*3.2+.113,159,.012);
    for(const {start,end,k} of street.corners){
      if(side*k<0)band(kerb,side*8.01-.56,side*8.01+.56,17,.016,.016,start-4,end+4);
      else for(let j=0;j<5;j++) {
        const p=point(start+5+j*9,side*9.49);
        panel(fittings,arrows[side>0?0:1],p.x,2.35,p.z,7.7,1.5,p.yaw-side*1.22);
      }
    }
    for(let i=0;i<360;i++){
      const s=i*length/360,p=point(s,side*9.84);
      if(s>=from&&s<=to)box(fittings,steel,p.x,2.71,p.z,.119,5.45,.119);
      // Leave the sightline to the fountain plaza scoreboard clear.
      if(i%5||side<0&&s<112)continue;
      const pole=point(s,side*(s<from||s>to?25:10.34)),bulb=point(s,side*7.43);
      box(fittings,steel,pole.x,5.85,pole.z,.19,11.7,.19);
      bar(fittings,steel,[pole.x,11.6,pole.z],[bulb.x,12,bulb.z],.093);
      box(fittings,lit,bulb.x,11.95,bulb.z,.61,.14,2.62).rotation.y=p.yaw;
      glow(bulb.x,11.87,bulb.z,side<0?'#b7ecff':'#ffe1ff');
    }
  }
  // Numbered service bays and starting lights along the home straight.
  box(city,dark,-32,4,0,13,8,160);
  for(const car of cars){
    const z=-street.pit.box(car.id);
    box(city,steel,-25.4,3.12,z,.28,5.78,11.37);
    box(city,neon[car.id%4],-23.6,5.79,z,4.4,.19,11.83);
    box(city,lit,-21.41,5.68,z,.13,.18,10.8);
    panel(city,sign('PIT   #'+car.number,car.color),-25.21,4.53,z,6,1.41,pi/2);
    box(city,lit,-20,.023,z+5.7,8,.022,.15);
  }
  for(const s of [-1,1])box(city,steel,10.3*s,4,0,.52,8,1);
  box(city,dark,0,8.01,0,22,2.63,.77);
  panel(city,marquee('VEGAS STREET CIRCUIT',colors[0]),0,8.02,.4,15,2.55);
  for(const s of [-1,1])panel(city,ink(0xffffff,checker),s*9.1,8,.4,3.22,2.55);

  // Bespoke tiled facades with recessed spandrels, setbacks and roof signs.
  const signs=['ZIPLIGHT','MOONVALE','STARDASH','GLOW JET','LUMILOOP','DUSK 77'].map((name,i)=>marquee(name,colors[i%4]));
  const windows=colors.map((color,i)=>ink(0xffffff,tex(256,512,(c,w,h)=>{
    c.fillStyle='#0c1228';c.fillRect(0,0,w,h);
    for(let y=0;y<32;y++)for(let x=0;x<16;x++){
      const u=random();
      c.fillStyle=u<.36?'#19243b':u<.7?'#4c5274':u<.85?color:i%2?'#ffcd93':'#d0edff';
      c.fillRect(x*16+1,y*16+2,13,9);
      c.fillStyle='#17162d';c.fillRect(x*16+6,y*16,1,12);
    }
  })));
  function tower(x,z,w,h,i) {
    const lights=neon[i%4];
    box(city,windows[i%4],x,h/2,z,w,h,w);
    for(const d of [-1,1]){
      box(city,lights,x+d*w*.484,h*.5,z,.74,h,w+.28);
      box(city,lights,x,h*.5,z+d*w*.484,w+.29,h,.74);
    }
    for(const y of [h*.31,h*.93,h]) {
      box(city,dark,x,y-1,z,w+1.3,2,w+1.3);
      box(city,lights,x,y,z,w+1.6,.67,w+1.6);
    }
    if(i%3){
      box(city,windows[(i+1)%4],x,h+5,z,w*.71,10,w*.71);
      box(city,lights,x,h+10,z,w*.74,1,w*.74);
      cyl(city,lights,x,h+17,z,.34,14,6);
    }
    for(let face=0;face<4;face++){
      const a=face*pi/2;
      panel(city,signs[i%6],x+(w/2+.94)*Math.sin(a),h*.31-1,z+(w/2+.94)*Math.cos(a),w*.96,w*.25,a);
    }
  }
  let index=0;
  for(const x of [-505,-440,-204,-133,-69,54,126])for(let z=-502;z<525;z+=57){
    if(x===-69&&Math.abs(z+185)<94||x===54&&Math.abs(z+183)<92||
       x===-204&&z>45&&z<287||x===-440&&z>331&&z<410)continue;
    if(x>-440&&x<0&&Math.abs(z-(z>0?south:-375))<51)continue;
    tower(x,z,29+random()*16,43+random()**2*119,index++);
  }
  for(let i=0;i<13;i++)for(const s of [-1,1])tower(i*51-495,479*s,39,50+random()*121,index++);

  // A ribbon of moving light winds around a spherical LED screen.
  const orb=ink(0xffffff,tex(1024,512,(c,w,h)=>{
    c.fillStyle='#1b1250';c.fillRect(0,0,w,h);
    for(let j=0;j<64;j++){
      c.beginPath();c.strokeStyle=['#311aa8','#7125ff','#eb337f','#ff8157','#fff2bb','#ff448e','#331786','#2abfff'][Math.floor(j/2)%8];
      c.lineWidth=12;
      for(let i=0;i<=w;i+=4)c.lineTo(i,j*14-170+83*Math.sin(i*pi/256+j*.12));
      c.stroke();
    }
    c.fillStyle='#030c2c66';
    for(let y=0;y<h;y+=4)c.fillRect(0,y,w,1);
  }));
  const globe=mesh(city,new T.SphereGeometry(46,64,36),orb,68,48,-210);
  globe.rotation.z=-.46;globe.removeFromParent();g.add(globe);
  for(let j=0;j<4;j++)cyl(city,neon[j],68,j*2.4,-210,44-j*2,1.2,48);
  for(const [x,z] of [[-78,-241],[-226,163]]){
    const gem=mesh(city,new T.ConeGeometry(66,73,4),ink(0x142454),x,36.5,z);
    gem.rotation.y=pi/4;
    for(const a of [-46.8,46.8])for(const b of [-46.8,46.8])
      bar(city,gold,[x+a,0,z+b],[x,73,z],.72);
    for(let j=1;j<19;j++){
      const w=94*j/19;
      box(city,neon[0],x,73-73*j/19,z,w,.21,w);
    }
    glow(x,73,z,'#ffe896');cyl(city,lit,x,121,z,.32,96,8);
  }
  // Fan-shaped fountain jets follow parabolic arcs above a stepped basin.
  const water=group(g);
  for(let j=0;j<3;j++)cyl(city,neon[j],-40,1+j,-138,23-j*4,1,48);
  for(let i=0;i<29;i++){
    const a=i*pi*2/29;
    const pos=t=>[-40+Math.sin(a)*(3+t*17),3+4*t*(1-t)*(i%2?13:22),-138+Math.cos(a)*(3+t*17)];
    for(let j=0;j<10;j++)bar(water,i%2?lit:neon[0],pos(j/10),pos((j+1)/10),.136);
  }
  bake(city);bake(fittings);bake(water);
  const glare=new T.BufferGeometry();
  glare.setAttribute('position',new T.Float32BufferAttribute(lamps,3));
  glare.setAttribute('color',new T.Float32BufferAttribute(tints,3));
  const bloom=new T.PointsMaterial({vertexColors:true,transparent:true,blending:T.AdditiveBlending,
    depthWrite:false,size:16,toneMapped:false,map:tex(64,64,c=>{
      const light=c.createRadialGradient(32,32,0,32,32,32);
      for(const [stop,value] of [[0,'#fff'],[.09,'#ffffffad'],[.32,'#ffffff34'],[1,'#ffffff00']])light.addColorStop(stop,value);
      c.fillStyle=light;c.fillRect(0,0,64,64);
    })});
  g.add(new T.Points(glare,bloom));
  g.traverse(o=>{o.castShadow=o.receiveShadow=false;});
  return {g,...road,trails:lightTrails(g),lights(day,t){globe.rotation.y=t*.087;water.scale.y=.94+.08*Math.sin(t*3.5);}};
}
const arrows=[marquee('❮ ❮ ❮','#ffae1a'),marquee('❯ ❯ ❯','#ffae1a')];

// A single dynamic ribbon batch traces the rear lamps. Sample the track
// behind each car, so streaks follow bends and shorten under braking.
export function lightTrails(parent) {
  const positions=new T.BufferAttribute(new Float32Array(12*2*6*3),3);
  const coords=new T.BufferAttribute(new Float32Array(12*2*6*2),2);
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',positions);geo.setAttribute('uv',coords);
  const material=ink(0xff301e,tex(128,64,(ctx,w,h)=>{
    const glow=ctx.createLinearGradient(0,0,0,h);
    glow.addColorStop(0,'#ffffff00');glow.addColorStop(.46,'#ffffff56');
    glow.addColorStop(.5,'#ffffffed');glow.addColorStop(.54,'#ffffff56');glow.addColorStop(1,'#ffffff00');
    ctx.fillStyle=glow;ctx.fillRect(0,0,w,h);
    ctx.globalCompositeOperation='destination-in';
    const fade=ctx.createLinearGradient(0,0,w,0);
    fade.addColorStop(0,'#fff');fade.addColorStop(1,'#ffffff00');
    ctx.fillStyle=fade;ctx.fillRect(0,0,w,h);
  }));
  Object.assign(material,{transparent:true,depthWrite:false,blending:T.AdditiveBlending,side:T.DoubleSide,forceSinglePass:true});
  const trails=mesh(parent,geo,material);
  trails.frustumCulled=trails.castShadow=false;
  const quad=[[0,0],[1,0],[0,1],[0,1],[1,0],[1,1]];
  return (race,models)=>{
    let i=0;
    for(const car of race.cars) {
      if(!models[car.id].visible||car.v<47||car.dnf)continue;
      const tail=(car.v-47)*.042;
      for(const s of [-1,1]){
        for(const [u,v] of quad){
          const d=2.26+u*tail;
          const p=point(car.dist-d,car.lane+s*.884-d*car.side/car.v);
          positions.setXYZ(i,p.x,.776+v*.46,p.z);
          coords.setXY(i++,u,v);
        }
      }
    }
    geo.setDrawRange(0,i);
    positions.needsUpdate=coords.needsUpdate=true;
  };
}
