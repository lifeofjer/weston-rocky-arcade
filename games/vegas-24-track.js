import * as T from 'three';
import {group, tex, box, panel, bar, mesh, cyl, mat, ink, metal, rubber, white, dark, yellow, light, sign, bake} from './vegas-24-models.js';
import {oval,pose,R,HALF} from './vegas-24-oval.js';
import {smooth,mix,teams} from './vegas-24-kit.js';

const TAU=Math.PI*2;
let seed=24;
const rand=()=>((seed=seed*16807%2147483647)/2147483647);
function asphalt() {
  return tex(1024,1024,(c,w,h)=>{
    const pixels=c.createImageData(w,h);
    for(let i=0;i<pixels.data.length;i+=4) {
      const v=84+rand()*44;
      pixels.data.set([v,v+1,v+6,255],i);
    }
    c.putImageData(pixels,0,0);
    for(let j=0;j<1500;j++){
      const x=[180,362,545,730,920][j%5]+(rand()-.5)*85+(j%2?35:-35);
      c.fillStyle='rgba(21,17,23,.039)'; c.fillRect(x,rand()*h,rand()*6,300);
    }
    for(let j=0;j<9;j++) {
      c.strokeStyle='rgba(22,20,28,.36)';c.lineWidth=rand()*4;
      c.beginPath(); c.moveTo(j*128,0);c.lineTo(j*128+rand()*6,350);c.lineTo(j*128,1024);c.stroke();
    }
    for(let j=0;j<6;j++){
      const x=rand()*900,y=rand()*700;
      c.strokeStyle='rgba(18,15,23,.26)';c.lineWidth=5;
      for(const off of [0,66]) {
        c.beginPath(); c.moveTo(x+off,y); c.quadraticCurveTo(x+off+10,y+205,x+off+52,y+400);c.stroke();
      }
    }
    for(const x of [325,673]){
      c.fillStyle='#c6c8c9';c.fillRect(x,0,5,91);c.fillRect(x,512,5,91);
    }
    for(const x of [14,995]) {
      c.fillStyle=x===14?'#ffca23':'#f7f6ee';c.fillRect(x,0,8,h);c.fillRect(x+12,0,3,h);
    }
  });
}
const fabric=tex(1024,256,(c,w,h)=>{
  c.fillStyle='#222439';c.fillRect(0,0,w,h);
  c.font='italic 1000 160px Arial';c.fillStyle='#fff';c.fillText('VEGAS',45,186,545);
  c.fillStyle='#ffd11d';c.fillText('24',605,186);
  for(let x=0;x<5;x++) for(let y=0;y<7;y++){
    if((x+y)%2===0)c.fillRect(864+x*37-y*6,y*37,37,37);
  }
});
export const checker=tex(128,128,c=>{
  for(let i=0;i<8;i++) for(let j=0;j<8;j++){
    c.fillStyle=(i+j)%2?'#161821':'#fcfcff'; c.fillRect(i*16,j*16,16,16);
  }
});
export function ribbon(g,m,a,b,repeat=1,y0=0,y1=y0,from=0,to=oval.length,point=pose) {
  const pos=[],uv=[],indices=[],n=Math.ceil((to-from)/3.2);
  for(let i=0;i<=n;i++) {
    const s=mix(from,to,i/n);
    for(const side of [0,1]) {
      const p=point(s,side?b:a);
      pos.push(p.x,p.y+(side?y1:y0),p.z); uv.push(side,i/n*repeat);
    }
    if(i){const k=i*2;indices.push(k-2,k-1,k,k-1,k+1,k);}
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));geo.setIndex(indices);geo.computeVertexNormals();
  const road=mesh(g,geo,m);road.castShadow=false;
}
// The painted edge continues through the pit openings. Only a queued pit
// entry can cross it. The upright stripes sit above the wall lettering.
export function barrierEdges(g,track,point) {
  const stripes=ink(0xffffff,tex(64,256,c=>{
    c.fillStyle='#ffdc22';c.fillRect(0,0,64,256);
    c.fillStyle='#12162c';
    c.transform(1,-.85,0,1,0,0);
    for(let i=0;i<3;i++)c.fillRect(5,i*128,54,58);
  }));
  stripes.side=T.DoubleSide;
  const divider=ink(0xdfe9f8);
  divider.side=T.DoubleSide;
  for(const side of [-1,1]) {
    const x=side*(track.high+1.12);
    const start=side<0?track.pit.leave:0,end=track.length+(side<0?track.pit.enter:0);
    ribbon(g,stripes,x-side*.48,x,Math.round(track.length/3.8),.035,.035,0,track.length,point);
    ribbon(g,stripes,x,x,Math.round((end-start)/3.8),.85,1.34,start,end,point);
    if(side<0) {
      const {start:from,end:to}=track.pit;
      ribbon(g,divider,x,x,1,0,.85,from,to,point);
      ribbon(g,stripes,x,x,Math.round((to-from)/3.8),.85,1.34,from,to,point);
    }
  }
}
function facade() {
  return tex(256,512,(c,w,h)=>{
    c.fillStyle='#151d32';c.fillRect(0,0,w,h);
    for(let i=0;i<16;i++) for(let j=0;j<32;j++){
      c.fillStyle=rand()<.68?['#fff1bb','#d7ecff','#94baff','#ff9d58'][Math.floor(rand()*4)]:'#263856';
      c.fillRect(i*16,j*16,11,8);
    }
  });
}

export function circuit(parent,cars) {
  seed=24;
  const g=group(parent), staticParts=group(g), scenery=group(g);
  const neonColors=[0x50e7ff,0xff437e,0xffbe28,0x954eff];
  const board=ink(0xffffff,fabric), neon=neonColors.map(n=>ink(n));
  const lampPositions=[];
  const dirt=mat(0xb29176), road=mat(0xffffff,.89,.02,{map:asphalt()});
  const city=mat(0x597397,.46,.45,{map:facade(),emissive:0xffffff});
  city.emissiveMap=city.map;
  const fence=ink(0xffffff,tex(256,256,c=>{
    c.strokeStyle='#393d48';c.lineWidth=2;c.beginPath();
    for(let x=-256;x<=512;x+=28){ c.moveTo(x,0);c.lineTo(x-256,256);c.moveTo(x,0);c.lineTo(x+256,256); }
    c.stroke();
  }));
  fence.transparent=true;fence.depthWrite=false;fence.side=T.DoubleSide;
  const wall=mat(0xf4f3ea,.82,0,{side:T.DoubleSide});
  const crowd=mat(0xffffff,.95,0,{side:T.DoubleSide,map:tex(1024,256,(c,w,h)=>{
    c.fillStyle='#454353';c.fillRect(0,0,w,h);
    for(let row=0;row<16;row++){
      c.fillStyle='#85868c';c.fillRect(0,row*16,w,3);
      for(let i=0;i<85;i++) {
        if(i%21<2||rand()<.15) continue;
        const x=i*12,y=row*16+rand()*4;
        c.fillStyle=['#171928','#c62e39','#dab77f','#dfddef','#254aba','#ffcf49','#278aa1'][Math.floor(rand()*7)];
        c.fillRect(x,y+4,10,10);
        c.fillStyle=rand()<.6?'#c99678':'#714c37'; c.fillRect(x+2,y,6,6);
        c.fillStyle=rand()<.5?'#201f25':'#f2f1e9';c.fillRect(x+1,y,8,2);
      }
    }
  })});
  box(staticParts,dirt,0,-1.1,0,2400,2,2400);
  const turf=mat(0x405f36,.97,0);
  box(staticParts,turf,0,-.52,0,302,1,490);
  for(const z of [-HALF,HALF]) cyl(staticParts,turf,0,-.52,z,149,1,96);
  // Painted apron, infield access road, service tents and flag stations.
  ribbon(g,mat(0x45474e),-15,-11.5,1,0,0,HALF,oval.length-HALF);
  ribbon(g,mat(0x4a4d54),-54,-48,1,.018,.018);
  ribbon(g,white,-54,-53.78,1,.032,.032);
  ribbon(g,white,-48,-47.78,1,.032,.032);
  for(let i=0;i<74;i++) {
    const s=i*oval.length/74;
    if(s<HALF||s>oval.length-HALF) continue;
    const p=pose(s,-32);
    box(staticParts,dark,p.x,1.23,p.z,4,2.5,8).rotation.y=p.yaw;
    box(staticParts,white,p.x,2.78,p.z,4.23,.71,8.22).rotation.y=p.yaw;
    cyl(staticParts,metal,p.x,3.4,p.z,.08,6.8,6);
    box(staticParts,[yellow,white,dark][i%3],p.x+1.03,6.1,p.z,2.12,1.18,.055);
  }
  ribbon(g,road,-11.5,11.5,92);
  ribbon(g,mat(0x57585e),-32,-11.5,1,0,0,-HALF,HALF);
  ribbon(g,wall,11.5,11.5,1,0,1.25);
  ribbon(g,fence,11.51,11.51,380,1.25,5.6);
  ribbon(g,wall,-11.45,-11.45,1,0,.87,oval.pit.leave,oval.length+oval.pit.enter);
  barrierEdges(g,oval,pose);
  ribbon(g,ink(0xffffff,checker),-11.5,11.5,1,.023,.023,-.85,.85);
  ribbon(g,yellow,-21,-20.78,1,.018,.018,-197,202);
  ribbon(g,wall,-14.7,-14.48,1,.019,.019,-197,202);
  for(let i=0;i<6;i++) {
    for(const side of [-2,2]) ribbon(g,white,side-1.4,side+1.4,1,.025,.025,-2-8*i-(side>0?2:0),-1.83-8*i-(side>0?2:0));
  }
  for(let i=0;i<336;i++){
    const p=pose(i*oval.length/336,11.62);
    box(staticParts,metal,p.x,p.y+2.75,p.z,.129,5.7,.129);
    if(i%7===0) {
      const a=pose(i*oval.length/336,13.1);
      cyl(staticParts,metal,a.x,a.y+9,a.z,.191,18,8);
      box(staticParts,rubber,a.x,a.y+18,a.z,1.04,2.25,5.04).rotation.y=p.yaw;
      for(const y of [17.46,18.51]) {
        const b=pose(i*oval.length/336,12.55);
        if(y<18) lampPositions.push(b.x,a.y+18,b.z);
        box(staticParts,light,b.x,a.y+y,b.z,.16,.83,4.82).rotation.y=p.yaw;
      }
    }
    if(i%5===0){
      const b=pose(i*oval.length/336,11.26);
      panel(staticParts,board,b.x,p.y+.54,b.z,5.5,.84,p.yaw-Math.PI/2);
    }
  }
  const glowMap=tex(64,64,c=>{
    const grad=c.createRadialGradient(32,32,0,32,32,32);
    grad.addColorStop(0,'#ffffffff');grad.addColorStop(.18,'#fff8e7aa');
    grad.addColorStop(.5,'#ffedb932');grad.addColorStop(1,'#ffffff00');
    c.fillStyle=grad;c.fillRect(0,0,64,64);
  });
  const haloMaterial=new T.PointsMaterial({map:glowMap,size:33,transparent:true,
    depthWrite:false,blending:T.AdditiveBlending,toneMapped:false});
  const lamps=new T.BufferGeometry();
  lamps.setAttribute('position',new T.Float32BufferAttribute(lampPositions,3));
  g.add(new T.Points(lamps,haloMaterial));
  // Tiered grandstands, roof beams and press boxes on the straights.
  for(const s of [-1,1]) for(let i=-4;i<=4;i++) {
    const z=i*50;
    for(let j=0;j<2;j++) {
      const h=6+j*10;
      box(staticParts,dark,s*(R+25+j*15),h-4,z,17,7,49.9);
      box(staticParts,crowd,s*(R+25+j*15),h,z,18,.46,49.9).rotation.z=s*.56;
      box(staticParts,metal,s*(R+33+j*15),h,z,.5,11,49.6);
      panel(staticParts,board,s*(R+31+j*15),h+4,z,14,1.9,-s*Math.PI/2);
    }
    box(staticParts,dark,s*(R+37),25,z,31,1.4,50).rotation.z=-s*.095;
    box(staticParts,light,s*(R+21.5),26.47,z,.27,.34,50);
    for(const off of [-19,0,19]) bar(staticParts,metal,[s*(R+47),17,z+off],[s*(R+24),25,z+off],.29);
  }
  // Pit road, individual stalls and a start gantry.
  box(staticParts,dark,R-38,4,0,17,8,285);
  box(staticParts,city,R-35,9,0,14,2.6,277);
  box(staticParts,metal,R-35,10.65,0,16,.59,284);
  for(const c of cars){
    const z=-oval.pit.box(c.id), paint=mat(c.color);
    box(staticParts,paint,R-29.1,5.3,z,1.83,1.56,12.8);
    box(staticParts,rubber,R-29.43,2.31,z,.24,4.5,10.21);
    panel(staticParts,sign('#'+c.number+'   '+teams[c.team][0].toUpperCase()),R-28.16,5.31,z,11.8,1.36,Math.PI/2);
    for(const off of [-4.7,4.7]) box(staticParts,paint,R-25,.023,z+off,8,.036,.32);
    box(staticParts,paint,R-25,.023,z,7.7,.03,9.4);
    box(staticParts,dark,R-25,.043,z,7.1,.012,8.6);
    box(staticParts,paint,R-28,4.28,z,5,.19,11.5);
    box(staticParts,light,R-25.62,4.14,z,.17,.12,10.7);
    for(const side of [-1,1]){
      box(staticParts,metal,R-28.87,2.15,z+side*5.38,.16,4.31,.16);
      box(staticParts,paint,R-28.73,.67,z+side*3.1,1.38,1.3,1.83);
      box(staticParts,metal,R-28.72,1.35,z+side*3.1,1.44,.14,1.9);
      for(let j=0;j<4;j++) {
        box(staticParts,rubber,R-27.99,.3+j*.272,z+side*3.1,.16,.19,1.68);
        cyl(staticParts,rubber,R-28.48,.17+j*.334,z+side*1.41,.421,.303,18);
      }
    }
    panel(staticParts,sign('PIT   '+(c.id+1),'#202843','#ffe034'),R-29.18,2.46,z,2.89,.82,Math.PI/2);
  }
  box(staticParts,dark,R,8,0,27,3,1.2);
  box(staticParts,metal,R+12.38,4,0,.5,8,1.2);
  box(staticParts,metal,R-12.38,4,0,.5,8,1.2);
  panel(staticParts,board,R,8,.62,14,2.84);
  for(const s of [-1,1]) panel(staticParts,ink(0xffffff,checker),R+s*10.25,8,.62,6.21,2.8);
  for(let i=0;i<36;i++) {
    const x=rand()*162-95,z=rand()*450-225;
    box(staticParts,i%2?white:metal,x,2,z,8,4,17);
    box(staticParts,dark,x,3,z,8.24,1,17.3);
  }
  // Desert ridges and a luminous, invented skyline around the speedway.
  for(let i=0;i<118;i++){
    const a=i/118*TAU, h=90+rand()*145;
    const peak=mesh(scenery,new T.ConeGeometry(132,h,6),dirt,Math.cos(a)*934,h/2-18,Math.sin(a)*934);
    peak.rotation.y=a;
  }
  for(let i=0;i<87;i++){
    const a=i/87*TAU,r=556+rand()*140,h=38+rand()**2*149,w=19+rand()*39;
    const x=Math.cos(a)*r,z=Math.sin(a)*r;
    box(scenery,city,x,h/2,z,w,h,w);
    box(scenery,neon[i%4],x,h,z,w+1,2.81,w+1);
    if(i%3===0) box(scenery,neon[i%4],x,h/2,z,w+1,h,2);
    if(i%6===0) {
      box(scenery,city,x,h+8,z,w*.8,16,w*.8);
      cyl(scenery,neon[i%4],x,h+23,z,1.3,18,8);
    }
  }
  for(const s of [-1,1]) {
    const x=76*s,z=-519*s;
    cyl(scenery,white,x,100,z,7,200);
    for(let i=0;i<3;i++)cyl(scenery,i===1?neon[1]:dark,x,187+i*6,z,25+i*4,6);
    mesh(scenery,new T.ConeGeometry(9,74,12),light,x,237,z);
    const cx=-146*s;
    mesh(scenery,new T.TorusGeometry(76,1.69,6,72),neon[0],cx,88,z);
    for(let i=0;i<24;i++){
      const dx=cx+76*Math.cos(i/24*TAU),dy=88+76*Math.sin(i/24*TAU);
      bar(scenery,metal,[cx,88,z],[dx,dy,z],.57);
      box(scenery,neon[i%4],dx,dy,z,6,6,4);
    }
    for(const dir of [-1,1]) bar(scenery,white,[cx+32*dir,0,z],[cx,88,z],2.8);
  }
  bake(staticParts);bake(scenery);
  g.traverse(o=>{o.castShadow=false;});
  return {g,lights(day){
    city.emissiveIntensity=.05+1.6*(1-day);
    haloMaterial.opacity=.13+.8*(1-day);
    neon.forEach((m,i)=>m.color.setHex(neonColors[i]).multiplyScalar(1-.66*day));
  }};
}

export function skyDome(scene) {
  const uniforms={day:{value:1},sunset:{value:0},sun:{value:new T.Vector3()}};
  const sky=new T.Mesh(new T.SphereGeometry(1460,48,20),new T.ShaderMaterial({
    uniforms,side:T.BackSide,depthWrite:false,
    vertexShader:`varying vec3 v;
    void main(){v=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec3 v;uniform float day,sunset;uniform vec3 sun;
    void main(){
      vec3 d=normalize(v);
      float h=pow(max(0.,d.y),.55);
      vec3 horizon=mix(vec3(.039,.047,.11),vec3(.81,.89,.99),day);
      horizon=mix(horizon,vec3(1.,.41,.15),sunset);
      vec3 sky=mix(horizon,mix(vec3(.001,.003,.018),vec3(.035,.226,.59),day),min(1.,h*1.63));
      float s=max(0.,dot(d,sun));
      sky+=vec3(1.,.74,.49)*(pow(s,16.)*.46+pow(s,760.)*1.6+smoothstep(.99968,.99974,s)*4.)*day;
      gl_FragColor=vec4(sky,1.);
      #include <colorspace_fragment>
    }`
  }));
  scene.add(sky);
  return (camera,hour)=>{
    sky.position.copy(camera.position);
    const altitude=Math.cos((hour-12)*TAU/24);
    uniforms.day.value=smooth(-.23,.29,altitude);
    uniforms.sunset.value=1-smooth(0,.4,Math.abs(altitude));
    uniforms.sun.value.set(.4,altitude*.69,hour<12?.8:-.8).normalize();
    return uniforms.day.value;
  };
}
