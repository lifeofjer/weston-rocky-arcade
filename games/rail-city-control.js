// Rail City 3D City Control: host-synced traffic, weather, tornado, responders, damage.
import { makeCat } from '../shared/tabby-cat.js';
import { installChristmasCity } from '../shared/christmas-city.js?v=play19';
import { installRailCityRescue } from './rail-city-rescue.js?v=play19';

export const SAVE_KEY = 'railCity3d';
export const REPAIR_COST = 20;
export const EF_LABELS = [
  {ef:0, name:'EF0', hint:'A nudge. The car slides and wobbles.'},
  {ef:1, name:'EF1', hint:'A little lift, then a short hop.'},
  {ef:2, name:'EF2', hint:'Slides, lifts, and hops a bit.'},
  {ef:3, name:'EF3', hint:'Caught, spun, and thrown in a short hop.'},
  {ef:4, name:'EF4', hint:'Short throw and a flip. Hold on!'},
  {ef:5, name:'EF5', hint:'Full catch, then a long thrown-ball flight!'},
  {ef:6, name:'EF6 MEGA', hint:'Caught and thrown FAR — real projectile arc!'},
];

function clamp(v,a,b){ return Math.max(a, Math.min(b, v)); }
function lerp(a,b,t){ return a+(b-a)*t; }

export function installRailCityControl(ctx){
  const {
    THREE, $, scene, camera, ROSTER, GX, CITY, RHW,
    newCar, removeCar, spawnPlayer, ents, say, popup,
    getMe, getMode, keys, clamp: cl = clamp, rand, pick,
    wreck, SPARK, SMOKE, FIRE,
    isHost, netOn, sendEvent, sendWorldSoon,
    startRescue, getFormDrive, setFormDrive,
    getKitty, setKitty, simHost,
    groundY, landY, roofAt, pushOut, dust, thump, crashSnd, nudgeShake,
    boom, shard, boomSnd, getTrain, derailTrain,
    RZ, getPid, snapSnd, sparks,
    XS, getCrossings,
  } = ctx;
  const V3 = THREE.Vector3;

  const POLICE_WEDGE = ROSTER.findIndex(d=>d.type==='cyber' && d.police);
  const VOLT_WEDGE = ROSTER.findIndex(d=>d.type==='cyber' && !d.police);
  const FIRE_I = ROSTER.findIndex(d=>d.type==='fire');
  const TOW_I = ROSTER.findIndex(d=>d.type==='pickup' && !d.ram && !d.powerWagon);
  const AMB_I = ROSTER.findIndex(d=>d.type==='suv' && !d.police);
  const PLAIN_CAR = (()=>{ const pw=ROSTER.findIndex(d=>d.powerWagon); return pw>=0?pw:ROSTER.findIndex(d=>d.type!=='cyber'); })();
  function isWedge(e){ return !!(e && e.def && e.def.type==='cyber'); }
  let rescue = null;

  const city = {
    traffic: 0.5,
    speed: 0.45,
    crashes: false,
    snow: false,
    rain: false,
    tornadoEf: 2,
  };
  let tornado = null;
  let tankerShots = [];
  let lastTankerBoomSeq = 0;
  const TANKER_CHANCE = [0, 0.05, 0.28, 0.48, 1, 1, 1];
  const BLAST_R = 32;
  const DERAIL_PAD = 36;
  const NEAR_TANKER_CHANCE = 0.32;
  const shockwaves = [];
  const incidents = [];
  const debris = [];
  let rainPts = null;
  let xmas = null;
  let snowPops = {plow:false, salt:false, ice:false};
  let workRide = null;
  let autoSnow = true;
  let playT = 0, snowRoll = 180;
  let crashT = 0;
  let coins = 40;
  let lastBroadcast = 0;

  function loadCity(){
    try{
      const raw = JSON.parse(localStorage.getItem(SAVE_KEY)||'null');
      if(raw && raw.city && typeof raw.city==='object'){
        const c = raw.city;
        if(c.traffic!=null) city.traffic = clamp(+c.traffic,0,1);
        if(c.speed!=null) city.speed = clamp(+c.speed,0,1);
        city.crashes = !!c.crashes;
        city.snow = !!c.snow;
        city.rain = !!c.rain;
        if(c.tornadoEf!=null) city.tornadoEf = clamp(c.tornadoEf|0, 0, 6);
      }
      if(raw && raw.coins!=null) coins = Math.max(0, raw.coins|0);
    }catch(e){}
  }
  function persist(){
    try{
      const prev = JSON.parse(localStorage.getItem(SAVE_KEY)||'{}') || {};
      prev.city = {...city};
      prev.coins = coins;
      localStorage.setItem(SAVE_KEY, JSON.stringify(prev));
    }catch(e){}
  }
  loadCity();

  function hostOk(){ return typeof isHost!=='function' || isHost(); }

  function trafficCountWanted(){
    return Math.round(lerp(0, 48, city.traffic));
  }
  function trafficSpeedMul(){
    return lerp(0.35, 1.85, city.speed);
  }

  function nearestGX(v){
    let b = GX[0];
    for(const g of GX) if(Math.abs(g-v)<Math.abs(b-v)) b=g;
    return b;
  }
  function roadPath(sx,sz,ex,ez){
    const ax=nearestGX(sx), az=nearestGX(sz), bx=nearestGX(ex), bz=nearestGX(ez);
    const pts=[[sx,sz],[ax,sz],[ax,az]];
    if(Math.abs(bx-ax)+Math.abs(bz-az)>1){ pts.push([bx,az]); pts.push([bx,bz]); }
    pts.push([ex,ez]);
    const out=[];
    for(let i=0;i<pts.length-1;i++){
      const [x0,z0]=pts[i], [x1,z1]=pts[i+1];
      const n=Math.max(1, Math.hypot(x1-x0,z1-z0)/16|0);
      for(let k=0;k<n;k++) out.push([x0+(x1-x0)*k/n, z0+(z1-z0)*k/n]);
    }
    out.push([ex,ez]);
    return out;
  }
  function followPath(e, path, dt, speed){
    if(!e || !path || !path.length) return true;
    if(e._pi==null) e._pi=0;
    if(e._pi>=path.length-1) return true;
    const p=path[e._pi];
    const dx=p[0]-e.G.position.x, dz=p[1]-e.G.position.z, dist=Math.hypot(dx,dz);
    const want=Math.atan2(dx,dz);
    let df=want-e.yaw; df=Math.atan2(Math.sin(df),Math.cos(df));
    e.yaw+=clamp(df,-2.6*dt,2.6*dt);
    e.fwd=speed;
    e.G.position.x+=Math.sin(e.yaw)*e.fwd*dt;
    e.G.position.z+=Math.cos(e.yaw)*e.fwd*dt;
    e.G.position.y=e.com;
    e.G.rotation.set(0,e.yaw,0);
    if(dist<5) e._pi++;
    return e._pi>=path.length-1;
  }

  function blinkSiren(e, t){
    const bars = e.g && e.g.userData && e.g.userData.bars;
    if(!bars) return;
    const fl = Math.floor(t*8)%2;
    if(bars[0]) bars[0].emissiveIntensity = fl?5:.2;
    if(bars[1]) bars[1].emissiveIntensity = fl?.2:5;
  }

  function spawnResponder(kind, x, z, home){
    let ci = 0;
    if(kind==='police') ci = POLICE_WEDGE>=0?POLICE_WEDGE:0;
    else if(kind==='fire') ci = FIRE_I>=0?FIRE_I:0;
    else if(kind==='tow') ci = TOW_I>=0?TOW_I:0;
    else ci = AMB_I>=0?AMB_I:0;
    const e = newCar(ci, x, z, 0, 'drive');
    e.mode='city';
    e.responder=true;
    e.id=kind;
    e.city=true;
    e.home=home||[x,z];
    e.sirenOn=true;
    e.fwd=0;
    if(e.inst) e.G.visible=true;
    return e;
  }

  function packCity(){
    return {
      traffic: +city.traffic.toFixed(3),
      speed: +city.speed.toFixed(3),
      crashes: !!city.crashes,
      snow: !!city.snow,
      rain: !!city.rain,
      tornadoEf: city.tornadoEf|0,
      tornado: tornado ? {
        on:true, ef:tornado.ef, x:+tornado.x.toFixed(1), z:+tornado.z.toFixed(1),
        vx:+tornado.vx.toFixed(2), vz:+tornado.vz.toFixed(2),
        heading:+(tornado.heading||0).toFixed(2),
        path: pathPts.map(p=>({x:+p.x.toFixed(1), z:+p.z.toFixed(1), t:p.t})),
      } : {on:false},
      incidents: incidents.map(inc=>({
        id:inc.id, x:+inc.x.toFixed(1), z:+inc.z.toFixed(1), t:+inc.t.toFixed(1),
        life:inc.life, fire:!!inc.fire, player:!!inc.player,
      })),
      coins: coins|0,
      tankerBoom: packTankerBoom(),
      tankerBooms: tankerShots.filter(s=>s.exploded).map(s=>({
        x:+(s.lx||0).toFixed(1), z:+(s.lz||0).toFixed(1), seq:s.seq|0, seed:s.seed|0,
      })),
      tankerFly: packTankerFly(),
      cityCat: packCityCat(),
      traps: packTraps(),
      rescue: rescue ? rescue.pack() : undefined,
      weather: xmas && xmas.pack ? xmas.pack() : null,
    };
  }

  function applyCity(snap, fromNet){
    if(!snap) return;
    city.traffic = clamp(+snap.traffic,0,1);
    city.speed = clamp(+snap.speed,0,1);
    city.crashes = !!snap.crashes;
    if(!!snap.snow !== city.snow) setSnow(!!snap.snow, true);
    else city.snow = !!snap.snow;
    if(snap.weather && xmas && xmas.apply) xmas.apply(snap.weather);
    if(!!snap.rain !== city.rain) setRain(!!snap.rain, true);
    else city.rain = !!snap.rain;
    if(snap.tornadoEf!=null) city.tornadoEf = clamp(snap.tornadoEf|0,0,6);
    if(snap.tornado && snap.tornado.on){
      if(!tornado) spawnTornado(snap.tornado.ef, true, snap.tornado.x, snap.tornado.z);
      tornado.ef = snap.tornado.ef|0;
      tornado.x = snap.tornado.x; tornado.z = snap.tornado.z;
      tornado.vx = snap.tornado.vx; tornado.vz = snap.tornado.vz;
      if(snap.tornado.heading!=null) tornado.heading = snap.tornado.heading;
      placeTornado();
    } else if(tornado){
      stopTornado(true);
    }
    const booms = (snap.tankerBooms && snap.tankerBooms.length) ? snap.tankerBooms
      : (snap.tankerBoom ? [snap.tankerBoom] : []);
    for(const b of booms){
      if((b.seq|0) > lastTankerBoomSeq){
        lastTankerBoomSeq = b.seq|0;
        explodeTankerAt(b.x, b.z, true);
      }
    }
    if(snap.cityCat) applyCityCatSnap(snap.cityCat);
    if(snap.traps) applyTrapsSnap(snap.traps);
    if(snap.rescue && rescue) rescue.apply(snap.rescue);
    paintPanel();
  }

  function broadcast(force){
    persist();
    paintPanel();
    if(!hostOk()) return;
    const now = performance.now();
    if(!force && now-lastBroadcast<80) return;
    lastBroadcast = now;
    if(typeof sendEvent==='function' && netOn && netOn()) sendEvent({kind:'city', city: packCity()});
    if(typeof sendWorldSoon==='function') sendWorldSoon();
  }

  // ---------- panel ----------
  function ensurePanel(){
    if($('cityPanel')) return;
    const wrap = document.createElement('div');
    wrap.id='cityPanel';
    wrap.className='hidden pe';
    wrap.innerHTML = `
      <h2>CITY CONTROL</h2>
      <p id="cityHostHint">Host sets the city. Both players see the same weather, traffic, and tornado.</p>
      <div class="cityRow">
        <label>Traffic cars <small>None → lots of cars on the roads.</small></label>
        <input id="cityTraffic" type="range" min="0" max="100" value="${Math.round(city.traffic*100)}">
        <b id="cityTrafficVal"></b>
      </div>
      <div class="cityRow">
        <label>Traffic speed <small>Slow Sunday drive → zoom zoom.</small></label>
        <input id="citySpeed" type="range" min="0" max="100" value="${Math.round(city.speed*100)}">
        <b id="citySpeedVal"></b>
      </div>
      <div class="cityRow">
        <label><input id="cityCrashes" type="checkbox" ${city.crashes?'checked':''}> Traffic crashes <small>AI cars bump EACH OTHER. Police, fire, ambulance, and a tow truck come help. Not you!</small></label>
      </div>
      <div class="cityRow">
        <label>Tornado strength <small>EF0 tiny … EF5 huge … EF6 is a made-up MEGA level for fun.</small></label>
        <div id="cityEfBtns"></div>
      </div>
      <div class="cityRow cityBtns">
        <button id="citySpawnTornado" type="button">SPAWN TORNADO</button>
        <button id="cityStopTornado" type="button">STOP TORNADO</button>
      </div>
      <div class="cityRow">
        <label><input id="citySnow" type="checkbox" ${city.snow?'checked':''}> Snow <small>Flakes, icy patches, snowplows and a salt truck. Can also start on its own.</small></label>
      </div>
      <div class="cityRow">
        <label><input id="cityRain" type="checkbox" ${city.rain?'checked':''}> Rain <small>A little shower. Cheap and splashy.</small></label>
      </div>
      <div style="margin-top:10px"><button id="cityClose" type="button">CLOSE</button></div>
    `;
    document.body.appendChild(wrap);
    const efs = $('cityEfBtns');
    EF_LABELS.forEach(lab=>{
      const b=document.createElement('button');
      b.type='button'; b.dataset.ef=String(lab.ef); b.textContent=lab.name;
      b.title=lab.hint;
      b.onclick=()=>{ if(!hostOk()) return; city.tornadoEf=lab.ef; paintPanel(); broadcast(true); };
      efs.appendChild(b);
    });
    $('cityTraffic').oninput=()=>{ if(!hostOk()) return; city.traffic=($('cityTraffic').value|0)/100; paintPanel(); broadcast(); };
    $('citySpeed').oninput=()=>{ if(!hostOk()) return; city.speed=($('citySpeed').value|0)/100; paintPanel(); broadcast(); };
    $('cityCrashes').onchange=()=>{ if(!hostOk()) return; city.crashes=!!$('cityCrashes').checked; broadcast(true); };
    $('citySnow').onchange=()=>{ if(!hostOk()) return; setSnow(!!$('citySnow').checked, false); };
    $('cityRain').onchange=()=>{ if(!hostOk()) return; setRain(!!$('cityRain').checked, false); };
    $('citySpawnTornado').onclick=()=>{ if(!hostOk()) return; spawnTornado(city.tornadoEf, false); };
    $('cityStopTornado').onclick=()=>{ if(!hostOk()) return; stopTornado(false); };
    $('cityClose').onclick=()=>closePanel();
    paintPanel();
  }

  function paintPanel(){
    if(!$('cityPanel')) return;
    const host = hostOk();
    const hint = $('cityHostHint');
    if(hint) hint.textContent = host
      ? 'You are HOST. Slide and spawn — Dad sees the same city!'
      : 'Guest view. Host picks traffic, snow, and tornado. You still see it all.';
    ['cityTraffic','citySpeed','cityCrashes','citySnow','cityRain','citySpawnTornado','cityStopTornado'].forEach(id=>{
      const el=$(id); if(el) el.disabled=!host;
    });
    $('cityEfBtns').querySelectorAll('button').forEach(b=>{
      b.disabled=!host;
      b.classList.toggle('on', (b.dataset.ef|0)===city.tornadoEf);
    });
    if($('cityTraffic')) $('cityTraffic').value=String(Math.round(city.traffic*100));
    if($('citySpeed')) $('citySpeed').value=String(Math.round(city.speed*100));
    if($('cityTrafficVal')) $('cityTrafficVal').textContent = city.traffic<.08?'NONE':city.traffic<.4?'SOME':city.traffic<.75?'LOTS':'TONS';
    if($('citySpeedVal')) $('citySpeedVal').textContent = city.speed<.25?'SLOW':city.speed<.65?'NORMAL':'FAST';
    if($('cityCrashes')) $('cityCrashes').checked=!!city.crashes;
    if($('citySnow')) $('citySnow').checked=!!city.snow;
    if($('cityRain')) $('cityRain').checked=!!city.rain;
  }

  function openPanel(){
    ensurePanel();
    $('cityPanel').classList.remove('hidden');
    paintPanel();
  }
  function closePanel(){
    if($('cityPanel')) $('cityPanel').classList.add('hidden');
  }
  function togglePanel(){
    ensurePanel();
    if($('cityPanel').classList.contains('hidden')) openPanel();
    else closePanel();
  }

  // ---------- weather ----------
  function railRoads(){
    const roads=[];
    for(const v of GX){
      const w=(typeof RHW==='function'?RHW(v):7)*2;
      roads.push({x0:-CITY,z0:v,x1:CITY,z1:v,w});
      roads.push({x0:v,z0:-CITY,x1:v,z1:CITY,w});
    }
    return roads;
  }
  function railPlows(){
    const g=GX.filter((_,i)=>i%3===0);
    if(g.length<2) return [[[-120,0],[120,0],[120,120],[-120,120],[-120,0]]];
    const a=g[0], b=g[g.length-1], m=g[(g.length/2)|0];
    return [
      [[a,a],[b,a],[b,b],[a,b],[a,a]],
      [[m,-CITY+40],[m,CITY-40],[a,CITY-40],[a,-CITY+40],[m,-CITY+40]],
    ];
  }
  function setSnow(on, fromNet){
    city.snow=!!on;
    if(xmas && xmas.dispose){ xmas.dispose(); xmas=null; }
    xmas = on ? installChristmasCity(THREE, {
      scene, worldRoot: scene,
      roads: railRoads(),
      routes: railPlows(),
      groundSize: (CITY||430)*2+80,
      force: true,
      tablet: (typeof navigator!=='undefined' && (navigator.maxTouchPoints||0)>1),
      saltTrucks: true,
      ice: true,
      icePatches: 12,
      skipZ: (typeof RZ==='number'?RZ:30),
    }) : null;
    snowPops = {plow:false, salt:false, ice:false};
    workRide = null;
    persist();
    if(!fromNet) broadcast(true);
    paintPanel();
    if(on && !fromNet) say('Snow is falling! Plows push piles, salt melts the ice. Amaze, friend!');
    return !!(xmas && xmas.on);
  }
  function setRain(on, fromNet){
    city.rain=!!on;
    if(rainPts){ scene.remove(rainPts); rainPts=null; }
    if(on){
      const n=220, pos=new Float32Array(n*3);
      for(let i=0;i<n;i++){ pos[i*3]=rand(-80,80); pos[i*3+1]=rand(2,28); pos[i*3+2]=rand(-80,80); }
      const geo=new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos,3));
      rainPts=new THREE.Points(geo, new THREE.PointsMaterial({color:0x9ec4ff, size:.12, transparent:true, opacity:.7, depthWrite:false}));
      rainPts.frustumCulled=false;
      rainPts.userData={pos,n};
      scene.add(rainPts);
    }
    persist();
    if(!fromNet) broadcast(true);
    paintPanel();
    return city.rain;
  }

  function workInput(){
    const keys=(typeof ctx.getKeys==='function'&&ctx.getKeys())||{};
    const up=keys.ArrowUp||keys.KeyW, dn=keys.ArrowDown||keys.KeyS, lf=keys.ArrowLeft||keys.KeyA, rt=keys.ArrowRight||keys.KeyD;
    const steer=(lf?1:0)-(rt?1:0);
    let fwd=workRide?workRide.fwd||0:0;
    if(up) fwd=Math.min(16, fwd+18*0.05+ (workRide?0:0));
    // driveTruck does its own accel from input.fwd target
    const want=up?14:dn?-6:0;
    return {steer, fwd:want};
  }
  function tickSnowPops(){
    if(!(xmas&&xmas.on)) return;
    const me=getMe&&getMe(); if(!me||!me.G) return;
    const x=me.G.position.x, z=me.G.position.z;
    const slip=xmas.slipAt?xmas.slipAt(x,z):0;
    const ice=xmas.iceAt?xmas.iceAt(x,z):0;
    if(!snowPops.ice && ice>0.35){
      snowPops.ice=true;
      popup('ICY ROAD!<small>slippery - go easy</small>');
      say('Icy road! Slippery — go easy, friend.');
    }
    if(xmas.nearestTruck){
      const t=xmas.nearestTruck(x,z,16);
      if(t && t.kind==='plow' && !snowPops.plow){
        snowPops.plow=true;
        popup('SNOWPLOW!<small>pushing snow into piles</small>');
        say('Snowplow! Pushing snow into piles.');
      }
      if(t && t.kind==='salt' && !snowPops.salt){
        snowPops.salt=true;
        popup('SALT TRUCK!<small>salt melts the ice</small>');
        say('Salt truck! Salt melts the ice.');
      }
    }
    const pw=$('padWork');
    if(pw){
      const near=xmas.nearestTruck && xmas.nearestTruck(x,z,10);
      const show=!!(workRide || (near && !near.driven));
      pw.classList.toggle('hidden', !show);
      if(show) pw.textContent=workRide?(workRide.kind==='salt'?'EXIT SALT':'EXIT PLOW'):(near.kind==='salt'?'DRIVE SALT':'DRIVE PLOW');
    }
  }
  function hopOnWork(){
    if(!(xmas&&xmas.on)) return false;
    if(workRide){ hopOffWork(); return true; }
    const me=getMe&&getMe(); if(!me||!me.G) return false;
    const t=xmas.nearestTruck(me.G.position.x, me.G.position.z, 10);
    if(!t || t.driven) return false;
    workRide=t; t.driven=true;
    me.mode='parked'; me.fwd=0; if(me.V) me.V.set(0,0,0); me.G.visible=false;
    if(t.kind==='salt'){ popup('SALT TRUCK!<small>salt melts the ice</small>'); say('You are driving the salt truck! Spray the ice.'); }
    else { popup('SNOWPLOW!<small>pushing snow into piles</small>'); say('You are driving the snowplow! Push snow into piles.'); }
    if(hostOk()) broadcast(true);
    return true;
  }
  function hopOffWork(){
    const me=getMe&&getMe();
    if(workRide){
      workRide.driven=false;
      if(me&&me.G){
        me.G.position.x=workRide.G.position.x+Math.sin(workRide.yaw)*-6;
        me.G.position.z=workRide.G.position.z+Math.cos(workRide.yaw)*-6;
        me.G.position.y=me.com||0.5;
        me.yaw=workRide.yaw;
        me.G.visible=true; me.mode='drive';
      }
    }
    workRide=null;
    const pw=$('padWork'); if(pw) pw.classList.add('hidden');
    if(hostOk()) broadcast(true);
    return true;
  }
  function workCam(){
    if(!workRide||!workRide.G) return null;
    return {x:workRide.G.position.x, z:workRide.G.position.z, yaw:workRide.yaw, kind:workRide.kind};
  }
  function iceSlip(x,z){ return (xmas&&xmas.on&&xmas.slipAt)?xmas.slipAt(x,z):0; }

  // ---------- tornado ----------
  // Thrown-ball: capture in the funnel → launch tangent+out+up → constant-G arc → land.
  const GRAV = 22;
  const RISE_BY_EF = [0.6, 2.6, 5.2, 10, 16, 22, 28];
  const TAN_BY_EF  = [6, 11, 16, 22, 28, 34, 38];
  const OUT_BY_EF  = [4, 8, 12, 18, 24, 30, 34];
  const UP_BY_EF   = [1.2, 5.5, 9.5, 15, 21, 30, 36];
  function efStats(ef){
    const e=clamp(ef|0,0,6);
    const t=e/6;
    return {
      r: lerp(40, 128, t),
      speed: lerp(14, 46, t),
      throw: lerp(10, 48, t),
      pull: lerp(14, 52, t),
      spin: lerp(1.4, 14, t),
      dmg: lerp(0.6, 5, t),
      height: lerp(22, 72, t),
      capture: e===0 ? 0.4 : lerp(0.5, 1.5, t),
      rise: RISE_BY_EF[e],
      launchTan: TAN_BY_EF[e],
      launchOut: OUT_BY_EF[e],
      launchUp: UP_BY_EF[e],
    };
  }
  function makeFunnel(ef){
    const st=efStats(ef);
    const g=new THREE.Group();
    const mat=new THREE.MeshStandardMaterial({color:0x6a6e74, roughness:.92, transparent:true, opacity:.72, flatShading:true});
    const layers=7;
    for(let i=0;i<layers;i++){
      const t=i/(layers-1);
      const r=lerp(.5, st.r*.55, t);
      const y=st.height*(1-t);
      const m=new THREE.Mesh(new THREE.CylinderGeometry(r*.35, r, st.height/layers, 10, 1, true), mat);
      m.position.y=y;
      g.add(m);
    }
    const cloud=new THREE.Mesh(new THREE.SphereGeometry(st.r*.38, 10, 8), new THREE.MeshStandardMaterial({color:0x4a4e54, roughness:1, transparent:true, opacity:.55}));
    cloud.position.y=st.height+2; cloud.scale.set(1.6,.45,1.6); g.add(cloud);
    g.userData.spin=0;
    return g;
  }
  function placeTornado(){
    if(!tornado || !tornado.mesh) return;
    tornado.mesh.position.set(tornado.x, 0, tornado.z);
  }

  // Host spawn is a random city spot at least 80 m from every player car
  // (the local car plus Play Together remotes). Guests get packed x/z.
  const SPAWN_HARD_MIN = 80;
  const SPAWN_PREF_MIN = 120;
  const SPAWN_PREF_MAX = 250;
  const NEAR_WARN_R = 60;
  function playerPositions(){
    const pts=[];
    const seen=new Set();
    const me=getMe && getMe();
    if(me && me.G){ pts.push({x:me.G.position.x, z:me.G.position.z}); seen.add(me); }
    for(const e of ents){
      if(!e || !e.G || seen.has(e) || e.isTrain) continue;
      if(e.net || e.pid) pts.push({x:e.G.position.x, z:e.G.position.z});
    }
    return pts;
  }
  function minDistPlayers(x,z, pts){
    if(!pts || !pts.length) return 999;
    let m=Infinity;
    for(const p of pts) m=Math.min(m, Math.hypot(x-p.x, z-p.z));
    return m;
  }
  function pickTornadoSpawn(){
    const pts=playerPositions();
    const lim=(CITY||430)-40;
    let best={x:0, z:0, d:-1};
    for(let i=0;i<64;i++){
      const x=rand(-lim, lim), z=rand(-lim, lim);
      const d=minDistPlayers(x,z,pts);
      if(d>best.d) best={x,z,d};
      if(d>=SPAWN_PREF_MIN && d<=SPAWN_PREF_MAX) return best;
    }
    for(let i=0;i<48;i++){
      const x=rand(-lim, lim), z=rand(-lim, lim);
      const d=minDistPlayers(x,z,pts);
      if(d>best.d) best={x,z,d};
      if(d>=SPAWN_HARD_MIN) return best;
    }
    return best;
  }

  function spawnTornado(ef, fromNet, x, z){
    stopTornado(true);
    const e=clamp(ef==null?city.tornadoEf:ef,0,6);
    city.tornadoEf=e;
    let px, pz;
    if(x!=null && z!=null){ px=x; pz=z; }
    else {
      const pick=pickTornadoSpawn();
      px=pick.x; pz=pick.z;
    }
    const lim=(CITY||430)-30;
    px=clamp(px, -lim, lim); pz=clamp(pz, -lim, lim);
    tornado={ef:e, x:px, z:pz, vx:rand(-3,3), vz:rand(-3,3), mesh:makeFunnel(e), t:0, heading:rand(0, Math.PI*2)};
    scene.add(tornado.mesh);
    placeTornado();
    const lab=EF_LABELS[e];
    popup('TORNADO!<small>'+lab.name+(e===6?' · made-up mega level':'')+'</small>');
    say(e>=5 ? 'Tornado! The car is going to FLY!' : e>=3 ? 'Tornado! Hold on for a hop!' : 'Tornado! Windy!');
    pathInfo.popAt=2.15; pathInfo.popped=false;
    if(!fromNet) broadcast(true);
    paintPanel();
    updateTornadoPath(0);
    paintTornadoHud();
    return tornado;
  }
  function releaseCaughtCars(){
    for(const e of ents){
      if(!e || !e.tornadoCaught) continue;
      if(e.tornadoPhase==='capture' || e.tornadoPhase==='nudge'){
        if((e.tornadoEf|0)>=1) launchCar(e);
        else { e.tornadoCaught=false; e.tornadoPhase=null; e.tornadoIn=false; e.air=false; }
      }
    }
  }
  function stopTornado(fromNet){
    if(!tornado) return false;
    if(tornado.mesh && tornado.mesh.parent) tornado.mesh.parent.remove(tornado.mesh);
    tornado=null;
    hideTornadoPath();
    releaseCaughtCars();
    paintTornadoHud();
    if(!fromNet){ popup('Tornado gone<small>sky is calm</small>'); broadcast(true); }
    return true;
  }

  function sampleHit(x,z,y,e){
    const com = e && e.com!=null ? e.com : 1;
    const gy = typeof groundY==='function' ? groundY(x,z) : 0;
    const roof = typeof roofAt==='function' ? roofAt(x,z) : (typeof landY==='function' ? Math.max(0, landY(x,z)-gy) : 0);
    const wall = roof > gy+2 && y < roof - 1.4;
    const plat = (!wall && roof > gy+0.5) ? roof : gy;
    return { gy: gy+com, plat: plat+com, wall, roof };
  }

  function clampWorld(e){
    const P=e.G.position;
    const lim=(CITY||430)-18;
    if(P.x>lim){ P.x=lim; if(e.V && e.V.x>0) e.V.x*=-0.35; }
    if(P.x<-lim){ P.x=-lim; if(e.V && e.V.x<0) e.V.x*=-0.35; }
    if(P.z>lim){ P.z=lim; if(e.V && e.V.z>0) e.V.z*=-0.35; }
    if(P.z<-lim){ P.z=-lim; if(e.V && e.V.z<0) e.V.z*=-0.35; }
  }

  function applyPose(e, k){
    let pitch=0, roll=0;
    if(e.tornadoPose==='roof') pitch=Math.PI;
    else if(e.tornadoPose==='side') roll=Math.PI/2;
    e.tornadoPitch=pitch*k;
    e.tornadoRoll=roll*k;
    e.G.rotation.set(e.tornadoPitch, e.yaw, e.tornadoRoll);
  }

  function beginCapture(e, st){
    e.tornadoCaught=true;
    e.tornadoIn=true;
    e.tornadoPhase=(e.tornadoEf|0)===0 ? 'nudge' : 'capture';
    e.tornadoT=0;
    e.tornadoEf=tornado.ef;
    e.air=true;
    e.tornadoPitch=e.tornadoPitch||0;
    e.tornadoRoll=e.tornadoRoll||0;
    e.tornadoSpin=st.spin;
    e.tornadoBounces=0;
    e.tornadoDidImpact=false;
    e.tornadoPendingTotal=false;
    e.tornadoPeakY=e.G.position.y;
    e.tornadoStartX=e.G.position.x;
    e.tornadoStartZ=e.G.position.z;
    if(!e.V) e.V=new V3();
  }

  function launchCar(e){
    if(!e || !e.G) return;
    const P=e.G.position;
    const tx=tornado?tornado.x:P.x, tz=tornado?tornado.z:P.z;
    const dx=P.x-tx, dz=P.z-tz, d=Math.hypot(dx,dz);
    const nx=d<0.15?1:dx/d, nz=d<0.15?0:dz/d;
    const st=efStats(e.tornadoEf|0);
    if(!e.V) e.V=new V3();
    e.V.x = (-nz)*st.launchTan + nx*st.launchOut;
    e.V.z = (nx)*st.launchTan + nz*st.launchOut;
    e.vy = st.launchUp;
    e.tornadoPhase='flight';
    e.tornadoIn=false;
    e.tornadoCaught=true;
    e.air=true;
    e.tornadoPeakY=Math.max(e.tornadoPeakY||P.y, P.y);
    e.tornadoBounces=e.tornadoBounces||0;
    e.tornadoDidImpact=false;
    e.fwd=Math.hypot(e.V.x, e.V.z);
  }

  function finishTornadoLand(e){
    if(!e) return;
    e.air=false;
    e.vy=0;
    if(e.V){ e.V.x*=0.15; e.V.z*=0.15; }
    e.fwd=e.V?Math.hypot(e.V.x,e.V.z):0;
    e.tornadoPhase='settle';
    e.tornadoFlipT=2;
    e.tornadoCaught=true;
    const ar=Math.abs(e.tornadoRoll||0)%(Math.PI*2);
    const ap=Math.abs(e.tornadoPitch||0)%(Math.PI*2);
    if(ap>1.1 && ap<2.3) e.tornadoPose='roof';
    else if(ar>0.8 && ar<2.4) e.tornadoPose='side';
    else e.tornadoPose='up';
    applyPose(e, 1);
  }

  function tickSettle(e, dt){
    if(!e || !e.G) return;
    const me=getMe && getMe();
    if(!(hostOk() || e===me) || e.net) return;
    const P=e.G.position;
    const hit=sampleHit(P.x,P.z,P.y,e);
    P.y=hit.plat;
    e.vy=0;
    if(e.V){ e.V.x*=Math.pow(0.08,dt); e.V.z*=Math.pow(0.08,dt); }
    e.tornadoFlipT=(e.tornadoFlipT||0)-dt;
    if(e.tornadoFlipT>0) applyPose(e, 1);
    else {
      const k=clamp(1+e.tornadoFlipT/0.55, 0, 1);
      applyPose(e, k);
      if(e.tornadoFlipT<=-0.55){
        e.tornadoCaught=false;
        e.tornadoPhase=null;
        e.tornadoIn=false;
        e.tornadoPitch=0; e.tornadoRoll=0;
        e.G.rotation.set(0,e.yaw,0);
        e.air=false;
        if(e.tornadoPendingTotal || (e.hp!=null && e.hp<=0 && !e.totaled)){
          if(!e.totaled) totalCar(e);
        }
      }
    }
  }

  function impactLand(e, hit){
    const P=e.G.position;
    const impact=Math.max(0, -(e.vy||0));
    const spd=Math.hypot(e.V.x||0, e.vy||0, e.V.z||0);
    const peak=e.tornadoPeakY||P.y;
    const fallH=Math.max(0, peak-hit.plat);
    P.y=hit.plat;
    if(!e.tornadoDidImpact){
      e.tornadoDidImpact=true;
      const ef=e.tornadoEf|0;
      let amt=fallH*0.55 + impact*1.15 + spd*0.12;
      amt *= (0.4 + ef/6*0.95);
      if(ef>=6) amt=Math.max(amt, 28);
      if(ef<=0) amt=Math.min(amt, 8);
      const me=getMe && getMe();
      if(e===me) applyDamage(e, clamp(amt, 2, 120), 'tornado-land');
      if(typeof dust==='function') dust(P.clone().setY(hit.plat-(e.com||1)+0.25), 8+Math.min(18, impact|0));
      if(typeof nudgeShake==='function') nudgeShake(clamp(0.12+impact*0.012, 0.12, 0.85));
      if(typeof crashSnd==='function') crashSnd(clamp(impact/40, 0.15, 1), impact>18);
      else if(typeof thump==='function') thump(impact);
      if(typeof wreck==='function' && impact>10){
        wreck(e, P.clone().setY(hit.plat-(e.com||1)+0.2), new V3(0,1,0), clamp((impact-8)/30, 0.12, 0.9), {bend:0.45});
      }
    }
    const bounces=e.tornadoBounces|0;
    if(bounces<2 && impact>7){
      e.tornadoBounces=bounces+1;
      e.vy=impact*0.32;
      e.V.x*=0.62; e.V.z*=0.62;
      e.tornadoPhase='bounce';
      e.tornadoCaught=true;
      e.air=true;
    } else {
      e.vy=0;
      e.V.x*=0.35; e.V.z*=0.35;
      finishTornadoLand(e);
    }
  }

  function integrateFlight(e, dt){
    if(!e || !e.G) return;
    const me=getMe && getMe();
    if(!(hostOk() || e===me) || e.net) return;
    const P=e.G.position;
    if(!e.V) e.V=new V3();
    P.x += (e.V.x||0)*dt;
    P.z += (e.V.z||0)*dt;
    P.y += (e.vy||0)*dt;
    e.vy = (e.vy||0) - GRAV*dt;
    e.tornadoPeakY=Math.max(e.tornadoPeakY||P.y, P.y);
    e.yaw += (e.tornadoSpin||0)*dt;
    e.tornadoPitch=(e.tornadoPitch||0)+(e.tornadoSpin||0)*dt*0.38;
    e.tornadoRoll=(e.tornadoRoll||0)+(e.tornadoSpin||0)*dt*0.28;
    e.G.rotation.set(e.tornadoPitch, e.yaw, e.tornadoRoll);
    e.fwd=Math.hypot(e.V.x||0, e.V.z||0);
    clampWorld(e);
    const hit=sampleHit(P.x,P.z,P.y,e);
    if(P.y < hit.gy) P.y = hit.gy;
    if(hit.wall && typeof pushOut==='function'){
      const po=pushOut(P.x, P.z, Math.max(1.1, (e.L||4)*0.32));
      P.x+=po.dx; P.z+=po.dz;
      const l=Math.hypot(po.dx,po.dz)||1;
      const nx=po.dx/l, nzz=po.dz/l;
      const vn=(e.V.x||0)*nx+(e.V.z||0)*nzz;
      if(vn<0){ e.V.x -= 1.7*vn*nx; e.V.z -= 1.7*vn*nzz; }
    }
    if((e.vy||0)<=0 && P.y<=hit.plat+0.2){
      impactLand(e, hit);
    }
  }

  function integrateCapture(e, dt, st){
    if(!e || !e.G) return;
    const me=getMe && getMe();
    if(!(hostOk() || e===me) || e.net) return;
    const P=e.G.position;
    if(!tornado){ if((e.tornadoEf|0)>=1) launchCar(e); else { e.tornadoCaught=false; e.tornadoPhase=null; } return; }
    const dx=P.x-tornado.x, dz=P.z-tornado.z, d=Math.hypot(dx,dz);
    const nx=d<0.15?0:dx/d, nz=d<0.15?0:dz/d;
    const fall=clamp(1-d/(st.r+8),0,1);
    const pull=st.pull*(0.4+0.6*clamp(d/(st.r+8),0,1));
    const swirl=st.throw*(0.3+0.7*fall);
    if(!e.V) e.V=new V3();
    e.V.x = -nx*pull + (-nz)*swirl;
    e.V.z = -nz*pull + (nx)*swirl;
    e.vy = st.rise / Math.max(0.35, st.capture);
    P.x += e.V.x*dt;
    P.z += e.V.z*dt;
    P.y += e.vy*dt;
    e.tornadoPeakY=Math.max(e.tornadoPeakY||P.y, P.y);
    e.yaw += st.spin*dt;
    e.tornadoPitch=(e.tornadoPitch||0)+st.spin*dt*0.42;
    e.tornadoRoll=(e.tornadoRoll||0)+st.spin*dt*0.28;
    e.G.rotation.set(e.tornadoPitch, e.yaw, e.tornadoRoll);
    e.fwd=Math.hypot(e.V.x,e.V.z);
    e.tornadoT=(e.tornadoT||0)+dt;
    e.air=true;
    const hit=sampleHit(P.x,P.z,P.y,e);
    if(P.y<hit.gy) P.y=hit.gy;
    clampWorld(e);
    if(e===me && typeof nudgeShake==='function') nudgeShake(0.04+tornado.ef*0.02);
    if(e.tornadoPhase==='nudge'){
      if(e.tornadoT>=st.capture){
        e.tornadoCaught=false; e.tornadoPhase=null; e.tornadoIn=false; e.air=false;
        e.vy=0; P.y=hit.gy; e.G.rotation.set(0,e.yaw,0); e.tornadoPitch=0; e.tornadoRoll=0;
      }
      return;
    }
    if(e.tornadoT>=st.capture) launchCar(e);
  }

  function affectCar(e, dt, st){
    if(!e || !e.G || e.isTrain || e.responder || e.net) return;
    const me=getMe && getMe();
    if(!(hostOk() || e===me)) return;
    if(isWedge(e) && !e.tornadoCaught){
      // Volt Wedge: heavy stainless wedge, bolted down. Tornado-proof: no lift, no damage.
      if(tornado && e===me && tornado.wedgeMsg!==true){
        const d=Math.hypot(e.G.position.x-tornado.x, e.G.position.z-tornado.z);
        if(d<st.r+18){ tornado.wedgeMsg=true; popup('TORNADO-PROOF!<small>the Volt Wedge stays put</small>'); say('Volt Wedge is tornado-proof! Wind cannot lift it.'); }
      }
      return;
    }
    if(e.tornadoPhase==='flight' || e.tornadoPhase==='bounce'){
      integrateFlight(e, dt);
      return;
    }
    if(e.tornadoPhase==='settle'){
      tickSettle(e, dt);
      return;
    }
    if(!tornado){
      if(e.tornadoCaught && (e.tornadoPhase==='capture' || e.tornadoPhase==='nudge')){
        if((e.tornadoEf|0)>=1) launchCar(e);
        else { e.tornadoCaught=false; e.tornadoPhase=null; e.tornadoIn=false; }
      }
      return;
    }
    const P=e.G.position;
    const dx=P.x-tornado.x, dz=P.z-tornado.z, d=Math.hypot(dx,dz);
    const catchR=st.r+18;
    if(d>catchR && !e.tornadoCaught) return;
    if(d<=catchR && !e.tornadoCaught){
      e.tornadoEf=tornado.ef;
      beginCapture(e, st);
    }
    if(e.tornadoPhase==='capture' || e.tornadoPhase==='nudge'){
      integrateCapture(e, dt, st);
    }
  }

  // Honest tornado forecast: same seek + bound bounce as the real tick,
  // with heading wander set to its mean (0). Horizon is 12 seconds.
  const PATH_T = 12;
  const PATH_DT = 0.25;
  const NS_STREETS = {
    '-420':'West Loop','-360':'Pine St','-300':'Oak Ave','-240':'Maple St',
    '-180':'Hill St','-120':'Park Ave','-60':'Elm St','0':'Main St',
    '60':'Market St','120':'Depot St','180':'Cedar St','240':'River St',
    '300':'Lake Ave','360':'Grove St','420':'East Loop',
  };
  const EW_STREETS = {
    '-420':'South Loop','-360':'Farm Rd','-300':'Meadow Rd','-240':'Creek Rd',
    '-180':'Bridge Rd','-120':'Station Rd','-60':'Track Rd','0':'Center St',
    '60':'Garden Rd','120':'School Rd','180':'Ridge Rd','240':'Forest Rd',
    '300':'Pond Rd','360':'Trail Rd','420':'North Loop',
  };
  let pathGroup=null, pathGeo=null, pathMesh=null, pathGlow=null, pathArrow=null, pathSprite=null;
  let pathPts=[];
  let pathInfo={heading:'', eta:0, street:'', locked:false, visible:false, popAt:0, popped:false};
  function stepTornadoPose(p, dt, pts, ef, jitter){
    const t=clamp(ef|0,0,6)/6;
    const wander=lerp(6, 13, t);
    const seek=lerp(0.7, 2.2, t);
    let nx=0, nz=0;
    if(pts && pts.length){
      let best=pts[0], bd=Infinity;
      for(const q of pts){ const d=Math.hypot(q.x-p.x, q.z-p.z); if(d<bd){ bd=d; best=q; } }
      const nd=bd||1;
      nx=(best.x-p.x)/nd; nz=(best.z-p.z)/nd;
    }
    p.heading=(p.heading||0)+(jitter||0);
    p.vx = Math.sin(p.heading)*wander + nx*seek;
    p.vz = Math.cos(p.heading)*wander + nz*seek;
    p.x += p.vx*dt;
    p.z += p.vz*dt;
    const lim=CITY-30;
    if(Math.abs(p.x)>lim){ p.heading+=Math.PI; p.x=clamp(p.x,-lim,lim); }
    if(Math.abs(p.z)>lim){ p.heading+=Math.PI; p.z=clamp(p.z,-lim,lim); }
  }
  function compass8(vx, vz){
    const ang=Math.atan2(vx, vz); // 0 = +Z north, +pi/2 = +X east
    const i=((Math.round(ang/(Math.PI/4))%8)+8)%8;
    return ['N','NE','E','SE','S','SW','W','NW'][i];
  }
  function firstStreet(pts){
    const streets=[];
    for(const [v,name] of Object.entries(NS_STREETS)) streets.push({axis:'x', v:+v, name});
    for(const [v,name] of Object.entries(EW_STREETS)) streets.push({axis:'z', v:+v, name});
    for(let i=1;i<pts.length;i++){
      for(const s of streets){
        const a=s.axis==='x'?pts[i-1].x:pts[i-1].z;
        const b=s.axis==='x'?pts[i].x:pts[i].z;
        if((a-s.v)*(b-s.v)>0) continue;
        if(a===b) continue;
        const start=s.axis==='x'?pts[0].x:pts[0].z;
        if(Math.abs(start-s.v)<18) continue;
        const t=pts[i-1].t + PATH_DT * Math.abs(a-s.v)/Math.max(1e-6, Math.abs(b-a));
        return {street:s.name, t};
      }
    }
    return null;
  }
  function predictTornadoPath(seconds){
    if(!tornado) return [];
    const horizon=seconds==null?PATH_T:seconds;
    const pts=playerPositions();
    const p={x:tornado.x, z:tornado.z, heading:tornado.heading||0, vx:tornado.vx||0, vz:tornado.vz||0};
    const out=[{x:p.x, z:p.z, t:0}];
    const n=Math.round(horizon/PATH_DT);
    for(let i=1;i<=n;i++){
      stepTornadoPose(p, PATH_DT, pts, tornado.ef, 0);
      out.push({x:p.x, z:p.z, t:+(i*PATH_DT).toFixed(2)});
    }
    return out;
  }
  function pathTexture(text){
    const c=document.createElement('canvas'); c.width=512; c.height=96;
    const g=c.getContext('2d');
    g.fillStyle='rgba(20,4,0,0.82)'; g.strokeStyle='#fff'; g.lineWidth=6;
    g.beginPath(); g.roundRect?g.roundRect(8,8,496,80,22):(g.rect(8,8,496,80)); g.fill(); g.stroke();
    g.fillStyle='#ffe14a'; g.font='bold 36px Arial Black, Arial, sans-serif'; g.textAlign='center'; g.textBaseline='middle';
    g.fillText(text, 256, 50);
    const t=new THREE.CanvasTexture(c);
    if(THREE.SRGBColorSpace) t.colorSpace=THREE.SRGBColorSpace;
    return t;
  }
  function ensurePathMesh(){
    if(pathGroup) return;
    pathGroup=new THREE.Group();
    const maxN=Math.round(PATH_T/PATH_DT)+2;
    function ribbon(){
      const geo=new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(maxN*2*3), 3));
      const idx=[];
      for(let i=0;i<maxN-1;i++){
        const a=i*2, b=a+1, c=a+2, d=a+3;
        idx.push(a,b,c, b,d,c);
      }
      geo.setIndex(idx);
      return geo;
    }
    const mat=new THREE.MeshBasicMaterial({color:0xff4a18, transparent:true, opacity:.32, depthWrite:false, side:THREE.DoubleSide});
    pathGeo=ribbon();
    pathMesh=new THREE.Mesh(pathGeo, mat);
    pathMesh.frustumCulled=false;
    pathGroup.add(pathMesh);
    const gmat=new THREE.MeshBasicMaterial({color:0xffe060, transparent:true, opacity:.0, depthWrite:false, side:THREE.DoubleSide});
    pathGlow=new THREE.Mesh(ribbon(), gmat);
    pathGlow.frustumCulled=false;
    pathGroup.add(pathGlow);
    const ash=new THREE.Shape();
    ash.moveTo(0, 8); ash.lineTo(-4.4, -3.8); ash.lineTo(4.4, -3.8); ash.closePath();
    pathArrow=new THREE.Mesh(new THREE.ShapeGeometry(ash), mat.clone());
    pathArrow.rotation.x=-Math.PI/2;
    pathArrow.position.y=0.2;
    pathGroup.add(pathArrow);
    pathSprite=new THREE.Sprite(new THREE.SpriteMaterial({transparent:true, depthTest:false}));
    pathSprite.scale.set(28, 5.4, 1);
    pathSprite.position.y=6;
    pathSprite.visible=false;
    pathGroup.add(pathSprite);
    pathGroup.visible=false;
    scene.add(pathGroup);
  }
  function writeRibbon(geo, pts, width){
    const pos=geo.attributes.position.array;
    const n=pts.length;
    for(let i=0;i<n;i++){
      const p=pts[i];
      const q=i<n-1?pts[i+1]:pts[i-1];
      let dx=q.x-p.x, dz=q.z-p.z, len=Math.hypot(dx,dz)||1;
      if(i===n-1){ dx=p.x-q.x; dz=p.z-q.z; len=Math.hypot(dx,dz)||1; }
      const rx=-dz/len*width, rz=dx/len*width;
      const o=i*6;
      pos[o]=p.x-rx; pos[o+1]=0.14; pos[o+2]=p.z-rz;
      pos[o+3]=p.x+rx; pos[o+4]=0.14; pos[o+5]=p.z+rz;
    }
    // degenerate leftover verts
    const last= (n-1)*6;
    const maxN=pos.length/6;
    for(let i=n;i<maxN;i++){
      pos[i*6]=pos[last]; pos[i*6+1]=0.14; pos[i*6+2]=pos[last+2];
      pos[i*6+3]=pos[last+3]; pos[i*6+4]=0.14; pos[i*6+5]=pos[last+5];
    }
    geo.attributes.position.needsUpdate=true;
    geo.computeBoundingSphere();
  }
  function hideTornadoPath(){
    if(pathGroup) pathGroup.visible=false;
    pathPts=[]; pathInfo.visible=false; pathInfo.locked=false;
    const el=$('tornPathLab'); if(el) el.classList.add('hidden');
  }
  function updateTornadoPath(dt){
    if(!tornado || !(getMode && getMode()==='play')){
      hideTornadoPath();
      return;
    }
    ensurePathMesh();
    pathPts=predictTornadoPath(PATH_T);
    const locked=!!(rescue && rescue.scanner && rescue.scanner.st==='scan');
    const tip=pathPts[Math.min(pathPts.length-1, 4)];
    const end=pathPts[pathPts.length-1];
    const vx=end.x-pathPts[Math.max(0,pathPts.length-4)].x;
    const vz=end.z-pathPts[Math.max(0,pathPts.length-4)].z;
    const heading=compass8(tornado.vx, tornado.vz);
    const cross=firstStreet(pathPts);
    pathInfo={heading, eta:cross?Math.max(1, Math.round(cross.t)):0, street:cross?cross.street:'', locked, visible:true, popAt:pathInfo.popAt, popped:pathInfo.popped};
    writeRibbon(pathGeo, pathPts, locked?11:8);
    writeRibbon(pathGlow.geometry, pathPts, locked?4.2:2.2);
    pathMesh.material.opacity=locked?0.72:0.30;
    pathMesh.material.color.setHex(locked?0xff2a00:0xff6a22);
    pathGlow.material.opacity=locked?0.85:0.22;
    pathGlow.material.color.setHex(locked?0xfff2a0:0xffb060);
    pathArrow.material.opacity=locked?0.95:0.45;
    pathArrow.material.color.copy(pathMesh.material.color);
    pathArrow.position.set(end.x, 0.22, end.z);
    pathArrow.rotation.z=Math.atan2(vx, vz);
    const lab=pathInfo.street
      ? ('TORNADO HEADING '+heading+' · '+pathInfo.eta+' s to '+pathInfo.street)
      : ('TORNADO HEADING '+heading);
    pathSprite.visible=locked;
    if(locked){
      const mid=pathPts[Math.floor(pathPts.length*0.45)];
      pathSprite.position.set(mid.x, 7.2, mid.z);
      if(pathSprite.userData.text!==lab){
        if(pathSprite.material.map) pathSprite.material.map.dispose();
        pathSprite.material.map=pathTexture(lab);
        pathSprite.material.needsUpdate=true;
        pathSprite.userData.text=lab;
      }
    }
    pathGroup.visible=true;
    const hud=$('tornPathLab');
    if(hud){
      hud.classList.toggle('hidden', !locked);
      if(locked) hud.textContent=lab;
    }
    if(pathInfo.popAt>0){
      pathInfo.popAt=Math.max(0, pathInfo.popAt-dt);
      if(pathInfo.popAt===0 && !pathInfo.popped){
        pathInfo.popped=true;
        popup('TORNADO PATH!<small>scanner shows where it\'s going - get out of the way!</small>');
        say('Tornado path! See where it is heading, friend. Get out of the way!');
      }
    }
  }
  function pathState(){
    return {
      pts: pathPts.map(p=>({x:p.x, z:p.z, t:p.t})),
      heading: pathInfo.heading, eta: pathInfo.eta, street: pathInfo.street,
      locked: !!pathInfo.locked, visible: !!pathInfo.visible, bright: !!pathInfo.locked,
      popped: !!pathInfo.popped, popAt: pathInfo.popAt, horizon: PATH_T,
    };
  }

  function tickTornado(dt){
    if(!tornado){
      hideTornadoPath();
      for(const e of ents){
        if(!e) continue;
        if(e.tornadoPhase==='flight' || e.tornadoPhase==='bounce') integrateFlight(e, dt);
        else if(e.tornadoPhase==='settle') tickSettle(e, dt);
        else if(e.tornadoCaught && (e.tornadoPhase==='capture' || e.tornadoPhase==='nudge')){
          if((e.tornadoEf|0)>=1) launchCar(e);
          else { e.tornadoCaught=false; e.tornadoPhase=null; e.tornadoIn=false; }
        }
      }
      return;
    }
    tornado.t+=dt;
    const st=efStats(tornado.ef);
    if(hostOk()){
      const jitter = tornado.noWander ? 0 : rand(-1.4,1.4)*dt;
      stepTornadoPose(tornado, dt, playerPositions(), tornado.ef, jitter);
    }
    placeTornado();
    updateTornadoPath(dt);
    paintTornadoHud();
    if(tornado.mesh){
      tornado.mesh.userData.spin=(tornado.mesh.userData.spin||0)+dt*(1.6+tornado.ef*.35);
      tornado.mesh.rotation.y=tornado.mesh.userData.spin;
    }
    for(const e of ents) affectCar(e, dt, st);
    tickTornadoTrain(dt);
    const kitty=getKitty && getKitty();
    if(kitty && kitty.visible && getForm()==='cat'){
      const dx=kitty.position.x-tornado.x, dz=kitty.position.z-tornado.z, d=Math.hypot(dx,dz);
      if(d<st.r+18){
        const nx=dx/(d||1), nz=dz/(d||1);
        kitty.position.x += (-nz)*st.throw*dt*.18 + nx*st.pull*dt*.04;
        kitty.position.z += (nx)*st.throw*dt*.18 + nz*st.pull*dt*.04;
        kitty.position.y = Math.min(2.6, (kitty.position.y||0)+8*dt);
        if(Math.random()<0.05) popup('WHOOSH!<small>the wind scoots the kitty — no ouch</small>');
      } else {
        kitty.position.y = Math.max(0, (kitty.position.y||0)-8*dt);
      }
    }
    for(const d of debris){
      const dx=d.g.position.x-tornado.x, dz=d.g.position.z-tornado.z, dist=Math.hypot(dx,dz);
      if(dist<st.r+18){
        const fall=clamp(1-dist/st.r,0,1);
        d.vx=(d.vx||0)+(-dz)*st.throw*dt*.12*fall;
        d.vz=(d.vz||0)+(dx)*st.throw*dt*.12*fall;
        d.vy=(d.vy||0)+st.rise*dt*.35*fall;
      }
      d.vy=(d.vy||0)-18*dt;
      d.g.position.x+=(d.vx||0)*dt;
      d.g.position.y=Math.max(0.3, d.g.position.y+(d.vy||0)*dt);
      d.g.position.z+=(d.vz||0)*dt;
      d.vx=(d.vx||0)*Math.pow(.45,dt);
      d.vz=(d.vz||0)*Math.pow(.45,dt);
      if(d.g.position.y<=0.32 && (d.vy||0)<0){ d.vy*=-.25; if(Math.abs(d.vy)<1) d.vy=0; }
      d.g.rotation.x+=(d.vy||0)*dt*.15;
      d.g.rotation.y+=(d.vx||0)*dt*.2;
    }
  }

  function trainPartPos(p){
    return p && p.ent && p.ent.G ? p.ent.G.position : (p && p.c);
  }
  function oilEnt(){
    const tr = typeof getTrain==='function' ? getTrain() : null;
    if(!tr || !tr.parts) return null;
    for(const p of tr.parts){ if(p.oil && p.ent) return p.ent; }
    return null;
  }
  function flyerBusy(e){
    return !e || e.tankerFly || e.tankerUsed;
  }
  function pickTankerEnt(){
    const tr = typeof getTrain==='function' ? getTrain() : null;
    if(!tr || !tr.parts) return null;
    for(const p of tr.parts){
      if(p.oil && p.ent && !flyerBusy(p.ent)) return p.ent;
    }
    let ox=0, oz=0;
    if(tornado){ ox=tornado.x; oz=tornado.z; }
    else {
      const me=getMe && getMe();
      if(me && me.G){ ox=me.G.position.x; oz=me.G.position.z; }
    }
    let best=null, bestD=Infinity;
    for(const p of tr.parts){
      const e=p.ent;
      if(!e || !e.G || flyerBusy(e) || e.trainFly) continue;
      const d=Math.hypot(e.G.position.x-ox, e.G.position.z-oz);
      if(d<bestD){ bestD=d; best=e; }
    }
    if(best){
      best.oil=true;
      if(best.part) best.part.oil=true;
      best.def=Object.assign({}, best.def||{}, {name:'OIL TANKER'});
    }
    return best;
  }
  function packTankerBoom(){
    const s=tankerShots.filter(x=>x.exploded).pop();
    return s ? { x:+(s.lx||0).toFixed(1), z:+(s.lz||0).toFixed(1), seq:s.seq|0, seed:s.seed|0 } : null;
  }
  function packTankerFly(){
    const s=tankerShots.find(x=>x.e && x.e.tankerFly && x.e.G && !x.exploded);
    if(!s) return null;
    return {
      x:+s.e.G.position.x.toFixed(2), y:+s.e.G.position.y.toFixed(2), z:+s.e.G.position.z.toFixed(2),
      vy:+(s.e.vy||0).toFixed(2), seed:s.seed|0, near:!!s.near,
    };
  }
  function primaryShot(){
    const oil=oilEnt();
    const byOil=oil && tankerShots.find(s=>s.e===oil);
    if(byOil && ((byOil.e && byOil.e.tankerFly && !byOil.exploded) || byOil.exploded)) return byOil;
    return tankerShots.find(s=>s.e && s.e.tankerFly && !s.exploded)
      || tankerShots.find(s=>s.exploded)
      || tankerShots[tankerShots.length-1]
      || null;
  }
  function segDist(ax,az,bx,bz,px,pz){
    const dx=bx-ax, dz=bz-az, len=dx*dx+dz*dz;
    if(len<1e-6) return Math.hypot(px-ax, pz-az);
    let t=((px-ax)*dx+(pz-az)*dz)/len;
    t=clamp(t,0,1);
    return Math.hypot(px-(ax+dx*t), pz-(az+dz*t));
  }
  function tornadoHitsTrain(tr, r, prev){
    const TRACK=RZ!=null?RZ:30;
    let minX=Infinity, maxX=-Infinity, hit=false;
    for(const p of tr.parts){
      const pos=trainPartPos(p);
      if(!pos) continue;
      minX=Math.min(minX, pos.x); maxX=Math.max(maxX, pos.x);
      if(Math.hypot(pos.x-tornado.x, pos.z-tornado.z)<=r) hit=true;
      if(prev && segDist(prev.x, prev.z, tornado.x, tornado.z, pos.x, pos.z)<=r) hit=true;
    }
    if(!hit && Math.abs(tornado.z-TRACK)<=r && tornado.x>=minX-r && tornado.x<=maxX+r) hit=true;
    if(!hit && prev && Math.abs(prev.z-TRACK)<=r && prev.x>=minX-r && prev.x<=maxX+r) hit=true;
    return hit;
  }

  function tickTornadoTrain(dt){
    if(!hostOk() || !tornado) return;
    const tr = typeof getTrain==='function' ? getTrain() : null;
    if(!tr || !tr.parts) return;
    const st=efStats(tornado.ef);
    const r=st.r+DERAIL_PAD;
    const prev=tornado._px!=null ? {x:tornado._px, z:tornado._pz} : null;
    const hit=tornadoHitsTrain(tr, r, prev);
    tornado._px=tornado.x; tornado._pz=tornado.z;
    if(!hit) return;
    const ef=tornado.ef|0;
    if(ef<=1){
      if(!tr.derailed){
        tr.v=Math.max(3.5, tr.v*Math.pow(ef===0?0.55:0.28, dt||0.05));
        tr.wobbleT=Math.max(tr.wobbleT||0, ef===0?1.4:2.4);
      }
      return;
    }
    if(!tr.derailed){
      if(typeof derailTrain==='function') derailTrain({fromTornado:true, ef});
      broadcast(true);
    }
  }

  function tankerThrowCount(ef){
    const e=ef|0;
    if(e>=6) return Math.random()<0.78 ? 2 : 1;
    if(e>=5) return Math.random()<0.58 ? 2 : 1;
    if(e>=4) return 1;
    return Math.random()<(TANKER_CHANCE[clamp(e,0,6)]||0) ? 1 : 0;
  }
  function onTornadoDerail(ef){
    const tr = typeof getTrain==='function' ? getTrain() : null;
    if(!tr || tr.tankerTried) return;
    tr.tankerTried=true;
    const n=tankerThrowCount(ef);
    for(let i=0;i<n;i++) throwTanker({ef, nearPlayer: Math.random()<NEAR_TANKER_CHANCE});
    scatterTrainCars(ef);
  }
  function scatterTrainCars(ef){
    if((ef|0)<4) return 0;
    const tr = typeof getTrain==='function' ? getTrain() : null;
    if(!tr || !tr.parts) return 0;
    const want=ef>=6 ? 8 : ef>=5 ? 6 : 5;
    const cands=tr.parts.map(p=>p.ent).filter(e=>e && e.G && !e.tankerFly && !e.oil);
    for(let i=cands.length-1;i>0;i--){
      const j=(Math.random()*(i+1))|0;
      const tmp=cands[i]; cands[i]=cands[j]; cands[j]=tmp;
    }
    let n=0;
    for(const e of cands){
      if(n>=want) break;
      launchTrainCar(e, ef);
      n++;
    }
    return n;
  }
  function launchTrainCar(e, ef){
    if(!e || !e.G) return;
    const P=e.G.position;
    const ang=Math.random()*Math.PI*2;
    const dist=lerp(ef>=6?28:18, ef>=6?95:70, Math.random());
    const tx=P.x+Math.sin(ang)*dist, tz=P.z+Math.cos(ang)*dist;
    const gy=(typeof groundY==='function'?groundY(tx,tz):0)+(e.com||1.9);
    const T=lerp(1.55, 2.55, Math.random());
    const vx=(tx-P.x)/T, vz=(tz-P.z)/T;
    const vy=((gy-P.y)+0.5*GRAV*T*T)/T;
    if(!e.v) e.v=new V3();
    e.v.set(vx, 0, vz);
    e.vy=vy;
    e.trainFly=true;
    e.air=true;
    e.mode='tumble';
    if(!e.w) e.w=new V3();
    e.w.set(rand(-2.8,2.8), rand(-3.6,3.6), rand(-2.5,2.5));
    e.flySpin=new V3(rand(-3.1,3.1), rand(-3.8,3.8), rand(-2.8,2.8));
  }

  function throwTanker(opts={}){
    const tr = typeof getTrain==='function' ? getTrain() : null;
    if(!tr) return null;
    if(!tr.derailed && typeof derailTrain==='function'){
      derailTrain({fromTornado:true, ef:opts.ef!=null?opts.ef:6, quiet:!!opts.quiet});
    }
    const retarget=opts.tx!=null || opts.tz!=null || opts.T!=null;
    const e=retarget ? (oilEnt() || pickTankerEnt()) : pickTankerEnt();
    if(!e || !e.G) return null;
    tankerShots=tankerShots.filter(s=>s.e!==e);
    const P=e.G.position;
    const me=getMe && getMe();
    const near = opts.nearPlayer!=null ? !!opts.nearPlayer : Math.random()<NEAR_TANKER_CHANCE;
    let tx, tz;
    if(opts.tx!=null && opts.tz!=null){ tx=+opts.tx; tz=+opts.tz; }
    else if(near && me && me.G){
      const ang=opts.ang!=null?opts.ang: Math.random()*Math.PI*2;
      const dist=opts.dist!=null?opts.dist: lerp(5, 20, Math.random());
      tx=me.G.position.x+Math.sin(ang)*dist;
      tz=me.G.position.z+Math.cos(ang)*dist;
    } else {
      const ang=Math.random()*Math.PI*2;
      const dist=lerp(28, 90, Math.random());
      tx=P.x+Math.sin(ang)*dist;
      tz=P.z+Math.cos(ang)*dist;
    }
    const gy=(typeof groundY==='function'?groundY(tx,tz):0)+(e.com||1.9);
    const T=opts.T!=null?opts.T: lerp(2.1, 2.6, Math.random());
    const vx=(tx-P.x)/T;
    const vz=(tz-P.z)/T;
    const vy=((gy-P.y)+0.5*GRAV*T*T)/T;
    if(!e.v) e.v=new V3();
    e.v.set(vx, 0, vz);
    e.vy=vy;
    e.tankerFly=true;
    e.tankerUsed=true;
    e.trainFly=false;
    e.tornadoCaught=true;
    e.oil=true;
    e.air=true;
    e.mode='tumble';
    e.flySpin=new V3(rand(-2.2,2.2), rand(-2.8,2.8), rand(-1.8,1.8));
    const shot={
      e, seed:opts.seed!=null?(opts.seed|0):((Math.random()*1e9)|0),
      near, exploded:false, seq:lastTankerBoomSeq|0,
      vx, vy, vz, T, tx, tz, gy, t:0, lx:tx, lz:tz,
    };
    tankerShots.push(shot);
    if(hostOk()) broadcast(true);
    return shot;
  }

  function integrateTanker(dt){
    tickShockwaves(dt);
    if(!hostOk()) return;
    for(const s of tankerShots){
      if(!s.exploded) integrateOneFlyer(s.e, s, dt, true);
    }
    const tr = typeof getTrain==='function' ? getTrain() : null;
    if(!tr || !tr.parts) return;
    for(const p of tr.parts){
      const e=p.ent;
      if(e && e.trainFly && !e.tankerFly) integrateOneFlyer(e, null, dt, false);
    }
  }
  function integrateOneFlyer(e, shot, dt, isOil){
    if(!e || !e.G) return;
    const P=e.G.position;
    if(!e.v) e.v=new V3();
    P.x+=(e.v.x||0)*dt;
    P.z+=(e.v.z||0)*dt;
    P.y+=(e.vy||0)*dt;
    e.vy=(e.vy||0)-GRAV*dt;
    if(shot) shot.t=(shot.t||0)+dt;
    if(e.flySpin){
      e.G.rotation.x+=e.flySpin.x*dt;
      e.G.rotation.y+=e.flySpin.y*dt;
      e.G.rotation.z+=e.flySpin.z*dt;
    } else {
      e.G.rotation.x+=dt*1.35;
      e.G.rotation.z+=dt*0.85;
    }
    const gy=(typeof groundY==='function'?groundY(P.x,P.z):0)+(e.com||1.9);
    if(P.y<gy) P.y=gy;
    if((e.vy||0)<=0 && P.y<=gy+0.25){
      P.y=gy;
      if(isOil) explodeTankerAt(P.x, P.z, false, shot);
      else {
        e.trainFly=false;
        e.mode='tumble';
        e.vy=0;
        if(e.v) e.v.set(rand(-4,4), rand(0.5,2.4), rand(-4,4));
      }
    }
  }

  function spawnMegaBoom(x, z){
    const p=new V3(x, 1.4, z);
    if(typeof boom==='function') boom(p, 42);
    if(FIRE){
      for(let i=0;i<22;i++){
        FIRE.add(p.clone().add(new V3(rand(-2.4,2.4), rand(0.4,2.8), rand(-2.4,2.4))),
          new V3(rand(-6,6), rand(5,14), rand(-6,6)),
          pick([0xff5a00,0xffa000,0xffd040,0xff3000,0xffffff]), rand(.5,1.2), rand(.7,1.5), -2, 2.4);
      }
    }
    if(SMOKE){
      for(let i=0;i<22;i++){
        SMOKE.add(p.clone().add(new V3(rand(-1.6,1.6), rand(1.2,4.2), rand(-1.6,1.6))),
          new V3(rand(-0.8,0.8), rand(6.5,12), rand(-0.8,0.8)),
          pick([0x1c1c1c,0x2a2a2a,0x3a3a3a,0x4a4038]), rand(2.2,3.6), rand(1.8,3.2), -0.35, 4.2);
      }
    }
    if(typeof shard==='function'){
      for(let i=0;i<16;i++){
        shard(p.clone().add(new V3(rand(-1.4,1.4), rand(0.4,2.2), rand(-1.4,1.4))),
          new V3(rand(-12,12), rand(6,18), rand(-12,12)),
          pick([0x1a1a1a,0x3a2208,0xff5a00,0xffc000]), rand(0.22,0.55));
      }
    }
    const ringGeo=new THREE.RingGeometry(0.8, 2.2, 32);
    ringGeo.rotateX(-Math.PI/2);
    const ring=new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({
      color:0xffe060, transparent:true, opacity:0.9, side:THREE.DoubleSide, depthWrite:false,
    }));
    ring.position.set(x, 0.35, z);
    scene.add(ring);
    const ball=new THREE.Mesh(
      new THREE.SphereGeometry(2.4, 12, 10),
      new THREE.MeshBasicMaterial({color:0xff7a18, transparent:true, opacity:0.88, depthWrite:false})
    );
    ball.position.set(x, 2.6, z);
    scene.add(ball);
    shockwaves.push({ring, ball, t:0, life:0.95, x, z});
  }
  function tickShockwaves(dt){
    for(let i=shockwaves.length-1;i>=0;i--){
      const s=shockwaves[i];
      s.t+=dt;
      const k=clamp(s.t/s.life,0,1);
      if(s.ring){
        const sc=1+k*18;
        s.ring.scale.set(sc,1,sc);
        s.ring.material.opacity=0.9*(1-k);
      }
      if(s.ball){
        const sc=1+k*4.5;
        s.ball.scale.setScalar(sc);
        s.ball.material.opacity=0.88*(1-k);
        s.ball.position.y=2.6+k*6;
      }
      if(k>=1){
        if(s.ring){ scene.remove(s.ring); if(s.ring.geometry) s.ring.geometry.dispose(); if(s.ring.material) s.ring.material.dispose(); }
        if(s.ball){ scene.remove(s.ball); if(s.ball.geometry) s.ball.geometry.dispose(); if(s.ball.material) s.ball.material.dispose(); }
        shockwaves.splice(i,1);
      }
    }
  }

  function explodeTankerAt(x, z, fromNet, shot){
    shot = shot || tankerShots.find(s=>!s.exploded && s.e && s.e.tankerFly) || tankerShots[tankerShots.length-1];
    if(!fromNet && shot && shot.exploded) return;
    if(!shot){
      shot={seq:lastTankerBoomSeq|0, exploded:false};
      tankerShots.push(shot);
    }
    shot.exploded=true;
    shot.lx=x; shot.lz=z;
    if(!fromNet) shot.seq=(lastTankerBoomSeq|0)+1;
    lastTankerBoomSeq=shot.seq|0;
    spawnMegaBoom(x, z);
    if(typeof boomSnd==='function') boomSnd();
    else if(typeof crashSnd==='function') crashSnd(1, false);
    const me=getMe && getMe();
    let shakeAmt=0.55;
    if(me && me.G){
      const d=Math.hypot(me.G.position.x-x, me.G.position.z-z);
      if(d<90) shakeAmt=lerp(1.65, 0.38, clamp(d/90,0,1));
    }
    if(typeof nudgeShake==='function') nudgeShake(shakeAmt);
    popup('MEGA TANKER BOOM!<small>shockwave · fireball · smoke!</small>');
    say('Tanker explosion! Mega boom! Fireball!');
    if(me && me.G && !me.isTrain && getForm()==='car'){
      const d=Math.hypot(me.G.position.x-x, me.G.position.z-z);
      if(d<BLAST_R){
        const fall=1-d/BLAST_R;
        const amt=d<4?100:lerp(12, 82, fall);
        applyDamage(me, amt, 'tanker-blast');
        if(!me.tornadoCaught){
          const nx=(me.G.position.x-x)/(d||1), nz=(me.G.position.z-z)/(d||1);
          if(!me.V) me.V=new V3();
          me.V.x+=nx*22*fall;
          me.V.z+=nz*22*fall;
          me.vy=(me.vy||0)+4.2*fall;
          me.air=true;
        }
      }
    }
    const e=shot.e;
    if(e && e.G){
      e.tankerFly=false;
      e.trainFly=false;
      e.tornadoCaught=false;
      e.mode='wreck';
      e.vy=0;
      if(e.v) e.v.set(0,0,0);
      e.fire=Math.max(e.fire||0, 16);
      const gy=(typeof groundY==='function'?groundY(x,z):0)+(e.com||1.9);
      e.G.position.set(x, gy, z);
    }
    if(!fromNet && hostOk()){
      startIncident(x, z, [], {fire:true, life:42, quiet:true});
      broadcast(true);
    }
  }

  function tankerState(){
    const s=primaryShot();
    const e=s && s.e;
    const P=e && e.G && e.G.position;
    return {
      flying:!!(e && e.tankerFly && s && !s.exploded),
      exploded:!!(s && s.exploded),
      x:P?P.x:null, y:P?P.y:null, z:P?P.z:null,
      vy:e?e.vy:null,
      landX:s?s.tx:null,
      landZ:s?s.tz:null,
      nearPlayer:!!(s && s.near),
      seq:(s && s.seq)|0,
      count:tankerShots.length,
      flyingN:tankerShots.filter(q=>q.e && q.e.tankerFly && !q.exploded).length,
    };
  }

  function resetTanker(){
    tankerShots=[];
  }

  const CAT_MARK_R = 80;
  const CAT_PICK_R = 4;
  const CAT_SAVE_R = 60;
  const TRACK_Z = RZ!=null ? RZ : 30;
  let cityCat = null;

  function pidNow(){
    if(typeof getPid==='function') return getPid() || 'local';
    return 'local';
  }
  function findCarByPid(pid){
    const me=getMe && getMe();
    if(!pid || pid==='local') return me || null;
    if(me && (me.pid===pid || pidNow()===pid)) return me;
    return ents.find(e=>e && e.pid===pid) || me || null;
  }
  function makeDizzyStars(){
    const g=new THREE.Group();
    const m=new THREE.MeshBasicMaterial({color:0xffe14a, depthWrite:false});
    const stars=[];
    for(let i=0;i<6;i++){
      const s=new THREE.Mesh(new THREE.ConeGeometry(.09,.2,5), m);
      s.rotation.x=Math.PI;
      g.add(s); stars.push(s);
    }
    g.userData={stars};
    g.visible=false;
    return g;
  }
  function ensureCityCat(){
    if(cityCat && cityCat.mesh) return cityCat;
    const mesh=makeCat(THREE);
    mesh.scale.setScalar(1.7);
    scene.add(mesh);
    const stars=makeDizzyStars();
    mesh.add(stars);
    cityCat={
      mesh, stars,
      x:240, y:0, z:200, yaw:0,
      vx:0, vy:0, vz:0,
      phase:'sit', sitT:2.4, heading:rand(0, Math.PI*2),
      carried:false, carrier:'',
      seed:0, dizzyT:0, spin:0, pitch:0, roll:0, ef:0, t:0,
      pickupX:0, pickupZ:0, saved:false,
      tossed:false,
    };
    mesh.position.set(cityCat.x, 0, cityCat.z);
    mesh.rotation.y=cityCat.yaw;
    mesh.visible=true;
    return cityCat;
  }
  function syncCatMeshFromState(){
    const cc=ensureCityCat();
    if(cc.carried) return;
    cc.mesh.position.set(cc.x, cc.y, cc.z);
    cc.mesh.rotation.set(cc.pitch||0, cc.yaw||0, cc.roll||0);
  }
  function packCityCat(){
    const cc=ensureCityCat();
    return {
      x:+cc.x.toFixed(2), y:+cc.y.toFixed(2), z:+cc.z.toFixed(2),
      yaw:+(cc.yaw||0).toFixed(3),
      phase:cc.phase||'sit',
      carried:!!cc.carried, carrier:cc.carrier||'',
      vx:+(cc.vx||0).toFixed(2), vy:+(cc.vy||0).toFixed(2), vz:+(cc.vz||0).toFixed(2),
      seed:cc.seed|0, dizzyT:+(cc.dizzyT||0).toFixed(2),
      pitch:+(cc.pitch||0).toFixed(3), roll:+(cc.roll||0).toFixed(3),
    };
  }
  function applyCityCatSnap(s){
    const cc=ensureCityCat();
    if(!s) return;
    cc.phase=s.phase||cc.phase;
    cc.carrier=s.carrier||'';
    cc.seed=s.seed|0;
    cc.dizzyT=s.dizzyT||0;
    cc.vx=s.vx||0; cc.vy=s.vy||0; cc.vz=s.vz||0;
    cc.pitch=s.pitch||0; cc.roll=s.roll||0;
    cc.yaw=s.yaw||0;
    if(s.carried){
      if(!cc.carried) attachCityCat(findCarByPid(s.carrier), true);
    } else {
      if(cc.carried) detachCityCat(true);
      cc.x=s.x; cc.y=s.y; cc.z=s.z;
      syncCatMeshFromState();
    }
    cc.stars.visible = (cc.dizzyT||0)>0 && !cc.carried;
  }
  function attachCityCat(car, fromNet){
    const cc=ensureCityCat();
    if(!car || !car.G) return false;
    if(cc.mesh.parent) cc.mesh.parent.remove(cc.mesh);
    car.G.add(cc.mesh);
    cc.mesh.position.set(0.45, 0.55, 0.18);
    cc.mesh.rotation.set(0, 0.25, 0);
    cc.mesh.scale.setScalar(1.35);
    cc.carried=true;
    cc.carrier=car.pid || pidNow();
    cc.phase='carried';
    cc.vx=0; cc.vy=0; cc.vz=0;
    cc.pitch=0; cc.roll=0;
    cc.stars.visible=false;
    cc.x=car.G.position.x; cc.y=car.G.position.y; cc.z=car.G.position.z;
    if(!fromNet){
      cc.pickupX=car.G.position.x;
      cc.pickupZ=car.G.position.z;
      cc.saved=false;
      popup('CAT ON BOARD!<small>drive drive · P lets the kitty out</small>');
      say('Kitty in the car! Soft and safe!');
    }
    paintCatHud();
    return true;
  }
  function safeDropSpot(car){
    const yaw=car&&car.yaw||0;
    const P=car&&car.G?car.G.position:{x:0,z:0};
    let x=P.x+Math.cos(yaw)*3.4;
    let z=P.z-Math.sin(yaw)*3.4;
    if(Math.abs(z-TRACK_Z)<10) z = TRACK_Z + (z>=TRACK_Z?14:-14);
    const lim=(CITY||430)-24;
    x=clamp(x,-lim,lim); z=clamp(z,-lim,lim);
    if(typeof pushOut==='function'){
      const po=pushOut(x,z,0.5);
      x+=po.dx; z+=po.dz;
    }
    return {x,z};
  }
  function detachCityCat(fromNet){
    const cc=ensureCityCat();
    const car=findCarByPid(cc.carrier);
    const spot=safeDropSpot(car);
    if(cc.mesh.parent) cc.mesh.parent.remove(cc.mesh);
    scene.add(cc.mesh);
    cc.mesh.scale.setScalar(1.7);
    cc.carried=false;
    cc.carrier='';
    cc.phase='sit';
    cc.sitT=1.6;
    cc.x=spot.x; cc.y=0; cc.z=spot.z;
    cc.yaw=car&&car.yaw||cc.yaw;
    cc.pitch=0; cc.roll=0; cc.vy=0;
    syncCatMeshFromState();
    if(!fromNet){
      popup('KITTY OUT!<small>somewhere safe</small>');
      say('Kitty out. Soft paws on the ground!');
    }
    return true;
  }
  function doPick(pid){
    const cc=ensureCityCat();
    if(cc.carried) return false;
    if(cc.phase==='capture' || cc.phase==='flight') return false;
    const car=findCarByPid(pid);
    if(!car || !car.G) return false;
    if(getForm()!=='car' || (car.mode && car.mode!=='drive')) return false;
    const d=Math.hypot(cc.x-car.G.position.x, cc.z-car.G.position.z);
    if(d>CAT_PICK_R+0.6) return false;
    attachCityCat(car, false);
    broadcast(true);
    return true;
  }
  function doDrop(pid){
    const cc=ensureCityCat();
    if(!cc.carried) return false;
    if(pid && cc.carrier && cc.carrier!==pid && cc.carrier!=='local' && pid!=='local') return false;
    detachCityCat(false);
    broadcast(true);
    return true;
  }
  function pickUpCat(){
    if(!hostOk()){
      if(typeof sendEvent==='function' && netOn && netOn()) sendEvent({kind:'cityCat', op:'pick', pid:pidNow()});
      return true;
    }
    return doPick(pidNow());
  }
  function dropCat(){
    if(!hostOk()){
      if(typeof sendEvent==='function' && netOn && netOn()) sendEvent({kind:'cityCat', op:'drop', pid:pidNow()});
      return true;
    }
    return doDrop(pidNow());
  }
  function toggleCityCat(){
    const cc=ensureCityCat();
    // The orange tabby companion wins when it is right here; otherwise P scoops stray cats.
    const me0=getMe && getMe();
    const tabbyClose = !cc.carried && me0 && me0.G && Math.hypot(cc.x-me0.G.position.x, cc.z-me0.G.position.z) <= CAT_PICK_R+1;
    if(!tabbyClose && rescue && rescue.tryGrab()) return true;
    if(cc.carried) return dropCat();
    return pickUpCat();
  }
  function cityCatOp(op, from){
    if(op==='pick') return doPick(from||pidNow());
    if(op==='drop') return doDrop(from||pidNow());
    return false;
  }
  function setCityCat(x,z){
    const cc=ensureCityCat();
    if(cc.carried) detachCityCat(true);
    cc.phase='sit'; cc.sitT=1.2; cc.dizzyT=0;
    cc.vx=0; cc.vy=0; cc.vz=0; cc.pitch=0; cc.roll=0;
    cc.x=+x; cc.y=0; cc.z=+z;
    cc.stars.visible=false;
    cc.tossed=false; cc.saved=false;
    syncCatMeshFromState();
    return cityCatState();
  }
  function cityCatState(){
    const cc=ensureCityCat();
    if(cc.carried){
      const car=findCarByPid(cc.carrier);
      if(car && car.G){
        cc.x=car.G.position.x; cc.y=car.G.position.y; cc.z=car.G.position.z;
      }
    }
    const qx=cc.mesh.rotation.x, qz=cc.mesh.rotation.z;
    return {
      x:cc.x, y:cc.y, z:cc.z, yaw:cc.yaw,
      carried:!!cc.carried, phase:cc.phase, vy:cc.vy||0,
      vis:!!(cc.mesh && cc.mesh.visible),
      upright: Math.abs(qx)<0.25 && Math.abs(qz)<0.25,
      dizzy: (cc.dizzyT||0)>0,
      saved:!!cc.saved,
    };
  }

  function launchCityCat(){
    const cc=ensureCityCat();
    const st=efStats(cc.ef|0);
    const tx=tornado?tornado.x:cc.x, tz=tornado?tornado.z:cc.z;
    const dx=cc.x-tx, dz=cc.z-tz, d=Math.hypot(dx,dz);
    const nx=d<0.15?1:dx/d, nz=d<0.15?0:dz/d;
    const mul= (cc.ef|0)===0 ? 0.4 : 1;
    cc.vx = ((-nz)*st.launchTan + nx*st.launchOut)*mul;
    cc.vz = ((nx)*st.launchTan + nz*st.launchOut)*mul;
    cc.vy = st.launchUp*mul;
    cc.phase='flight';
    cc.spin=st.spin;
    cc.seed=((Math.random()*1e9)|0);
    cc.tossed=true;
    popup('KITTY GOT TOSSED!<small>lands on its feet · no ouch</small>');
    say('Kitty went WHOOSH! Soft landing. No ouch!');
  }
  function landCityCatFeet(){
    const cc=ensureCityCat();
    const gy=typeof groundY==='function'?groundY(cc.x,cc.z):0;
    cc.y=gy;
    cc.vy=0; cc.vx=0; cc.vz=0;
    cc.pitch=0; cc.roll=0;
    cc.phase='dizzy';
    cc.dizzyT=2.6;
    cc.stars.visible=true;
    syncCatMeshFromState();
  }
  function integrateCityCatFlight(dt){
    const cc=ensureCityCat();
    if(!hostOk()) return;
    cc.x += (cc.vx||0)*dt;
    cc.z += (cc.vz||0)*dt;
    cc.y += (cc.vy||0)*dt;
    cc.vy = (cc.vy||0) - GRAV*dt;
    cc.yaw += (cc.spin||0)*dt;
    cc.pitch = (cc.pitch||0)+(cc.spin||0)*dt*0.4;
    cc.roll = (cc.roll||0)+(cc.spin||0)*dt*0.28;
    const lim=(CITY||430)-18;
    cc.x=clamp(cc.x,-lim,lim); cc.z=clamp(cc.z,-lim,lim);
    const gy=typeof groundY==='function'?groundY(cc.x,cc.z):0;
    if(cc.y<gy) cc.y=gy;
    if((cc.vy||0)<=0 && cc.y<=gy+0.12){
      landCityCatFeet();
    } else {
      syncCatMeshFromState();
    }
  }
  function integrateCityCatCapture(dt, st){
    const cc=ensureCityCat();
    if(!hostOk()) return;
    if(!tornado){ launchCityCat(); return; }
    const dx=cc.x-tornado.x, dz=cc.z-tornado.z, d=Math.hypot(dx,dz);
    const nx=d<0.15?0:dx/d, nz=d<0.15?0:dz/d;
    const fall=clamp(1-d/(st.r+8),0,1);
    const pull=st.pull*(0.4+0.6*clamp(d/(st.r+8),0,1));
    const swirl=st.throw*(0.3+0.7*fall);
    cc.vx = -nx*pull + (-nz)*swirl;
    cc.vz = -nz*pull + (nx)*swirl;
    cc.vy = st.rise / Math.max(0.35, st.capture);
    cc.x += cc.vx*dt;
    cc.z += cc.vz*dt;
    cc.y += cc.vy*dt;
    cc.yaw += st.spin*dt;
    cc.pitch=(cc.pitch||0)+st.spin*dt*0.42;
    cc.roll=(cc.roll||0)+st.spin*dt*0.28;
    cc.t=(cc.t||0)+dt;
    const gy=typeof groundY==='function'?groundY(cc.x,cc.z):0;
    if(cc.y<gy) cc.y=gy;
    syncCatMeshFromState();
    if(cc.t>=st.capture) launchCityCat();
  }
  function wanderCityCat(dt){
    const cc=ensureCityCat();
    if(!hostOk() || cc.carried) return;
    if(cc.phase==='dizzy'){
      cc.dizzyT=(cc.dizzyT||0)-dt;
      if(cc.stars && cc.stars.userData.stars){
        const t=performance.now()/400;
        cc.stars.userData.stars.forEach((s,i)=>{
          const a=t*2.2+i*(Math.PI*2/6);
          s.position.set(Math.cos(a)*0.42, 0.85+Math.sin(t*5+i)*0.06, Math.sin(a)*0.42);
          s.rotation.y=a;
        });
      }
      if(cc.dizzyT<=0){
        cc.dizzyT=0; cc.stars.visible=false; cc.phase='sit'; cc.sitT=1.4;
      }
      const u=cc.mesh.userData;
      if(u && u.head) u.head.rotation.z=Math.sin(performance.now()/120)*0.25;
      return;
    }
    if(cc.phase!=='sit' && cc.phase!=='walk') return;
    const lim=(CITY||430)-40;
    if(cc.phase==='sit'){
      cc.sitT=(cc.sitT||0)-dt;
      const u=cc.mesh.userData;
      if(u && u.tail) u.tail.rotation.y=Math.sin(performance.now()/280)*0.4;
      if(cc.sitT<=0){ cc.phase='walk'; cc.heading=rand(0,Math.PI*2); cc.sitT=rand(3.5,7); }
      return;
    }
    cc.heading += rand(-1.1,1.1)*dt;
    if(Math.abs(cc.z-TRACK_Z)<12) cc.heading += Math.sign(cc.z-TRACK_Z||1)*1.6*dt;
    const sp=2.15;
    cc.x += Math.sin(cc.heading)*sp*dt;
    cc.z += Math.cos(cc.heading)*sp*dt;
    if(Math.abs(cc.x)>lim){ cc.x=clamp(cc.x,-lim,lim); cc.heading+=Math.PI; }
    if(Math.abs(cc.z)>lim){ cc.z=clamp(cc.z,-lim,lim); cc.heading+=Math.PI; }
    cc.yaw += Math.atan2(Math.sin(cc.heading-cc.yaw), Math.cos(cc.heading-cc.yaw))*Math.min(1,dt*4);
    cc.y=typeof groundY==='function'?groundY(cc.x,cc.z):0;
    cc.sitT=(cc.sitT||0)-dt;
    if(cc.sitT<=0){ cc.phase='sit'; cc.sitT=rand(1.8,4.2); }
    const u=cc.mesh.userData;
    if(u && u.legs){
      const ph=performance.now()/90;
      u.legs.forEach((l,i)=> l.rotation.x = Math.sin(ph + (i%3===0?0:Math.PI))*0.55);
    }
    syncCatMeshFromState();
  }
  function tickCityCat(dt){
    const cc=ensureCityCat();
    if(cc.carried){
      const car=findCarByPid(cc.carrier);
      if(!car || !car.G || !car.G.parent){
        if(cc.mesh.parent) cc.mesh.parent.remove(cc.mesh);
        scene.add(cc.mesh);
        cc.mesh.scale.setScalar(1.7);
        cc.carried=false; cc.carrier=''; cc.phase='sit'; cc.sitT=1.2;
        cc.pitch=0; cc.roll=0; cc.y=0;
        syncCatMeshFromState();
      } else {
        cc.x=car.G.position.x; cc.y=car.G.position.y; cc.z=car.G.position.z;
        if(cc.mesh.parent!==car.G){
          if(cc.mesh.parent) cc.mesh.parent.remove(cc.mesh);
          car.G.add(cc.mesh);
          cc.mesh.position.set(0.45, 0.55, 0.18);
          cc.mesh.rotation.set(0, 0.25, 0);
          cc.mesh.scale.setScalar(1.35);
        }
        if(hostOk() && tornado && !cc.saved){
          const fromPick=Math.hypot(car.G.position.x-cc.pickupX, car.G.position.z-cc.pickupZ);
          const tornAtPick=Math.hypot(tornado.x-cc.pickupX, tornado.z-cc.pickupZ);
          if(fromPick>=CAT_SAVE_R && tornAtPick<CAT_MARK_R){
            cc.saved=true;
            popup('SAVED THE CAT!<small>drove the kitty away from the tornado</small>');
            say('Saved the cat! Hero hero!');
          }
        }
      }
      paintCatHud();
      return;
    }
    if(cc.phase==='flight'){
      integrateCityCatFlight(dt);
      paintCatHud();
      return;
    }
    if(cc.phase==='capture'){
      integrateCityCatCapture(dt, efStats(cc.ef|0));
      paintCatHud();
      return;
    }
    if(hostOk() && tornado && cc.phase!=='dizzy'){
      const st=efStats(tornado.ef);
      const d=Math.hypot(cc.x-tornado.x, cc.z-tornado.z);
      if(d<=st.r+18){
        cc.ef=tornado.ef|0;
        cc.phase='capture';
        cc.t=0;
        cc.pitch=0; cc.roll=0;
        integrateCityCatCapture(dt, st);
        paintCatHud();
        return;
      }
    }
    wanderCityCat(dt);
    paintCatHud();
  }
  function paintCatHud(){
    const paw=$('catPaw'), arrow=$('catArrow'), board=$('catBoard'), pad=$('padPick');
    const play=getMode && getMode()==='play';
    const cc=cityCat;
    if(board) board.classList.toggle('hidden', !(play && cc && cc.carried));
    if(!play || !cc || cc.carried){
      if(paw) paw.classList.add('hidden');
      if(arrow) arrow.classList.add('hidden');
      if(pad){
        pad.classList.toggle('hidden', !(play && cc && cc.carried));
        if(cc && cc.carried) pad.textContent='LET OUT';
      }
      return;
    }
    const me=getMe && getMe();
    const px=me&&me.G?me.G.position.x:camera.position.x;
    const pz=me&&me.G?me.G.position.z:camera.position.z;
    const d=Math.hypot(cc.x-px, cc.z-pz);
    const close=d<=CAT_PICK_R+0.35 && getForm()==='car' && me && me.mode==='drive';
    if(pad){
      pad.classList.toggle('hidden', !close);
      pad.textContent='PICK UP';
    }
    const showMark=d<=CAT_MARK_R;
    const v=new V3(cc.x, 1.6, cc.z);
    v.project(camera);
    const fwd=new V3();
    camera.getWorldDirection(fwd);
    const ahead=(cc.x-camera.position.x)*fwd.x+(cc.z-camera.position.z)*fwd.z;
    const on=ahead>4 && Math.abs(v.x)<0.92 && Math.abs(v.y)<0.86;
    if(paw){
      paw.classList.toggle('hidden', !(showMark && on));
      if(showMark && on){
        paw.style.left=((v.x*0.5+0.5)*100)+'%';
        paw.style.top=((1-(v.y*0.5+0.5))*100)+'%';
      }
    }
    if(arrow){
      arrow.classList.toggle('hidden', !(showMark && !on));
      if(showMark && !on){
        let nx=v.x, ny=v.y;
        if(ahead<0){ nx=-nx; ny=-ny; }
        const mag=Math.hypot(nx,ny)||1;
        nx/=mag; ny/=mag;
        const ang=Math.atan2(nx, ny);
        arrow.style.left=(50+nx*42)+'%';
        arrow.style.top=(50-ny*36)+'%';
        arrow.style.transform='translate(-50%,-50%) rotate('+ang+'rad)';
      }
    }
  }

  const TRAP_R = 3.8;
  const TRAP_STUCK = 1.8;
  const TRAP_REARM = 20;
  const TRAP_IMMUNE = 2.4;
  const TRAP_DMG = 6;
  const TRAP_HP_FLOOR = 12;
  const TRAP_SPOTS = [
    [180,-180],[ -180,-180],[180,180],[-180,180],
    [300,-120],[-300,-120],[300,120],[-300,120],
    [120,-300],[-120,300],
  ];
  const traps = [];

  function makeGrayMouse(){
    const g=new THREE.Group();
    const fur=new THREE.MeshStandardMaterial({color:0x9aa0a8, roughness:.9});
    const pink=new THREE.MeshStandardMaterial({color:0xff9ab0, roughness:.7});
    const eye=new THREE.MeshBasicMaterial({color:0x222});
    const body=new THREE.Mesh(new THREE.SphereGeometry(.16,8,6), fur);
    body.scale.set(1.15,.85,1.4); body.position.y=.16; g.add(body);
    const head=new THREE.Mesh(new THREE.SphereGeometry(.12,8,6), fur);
    head.position.set(0,.22,.18); g.add(head);
    for(const s of [-1,1]){
      const ear=new THREE.Mesh(new THREE.CircleGeometry(.07,8), pink);
      ear.position.set(s*.08,.32,.16); ear.rotation.y=s*.4; g.add(ear);
      const e=new THREE.Mesh(new THREE.SphereGeometry(.025,6,4), eye);
      e.position.set(s*.05,.24,.28); g.add(e);
    }
    const tail=new THREE.Mesh(new THREE.CylinderGeometry(.018,.01,.28,5), fur);
    tail.position.set(0,.14,-.28); tail.rotation.x=1.05; g.add(tail);
    return g;
  }
  function makeTrapMesh(){
    const g=new THREE.Group();
    const wood=new THREE.MeshStandardMaterial({color:0xc48a3a, roughness:.86});
    const dark=new THREE.MeshStandardMaterial({color:0x6b4018, roughness:.8});
    const metal=new THREE.MeshStandardMaterial({color:0xc5ced6, metalness:.72, roughness:.32});
    const cheese=new THREE.MeshStandardMaterial({color:0xffd21e, roughness:.55});
    const base=new THREE.Mesh(new THREE.BoxGeometry(3.8,.22,2.5), wood);
    base.position.y=.12; base.castShadow=true; base.receiveShadow=true; g.add(base);
    const lip=new THREE.Mesh(new THREE.BoxGeometry(3.85,.08,2.55), dark);
    lip.position.y=.02; g.add(lip);
    const ch=new THREE.Mesh(new THREE.ConeGeometry(.4,.58,4), cheese);
    ch.rotation.set(0, .5, Math.PI/2); ch.position.set(1.05,.4,0); g.add(ch);
    const barG=new THREE.Group();
    barG.position.set(-1.62,.22,0);
    const bar=new THREE.Mesh(new THREE.BoxGeometry(3.35,.12,2.2), metal);
    bar.position.set(1.68,0,0); bar.castShadow=true; barG.add(bar);
    const bite=new THREE.Mesh(new THREE.BoxGeometry(.16,.18,2.22), metal);
    bite.position.set(3.28,.02,0); barG.add(bite);
    barG.rotation.z=-1.22;
    g.add(barG);
    const coil=new THREE.Mesh(new THREE.TorusGeometry(.24,.07,6,10), metal);
    coil.position.set(-1.5,.34,.78); coil.rotation.y=Math.PI/2; g.add(coil);
    const mouse=makeGrayMouse();
    mouse.position.set(1.55,.02,1.15); mouse.rotation.y=-0.5; g.add(mouse);
    g.userData={bar:barG, cheese:ch, mouse};
    return g;
  }
  function poseTrap(t){
    if(!t || !t.mesh) return;
    const u=t.mesh.userData;
    const open=-1.22, shut=0.04;
    let k=t.sprung?1:0;
    if(t.sprung && t.snapT>0){
      const p=1-t.snapT/0.22;
      k=Math.min(1.12, p*1.18) + Math.sin(p*Math.PI)*0.08*(1-p);
    }
    if(u.bar) u.bar.rotation.z=open+(shut-open)*clamp(k,0,1.12);
    if(u.mouse) u.mouse.visible=!t.sprung;
    if(u.cheese) u.cheese.visible=!t.sprung;
  }
  function spawnTraps(){
    if(traps.length) return traps;
    const TRACK=RZ!=null?RZ:30;
    for(let i=0;i<TRAP_SPOTS.length;i++){
      let x=TRAP_SPOTS[i][0], z=TRAP_SPOTS[i][1];
      if(Math.abs(z-TRACK)<18) z += Math.sign(z-TRACK||1)*24;
      if(Math.hypot(x+3.3, z+45)<50) continue;
      const mesh=makeTrapMesh();
      const yaw=(i%2)?Math.PI/2:0;
      mesh.position.set(x,0,z);
      mesh.rotation.y=yaw;
      scene.add(mesh);
      const t={id:i, x, z, yaw, sprung:false, snapT:0, rearmT:0, mesh};
      poseTrap(t);
      traps.push(t);
    }
    return traps;
  }
  function packTraps(){
    return traps.map(t=>({
      id:t.id, x:+t.x.toFixed(1), z:+t.z.toFixed(1), yaw:+(t.yaw||0).toFixed(2),
      sprung:!!t.sprung, rearmT:+(t.rearmT||0).toFixed(2),
    }));
  }
  function applyTrapsSnap(list){
    if(!list || !list.length) return;
    spawnTraps();
    for(const s of list){
      const t=traps.find(q=>q.id===(s.id|0)) || traps[s.id|0];
      if(!t) continue;
      const was=!!t.sprung;
      t.x=s.x; t.z=s.z; t.yaw=s.yaw||0;
      t.sprung=!!s.sprung; t.rearmT=s.rearmT||0;
      t.mesh.position.set(t.x,0,t.z);
      t.mesh.rotation.y=t.yaw;
      if(t.sprung && !was) t.snapT=0.22;
      poseTrap(t);
    }
  }
  function trapBurst(t){
    const p=new V3(t.x, 1.1, t.z);
    if(typeof sparks==='function') sparks(p, 14, new V3(0,1,0));
    else if(SPARK && SPARK.add){
      for(let i=0;i<16;i++){
        SPARK.add(p.clone().add(new V3(rand(-.6,.6),.2,rand(-.6,.6))),
          new V3(rand(-5,5),rand(3,9),rand(-5,5)),
          pick([0xffe060,0xfff2a0,0xffffff,0xffc000]), rand(.3,.7), rand(.9,1.6), 18, 0);
      }
    }
    if(typeof nudgeShake==='function') nudgeShake(0.28);
    if(typeof snapSnd==='function') snapSnd();
    else if(typeof thump==='function') thump(12);
  }
  function trapBump(e){
    if(!e) return 0;
    ensureHp(e);
    const amt=Math.min(TRAP_DMG, Math.max(0, e.hp-TRAP_HP_FLOOR));
    if(amt<=0) return e.hp;
    e.hp=e.hp-amt;
    smashLook(e, e.hp);
    paintHp();
    return e.hp;
  }
  function springTrap(t, car, fromNet){
    if(!t || t.sprung) return false;
    t.sprung=true; t.snapT=0.22; t.rearmT=TRAP_REARM;
    poseTrap(t);
    trapBurst(t);
    if(!fromNet){
      popup('SNAP!<small>cartoon mouse trap</small>');
      say('SNAP! The giant mouse trap got the car! Mash gas!');
    }
    if(car && car.G && !car.isTrain){
      car.trapStuck=TRAP_STUCK;
      car.trapId=t.id;
      if(car.V) car.V.set(0,0,0);
      car.fwd=0;
      trapBump(car);
    }
    if(!fromNet) broadcast(true);
    return true;
  }
  function freeTrapCar(e){
    if(!e) return;
    e.trapStuck=0; e.trapId=-1; e.trapImmune=TRAP_IMMUNE;
    if(e.g) e.g.rotation.z=0;
    if(e.G) e.G.position.y=e.com||1;
    e.vy=5.2; e.air=true;
    popup('BREAK FREE!<small>mash gas next time to pop out faster</small>');
    say('Break free! The trap let go!');
    if(typeof thump==='function') thump(6);
  }
  function trapDrive(e, dt){
    if(!e || !(e.trapStuck>0)) return false;
    const gas=keys && (keys.ArrowUp || keys.KeyW);
    e.trapStuck -= dt * (gas ? 1.75 : 1);
    if(e.V) e.V.set(0,0,0);
    e.fwd=0; e.thr=gas?1:0;
    const P=e.G && e.G.position;
    if(P) P.y=(e.com||1)+Math.abs(Math.sin(e.trapStuck*26))*0.18;
    if(e.g) e.g.rotation.z=Math.sin(e.trapStuck*20)*0.1;
    const wheels=e.g && e.g.userData && e.g.userData.wheels;
    if(wheels) for(const w of wheels){ if(w.userData && w.userData.spin) w.userData.spin.rotation.x += 22*dt; }
    if(e.trapStuck<=0) freeTrapCar(e);
    return true;
  }
  function isPlayerCar(e){
    if(!e || !e.G || e.isTrain || e.mode!=='drive') return false;
    const me=getMe && getMe();
    if(e===me) return getForm()==='car';
    return !!e.net;
  }
  function tickTraps(dt){
    spawnTraps();
    for(const t of traps){
      if(t.snapT>0){ t.snapT=Math.max(0, t.snapT-dt); poseTrap(t); }
      if(t.sprung && hostOk()){
        t.rearmT=(t.rearmT||0)-dt;
        if(t.rearmT<=0){
          t.sprung=false; t.rearmT=0; t.snapT=0;
          poseTrap(t);
          broadcast(true);
        }
      }
    }
    for(const e of ents){
      if(e && e.trapImmune>0) e.trapImmune-=dt;
    }
    if(!hostOk() && getMode && getMode()==='play'){
      const me=getMe && getMe();
      if(isPlayerCar(me) && !(me.trapStuck>0) && !(me.trapImmune>0) && !(me.tornadoCaught)){
        const hit=traps.find(t=>!t.sprung && Math.hypot(me.G.position.x-t.x, me.G.position.z-t.z)<=TRAP_R);
        if(hit){
          springTrap(hit, me, false);
          if(typeof sendEvent==='function' && netOn && netOn()) sendEvent({kind:'trap', id:hit.id, pid:pidNow()});
        }
      }
      return;
    }
    if(!(getMode && getMode()==='play')) return;
    for(const e of ents){
      if(!isPlayerCar(e) || e.trapStuck>0 || e.trapImmune>0 || e.tornadoCaught) continue;
      const P=e.G.position;
      for(const t of traps){
        if(t.sprung) continue;
        if(Math.hypot(P.x-t.x, P.z-t.z)<=TRAP_R){
          springTrap(t, e, false);
          break;
        }
      }
    }
  }
  function trapOp(id, from){
    spawnTraps();
    const t=traps.find(q=>q.id===(id|0));
    if(!t) return false;
    const car=findCarByPid(from) || (getMe && getMe());
    return springTrap(t, car, false);
  }
  function trapsState(){
    spawnTraps();
    return traps.map(t=>({
      id:t.id, x:t.x, z:t.z, yaw:t.yaw, sprung:!!t.sprung, rearmT:t.rearmT||0, armed:!t.sprung,
    }));
  }
  function armTrap(id){
    spawnTraps();
    const t=id==null?traps[0]:traps.find(q=>q.id===(id|0))||traps[id|0];
    if(!t) return null;
    t.sprung=false; t.rearmT=0; t.snapT=0;
    poseTrap(t);
    return trapsState().find(q=>q.id===t.id);
  }
  function setTrap(id, x, z){
    spawnTraps();
    const t=id==null?traps[0]:traps.find(q=>q.id===(id|0))||traps[id|0]||traps[0];
    if(!t) return null;
    t.x=+x; t.z=+z; t.sprung=false; t.rearmT=0; t.snapT=0;
    t.mesh.position.set(t.x,0,t.z);
    poseTrap(t);
    return trapsState().find(q=>q.id===t.id);
  }
  function triggerTrap(id){
    spawnTraps();
    const t=id==null?traps[0]:traps.find(q=>q.id===(id|0))||traps[id|0]||traps[0];
    const me=getMe && getMe();
    return springTrap(t, me, false);
  }

  function spawnDebris(){
    if(debris.length) return;
    const canMat=new THREE.MeshStandardMaterial({color:0x4a8f3a, metalness:.35, roughness:.55});
    const lidMat=new THREE.MeshStandardMaterial({color:0x33363a, roughness:.6});
    for(let i=0;i<16;i++){
      const g=new THREE.Group();
      const body=new THREE.Mesh(new THREE.CylinderGeometry(.28,.32,.7,8), canMat);
      body.position.y=.35; g.add(body);
      const lid=new THREE.Mesh(new THREE.CylinderGeometry(.3,.3,.06,8), lidMat);
      lid.position.y=.72; g.add(lid);
      const x=rand(-80,80), z=rand(-80,80);
      g.position.set(x,.0,z);
      scene.add(g);
      debris.push({g, vx:0, vz:0, vy:0});
    }
  }

  // ---------- incidents / responders ----------
  let nextInc=1;
  function startIncident(x, z, wrecks, opts={}){
    const fire=!!opts.fire;
    const player=!!opts.player;
    const life=opts.life!=null?opts.life: lerp(32, 58, Math.random());
    const home=[nearestGX(x)-40, nearestGX(z)+40];
    const list=[];
    list.push(spawnResponder('police', home[0], home[1], home));
    if(fire) list.push(spawnResponder('fire', home[0]-8, home[1], home));
    list.push(spawnResponder('ambulance', home[0]+8, home[1]+8, home));
    list.push(spawnResponder('tow', home[0]-16, home[1]+4, home));
    for(const e of list){
      e._pi=0;
      e.path=roadPath(e.G.position.x, e.G.position.z, x, z);
      e.sirenOn=true;
    }
    const inc={id:nextInc++, x, z, t:0, life, fire, player, wrecks:wrecks||[], responders:list, phase:'go', towed:false};
    incidents.push(inc);
    if(!opts.quiet){
      if(fire){
        popup('FIRE! Help is coming<small>trucks follow the roads</small>');
        say('Crash! Police, fire friends, ambulance, and a tow truck are on the way!');
      } else {
        popup('CRASH! Help is coming<small>police · ambulance · tow</small>');
      }
    }
    return inc;
  }

  function tickIncidents(dt){
    for(const inc of incidents){
      inc.t+=dt;
      for(const e of inc.responders){
        if(!e || !e.G) continue;
        blinkSiren(e, inc.t);
        if(inc.phase==='go' && e.path){
          const done=followPath(e, e.path, dt, e.id==='fire'?26: e.id==='tow'?22:24);
          if(done){ e.fwd=0; e.arrived=true; }
        }
      }
      if(inc.phase==='go' && (inc.responders.some(e=>e.arrived) || inc.t>16)){
        inc.phase='work';
      }
      if(inc.phase==='work' && inc.t>Math.min(inc.life*0.45, 22) && !inc.towed){
        inc.towed=true;
        inc.phase='tow';
        const tow=inc.responders.find(e=>e.id==='tow');
        if(tow){
          tow.haul=inc.wrecks.filter(Boolean);
          tow.path=roadPath(tow.G.position.x, tow.G.position.z, tow.home[0], tow.home[1]);
          tow._pi=0;
        }
      }
      if(inc.phase==='tow'){
        const tow=inc.responders.find(e=>e.id==='tow');
        if(tow && tow.path){
          const done=followPath(tow, tow.path, dt, 18);
          for(const w of (tow.haul||[])){
            if(!w || !w.G) continue;
            w.mode='towed';
            w.fwd=0;
            if(w.V) w.V.set(0,0,0);
            w.G.position.set(tow.G.position.x-Math.sin(tow.yaw)*6, w.com, tow.G.position.z-Math.cos(tow.yaw)*6);
            w.yaw=tow.yaw; w.G.rotation.set(0,tow.yaw,0);
          }
          if(done){
            for(const w of (tow.haul||[])){
              if(w && w!==getMe()) removeCar(w);
            }
            inc.phase='back';
          }
        } else inc.phase='back';
      }
      if(inc.t>inc.life) inc.phase='done';
      if(inc.phase==='done' || inc.phase==='back' && inc.t>inc.life){
        for(const e of inc.responders){
          if(e && e.G) removeCar(e);
        }
        inc.dead=true;
      }
    }
    for(let i=incidents.length-1;i>=0;i--) if(incidents[i].dead) incidents.splice(i,1);
  }

  function onAiCrash(A,B){
    if(!city.crashes) return;
    if(!A || !B) return;
    if(A.responder || B.responder) return;
    if(A===getMe() || B===getMe()) return;
    if(A._inc || B._inc) return;
    A._inc=true; B._inc=true;
    A.mode='wreck'; B.mode='wreck';
    const x=(A.G.position.x+B.G.position.x)/2, z=(A.G.position.z+B.G.position.z)/2;
    const fire = (A.fire>0 || B.fire>0 || Math.random()<.35);
    if(fire){ A.fire=Math.max(A.fire||0, 8); B.fire=Math.max(B.fire||0, 8); }
    startIncident(x,z,[A,B],{fire, player:false});
  }

  function forceAiCrash(){
    const ais=ents.filter(e=>e && e.mode==='ai' && !e.responder && !e.isTrain && e!==getMe());
    if(ais.length<2){
      const c=getMe()?getMe().G.position:{x:0,z:0};
      const a=ctx.spawnAI?ctx.spawnAI(c,10,80):null;
      const b=ctx.spawnAI?ctx.spawnAI(c,10,80):null;
      if(a&&b){ ais.push(a,b); }
    }
    if(ais.length<2) return false;
    const A=ais[0], B=ais[1];
    B.G.position.set(A.G.position.x+2.2, B.com, A.G.position.z);
    A.fwd=18; B.fwd=18; A.yaw=0; B.yaw=Math.PI;
    if(typeof wreck==='function'){
      wreck(A, A.G.position.clone().setY(1), new V3(1,0,0), .55);
      wreck(B, B.G.position.clone().setY(1), new V3(-1,0,0), .55);
    }
    onAiCrash(A,B);
    return incidents[incidents.length-1]||true;
  }

  // ---------- damage ----------
  function ensureHp(e){
    if(!e) return 100;
    if(e.hp==null) e.hp=100;
    return e.hp;
  }
  function stageOf(hp){
    if(hp<=0) return 'TOTALED';
    if(hp<=20) return 'FIRE';
    if(hp<=40) return 'SPARKS';
    if(hp<=60) return 'SMOKE';
    if(hp<=80) return 'CRACKED';
    return 'DENTS';
  }
  function paintHp(){
    const wrap=$('hpWrap'); if(!wrap) return;
    const me=getMe && getMe();
    const play=getMode && getMode()==='play';
    const flying=!!(me && (me.tornadoCaught || me.tornadoPhase==='flight' || me.tornadoPhase==='capture' || me.tornadoPhase==='bounce' || me.tornadoPhase==='settle'));
    const hurt=!!(me && me.hp!=null && me.hp<100);
    const driving=getForm()==='car' && me && play;
    const show=play && me && (driving || flying || hurt || me.totaled);
    wrap.classList.toggle('hidden', !show);
    if(!show) return;
    const hp=ensureHp(me);
    const fill=$('hpFill');
    if(fill){
      fill.style.width=Math.max(0,hp)+'%';
      fill.style.background = hp>60?'#4cff6a':hp>30?'#ffd21e':'#ff4040';
    }
    const st=$('hpStage');
    if(st){
      const stage=hp<=0?'TOTALED!':stageOf(hp);
      if(me.tornadoPhase==='capture' || me.tornadoPhase==='nudge') st.textContent='CAUGHT! '+stage;
      else if(me.tornadoPhase==='flight' || me.tornadoPhase==='bounce') st.textContent='FLYING! '+stage;
      else st.textContent=stage;
    }
    const lab=$('hpLabel');
    if(lab) lab.textContent=(me.def&&me.def.name)||'CAR';
  }
  function smashLook(e, hp){
    if(!e || !e.g) return;
    const crushWant = clamp((100-hp)/75, 0, 1.3);
    e.crush=Math.max(e.crush||0, crushWant);
    if(hp<=60){
      e.g.traverse(m=>{
        if(m.userData && m.userData.glass && m.material){
          m.material.opacity=0.35; m.material.transparent=true;
        }
      });
    }
    if(hp<=40) e.smokeT=0.01;
    if(hp<=20) e.fire=Math.max(e.fire||0, 8);
  }
  function hopOutCat(){
    const me=getMe && getMe();
    if(!me) return false;
    me.mode='parked';
    me.fwd=0;
    if(me.V) me.V.set(0,0,0);
    me.G.visible=true;
    let kitty=getKitty && getKitty();
    if(!kitty){
      kitty=makeCat(THREE);
      kitty.scale.setScalar(1.8);
      scene.add(kitty);
      if(setKitty) setKitty(kitty);
    }
    kitty.visible=true;
    kitty.position.set(me.G.position.x+2.4, 0, me.G.position.z+1.1);
    kitty.rotation.y=me.yaw||0;
    if(setFormDrive) setFormDrive('cat');
    if($('padHop')) $('padHop').textContent='HOP IN';
    return true;
  }
  function hopInCar(){
    const me=getMe && getMe();
    const kitty=getKitty && getKitty();
    if(!me || me.hp<=0 || me.totaled) return false;
    if(kitty && Math.hypot(kitty.position.x-me.G.position.x, kitty.position.z-me.G.position.z)>8) return false;
    if(setFormDrive) setFormDrive('car');
    me.mode='drive';
    if(kitty) kitty.visible=false;
    if($('padHop')) $('padHop').textContent='HOP OUT';
    return true;
  }
  function totalCar(e){
    if(!e || e.totaled) return;
    e.totaled=true; e.hp=0; e.mode='wreck'; e.fwd=0; e._inc=true;
    if(e.V) e.V.set(0,0,0);
    smashLook(e, 0);
    popup('TOTALED!<small>tow truck is coming · you are the cat now</small>');
    say('Car is totaled! Hop out, kitty. Tow truck will take the wreck. Garage can fix it!');
    hopOutCat();
    const fire=true;
    startIncident(e.G.position.x, e.G.position.z, [e], {fire, player:true, life:48});
    if(typeof startRescue==='function'){
      // keep garage as the repair/new-car path; cat can walk meanwhile
    }
  }
  function applyDamage(e, amount, reason){
    if(!e || e.isTrain) return 0;
    ensureHp(e);
    if(e.totaled) return e.hp;
    e.hp=clamp(e.hp-amount, 0, 100);
    smashLook(e, e.hp);
    paintHp();
    if(e.hp<=0){
      if(reason==='tornado-land' && e.tornadoCaught){
        e.tornadoPendingTotal=true;
        return 0;
      }
      totalCar(e);
    }
    return e.hp;
  }
  function damageFromWreck(e, sev){
    const me=getMe && getMe();
    if(e!==me) return;
    applyDamage(e, lerp(6, 55, clamp(sev,0,1)), 'crash');
  }
  function repairCar(e){
    const car=e|| (getMe && getMe());
    if(!car) return false;
    if(coins<REPAIR_COST){ say('Need 20 coins to repair! Crash more (pretend coins).'); return false; }
    coins-=REPAIR_COST; persist();
    car.hp=100; car.totaled=false; car.crush=0; car.fire=0; car.mode='drive';
    smashLook(car, 100);
    if(setFormDrive) setFormDrive('car');
    const kitty=getKitty && getKitty(); if(kitty) kitty.visible=false;
    popup('REPAIRED!<small>good as new</small>');
    paintHp();
    return true;
  }

  function getForm(){
    if(typeof getFormDrive==='function') return getFormDrive();
    return 'car';
  }

  function walkCat(dt){
    if(getForm()!=='cat') return;
    const kitty=getKitty && getKitty();
    if(!kitty || !kitty.visible) return;
    const up=keys.ArrowUp||keys.KeyW, dn=keys.ArrowDown||keys.KeyS, lf=keys.ArrowLeft||keys.KeyA, rt=keys.ArrowRight||keys.KeyD;
    const run=keys.ShiftLeft||keys.ShiftRight;
    const jump=keys.Space;
    let yaw=kitty.rotation.y;
    if(lf) yaw+=2.4*dt; if(rt) yaw-=2.4*dt;
    kitty.rotation.y=yaw;
    const spd=run?11:5.4;
    let vx=0, vz=0;
    if(up){ vx+=Math.sin(yaw)*spd; vz+=Math.cos(yaw)*spd; }
    if(dn){ vx-=Math.sin(yaw)*spd; vz-=Math.cos(yaw)*spd; }
    kitty.position.x+=vx*dt; kitty.position.z+=vz*dt;
    kitty.userData.vy=kitty.userData.vy||0;
    if(jump && kitty.position.y<0.12) kitty.userData.vy=8.2;
    kitty.userData.vy-=26*dt;
    kitty.position.y+=kitty.userData.vy*dt;
    if(kitty.position.y<0){ kitty.position.y=0; kitty.userData.vy=0; }
    const u=kitty.userData;
    if(u.legs && (up||dn||run)){
      const ph=(performance.now()/90);
      u.legs.forEach((l,i)=> l.rotation.x = Math.sin(ph + (i%3===0?0:Math.PI))*0.55);
    }
  }

  function tickRain(dt){
    if(!rainPts) return;
    const me=getMe && getMe();
    const ox=me?me.G.position.x:0, oz=me?me.G.position.z:0;
    const pos=rainPts.userData.pos, n=rainPts.userData.n;
    for(let i=0;i<n;i++){
      pos[i*3]+=ox*0; // keep relative
      pos[i*3+1]-=28*dt;
      if(pos[i*3+1]<0){ pos[i*3]=ox+rand(-70,70); pos[i*3+1]=rand(8,26); pos[i*3+2]=oz+rand(-70,70); }
      else { pos[i*3]=ox+(pos[i*3]-ox); pos[i*3+2]=oz+(pos[i*3+2]-oz); }
    }
    rainPts.geometry.attributes.position.needsUpdate=true;
  }

  function paintTornadoHud(){
    const warn=$('tornWarn'), arrow=$('tornArrow');
    if(!warn || !arrow) return;
    const play=getMode && getMode()==='play';
    if(!tornado || !play){
      warn.classList.add('hidden');
      arrow.classList.add('hidden');
      return;
    }
    const me=getMe && getMe();
    const px=me&&me.G?me.G.position.x:camera.position.x;
    const pz=me&&me.G?me.G.position.z:camera.position.z;
    const d=Math.hypot(tornado.x-px, tornado.z-pz);
    warn.classList.toggle('hidden', d>NEAR_WARN_R);
    const v=new V3(tornado.x, 18, tornado.z);
    v.project(camera);
    const fwd=new V3();
    camera.getWorldDirection(fwd);
    const ahead=(tornado.x-camera.position.x)*fwd.x+(tornado.z-camera.position.z)*fwd.z;
    const on=ahead>6 && Math.abs(v.x)<0.92 && Math.abs(v.y)<0.86;
    arrow.classList.toggle('hidden', on);
    if(!on){
      let nx=v.x, ny=v.y;
      if(ahead<0){ nx=-nx; ny=-ny; }
      const mag=Math.hypot(nx,ny)||1;
      nx/=mag; ny/=mag;
      const ang=Math.atan2(nx, ny);
      arrow.style.left=(50+nx*42)+'%';
      arrow.style.top=(50-ny*36)+'%';
      arrow.style.transform='translate(-50%,-50%) rotate('+ang+'rad)';
    }
  }

  function preTick(dt){
    tickTornado(dt);
    tickCityCat(dt);
    tickTraps(dt);
    integrateTanker(dt);
  }
  function tick(dt){
    if(rescue) rescue.tick(dt);
    if(getMode && getMode()!=='play'){
      paintTornadoHud();
      paintCatHud();
      return;
    }
    walkCat(dt);
    if(hostOk()){
      crashT+=dt;
      tickIncidents(dt);
    }
    if(hostOk()){
      playT+=dt;
      if(autoSnow && playT>=snowRoll){
        snowRoll=playT+rand(90,150);
        if(!city.snow) setSnow(true, false);
      }
    }
    if(xmas && xmas.on && xmas.tick){
      const me=getMe && getMe();
      if(workRide && workRide.driven){
        const inp=workInput();
        xmas.driveTruck(workRide, dt, inp);
      }
      xmas.tick(dt, me?me.G.position.x:0, me?me.G.position.z:0);
      tickSnowPops(dt);
    } else if(workRide){
      hopOffWork();
    }
    tickRain(dt);
    const me=getMe && getMe();
    if(me && me.hp!=null && me.hp>0 && me.hp<=40 && me.mode==='drive'){
      if(me.hp<=20 && FIRE && Math.random()<.4){
        FIRE.add(me.G.position.clone().add(new V3(rand(-.4,.4),.6,rand(-.4,.4))), new V3(0,2,0), 0xff7a00, .4, .8, -2, 1);
      }
    }
    paintHp();
    paintTornadoHud();
    paintCatHud();
  }

  function swapCar(ci){
    if(!(ci>=0)) return false;
    if(typeof ctx.chooseCar==='function') ctx.chooseCar(ci);
    const me=getMe && getMe();
    if(typeof ctx.startPlay==='function' && (!getMode || getMode()!=='play')) ctx.startPlay();
    else if(typeof spawnPlayer==='function'){
      const x=me?me.G.position.x:-3.3, z=me?me.G.position.z:-45;
      if(me && me.G && me.mode==='drive') removeCar(me);
      spawnPlayer(ci, x, z, me?me.yaw:0);
    }
    const now=getMe && getMe();
    if(now){ now.hp=100; now.totaled=false; now.tornadoCaught=false; now.tornadoIn=false; now.tornadoPhase=null; now.tornadoPendingTotal=false; now.air=false; now.vy=0; }
    if(setFormDrive) setFormDrive('car');
    const kitty=getKitty && getKitty(); if(kitty) kitty.visible=false;
    return true;
  }
  function buyWedge(){
    if(VOLT_WEDGE<0) return false;
    if(typeof ctx.chooseCar==='function') ctx.chooseCar(VOLT_WEDGE);
    const me=getMe && getMe();
    if(typeof ctx.startPlay==='function' && (!getMode || getMode()!=='play')) ctx.startPlay();
    else if(typeof spawnPlayer==='function'){
      const x=me?me.G.position.x:-3.3, z=me?me.G.position.z:-45;
      spawnPlayer(VOLT_WEDGE, x, z, me?me.yaw:0);
    }
    const now=getMe && getMe();
    if(now){ now.hp=100; now.totaled=false; now.tornadoCaught=false; now.tornadoIn=false; now.tornadoPhase=null; now.tornadoPendingTotal=false; now.air=false; now.vy=0; }
    if(setFormDrive) setFormDrive('car');
    const kitty=getKitty && getKitty(); if(kitty) kitty.visible=false;
    popup('VOLT WEDGE!<small>stainless pickup · 20 pretend coins</small>');
    return true;
  }

  function setTraffic(v){ city.traffic=clamp(v,0,1); broadcast(true); return city.traffic; }
  function setTrafficSpeed(v){ city.speed=clamp(v,0,1); broadcast(true); return city.speed; }
  function setTrafficCrashes(on){ city.crashes=!!on; broadcast(true); return city.crashes; }

  function bindUi(){
    ensurePanel();
    if($('cityBtn')) $('cityBtn').onclick=()=>togglePanel();
    if($('padCity')) $('padCity').onclick=()=>togglePanel();
    if($('padHop')) $('padHop').onclick=()=>{
      if(getForm()==='car') hopOutCat();
      else hopInCar();
    };
    if($('padPick')) $('padPick').onclick=()=>toggleCityCat();
    if($('padCab')) $('padCab').onclick=()=>{ if(rescue) rescue.cabButton(); };
    if($('padGrab')) $('padGrab').onclick=()=>{ if(rescue) rescue.tryGrab(); };
  }

  function getHazards(){
    const hz=[];
    if(tornado) hz.push({x:tornado.x, z:tornado.z, r:efStats(tornado.ef).r+30});
    for(const s of shockwaves) hz.push({x:s.x, z:s.z, r:BLAST_R});
    for(const inc of incidents) if(inc.fire) hz.push({x:inc.x, z:inc.z, r:26});
    return hz;
  }
  rescue = installRailCityRescue({
    THREE, $, scene, camera, GX, XS: XS || [-420,-240,-120,0,120,240,420], RZ: RZ!=null?RZ:30, ents, say, popup,
    rand: rand || ((a,b)=>a+Math.random()*(b-a)), pick: pick || (a=>a[Math.floor(Math.random()*a.length)]),
    getMe, getMode, getForm, getKitty, hopOutCat, makeCat,
    hostOk, netOn, sendEvent, broadcast, getPid: pidNow, findCarByPid,
    getTornado: ()=>tornado, efStats, getHazards,
    getTraps: ()=>trapsState(), getCrossings: getCrossings || (()=>[]), getTrain,
    isWedge, groundY,
    getPlayers: typeof ctx.getPlayers==='function' ? ctx.getPlayers : ()=>[{id:pidNow(), name:'You'}],
  });

  spawnDebris();
  spawnTraps();
  ensureCityCat();
  if(city.snow) setSnow(true, true);
  if(city.rain) setRain(true, true);
  bindUi();

  return {
    city, packCity, applyCity, SAVE_KEY, REPAIR_COST, EF_LABELS,
    VOLT_WEDGE, POLICE_WEDGE,
    openPanel, closePanel, togglePanel, paintPanel,
    setTraffic, setTrafficSpeed, setTrafficCrashes, setSnow, setRain,
    setAutoSnow:on=>{ autoSnow=!!on; if(autoSnow) snowRoll=playT+5; },
    workButton:()=>hopOnWork(), workCam, iceSlip, hopOnWork, hopOffWork,
    spawnTornado, stopTornado, preTick, efStats, GRAV, pickTornadoSpawn,
    throwTanker, tankerState, resetTanker, explodeTankerAt, BLAST_R,
    onTornadoDerail, scatterTrainCars, pickTankerEnt, tankerThrowCount,
    pickUpCat, dropCat, toggleCityCat, setCityCat, cityCatState, cityCatOp,
    get rescue(){ return rescue; }, cabButton:()=>rescue&&rescue.cabButton(), cabCam:()=>rescue&&rescue.cabCam(),
    predictTornadoPath, pathState, PATH_T, stepTornadoPose,
    onStartPlay:()=>{ if(rescue && rescue.onStartPlay) rescue.onStartPlay(); },
    playAgainCats:()=>{ if(rescue && rescue.playAgain) rescue.playAgain(); },
    rescueOp:(ev,from)=>rescue&&rescue.cabOp(ev,from), tryGrab:()=>rescue&&rescue.tryGrab(),
    swapCar, PLAIN_CAR, isWedge,
    get cityCat(){ return cityCatState(); },
    trapDrive, trapsState, armTrap, setTrap, triggerTrap, trapOp,
    get traps(){ return trapsState(); },
    TRAP_STUCK, TRAP_REARM, TRAP_DMG, TRAP_HP_FLOOR, TRAP_R,
    get tornado(){ return tornado?{ef:tornado.ef,x:tornado.x,z:tornado.z,y:tornado.mesh?tornado.mesh.position.y:0,on:true,heading:tornado.heading,vx:tornado.vx,vz:tornado.vz,noWander:!!tornado.noWander}:null; },
    setTornadoSteer(opts){ if(!tornado||!opts) return null; if(opts.heading!=null) tornado.heading=+opts.heading; if(opts.noWander!=null) tornado.noWander=!!opts.noWander; if(opts.x!=null) tornado.x=+opts.x; if(opts.z!=null) tornado.z=+opts.z; if(opts.vx!=null) tornado.vx=+opts.vx; if(opts.vz!=null) tornado.vz=+opts.vz; placeTornado(); updateTornadoPath(0); return this.tornado; },
    get incidents(){ return incidents.map(i=>({id:i.id,x:i.x,z:i.z,t:i.t,fire:i.fire,player:i.player,phase:i.phase,tow:!!i.responders.find(e=>e.id==='tow'), police:!!i.responders.find(e=>e.id==='police'), amb:!!i.responders.find(e=>e.id==='ambulance'), firetruck:!!i.responders.find(e=>e.id==='fire')})); },
    onAiCrash, forceAiCrash, startIncident,
    applyDamage, damageFromWreck, repairCar, totalCar, hopOutCat, hopInCar, walkCat,
    ensureHp, stageOf, paintHp, buyWedge,
    trafficCountWanted, trafficSpeedMul,
    tick, get coins(){ return coins; }, addCoins(n){ coins=Math.max(0,(coins|0)+(n|0)); persist(); },
    get panelOpen(){ return !!( $('cityPanel') && !$('cityPanel').classList.contains('hidden')); },
    get form(){ return getForm(); },
    get snow(){ return !!(xmas && xmas.on); },
    get xmas(){ return xmas; },
    get workRide(){ return workRide; },
    weatherState(){
      const st=xmas&&xmas.stats?xmas.stats():{};
      return { snow:!!(xmas&&xmas.on), plows:st.plows||0, salts:st.salts||0, ice:st.ice||0, iceAlive:st.iceAlive||0, banks:st.banks||0, flakes:st.flakes||0, cleared:st.cleared||0, plow0:st.plow0||null, salt0:st.salt0||null };
    },
    get kitty(){ return getKitty && getKitty(); },
  };
}
