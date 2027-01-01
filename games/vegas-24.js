import {PlayTogether,roomFromUrl} from '../shared/play-together.js';
import {grid,step,entry,order,telemetry,teams,paints,clamp,mix,STEP,SERVICE,STINT,TOP,
  clock,driverName,driverLabel,boxDue,requestBox,selectDriver} from './vegas-24-kit.js';
import {pose,oval} from './vegas-24-oval.js';
import {street,streetPose,south} from './vegas-24-street.js';
import {incident,localIncident,WATCH_AFTER,slowZone} from './vegas-24-incidents.js';
import {createView} from './vegas-24-view.js';

const $=id=>document.getElementById(id);
function show(id,on){ const el=$(id); if(el.hidden===!!on) el.hidden=!on; }
function text(id,value){ if($(id).textContent!==value) $(id).textContent=value; }
const testing=new URLSearchParams(location.search).has('test');
const touch=navigator.maxTouchPoints>0;
document.body.classList.toggle('touch',touch);
const view=createView($('road'));
let high=localStorage.getItem('vegasQuality')?localStorage.vegasQuality==='high':!touch;
function quality(next) {
  high=next;view.resize(high);
  for(const b of document.querySelectorAll('.quality')) b.textContent='Graphics: '+(high?'High':'Medium');
}
quality(high);
for(const b of document.querySelectorAll('.quality')) b.onclick=()=>{
  quality(!high);localStorage.vegasQuality=high?'high':'medium';
};
const config={team:0,color:paints[0],number:11,gt:false,name:driverName(localStorage.vegasDriver)||'WESTON'};
$('driverName').value=config.name;
$('driverName').oninput=e=>{
  const field=e.target;
  const name=driverName(field.value);
  if(field.value!==name){
    const caret=driverName(field.value.slice(0,field.selectionStart)).length;
    field.value=name;field.setSelectionRange(caret,caret);
  }
  config.name=name||'WESTON';
  try {localStorage.vegasDriver=config.name;} catch {}
};
$('driverName').onblur=()=>$('driverName').value=config.name;
let level=1,endurance=false,ready=false,paused=false;
const spawn=away=>({x:0,z:2,angle:Math.PI,inside:false,moving:false,away,target:null});
const state={phase:'garage',race:null,id:0,walk:spawn(false),timer:0,brake:false};
const me=()=>state.race?.cars[state.id];
const isRace=()=>state.phase==='race'||state.walk.away||state.live;
const course=r=>r.street?street:oval;
const spectating=()=>me()?.dnf&&state.race.elapsed>=me().crash.hit+WATCH_AFTER;
function newRace(players){
  return grid(players,endurance,level,config.rocket,testing?9321:undefined);
}
function select(id,index) {
  [...$(id).children].forEach((b,i)=>b.setAttribute('aria-pressed',i===index));
}
function preview() {
  select('colors',paints.indexOf(config.color));select('classes',Number(config.gt));
  text('plateNo','#'+config.number);text('plateTeam',teams[config.team][0]);
  text('plateClass',config.rocket?'Rocket Racers':config.gt?'GT Coupe':'Stock Car');
  view.choose(config);
}
for(const [i,[name]] of teams.entries()) $('team').add(new Option(name,i));
$('team').onchange=()=>{
  config.team=+$('team').value;config.color=teams[config.team][1];preview();
};
$('number').oninput=()=>{
  if($('number').value) {config.number=entry({number:$('number').value}).number;preview();}
};
$('number').onchange=()=>$('number').value=config.number;
paints.forEach((color,i)=>{
  const b=document.createElement('button');
  b.setAttribute('aria-label',['Red','Blue','Orange','Teal','Purple','Pink','White','Black'][i]);
  b.style.setProperty('--color',color);
  b.onclick=()=>{config.color=color;preview();};$('colors').append(b);
});
function setTrack(i) {
  config.rocket=!!i;select('tracks',i);
  text('trackTitle',i?'Vegas Street Circuit':'Stock Car Oval');
  show('classes',!i);show('rocketTip',i);
  $('modes').lastElementChild.innerHTML=i?'Full Race<small>70 laps · ~30 min</small>':'Vegas 24<small>24 min · Driver swaps</small>';
  preview();
}
for(const [id,change] of Object.entries({
  tracks:setTrack,classes:i=>{config.gt=!!i;preview();},levels:i=>level=i,modes:i=>endurance=!!i
})) [...$(id).children].forEach((b,i)=>b.onclick=()=>{select(id,i);change(i);});
preview();

// Engine and start lights are synthesized locally after a gesture.
let audio,engine,gain,sound=true,lastImpact=null;
function impactSound(kind,landing=false) {
  if(!audio||!sound)return;
  const boom=kind==='explosion';
  const length=landing?.4:boom?.72:kind==='puncture'?.18:.34;
  const noise=audio.createBuffer(1,Math.round(audio.sampleRate*length),audio.sampleRate);
  const samples=noise.getChannelData(0);
  for(let i=0;i<samples.length;i++)samples[i]=(Math.random()*2-1)*(1-i/samples.length)**2;
  const source=audio.createBufferSource(),filter=audio.createBiquadFilter(),volume=audio.createGain();
  source.buffer=noise;filter.frequency.value=boom?380:1200;volume.gain.value=landing?.09:.16;
  source.connect(filter).connect(volume).connect(audio.destination);source.start();
}
function startAudio() {
  if(!window.AudioContext) return;
  if(!audio) {
    audio=new AudioContext();engine=audio.createOscillator();gain=audio.createGain();
    const filter=audio.createBiquadFilter();filter.frequency.value=470;
    engine.type='sawtooth';gain.gain.value=0;
    engine.connect(filter).connect(gain).connect(audio.destination);engine.start();
  }
  audio.resume();
}
function beep(hz) {
  if(!audio||!sound) return;
  const tone=audio.createOscillator(),env=audio.createGain();
  tone.frequency.value=hz;tone.connect(env).connect(audio.destination);
  env.gain.setValueAtTime(.065,audio.currentTime);
  env.gain.exponentialRampToValueAtTime(.001,audio.currentTime+.27);
  tone.start();tone.stop(audio.currentTime+.28);
}
$('sound').onclick=()=>{sound=!sound;text('sound',sound?'Sound on':'Sound off');};
const keys=new Set(),held=new Map();
let joyX=0,joyZ=0;
function clearInput(){ keys.clear();joyX=joyZ=0;held.clear();
  for(const btn of document.querySelectorAll('.held')) btn.classList.remove('held');
  $('stick').firstElementChild.style.transform='';
}
function input() {
  const pressed=(a,b)=>keys.has(a)||keys.has(b)||[...held.values()].includes(a);
  return {steer:clamp(+pressed('ArrowRight','KeyD')-pressed('ArrowLeft','KeyA')+joyX,-1,1),
    gas:pressed('ArrowUp','KeyW')||joyZ<-.2,brake:pressed('ArrowDown','KeyS')||keys.has('Space')||joyZ>.2};
}
for(const b of document.querySelectorAll('[data-key]')) {
  b.onpointerdown=e=>{
    e.preventDefault();b.setPointerCapture(e.pointerId);held.set(e.pointerId,b.dataset.key);b.classList.add('held');
  };
  b.onlostpointercapture=b.onpointercancel=b.onpointerup=e=>{held.delete(e.pointerId);b.classList.remove('held');};
}
function stick(e) {
  const el=$('stick'),b=el.getBoundingClientRect();
  if(!el.hasPointerCapture(e.pointerId)) return;
  joyX=clamp((e.clientX-b.left-b.width/2)/50,-1,1);
  joyZ=clamp((e.clientY-b.top-b.height/2)/50,-1,1);
  el.firstElementChild.style.transform='translate('+joyX*37+'px,'+joyZ*37+'px)';
}
$('stick').onpointerdown=e=>{$('stick').setPointerCapture(e.pointerId);stick(e);};
$('stick').onpointermove=stick;
$('stick').onlostpointercapture=()=>{joyX=joyZ=0;$('stick').firstElementChild.style.transform='';};
addEventListener('blur',clearInput);
addEventListener('keydown',e=>{
  if(!window.arcadeAgeOk||state.phase==='garage'||state.phase==='results')return;
  if(e.code==='Escape'&&!e.repeat){ toggleMenu();return; }
  if(!$('settings').hidden)return;
  if(['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code))e.preventDefault();
  keys.add(e.code);
  if(!e.repeat&&e.code==='KeyE'&&!$('action').hidden)action();
  if(!e.repeat&&e.code==='KeyP'&&!$('box').hidden)box();
  if(!e.repeat&&e.code==='KeyC'&&!$('swap').hidden)changeDriver();
  if(!e.repeat&&e.code==='KeyL'&&state.phase==='race')toggleTower();
});
addEventListener('keyup',e=>keys.delete(e.code));

// The room host advances both cars and every AI. Only controls travel upstream.
let net=null,peer=null,remote={},remoteTime=0,sendTime=0,receivedAt=0;
let snapshots=[],sequence=0,applied=-1;
const guest=()=>net?.code&&!net.isHost;
function lobby() {
  const connected=!!net?.code;
  text('together',connected?'Leave room':'Play Together');
  text('roomStatus',connected?'Room '+net.code+' · '+(peer?(guest()?'Host picks race':'Two racers'):'Waiting for driver 2'):'');
  for(const id of ['levels','modes','tracks'])for(const b of $(id).children)b.disabled=!!guest();
  $('start').disabled=!ready||(connected&&!peer);
}
function leave() {
  net?.disconnect();net=peer=null;remote={};snapshots=[];applied=-1;sequence=0;sendTime=0;lobby();
}
function setPeer(list) {
  peer=list.find(p=>p.id!==net.id)?.id||null;
  if(!peer&&state.race) {
    const other=state.race.cars[1-state.id];
    other.human=false;
    remote={};
  }
  lobby();
}
function connect(code) {
  leave();
  const client=PlayTogether({game:'vegas-24',name:code?'Driver 2':'Driver 1',
    onRoom(room){
      if(net!==client)return;
      setPeer(room.peers);show('room',false);text('roomError','');
    },
    onPeers(list){if(net===client)setPeer(list);},
    onPeer(p) {
      if(net!==client||p.id!==peer||!p.data)return;
      remote=p.data;remoteTime=performance.now();
      if(guest()&&state.phase==='garage') {
        if(!!config.rocket!==!!remote.config?.rocket)setTrack(Number(!!remote.config?.rocket));
        level=clamp(remote.level|0,0,2);endurance=!!remote.endurance;
        select('levels',level);select('modes',Number(endurance));
      }
    },
    onEvent(ev,from) {
      if(net!==client||from!==peer||!client.isHost||!isRace())return;
      const c=state.race.cars[1];
      if(ev.type==='box')requestBox(state.race,c);
      if(ev.type==='drive')selectDriver(state.race,c,!!ev.value);
    },
    onWorld(world,from) {
      if(net!==client||from!==peer||!guest()||world.seq<=applied||world.race?.cars?.length!==12)return;
      if(!['grid','countdown','race'].includes(state.phase)&&!state.walk.away&&!state.live)return;
      applied=world.seq;
      if(state.phase==='grid') {
        state.id=1;view.build(world.race,1);
      }
      state.race=world.race;
      if(!state.walk.away&&!state.live)state.phase=world.phase;
      state.timer=world.timer;
      receivedAt=performance.now();
      snapshots.push({time:receivedAt,cars:world.race.cars.map(c=>[c.dist,c.lane])});
      if(snapshots.length>2)snapshots.shift();
      if(world.race.done)finish();
    },
    onStatus(s) {
      if(net!==client)return;
      if(s==='reconnect') {
        // A race keeps running locally with an automatic replacement driver.
        if(state.race) state.race.cars[1-state.id].human=false;
        leave();text('roomStatus','Room closed · Solo race');
      }
    },
    onError(message){if(net===client){text('roomError',message);show('room',true);leave();}}
  });
  net=client;
  if(code)net.join(code);else net.create();
}
function network(now) {
  if(!net?.code||state.phase==='results'&&!state.live||now-sendTime<60)return;
  sendTime=now;
  const r=state.race;
  if(net.isHost && (isRace()||state.phase==='countdown')) {
    net.sendWorld({race:r,phase:state.phase==='countdown'?'countdown':'race',timer:state.timer,seq:++sequence});
  } else net.sendState({config,level,endurance,ready:state.phase==='grid',input:input()});
}
$('together').onclick=()=>{if(net)leave();else show('room',true);};
$('create').onclick=()=>connect();
$('join').onclick=()=>{const code=$('code').value.trim();if(code)connect(code);else text('roomError','Type a room code.');};
$('cancel').onclick=()=>{leave();show('room',false);};
window.arcadeWhenReady(()=>{if(roomFromUrl())connect(roomFromUrl());});

function start() {
  startAudio();
  toggleTower(false);
  lastImpact=null;state.id=guest()?1:0;
  state.race=newRace(peer?(guest()?[entry(remote.config),config]:[config,entry(remote.config)]):[config]);
  state.phase='intro';state.timer=0;state.walk=spawn(false);
  view.build(state.race,state.id);clearInput();
}
$('start').onclick=start;
function reset() {
  leave();clearInput();paused=false;show('settings',false);
  state.live=false;state.follow=null;state.phase='garage';state.walk=spawn(false);state.id=0;state.race=null;
  history.replaceState(null,'',location.pathname);
}
$('again').onclick=$('reset').onclick=reset;
function toggleMenu() {
  const open=$('settings').hidden;
  show('settings',open);clearInput();
  paused=open&&!net?.code&&!state.walk.away;
  if(open) text('settingsTitle',state.walk.inside?'Race control':paused?'Paused':'Live race');
}
$('menu').onclick=$('resume').onclick=toggleMenu;
function toggleTower(open=$('tower').hidden) {
  show('tower',open);show('board',!open);
  $('board').setAttribute('aria-expanded',open);
}
$('board').onclick=()=>toggleTower(true);
$('tower').onclick=()=>toggleTower(false);
function standings(r,c) {
  return order(r).map((o,i)=>'<span class="'+(o===c?'mine':'')+'"><b>P'+(i+1)+' &nbsp; #'+Number(o.number)+'</b> '+driverLabel(o)+
    (o.dnf?' · DNF L'+Number(o.dnf):' · L'+Number(o.lap))+'</span>').join('');
}
function finish(live=false) {
  if(state.phase==='results'&&!state.live)return;
  state.live=live;
  const r=state.race,c=me(),p=order(r).indexOf(c)+1;
  text('resultTitle',c.dnf?'Good try! Next race!':'Good race!');
  $('confetti').replaceChildren();
  markup('classification',standings(r,c));
  if(c.dnf) {
    text('finish','DNF · Lap '+c.dnf+' · Driver is OK!');
    text('record',live?'Your friend is still racing':'');
  } else {
    const key='vegas24.best.'+(r.street?'street'+r.laps:r.endurance?'24':'5')+'.'+r.level+'.'+Number(c.gt);
    let last;
    try { last=JSON.parse(localStorage.getItem(key)); } catch {}
    const result={position:Math.min(p,last?.position||12),lap:Math.min(last?.lap||Infinity,c.best||Infinity)};
    try { localStorage.setItem(key,JSON.stringify(result)); } catch {}
    text('finish','Place '+p+' of 12   ·   '+c.lap+' laps   ·   Best lap '+(c.best?c.best.toFixed(2)+'s':'—'));
    text('record','Personal best   ·   Place '+result.position+(isFinite(result.lap)?'   /   '+result.lap.toFixed(2)+'s':''));
    for(let i=0;i<92;i++) {
      const dot=document.createElement('i');
      dot.style.cssText='left:'+Math.random()*97+'%;background:'+paints[i%7]+';animation-delay:-'+Math.random()*3+'s';
      $('confetti').append(dot);
    }
  }
  state.phase='results';state.walk=spawn(false);show('settings',false);paused=false;clearInput();
  if(!live&&net?.isHost)net.sendWorld({race:r,phase:'race',timer:0,seq:++sequence});
}
$('skipRace').onclick=()=>{
  if(!spectating())return;
  const r=state.race;
  // Never skip another human's race. A retired host still runs the room.
  if(net?.code&&peer){finish(true);return;}
  while(!r.done)step(r,[],course(r));
  finish();
};
function action() {
  const w=state.walk;
  if(state.phase==='intro'){state.timer=7;return;}
  if(state.phase!=='walk')return;
  if(w.inside) {toggleMenu();return;}
  if(w.away){watch();return;}
  if(Math.hypot(w.x-3,w.z)<3.03){
    state.phase='approach';me().dist=-157;me().lane=-7;clearInput();
  } else w.target=[1.35,1.46];
}
$('action').onclick=action;
$('goGrid').onclick=()=>{
  state.phase='grid';state.walk=spawn(false);clearInput();
};
function walkToVan() {
  if(state.phase==='race'){
    state.walk=spawn(true);state.phase='walk';clearInput();
  }
  state.walk.target=state.walk.inside?[-4,.35]:[-4,-4.03];
}
$('goVan').onclick=walkToVan;
function watch() {
  state.phase='race';state.walk=spawn(false);clearInput();show('settings',false);
}
$('watch').onclick=watch;
function box(){
  if(guest())net.sendEvent({type:'box'});
  else requestBox(state.race,me());
}
$('box').onclick=box;
function chooseDriver(value) {
  if(guest())net.sendEvent({type:'drive',value});
  else selectDriver(state.race,me(),value);
}
function changeDriver() {
  if(state.walk.away)watch();
  chooseDriver(me().mate);
}
$('changeDriver').onclick=changeDriver;
$('drive').onclick=()=>chooseDriver(true);
$('skip').onclick=()=>{
  if(net?.code||!me().mate||me().dnf)return;
  watch();
  // Advance the complete simulation, including other pit strategies and laps.
  const r=state.race;
  while(!r.done&&me().mate&&!(me().pit==='service'&&me().service>=4)) step(r,[],oval);
  if(r.done)finish();
};
function walkStep(w,controls,dt) {
  let x=controls.steer,z=Number(controls.brake)-Number(controls.gas);
  if(x||z)w.target=null;
  if(w.target) {
    const [tx,tz]=w.target;
    x=tx-w.x;z=tz-w.z;
    if(Math.abs(x)>.12&&tz<0&&w.z>=-1.65)z=0;
    if(Math.hypot(x,z)<.09)w.target=null;
  }
  const len=Math.hypot(x,z);
  w.moving=len>.04;
  if(!w.moving)return;
  w.angle=Math.atan2(x,z);
  const d=Math.min(len,dt*4.25);
  let nx=w.x+x/len*d,nz=w.z+z/len*d;
  if(w.inside){
    nx=clamp(nx,-7.41,-.61);nz=Math.max(nz,-4.93);
    if(nx<-5.13&&nz<-3.35) {if(w.z>=-3.35)nz=-3.35;else nx=-5.13;}
    if(Math.abs(nx+4)>.68)nz=Math.min(nz,-2.74);
    if(nz>-2.33)w.inside=false;
  } else {
    nx=clamp(nx,-8.71,7);nz=clamp(nz,-2.64,4.75);
    if(Math.abs(nx+4)>.68)nz=Math.max(nz,-1.59);
    if(!w.away&&Math.abs(nx-3)<1.26&&nz<2.63) {
      if(w.z>=2.63)nz=2.63;else nx=w.x;
    }
    if(nz<-2.34)w.inside=true;
  }
  w.x=nx;w.z=nz;
}
function tick(dt) {
  if(paused)return;
  const r=state.race,c=me(),controls=input();
  state.brake=controls.brake;
  switch(state.phase) {
    case 'intro':
      state.timer+=dt;
      if(state.timer>=6.8)state.phase='walk';
      return;
    case 'walk':
      walkStep(state.walk,controls,dt);
      if(!state.walk.away)return;
      break;
    case 'approach': {
      c.v=clamp(c.v+(controls.brake?-22:controls.gas?12:-6)*dt,0,25);
      c.dist+=c.v*dt;
      const lane=c.id===1?2:-2,gridPos=c.id===1?-30:-28;
      c.lane=mix(-7,lane,clamp((c.dist+157)/111,0,1));
      if(c.dist>=gridPos){c.dist=gridPos;c.v=0;state.phase='grid';}
      return;
    }
    case 'grid':
      if(guest()||(peer&&!remote.ready))return;
      if(peer){
        state.race=newRace([config,entry(remote.config)]);view.build(state.race,0);
      }
      state.phase='countdown';state.timer=3;beep(495);
      return;
    case 'countdown': {
      if(guest())return;
      const n=Math.ceil(state.timer);
      state.timer-=dt;
      if(state.timer<=0){state.phase='race';beep(935);}
      else if(Math.ceil(state.timer)!==n)beep(495);
      return;
    }
    case 'results':if(!state.live)return;break;
    case 'race':break;
    default:return;
  }
  if(!guest()) {
    const inputs=[];
    inputs[state.id]=controls;
    if(peer&&performance.now()-remoteTime<1000) {
      const cmd=remote.input||{};
      inputs[1]={steer:clamp(Number(cmd.steer)||0,-1,1),gas:!!cmd.gas,brake:!!cmd.brake};
    }
    step(r,inputs,course(r),dt);
  }
  if(state.walk.away&&!c.mate)watch();
  if(r.done)finish();
}

const map=$('radar').getContext('2d');
function radar(r,c) {
  map.clearRect(0,0,360,188);
  map.beginPath();
  if(r.street){
    for(let i=0;i<=180;i++){
      const p=streetPose(i*street.length/180);
      map.lineTo(180-p.z*150/south,165+p.x*.363);
    }
  } else map.roundRect(23,30,314,128,64);
  map.strokeStyle='#8491a6';map.lineWidth=13;map.stroke();
  for(const other of [...r.cars,c]){
    if(other.dnf&&r.yellow?.id!==other.id)continue;
    const p=(r.street?streetPose:pose)(other.dist);
    map.beginPath();map.arc(180-p.z*(r.street?150/south:.383),r.street?165+p.x*.363:94+p.x*.383,other===c?12:7,0,Math.PI*2);
    map.fillStyle=other.color;map.fill();map.lineWidth=other===c?4:1;map.strokeStyle='white';map.stroke();
  }
  map.textAlign='center';map.fillStyle='#ffffff';map.font='900 italic 24px Arial';map.fillText(r.street?'STREET':'VEGAS 24',180,101);
}
function markup(id,s) {
  const el=$(id);if(el.dataset.last!==s){ el.innerHTML=s;el.dataset.last=s; }
}
function hud() {
  const {phase,race:r,walk:w}=state,c=me(),home=phase==='garage',end=phase==='results';
  document.body.classList.toggle('play',!home&&!end);
  show('garage',home);show('game',!home&&!end);show('results',end);
  if(end&&state.live)markup('classification',standings(r,c));
  if(home||end)return;
  const foot=phase==='walk',intro=phase==='intro',race=phase==='race',stopped=race&&c.pit==='service';
  const watching=race&&spectating();
  const target=watching?order(r).find(o=>!o.dnf&&!o.finish)||c:c;
  const driving=phase==='approach'||phase==='countdown'||(race&&!c.dnf&&!c.mate&&!c.autoPit&&!c.pit&&!c.finish);
  const data=telemetry(r,target),meter=driving||race||phase==='grid';
  const best=target.best?target.best.toFixed(2)+'s':'—';
  if(!$('settings').hidden) {
    text('summary','Stint '+data.stint+'   ·   Best lap '+best+(net?.code?'   ·   Room '+net.code:''));
    markup('standings',standings(r,c));
  }
  show('hud',meter&&!stopped);
  show('stop',stopped);
  show('pads',touch&&(foot||driving));show('stick',foot);
  show('steer',!foot);show('pedals',!foot);
  show('action',intro||foot&&!w.away||w.inside);
  show('goGrid',intro||foot&&!w.away&&!w.inside);
  show('goVan',foot||race&&c.mate&&!c.pit);
  show('watch',foot&&w.away);
  show('skip',race&&c.mate&&!c.pit&&!net?.code);
  show('drive',stopped&&c.change&&!c.mate);
  show('skipRace',watching);
  show('box',race&&driving&&!(r.street&&c.stops));
  $('actions').classList.toggle('racing',race&&!c.dnf);
  $('callout').classList.toggle('van',w.inside);
  text('box',c.box?(boxDue(r,c)?'Pit queued':'Cancel pit'):'Pit stop');
  const swap=(race||w.away)&&r.endurance&&!c.dnf&&!c.finish;
  show('swap',swap);
  if(swap) {
    const due=boxDue(r,c),coming=c.pit==='in'||stopped||c.autoPit;
    $('swap').classList.toggle('away',w.away);
    $('swap').classList.toggle('due',due||stopped);
    $('changeDriver').setAttribute('aria-pressed',c.autoPit);
    text('driverAction',c.mate?'TAKE THE WHEEL':'CHANGE DRIVER');
    text('stint',coming?(c.mate||c.takeOver?'You drive next':'Teammate next'):
      due?'Time to change!':'Stint  '+clock(Math.max(0,Math.ceil(STINT-c.stint))));
  }
  $('drive').setAttribute('aria-pressed',c.takeOver);
  text('goVan',w.inside?'Walk out':'Driver Van');
  text('action',intro?'Skip intro':w.inside?'Control screen':Math.hypot(w.x-3,w.z)<3.03?'Get in car':'Walk to car');
  let msg='',hint='',tag='',keys='';
  if(intro)tag=teams[c.team][0]+'   /   Paddock';
  if(foot){
    tag=w.inside?'Driver Van':w.away?'Teammate racing':'Paddock';
    keys='WASD or arrows to walk    ·    E to use';
    if(w.inside)hint=w.away?'Teammate   ·   P'+data.position+'   ·   '+data.stint:'Check standings or walk out to your car';
  }
  if(phase==='approach')msg=touch?'Hold GAS to reach the grid':'Hold ↑ or W to reach the grid';
  if(phase==='grid')msg='Waiting for your friend';
  if(phase==='countdown'){msg=Math.ceil(state.timer);hint=touch?'Hold GAS':'Hold ↑ or W';}
  if(race) {
    if(c.finish)msg='Finished! Waiting for your friend';
    else if(stopped){
      text('pitTitle',c.change?'Driver change':'Pit service');
      text('pitClock',(SERVICE-c.service).toFixed(1)+' s');
      $('pitBar').style.width=(100*c.service/SERVICE)+'%';
      [...$('jobs').children].forEach((b,i)=>b.classList.toggle('done',c.service>3+i*1.69));
      $('jobs').children[1].textContent=r.street?'Wheel check':'Fuel';
      hint=r.street?'Fresh tires':!c.change?'Fresh tires and fuel':c.mate||c.takeOver?'Your turn next!':'Next up · Teammate';
    } else if(c.pit)msg=c.pit==='in'?'Entering pits':'Back on track!';
    else if(c.autoPit)msg=c.mate?'Your turn at the next stop':'Auto pit · Teammate next';
    else if(c.box)msg=r.street?'Pit this lap · Fresh tires':boxDue(r,c)?'BOX THIS LAP - driver change':'Pit this lap';
    else if(c.mate)msg='Teammate driving   ·   '+data.stint;
    else if(r.elapsed<1.3)msg='GO!';
    else if(c.v<3)msg=touch?'Hold GAS to race':'Hold ↑ or W to race';
    else if(!r.endurance&&c.lap===r.laps-1)msg='Final lap!';
    if(driving) {
      if(Math.min(c.lane-course(r).low,course(r).high-c.lane)<1.6)hint='Watch the stripes!';
      else if(c.fuel<.18)hint='Low fuel · Pit soon';
      else if(c.hit)hint='Steer clear!';
      else if(c.draft>.16)hint='Draft boost!';
      else if(r.street&&r.elapsed<5)hint='Steer with the arrows · Brake for tight turns';
      else if(!r.street&&c.lane>6)hint='Steer left for the fast line';
      else if(r.elapsed<9)hint='Tuck behind a car to speed up';
    }
    if(driving)keys='↑ Gas    ·    ← → Steer    ·    ↓ Brake    ·    P Pit    ·    L Tower    ·    Esc Menu';
  }
  const victim=localIncident(r,c),out=race&&c.dnf&&!watching;
  const turn=race&&r.street&&driving&&!victim?street.at(c.dist).turn:0;
  show('turn',turn);
  if(turn)text('turn',(turn<0?'◀ LEFT':'RIGHT ▶')+(street.at(c.dist).k?'':' SOON'));
  text('flag',victim?'⚑ YELLOW FLAG'+(slowZone(r,target,course(r).length)?' · SLOW ZONE':''):'');
  if(watching) {
    msg='Watching #'+target.number+' · Leader';
    hint='';
  } else if(out) {
    if(!$('tower').hidden)toggleTower(false);
    msg=c.crash.kind==='puncture'&&r.elapsed<c.crash.hit+.47?'TIRE POPPED!':'OUT OF THE RACE - Driver is OK!';
    hint=r.elapsed>=c.crash.hit&&msg==='TIRE POPPED!'?'Driver is OK!':'';
    keys='';
  }
  if(victim&&!out&&victim!==c) {
    const a=victim.crash;
    if(a.impact.by===c.id&&r.elapsed<a.hit+2.5)msg='YOU CRASHED #'+victim.number+'!';
    if(a.kind==='puncture'&&r.elapsed<a.hit+.6)msg='TIRE POPPED! · #'+victim.number;
    hint='#'+victim.number+' · '+(r.elapsed<a.hit?'Watch out!':'Driver is OK!');
  } else if(!out&&race&&r.warning?.id===c.id) {
    msg='tire vibration!';hint='Brake now!';
  } else if(!out&&race&&c.savedUntil>r.elapsed) {
    msg='Nice save!';hint='Tire is OK!';
  }
  $('message').classList.toggle('incident',!!out);
  $('callout').classList.toggle('safe',!!victim);
  text('location',tag);text('message',String(msg));text('keys',keys);text('callout',hint);
  $('winds').style.opacity=driving?clamp((c.v-60)/120,0,.22):0;
  if(!meter||stopped)return;
  markup('pos',data.position+'<small> / 12</small>');
  markup('laps','<small>LAP</small>'+Number(data.lap)+(r.endurance?'':' / '+r.laps));
  markup('time',r.endurance?'<small>HOURS / 24</small><b>'+data.time+'</b>':'<small>BEST LAP</small>'+best);
  const start=clamp(data.position-2,0,9);
  markup('board',data.board.slice(start,start+3).map((o,i)=>
    '<div class="'+(o===c?'me':'')+'" style="--car:'+paints[paints.indexOf(o.color)]+'"><b>'+(start+i+1)+' &nbsp; #'+Number(o.number)+'</b><span>'+
    driverLabel(o)+(o.dnf?' · OUT':'')+'</span></div>').join(''));
  text('speed',String(data.mph));text('gear',1+Math.min(5,Math.floor(target.v/14)));
  $('rev').style.width=clamp(target.v/TOP*100,0,100)+'%';
  show('wear',r.endurance||r.laps===70);
  $('wear').classList.toggle('tiresOnly',r.street);
  $('fuel').value=target.fuel;$('tires').value=target.tires;
  radar(r,target);
}
let lastHUD=-Infinity,lastPhase='';
function draw(now) {
  state.follow=spectating()?order(state.race).find(o=>!o.dnf&&!o.finish)?.id:null;
  const c=state.race?.cars[state.follow??state.id];
  if(audio&&gain) {
    const motor=sound&&c&&!c.dnf&&!paused&&['race','approach'].includes(state.phase);
    const r=state.race;
    if(state.phase==='race'&&r.yellow&&!paused){
      const a=localIncident(r,me()).crash;
      const sliding=r.elapsed<a.hit,landed=r.elapsed>=a.flight?.land;
      const stamp=landed?a.flight.land:sliding?a.start:a.hit;
      if(stamp!==lastImpact) {
        lastImpact=stamp;
        impactSound(sliding?a.kind==='puncture'?'puncture':'contact':a.kind==='explosion'?'explosion':'contact',landed);
      }
    }
    gain.gain.setTargetAtTime(motor?.035:0,audio.currentTime,.08);
    engine.frequency.setTargetAtTime(motor?43+c.v*.88+c.v%14*3:45,audio.currentTime,.05);
  }
  // Keep control transitions immediate. The smaller telemetry updates need
  // less frequent DOM work than camera and steering updates.
  if(testing||state.phase!==lastPhase||now-lastHUD>=50) {
    lastPhase=state.phase;lastHUD=now;hud();
  }
  // Draw one snapshot behind the host to keep the guest camera smooth.
  if(guest()&&snapshots.length===2&&state.phase==='race'){
    const [a,b]=snapshots;
    const t=clamp((now-receivedAt)/Math.max(16,b.time-a.time),0,1);
    const cars=state.race.cars.map((car,i)=>({...car,dist:mix(a.cars[i][0],b.cars[i][0],t),lane:mix(a.cars[i][1],b.cars[i][1],t)}));
    view.draw({...state,race:{...state.race,cars}},now/1000);
  } else view.draw(state,now/1000);
}
let previous=performance.now(),debt=0,lastDraw=0;
document.addEventListener('visibilitychange',()=>{
  previous=performance.now();clearInput();
  if(document.hidden&&gain)gain.gain.value=0;
});
function loop(now) {
  const dt=clamp((now-previous)/1000,0,15); previous=now;
  if(!testing&&!document.hidden&&ready&&state.phase!=='garage'&&(state.phase!=='results'||state.live)) {
    debt+=dt;
    while(debt>=STEP){tick(STEP);debt-=STEP;}
  }
  network(now);
  if(!testing&&!document.hidden&&(state.phase!=='garage'||now-lastDraw>33)){draw(now);lastDraw=now;}
  requestAnimationFrame(loop);
}
if(testing)window.VEGAS={
  model:view.model,responder:view.responder,
  get friendInput(){return remote.input;}, get state(){return state;}, get stats(){return view.stats();},
  force(kind,id=state.id){
    const r=state.race;incident(r,r.cars[id],kind,course(r));
  },
  sim(seconds=0,until) {
    for(let i=0;i<Math.round(seconds/STEP);i++) { tick(STEP);if(until?.(state))break; }
    draw(performance.now());
  }
};
await view.env;
ready=true;text('start','To paddock   ›');lobby();
draw(performance.now());window.VEGAS_READY=true;requestAnimationFrame(loop);
