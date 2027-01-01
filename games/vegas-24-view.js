import * as T from 'three';
import {RGBELoader} from 'three/addons/loaders/RGBELoader.js';
import {carModel,group,tex,box,mat,ink,light,sign,panel} from './vegas-24-models.js';
import {garage,paddock,crew} from './vegas-24-paddock.js';
import {circuit,skyDome} from './vegas-24-track.js';
import {streetPose,street} from './vegas-24-street.js';
import {stripCircuit} from './vegas-24-strip.js';
import {rescue} from './vegas-24-rescue.js';
import {localIncident,CAUTION_TIME} from './vegas-24-incidents.js';
import {timingTower} from './vegas-24-tower.js';
import {pose as ovalPose,oval} from './vegas-24-oval.js';
import {mix,clamp,HOUR,order,wrap} from './vegas-24-kit.js';

function release(root) {
  // A full rebuild retires geometry, textures and shader references together.
  root.removeFromParent();
  root.traverse(o=>{
    if(!o.isMesh&&!o.isPoints) return;
    if(o.isInstancedMesh)o.dispose();
    if(o.isInstancedMesh||o.geometry.type!=='BoxGeometry'&&o.geometry.type!=='PlaneGeometry') o.geometry.dispose();
    const m=o.userData.original||o.material;
    m.map?.dispose();m.dispose();
    if(m!==o.material)o.material.dispose();
  });
}
function effects(scene) {
  const make=(color,count,size)=>{
    const geo=new T.BufferGeometry(),pos=new T.BufferAttribute(new Float32Array(count*3),3);
    geo.setAttribute('position',pos);
    const sprite=tex(32,32,c=>{
      const d=c.createRadialGradient(16,16,1,16,16,16);
      d.addColorStop(0,'#ffffffff');d.addColorStop(1,'#ffffff00');c.fillStyle=d;c.fillRect(0,0,32,32);
    });
    const m=new T.PointsMaterial({color,size,map:sprite,transparent:true,opacity:size>1?.22:1,depthWrite:false});
    const points=new T.Points(geo,m);points.frustumCulled=false;scene.add(points);return points;
  };
  const smoke=make(0xf6f6ff,20,1.45),fire=make(0xffb312,42,.13);
  return (c,car,t,brake)=>{
    smoke.visible=!!c && c.v>9 && (brake||c.hit>0||Math.abs(c.side)>6.4);
    fire.visible=!!c && c.hit>0;
    if(!smoke.visible&&!fire.visible) return;
    for(const fx of [smoke,fire]){
      fx.position.copy(car.position);fx.quaternion.copy(car.quaternion);
      const attr=fx.geometry.attributes.position;
      for(let j=0;j<attr.count;j++){
        const u=(t*(fx===fire?3:1.8)+j*.371)%1;
        attr.setXYZ(j,(j%2?-1:1)*(.92+u*Math.sin(76*j)),.18+u*(.56+.42*Math.cos(j)),1.4+u*4);
      }
      attr.needsUpdate=true;
    }
  };
}

export function createView(canvas) {
  const renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'});
  renderer.outputColorSpace=T.SRGBColorSpace;
  renderer.toneMapping=T.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.08;
  renderer.shadowMap.type=T.PCFSoftShadowMap;
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(52,1,.1,1900);
  const sun=new T.DirectionalLight(0xffecd3,2.6),fill=new T.HemisphereLight(0xe4efff,0xadb3ce,1.5);
  sun.shadow.mapSize.set(1024,1024);
  Object.assign(sun.shadow.camera,{left:-15,right:15,top:15,bottom:-15,near:1,far:95});
  sun.shadow.normalBias=.028; sun.shadow.bias=-.00028;
  scene.add(fill,sun,sun.target);
  scene.fog=new T.FogExp2(0xc8cdde,.0013);
  const sky=skyDome(scene),particles=effects(scene);
  const noon=new T.Color(0xffebce), haze=new T.Color(0xe1d6cb),sunOffset=new T.Vector3();
  const home=garage(scene);
  const pmrem=new T.PMREMGenerator(renderer);
  const env=new RGBELoader().loadAsync(new URL('./race-city-assets/venice_sunset_1k.hdr',import.meta.url).href)
    .then(texture=>{
      scene.environment=pmrem.fromEquirectangular(texture).texture;
      texture.dispose();pmrem.dispose();
    });
  let preview,world,track,lot,cars,pit,stage,responders,high=true;
  function resize(quality=high){
    high=quality;
    renderer.shadowMap.enabled=sun.castShadow=high;
    renderer.setPixelRatio(Math.min(devicePixelRatio,high?1.5:1,Math.sqrt((high?2100000:850000)/(innerWidth*innerHeight))));
    renderer.setSize(innerWidth,innerHeight,false);
  }
  function choose(c) {
    if(preview) release(preview);
    preview=carModel(home.g,c);preview.position.y=.044;
    home.trim.color.set(c.color);
  }
  function build(r,id) {
    if(world){track.dispose?.();release(world);}
    world=group(scene);
    cars=r.cars.map(c=>carModel(world,c,c.id===id));
    track=(r.street?stripCircuit:circuit)(world,r.cars);
    track.updateTower=timingTower(track.g,r.street,document.getElementById('towerScreen'));
    responders=[];
    lot=paddock(world,r.cars[id]); pit=crew(world,r.cars[id]);stage=null;
  }
  function podium(r) {
    stage=group(world);
    box(stage,mat(0x161b36),0,-.261,0,120,.5,120);
    const ranking=order(r);
    for(const [i,x,h] of [[0,0,1.73],[1,-5.4,1.11],[2,5.4,.69]]) {
      const c=ranking[i];
      box(stage,mat(c.color),x,h/2,0,5.29,h,4.9);
      panel(stage,sign((i+1)+'     #'+c.number),x,h/2,2.46,3.9,h*.91);
      const model=carModel(stage,c,false);
      model.position.set(x,h+.026,0);model.rotation.y=2.22;
    }
  }
  function frame(x,y,z,tx,ty,tz,fov,offset=0,vertical=0,roll=0){
    camera.position.set(x,y,z);camera.up.set(0,1,0);
    camera.lookAt(tx,ty,tz);camera.rotateZ(roll);
    camera.fov=fov;
    camera.setViewOffset(innerWidth,innerHeight,offset*innerWidth,vertical*innerHeight,innerWidth,innerHeight);
    sun.target.position.set(tx,ty,tz);
  }
  function draw(state,t) {
    const {phase,race:r,id,walk,brake}=state;
    const homeMode=phase==='garage', intro=phase==='intro', results=phase==='results';
    const onFoot=phase==='walk'||intro, onTrack=!homeMode&&!onFoot&&!results;
    const follow=state.follow??id;
    const c=r?.cars[follow],me=cars?.[follow],stop=onTrack&&follow===id&&c.pit==='service';
    const pose=r?.street?streetPose:ovalPose,{length,low,high:edge}=r?.street?street:oval;
    const incident=onTrack?localIncident(r,c):null;
    const wreck=incident&&incident===c;
    const night=r?.street&&onTrack;
    let crashCam;
    home.g.visible=homeMode;
    if(world) {
      world.visible=!homeMode;
      track.g.visible=onTrack;
      lot.g.visible=onFoot;
      pit.g.visible=stop;
      if(stage)stage.visible=results;
      for(const car of cars)car.visible=false;
      for(const responder of responders)responder?.animate(r,null);
    }
    if(homeMode) {
      const portrait=innerWidth<710;
      const width=portrait?innerWidth:innerWidth-document.getElementById('setup').offsetWidth;
      const aspect=width/innerHeight;
      const angle=.96+.073*Math.sin(t*.47);
      const dist=Math.max(7.16,9.22/aspect);
      frame(-Math.sin(angle)*dist,1.24+dist*.119,-Math.cos(angle)*dist,0,.77,0,39,
        portrait?0:(innerWidth-width)/innerWidth*.5,portrait?.295:-.025);
      home.cat.userData.tail.rotation.y=Math.sin(t*3)*.69;
      home.cat.userData.head.rotation.y=Math.sin(t*1.31)*.27;
    } else if(results) {
      if(stage&&stage.userData.live!==state.live){release(stage);stage=null;}
      if(!stage){podium(r);stage.userData.live=state.live;}
      frame(0,6.6,Math.max(14,24/camera.aspect),0,1,0,40,0,-.01);
    } else if(onFoot) {
      me.visible=!walk.away;
      if(me.userData.helm)me.userData.helm.visible=false;
      lot.animate(intro?state.timer:7,me);
      lot.front.visible=!walk.inside;
      const driver=lot.driver;
      driver.visible=!intro;
      driver.position.set(walk.x,walk.inside?.401:.01,walk.z);
      driver.rotation.y=walk.angle;
      driver.userData.move(t,walk.moving?1:0);
      if(intro) frame(11,4.8,lot.truck.position.z+8.5,2.45,1.34,me.position.z-1.1,53);
      else if(walk.inside) frame(-4,4.41,1.16,-4,1.34,-4.77,51);
      else frame(walk.x*.58,6.8,Math.max(9.5,14/camera.aspect),walk.x*.58,1,-1.6,51);
    } else {
      for(const other of r.cars) {
        // As the chassis spins, keep its long edge on the road side of
        // the wall. Simulation distance stays fixed at the point of impact.
        const recoil=other.spin?Math.abs(Math.sin(other.spin))*1.55:0;
        const lane=recoil?clamp(other.lane,low+recoil,edge-recoil):other.lane;
        const model=cars[other.id],p=pose(other.dist,lane);
        const gap=Math.abs(wrap(other.dist-c.dist+length/2,length)-length/2);
        const rescuing=other.dnf&&r.elapsed<other.crash.hit+CAUTION_TIME;
        model.visible=other===incident||rescuing||(!other.dnf&&(!other.finish||other===c)&&gap<(high?420:205));
        if(!model.visible) continue;
        const detailed=other.dnf||gap<(high?62:30);
        if(model.userData.helm)model.userData.helm.visible=detailed&&(!other.crash||r.elapsed<other.crash.hit);
        model.userData.shell.visible=detailed;
        model.userData.distant.visible=!detailed;
        model.position.set(p.x,p.y+.029,p.z);
        model.rotation.set(0,p.yaw,p.bank,'YXZ');
        model.rotateY((other.spin||0)-Math.atan2(other.side,Math.max(16,other.v)));
        for(const tire of model.userData.wheels) {
          tire.rotation.x=-other.dist/.365;
          tire.visible=detailed&&!(other===c&&stop&&tire.position.x>0&&c.service>1&&c.service<6);
        }
        model.userData.paint.envMapIntensity=r.endurance&&r.elapsed>230&&r.elapsed<870?.58:1.15;
        if(other.dnf) {
          const responder=responders[other.id]??=rescue(track.g,other.color);
          const cam=responder.animate(r,model,other,pose);
          if(other===incident)crashCam=cam;
        }
      }
      track.updateTower(r,id);
      track.trails?.(r,cars);
      const p=pose(c.dist,c.lane);
      if(stop) {
        pit.g.position.set(p.x,p.y+.064,p.z);pit.animate(c.service,c.change);
        me.position.y+=.066;
        frame(p.x+7.58,3.47,p.z-5.12,p.x,1.14,p.z,47);
      } else {
        const back=pose(c.dist-(night?7.12:8.55),c.lane), ahead=pose(c.dist+(night?11:14),c.lane+c.side*.14);
        frame(back.x,back.y+(night?2.38:3.21),back.z,ahead.x,ahead.y+(night?.32:.21),ahead.z,
          52+clamp(c.v/12,0,7),0,0,p.bank*.47);
      }
    }
    particles(onTrack&&!stop&&!wreck?c:null,me,t,brake&&!c?.mate&&!c?.autoPit);
    const hour=night?23:r?.endurance&&!homeMode?(15+r.elapsed/HOUR)%24:15.65;
    const day=sky(camera,hour);
    fill.intensity=mix(.68,1.46,day);
    sun.intensity=mix(.91,2.46,day);
    sun.color.set(0xbdd9ff).lerp(noon,day);
    sun.position.copy(sun.target.position).add(sunOffset.set(homeMode?-7:-16,27,-14));
    scene.fog.color.set(0x22263f).lerp(haze,day);
    if(onTrack)track.lights(day,r.elapsed);
    const main=wreck?crashCam:camera;
    if(crashCam) {
      crashCam.aspect=wreck?camera.aspect:1.6;
      crashCam.updateProjectionMatrix();
    }
    scene.fog.density=night?.00265:.0013;
    if(night) {
      fill.intensity=1.46;sun.intensity=2.26;
      track.reflect(renderer,scene,main,high);
    }
    renderer.render(scene,main);
    if(crashCam&&!wreck){
      // A small live incident camera keeps the driver's eyes on the road.
      const w=Math.min(256,innerWidth*.24),h=w/1.6,y=innerHeight-h-112;
      renderer.setScissorTest(true);renderer.setScissor(innerWidth-w-15,y,w,h);
      renderer.setViewport(innerWidth-w-15,y,w,h);
      renderer.render(scene,crashCam);
      renderer.setScissorTest(false);renderer.setViewport(0,0,innerWidth,innerHeight);
    }
  }
  resize();
  addEventListener('resize',()=>resize());
  return {choose,build,draw,resize,env,stats:()=>renderer.info.render,
    model:id=>cars[id],responder:id=>responders[id]};
}
