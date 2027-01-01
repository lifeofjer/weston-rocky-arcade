// Original unbranded cars and pit equipment. Local front is -Z.
import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {canvasTex,mkPaint} from './arcade-cars.js';
import {teams} from './vegas-24-kit.js';

export const group=(parent,x=0,y=0,z=0)=>{
  const g=new T.Group(); parent.add(g); g.position.set(x,y,z); return g;
};
export const tex=(w,h,draw)=>canvasTex(T,4,w,h,draw);
export const mat=(color,roughness=.6,metalness=.12,options={})=>
  new T.MeshStandardMaterial({color,roughness,metalness,...options});
export const ink=(color,map)=>new T.MeshBasicMaterial({color,map:map||null,toneMapped:false});
export const rubber=mat(0x161823), metal=mat(0x88919e,.34,.7), white=mat(0xf5f5fc),
  glass=mat(0x10223b,.1,.68,{side:T.DoubleSide,envMapIntensity:1.4}),
  yellow=mat(0xffb51e), dark=mat(0x242837), red=ink(0xff3026), light=ink(0xfff6db);
export function mesh(g,geo,m,x=0,y=0,z=0) {
  const o=new T.Mesh(geo,m);
  g.add(o); o.position.set(x,y,z); o.castShadow=o.receiveShadow=true;
  return o;
}
const cube=new T.BoxGeometry(), plane=new T.PlaneGeometry();
export function box(g,m,x,y,z,w,h,d) {
  const o=mesh(g,cube,m,x,y,z); o.scale.set(w,h,d); return o;
}
export function panel(g,m,x,y,z,w,h,ry=0,rx=0) {
  const o=mesh(g,plane,m,x,y,z); o.scale.set(w,h,1); o.rotation.set(rx,ry,0,'YXZ');
  o.castShadow=false; return o;
}
export function cyl(g,m,x,y,z,r,h,n=24) {
  return mesh(g,new T.CylinderGeometry(r,r,h,n),m,x,y,z);
}
export function bar(g,m,a,b,r=.025) {
  const p=new T.Vector3(...a), q=new T.Vector3(...b);
  const v=q.clone().sub(p), mid=p.lerp(q,.5);
  const o=cyl(g,m,mid.x,mid.y,mid.z,r,v.length(),8);
  o.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),v.normalize()); return o;
}
export function sign(text,bg='#111729',fg='#ffffff',w=512,h=128) {
  return ink(0xffffff,tex(w,h,(c)=>{
    c.fillStyle=bg;c.fillRect(0,0,w,h);c.fillStyle=fg;
    c.font='italic 1000 '+Math.round(h*.79)+'px Arial'; c.textAlign='center';
    c.fillText(text,w*.49,h*.79,w*.92);
  }));
}
// Batch rigid parts by material in parent-local space, keeping moving groups independent.
export function bake(g) {
  const sets=new Map();
  for(const o of [...g.children]) {
    if(!o.isMesh) continue;
    o.updateMatrix();
    const geo=o.geometry.index?o.geometry.toNonIndexed():o.geometry.clone();
    geo.applyMatrix4(o.matrix);
    if(!sets.has(o.material)) sets.set(o.material,[]);
    sets.get(o.material).push(geo); g.remove(o);
  }
  for(const [m,list] of sets) mesh(g,mergeGeometries(list),m);
  return g;
}
const shade=ink(0x050512,tex(128,128,c=>{
  const grad=c.createRadialGradient(64,64,15,64,64,65);
  grad.addColorStop(0,'#fff');grad.addColorStop(.55,'#ffffffd0');grad.addColorStop(1,'#ffffff00');
  c.fillStyle=grad;c.fillRect(0,0,128,128);
}));
shade.transparent=true;shade.depthWrite=false;shade.opacity=.86;
export function shadow(g,x,z,w,d) {
  const o=panel(g,shade,x,.018,z,w,d,0,-Math.PI/2); o.receiveShadow=false; return o;
}
const wheelFace=ink(0xffffff,tex(256,256,c=>{
  c.translate(128,128);
  function disc(r,color){c.fillStyle=color;c.beginPath();c.arc(0,0,r,0,7);c.fill();}
  disc(128,'#0c0d12');disc(121,'#191b21');disc(116,'#111219');
  c.font='900 italic 14px Arial'; c.fillStyle='#ffdf70'; c.textAlign='center';
  for(let k=0;k<2;k++) {
    for(const [i,ch] of [...'VEGAS 24'].entries()) {
      c.save();c.rotate(k*Math.PI+(i-3.5)*.118);c.fillText(ch,0,-96);c.restore();
    }
  }
  disc(88,'#727884');disc(84,'#101117');disc(67,'#454854');disc(62,'#333640');
  c.fillStyle='#ff5417'; c.fillRect(38,-26,25,54);
  for(let i=0;i<12;i++) {
    c.rotate(Math.PI/6); c.fillStyle='#181920';c.fillRect(-8,-84,16,80);
    c.fillStyle='#9dabb8';c.fillRect(-7,-83,3,65);
  }
  disc(24,'#101116');disc(14,'#dfb45c');disc(9,'#363039');
}));
export function wheel(g,x,y,z,side=1) {
  const o=group(g,x,y,z);
  cyl(o,rubber,0,0,0,.365,.30,36).rotation.z=Math.PI/2;
  mesh(o,new T.CircleGeometry(.364,36),wheelFace,side*.152,0,0).rotation.y=side*Math.PI/2;
  return o;
}

function strip(g,m,rows) {
  const pos=[],uv=[],idx=[],n=rows[0].length;
  rows.forEach((row,i)=>row.forEach((p,j)=>{
    pos.push(...p);uv.push(j/(n-1),1-i/(rows.length-1));
    const k=i*n+j;
    if(i&&j) idx.push(k-n-1,k-1,k,k-n-1,k,k-n);
  }));
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geo.setIndex(idx);geo.computeVertexNormals();return mesh(g,geo,m);
}
function decals(c) {
  return ink(0xffffff,tex(512,192,(ctx,w,h)=>{
    ctx.fillStyle=c.color;ctx.fillRect(0,0,w,h);
    ctx.save();ctx.transform(1,0,-.58,1,0,0);
    ctx.fillStyle='#151728';ctx.fillRect(158,0,300,h);
    ctx.fillStyle='#ffcd26';ctx.fillRect(118,0,28,h); ctx.fillRect(473,0,15,h);
    ctx.restore();
    ctx.fillStyle='#fff';ctx.textAlign='center';ctx.font='italic 1000 164px Arial';
    ctx.fillText(c.number,245,153);
  }));
}
export function carModel(parent,c,detail=true) {
  const g=group(parent), shell=group(g), gt=c.gt;
  const paint=mkPaint(T,c.color,.82);
  paint.metalness=.42;paint.roughness=.295;paint.clearcoat=.65;
  const logo=decals(c);
  if(c.rocket)return rocket(g,shell,paint,c,logo);
  const banner=sign(teams[c.team][0].toUpperCase(),'#121520','#ffffff',512,72);
  const roof=gt?1.24:1.39, ax=gt?1.48:1.53;
  const wheels=[];
  // Loft the flared quarters around four wheel openings with a rolled hood edge.
  const rows=[];
  for(let i=0;i<=112;i++) {
    const z=-2.4+i*4.8/112, nose=Math.max(0,(-z-1.64)/.76), tail=Math.max(0,(z-1.86)/.54);
    const arch=Math.sqrt(Math.max(0,.415**2-(Math.abs(z)-ax)**2));
    const bottom=arch?.35+arch:.13;
    const w=1.025-.145*nose**2-.065*tail**2+.027*arch;
    const h=.865+.035*z-.17*nose**2-(gt?.055:0)+arch*.14;
    const hood=h+.043-(gt?.04:0)-arch*.1;
    const side=[[w-.025,bottom],[w,bottom+.025],[w,h-.056],[w-.024,h-.014],[w-.09,h+.022],[.72,hood]];
    rows.push([...side.map(([x,y])=>[-x,y,z]),[0,hood+.024,z],...side.reverse().map(([x,y])=>[x,y,z])]);
  }
  strip(shell,paint,rows);
  for(const end of [-1,1]){
    const row=rows[end===1?112:0];
    strip(shell,paint,[row,row.map(([x,,z])=>[x,.12,z])]);
  }
  box(shell,rubber,0,.155,0,1.7,.12,4.68);
  const front=gt?-1.14:-1.03, rear=gt?1.71:1.59;
  const cab=[[front,.885-(gt?.07:0),.9],[-.32,roof-.035,.741],[-.18,roof,.73],
    [.56,roof-.012,.73],[.72,roof-.055,.75],[rear,.965-(gt?.07:0),.92]];
  strip(shell,glass,cab.map(([z,y,w])=>[[-w,y,z],[0,y+.024,z],[w,y,z]]));
  strip(shell,paint,cab.slice(1,5).map(([z,y,w])=>[[-w-.02,y+.01,z],[0,y+.049,z],[w+.02,y+.01,z]]));
  for(const s of [-1,1]) {
    const edge=cab.map(([z,y,w])=>[s*(w+.009),y,z]);
    strip(shell,glass,edge.map(([x,y,z])=>[[x,y,z],[s*.929,.866+.035*z-(gt?.07:0),z]]));
    for(let i=1;i<edge.length;i++) bar(shell,paint,edge[i-1],edge[i],i===5?.065:.038);
    bar(shell,paint,[.92*s,.87-(gt?.055:0),.39],[.739*s,roof,.38],.048);
    bar(shell,rubber,[.94*s,.844-(gt?.05:0),front],[.94*s,.92-(gt?.05:0),rear],.024);
    box(shell,rubber,s*1.009,.128,0,.115,.095,2.21);
    box(shell,yellow,s*1.068,.166,0,.014,.024,2.12);
    // Subdivide the door number so it follows a crease at either end.
    const door=mesh(shell,new T.PlaneGeometry(1.99,.59,18,3),logo,s*1.032,.494,0);
    door.rotation.y=s*Math.PI/2;
    box(shell,paint,1.052*s,.953-(gt?.073:0),-.68,.21,.096,.14).rotation.z=.16*s;
    bar(shell,rubber,[s*.892,.887-(gt?.07:0),-.64],[1.07*s,.94-(gt?.07:0),-.68]);
    for(const a of [-1,1]) {
      const tire=wheel(g,.898*s,.367,ax*a,s);
      wheels.push(tire);
      for(let i=0;i<13;i++){
        const point=t=>[s*1.028,.345+.404*Math.sin(t),ax*a+.407*Math.cos(t)];
        bar(shell,rubber,point(i*Math.PI/13),point((i+1)*Math.PI/13),.018);
      }
    }
    // LED signatures, corner ducts, spoiler brackets and bumper recesses.
    box(shell,rubber,.637*s,.515,-2.397,.5,.154,.044).rotation.z=s*.12;
    for(const y of [.49,.536]) box(shell,light,.643*s,y,-2.423,.442,.021,.009).rotation.z=s*.12;
    box(shell,rubber,.712*s,.272,-2.405,.231,.128,.021);
    box(shell,rubber,.65*s,.694,2.405,.555,.201,.025);
    for(let i=0;i<3;i++) box(shell,red,(.492+i*.151)*s,.708,2.424,.113,.103,.02).rotation.z=-s*.16;
    box(shell,metal,.76*s,.224,2.407,.251,.108,.04);
    box(shell,rubber,.76*s,.224,2.431,.226,.077,.014);
    box(shell,rubber,s*.689,gt?1.074:1.016,2.16,.046,gt?.39:.173,.25).rotation.x=.28;
    if(gt) box(shell,rubber,s*1.058,1.266,2.21,.034,.22,.48);
    if(detail) {
      for(let i=0;i<5;i++) bar(shell,metal,[s*.93,.875-(gt?.065:0),-.42+i*.14],
        [s*.77,roof-.06,-.28+i*.124],.007);
      for(let i=0;i<4;i++) box(shell,rubber,.498*s,.858-(gt?.095:0)-i*.005,-1.26-i*.108,.285,.026,.045);
    }
  }
  box(shell,rubber,0,.325,-2.405,1.033,.253,.033);
  for(let j=0;j<4;j++) box(shell,metal,0,.223+j*.057,-2.426,.967,.009,.008);
  box(shell,rubber,0,.139,2.18,1.96,.099,.556);
  for(let i=-3;i<=3;i++) box(shell,rubber,i*.158,.197,2.346,.029,.162,.253);
  panel(shell,banner,0,roof-.083,-.44,1.52,.142,Math.PI,-.93);
  panel(shell,logo,0,.615,2.419,.699,.284);
  panel(shell,logo,0,roof+.052,.187,1.32,.611,0,-Math.PI/2);
  const stripe=sign(String(c.number),'#131827','#ffffff',256,192);
  panel(shell,stripe,0,.899-(gt?.095:0),-1.53,.62,.611,0,-1.536).rotation.z=Math.PI;
  bake(shell);
  // Leave the splitter and spoiler separate so the actual part can break free.
  const frontLip=box(shell,rubber,0,.111,-2.19,1.96,.055,.56);
  const spoiler=box(shell,gt?rubber:paint,0,gt?1.258:1.104,2.207,2.124,.067,gt?.392:.245);
  spoiler.rotation.x=-.11;
  const shade=shadow(g,0,0,3.56,6.82);
  // Far cars are a small silhouette with two tail lights. No moving wheels,
  // fine decals or clearcoat shader until they are close to the player.
  const distant=group(g);
  box(distant,mat(c.color),0,.51,0,2.04,.821,4.76);
  box(distant,glass,0,1.08,.165,1.63,.41,1.98);
  for(const s of [-1,1])box(distant,red,.61*s,.67,2.384,.57,.135,.035);
  bake(distant); distant.visible=false;
  distant.traverse(o=>o.castShadow=false);
  g.userData={wheels,paint,shell,distant,shade,frontLip,spoiler};
  return g;
}

export function person(parent,color,helmet=white) {
  const g=group(parent), suit=mat(color), limbs=[];
  const torso=group(g);
  box(torso,suit,0,1.008,0,.518,.66,.359);
  box(torso,rubber,0,.79,0,.547,.104,.369);
  box(torso,white,0,1.19,0,.53,.089,.376);
  mesh(torso,new T.SphereGeometry(.276,18,12),helmet,0,1.563,0);
  mesh(torso,new T.SphereGeometry(.265,18,10),glass,0,1.59,.061).scale.y=.54;
  for(const s of [-1,1]) {
    const leg=group(g,s*.141,.728,0),arm=group(g,s*.339,1.271,0);
    box(leg,suit,0,-.306,0,.225,.633,.257);
    box(leg,rubber,0,-.646,.047,.235,.166,.369);
    box(arm,suit,0,-.239,0,.171,.53,.221);
    box(arm,rubber,0,-.546,0,.174,.172,.225);
    limbs.push(leg,arm);
  }
  bake(torso);g.userData.shade=shadow(g,0,0,1.32,.825);
  g.userData.wave=t=>{limbs[3].rotation.z=2.59+.44*Math.sin(10*t);};
  g.userData.move=(t,stride=1)=>{
    const a=Math.sin(t*11)*.59*stride;
    limbs.forEach((o,i)=>o.rotation.x=(i===0||i===3)?a:-a);
  };
  return g;
}

// A single-seat chassis with swept wishbones, venturi tunnels and two
// independently cambered wing stacks. Keep moving wheels out of the bake.
function rocket(g,shell,paint,c,logo) {
  const wheels=[],helm=group(g);
  const ring=(z,w,lo,hi)=>[
    [-w*.88,lo,z],[-w,lo+.08,z],[-w,hi-.08,z],[-w*.67,hi,z],[0,hi+.017,z],
    [w*.67,hi,z],[w,hi-.08,z],[w,lo+.08,z],[w*.88,lo,z]
  ];
  strip(shell,paint,[
    ring(-2.58,.12,.17,.34),ring(-2.42,.131,.17,.397),ring(-1.74,.166,.22,.49),
    ring(-.78,.32,.15,.675),ring(-.38,.361,.14,.689),ring(.47,.393,.14,.704),
    ring(.86,.352,.14,.963),ring(1.23,.279,.14,.821),ring(1.89,.181,.156,.548)
  ]);
  box(shell,paint,0,.27,-2.57,.23,.17,.022);
  box(shell,rubber,0,.13,.37,1.62,.065,2.75);
  box(shell,rubber,0,.166,1.75,1.13,.14,.82).rotation.x=-.14;
  for(let i=-3;i<=3;i++)box(shell,rubber,i*.144,.208,2.023,.017,.18,.43);
  const visor=mesh(helm,new T.SphereGeometry(.203,24,15),white,0,.793,.057);
  visor.scale.y=1.06;
  mesh(helm,new T.SphereGeometry(.202,22,10),glass,0,.816,.027).scale.y=.51;
  mesh(shell,new T.SphereGeometry(.34,24,12),rubber,0,.683,.016).scale.set(1,.24,1.46);
  box(shell,paint,0,1.01,.666,.269,.265,.289);
  box(shell,rubber,0,1.021,.515,.189,.145,.016);
  box(shell,yellow,0,1.17,.672,.322,.048,.081);
  bar(shell,rubber,[0,.675,-.532],[0,1.031,-.347],.036);
  const wingSign=sign('#'+c.number+'   ROCKET','#13182e','#ffffff',512,96);
  for(const s of [-1,1]){
    const pod=mesh(shell,new T.SphereGeometry(1,22,12),paint,s*.499,.38,.286);
    pod.scale.set(.305,.251,.928);pod.rotation.y=-s*.112;
    box(shell,rubber,s*.58,.423,-.419,.354,.158,.07).rotation.y=-s*.1;
    bar(shell,yellow,[s*.795,.455,-.308],[s*.742,.51,.582],.028);
    bar(shell,paint,[s*.288,.577,-.334],[s*.603,.762,-.41],.029);
    box(shell,paint,s*.607,.768,-.414,.166,.08,.101);
    for(let i=0;i<10;i++){
      const hoop=j=>[s*.338*Math.sin(j*.209),1.034-.18*(j/10)**3,.165-.52*Math.cos(j*.209)];
      bar(shell,rubber,hoop(i),hoop(i+1),.038);
    }
    for(const a of [-1,1]){
      const tire=wheel(g,s*.907,.367,a*1.584,s);
      tire.scale.x=a>0?1.42:1.21;
      wheels.push(tire);
      for(const y of [.265,.475])for(const off of [-.318,.318])
        bar(shell,rubber,[s*.145,y,a*1.584+off],[s*.857,.36,a*1.584],.031);
      bar(shell,metal,[s*.205,.561,a*1.56],[s*.844,.245,a*1.58],.018);
    }
    box(shell,paint,s*1.028,.223,-2.295,.041,.256,.58);
    box(shell,light,s*1.028,.26,-2.59,.042,.128,.018);
    box(shell,rubber,s*.19,.646,1.936,.042,.728,.15).rotation.x=.15;
    box(shell,paint,s*.886,.928,2.007,.045,.44,.54);
    panel(shell,logo,s*.911,.941,2.007,.467,.278,s*Math.PI/2);
    box(shell,red,s*.884,.966,2.281,.043,.265,.024);
  }
  for(let j=1;j<3;j++){
    box(shell,j===1?rubber:paint,0,.134+j*.071,-2.47+j*.15,2.04,.053,.211).rotation.x=-.17;
    box(shell,j===1?rubber:paint,0,.846+j*.109,1.879+j*.129,1.75,.064,.229).rotation.x=-.26;
  }
  panel(shell,wingSign,0,.979,2.265,1.69,.272,0,-.15);
  panel(shell,logo,0,.56,-1.58,.351,.49,0,-1.43).rotation.z=Math.PI;
  box(shell,red,0,.393,2.145,.163,.162,.058);
  const distant=group(g);
  box(distant,paint,0,.46,0,1.22,.49,4.35);
  box(distant,paint,0,1,2,1.81,.21,.46);
  for(const s of [-1,1]) for(const a of [-1,1])
    box(distant,rubber,.9*s,.37,1.58*a,.42,.718,.74);
  box(distant,red,0,.414,2.203,.224,.183,.043);
  bake(shell);bake(distant);distant.visible=false;
  distant.traverse(o=>o.castShadow=false);
  const frontLip=box(shell,paint,0,.134,-2.47,2.04,.053,.211);
  const spoiler=box(shell,paint,0,.846,1.879,1.75,.064,.229);
  frontLip.rotation.x=-.17;spoiler.rotation.x=-.26;
  const shade=shadow(g,0,0,3.45,6.6);
  g.userData={wheels,paint,shell,distant,shade,frontLip,spoiler,helm};
  return g;
}
