import * as T from 'three';
import {group, tex, box, panel, bar, mesh, cyl, mat, ink, metal, rubber, white, dark, glass, yellow, light, sign, bake, shadow, wheel, person} from './vegas-24-models.js';
import {mix,smooth,teams} from './vegas-24-kit.js';
import {makeCat} from '../shared/tabby-cat.js';

function tools(g,paint,x,z) {
  box(g,paint,x,.63,z,1.62,1.24,.76);
  box(g,rubber,x,1.279,z,1.72,.086,.82);
  for(let j=0;j<6;j++){
    box(g,dark,x,.19+j*.18,z-.39,1.46,.155,.036);
    box(g,metal,x,.246+j*.18,z-.42,1.1,.019,.019);
  }
  for(let i=0;i<4;i++){
    cyl(g,rubber,x+1.42,.156+i*.315,z,.419,.308,32);
    cyl(g,yellow,x+1.42,.189+i*.315,z,.42,.019,32);
  }
}

export function garage(parent) {
  const g=group(parent), trim=mat(0xcf1a27), backdrop=group(g);
  const concrete=tex(512,512,(c,w,h)=>{
    c.fillStyle='#777b85';c.fillRect(0,0,w,h);
    for(let i=0;i<19000;i++){
      c.fillStyle=i%2?'#ffffff19':'#00000022';c.fillRect(Math.random()*w,Math.random()*h,2,2);
    }
    c.strokeStyle='#3b3e48';c.lineWidth=3;c.strokeRect(0,0,w,h);
  });

  concrete.repeat.set(10,10);
  box(backdrop,mat(0xc5ccdc,.31,.32,{map:concrete}),0,-.086,0,24,.17,24);
  cyl(backdrop,rubber,0,.005,0,3.415,.022,112);
  cyl(backdrop,yellow,0,.016,0,3.36,.02,112);
  cyl(backdrop,mat(0x515664,.36,.36),0,.025,0,3.31,.024,112);
  box(backdrop,dark,0,2.8,6.4,24,6,.25);
  box(backdrop,metal,0,3.4,6.26,24,1.72,.13);
  box(backdrop,trim,0,2.38,6.19,24,.253,.14);
  box(backdrop,light,0,2.19,6.15,24,.043,.14);
  for(let x=-10;x<=10;x+=4) {
    tools(backdrop,trim,x,5.45);
    box(backdrop,rubber,x+2.27,2.6,5.99,.31,5.6,.63);
    box(backdrop,light,x+2.27,2.5,5.65,.064,3.82,.062);
    panel(backdrop,sign('VEGAS 24','#171e30','#ffcf23'),x,3.39,6.125,3,1,Math.PI);
  }
  // Open pit door and apron beyond it.
  box(backdrop,dark,0,5.29,.9,23,.33,13);
  for(let z=-5;z<=6;z+=2.6){
    box(backdrop,rubber,0,5,z,16,.3,.25);
    box(backdrop,light,0,4.81,z,14,.093,.145);
  }
  for(let z=-7;z<7;z+=6){
    box(backdrop,dark,5.9,2.6,z,.55,5.3,.5);
    box(backdrop,yellow,5.9,1.11,z,.61,2.22,.55);
    box(backdrop,light,5.57,3.6,z,.045,2.3,.19);
  }
  box(backdrop,dark,6,4.81,0,.53,1.38,15);
  box(backdrop,white,17,.61,0,.5,1.55,49);
  box(backdrop,trim,17,1.26,0,.6,.176,49);
  for(let j=0;j<7;j++) {
    box(backdrop,metal,25+j,1+j*.54,0,1.1,.6,62);
    box(backdrop,j%2?dark:trim,25+j,1.28+j*.54,0,.48,.28,61);
  }
  box(backdrop,rubber,26,8,0,9,.41,62);
  for(let z=-26;z<31;z+=5) box(backdrop,white,27,4,z,.28,8,.28);
  bake(backdrop);
  const cat=makeCat(T);g.add(cat);cat.position.set(-1.82,.046,1.34);cat.rotation.y=-2.56;
  shadow(g,-1.82,1.34,1.39,1.39);
  return {g,trim,cat};
}

export function paddock(parent,c) {
  const g=group(parent), fixed=group(g), paint=mat(c.color);
  const team=teams[c.team][0].toUpperCase();
  box(fixed,mat(0x676871),0,-.16,0,120,.3,160);
  for(const x of [-9,0,7]) box(fixed,white,x,.001,0,.104,.009,38);
  for(let i=0;i<9;i++){
    const x=i*10-40;
    box(fixed,dark,x,3.25,-26,10.15,6.5,8);
    box(fixed,metal,x,2.5,-21.91,7,5,.18);
    box(fixed,i%2?paint:yellow,x,6.5,-21.75,10,.41,.5);
    panel(fixed,sign('PIT   '+(i+1)),x,5.68,-21.59,4,1);
  }
  for(let j=0;j<3;j++) tools(fixed,paint,-10-j*2,-6);
  const truck=group(g);
  box(truck,dark,0,.61,-5.54,3.22,.491,11.03);
  for(const side of [-1,1]){
    box(truck,paint,side*1.62,2.17,-4.191,.132,2.78,8.48);
    panel(truck,sign(team,c.color),side*1.695,2.49,-4.117,6.72,1.39,side*Math.PI/2);
    box(truck,light,side*1.609,2.073,.086,.076,2.44,.077);
    for(const z of [-1.38,-2.65,-7.69,-10.19]) cyl(truck,rubber,side*1.52,.536,z,.533,.376).rotation.z=Math.PI/2;
  }
  box(truck,white,0,3.611,-4.2,3.38,.17,8.6);
  box(truck,paint,0,2,-9.936,3,3.37,3.296);
  box(truck,glass,0,2.82,-10.17,3.03,.988,2.94);
  panel(truck,sign('#'+c.number+'   '+team),0,2.28,-8.25,2.84,.83);
  bake(truck);
  const ramp=group(truck,0,.839,0);
  box(ramp,metal,0,0,1.51,3.26,.082,3.02);
  for(const side of [-1,1]) box(ramp,yellow,side*1.525,.049,1.497,.075,.022,3);
  const front=group(g),van=group(g);
  // Walkable cutaway. The near wall lifts away as the driver crosses the door.
  box(van,metal,-4,.18,-4.51,8,.42,4.6);
  box(van,white,-4,1.85,-6.77,8,3.12,.19);
  for(const x of [-7.92,-.08]) box(van,white,x,1.85,-4.51,.19,3.12,4.52);
  box(van,paint,-4,2.87,-6.64,7.91,.17,.13);
  box(van,dark,-6.58,.715,-5.12,2.291,.686,2.76);
  box(van,white,-6.58,1.103,-5.12,2.282,.259,2.788);
  box(van,paint,-6.58,1.25,-4.769,2.302,.21,2);
  box(van,white,-6.58,1.29,-6.036,1.649,.27,.568);
  box(van,rubber,-2.78,1.95,-6.57,3.225,1.539,.245);
  panel(van,sign('RACE CONTROL','#12213f','#4df8ff'),-2.78,1.95,-6.431,3,1);
  box(van,metal,-2.82,.879,-6,3.347,.9,1.169);
  box(van,dark,-2.82,1.369,-6,3.512,.121,1.196);
  for(const x of [-6.45,-1.55]) {
    box(front,white,x,1.81,-2.31,3.12,3.09,.224);
    box(front,paint,x,1.09,-2.14,3.12,.485,.157);
    box(front,glass,x,2.19,-2.135,2.59,.929,.141);
    cyl(front,rubber,x,.475,-2.145,.468,.317).rotation.x=Math.PI/2;
    cyl(front,metal,x,.475,-1.951,.246,.091).rotation.x=Math.PI/2;
  }
  box(front,white,-4,3.432,-4.5,8.137,.242,4.79);
  panel(front,sign('DRIVER VAN'),-4,3.119,-2.024,4.21,.779);
  box(van,yellow,-4,.123,-1.947,1.81,.245,.664);
  bake(fixed);bake(front);bake(van);
  const driver=person(g,c.color);
  return {g,driver,front,truck,animate(t,car) {
    const run=smooth(0,2.6,t),unload=smooth(3.55,6.65,t);
    truck.position.set(3,0,mix(8,-6,run));
    ramp.rotation.x=mix(-Math.PI/2,.28,smooth(2.39,3.61,t));
    const z=mix(-3,6,unload);
    car.position.set(3,Math.max(.016,.874-Math.max(0,z)*.286),truck.position.z+z);
    car.rotation.set(0,0,0);
    car.rotation.x=-.27*smooth(-1,1,z)*smooth(4,2,z);
  }};
}

export function crew(parent,c) {
  const g=group(parent), paint=mat(c.color);
  const workers=[],wheels=[];
  for(const s of [-1,1]) {
    const w=person(g,c.color,yellow);
    w.position.set(1.89,0,s*1.54); w.rotation.y=-Math.PI/2;
    workers.push(w);
    wheels.push(wheel(g,1.52,.361,1.54*s));
  }
  const fuel=person(g,c.color),clean=person(g,c.color,yellow);
  fuel.position.set(-1.7,0,1.38);fuel.rotation.y=Math.PI/2;
  clean.position.set(.17,0,2.982);clean.rotation.y=Math.PI;
  const can=group(g,-1.32,1.29,1.486);
  cyl(can,yellow,0,0,0,.216,.731);box(can,rubber,0,.395,0,.244,.1,.076);
  bar(can,metal,[0,-.29,0],[.353,-.41,0],.049);
  fuel.visible=can.visible=!c.rocket;
  const rag=box(g,white,0,1.22,2.186,.396,.169,.248);
  const out=person(g,c.color),into=person(g,c.color,yellow);
  const board=group(g,-2.99,0,-2.1);
  box(board,paint,0,1.16,0,.082,2.32,.083);
  panel(board,sign('BOX  #'+c.number),0,2.487,0,2.79,.759,1.97);
  return {g,animate(t,change) {
    workers.forEach((o,i)=>{
      o.scale.y=.68+.036*Math.sin(t*9);
      o.userData.move(t,1.5);
      const pull=smooth(1,3,t)*smooth(6,4,t);
      wheels[i].position.x=.92+pull*1.51;
      wheels[i].visible=pull>.015;
      wheels[i].rotation.x=t*4;
    });
    fuel.userData.move(t*.34); can.rotation.z=-smooth(0,2,t)*smooth(7,5,t)*.97;
    clean.userData.move(t,.83); rag.position.x=Math.sin(t*5)*.565;
    out.visible=change&&t<6; into.visible=change&&t<7.1;
    // Climb over the sill and step down while the next driver comes forward.
    for(const [o,u,side] of [[out,smooth(.48,4.8,t),-1],[into,smooth(7.1,3.18,t),1]]) {
      o.position.set(u*3.58,.74*Math.sin(Math.PI*u)*smooth(.86,.35,u),side*u*1.13);
      o.scale.y=.64+.36*u;o.rotation.y=-side*Math.PI/2;
      o.userData.move(t,.76);
    }
  }};
}
