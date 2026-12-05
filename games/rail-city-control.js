// Rail City 3D City Control: host-synced traffic, weather, tornado, responders, damage.
import { makeCat } from '../shared/tabby-cat.js';
import { installChristmasCity } from '../shared/christmas-city.js?v=play11';

export const SAVE_KEY = 'railCity3d';
export const REPAIR_COST = 20;
export const EF_LABELS = [
  {ef:0, name:'EF0', hint:'Pushes and wobbles your car. Small damage.'},
  {ef:1, name:'EF1', hint:'Lifts the car a little and spins it.'},
  {ef:2, name:'EF2', hint:'Throws the car up and farther.'},
  {ef:3, name:'EF3', hint:'Big lift and spin. Watch your car!'},
  {ef:4, name:'EF4', hint:'High throw. Hold on!'},
  {ef:5, name:'EF5', hint:'Super throw. The car flies!'},
  {ef:6, name:'EF6 MEGA', hint:'WAY up in the air — totaled when it lands!'},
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
    groundY, nudgeShake,
  } = ctx;
  const V3 = THREE.Vector3;

  const POLICE_WEDGE = ROSTER.findIndex(d=>d.type==='cyber' && d.police);
  const VOLT_WEDGE = ROSTER.findIndex(d=>d.type==='cyber' && !d.police);
  const FIRE_I = ROSTER.findIndex(d=>d.type==='fire');
  const TOW_I = ROSTER.findIndex(d=>d.type==='pickup' && !d.ram && !d.powerWagon);
  const AMB_I = ROSTER.findIndex(d=>d.type==='suv' && !d.police);

  const city = {
    traffic: 0.5,
    speed: 0.45,
    crashes: false,
    snow: false,
    rain: false,
    tornadoEf: 2,
  };
  let tornado = null;
  const incidents = [];
  const debris = [];
  let rainPts = null;
  let xmas = null;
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
        chaseT:+(tornado.chaseT||0).toFixed(2),
      } : {on:false},
      incidents: incidents.map(inc=>({
        id:inc.id, x:+inc.x.toFixed(1), z:+inc.z.toFixed(1), t:+inc.t.toFixed(1),
        life:inc.life, fire:!!inc.fire, player:!!inc.player,
      })),
      coins: coins|0,
    };
  }

  function applyCity(snap, fromNet){
    if(!snap) return;
    city.traffic = clamp(+snap.traffic,0,1);
    city.speed = clamp(+snap.speed,0,1);
    city.crashes = !!snap.crashes;
    if(!!snap.snow !== city.snow) setSnow(!!snap.snow, true);
    else city.snow = !!snap.snow;
    if(!!snap.rain !== city.rain) setRain(!!snap.rain, true);
    else city.rain = !!snap.rain;
    if(snap.tornadoEf!=null) city.tornadoEf = clamp(snap.tornadoEf|0,0,6);
    if(snap.tornado && snap.tornado.on){
      if(!tornado) spawnTornado(snap.tornado.ef, true, snap.tornado.x, snap.tornado.z);
      tornado.ef = snap.tornado.ef|0;
      tornado.x = snap.tornado.x; tornado.z = snap.tornado.z;
      tornado.vx = snap.tornado.vx; tornado.vz = snap.tornado.vz;
      if(snap.tornado.chaseT!=null) tornado.chaseT = snap.tornado.chaseT;
      placeTornado();
    } else if(tornado){
      stopTornado(true);
    }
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
        <label><input id="citySnow" type="checkbox" ${city.snow?'checked':''}> Snow <small>Flakes + snowplows clear the roads. Host turns it on for everyone.</small></label>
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
    xmas = installChristmasCity(THREE, {
      scene, worldRoot: scene,
      roads: railRoads(),
      routes: railPlows(),
      groundSize: (CITY||430)*2+80,
      force: !!on,
      tablet: (typeof navigator!=='undefined' && (navigator.maxTouchPoints||0)>1),
    });
    persist();
    if(!fromNet) broadcast(true);
    paintPanel();
    return city.snow;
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

  // ---------- tornado ----------
  // Generous catch radius + inward pull. Live spawn used to sit ~25m away with
  // EF0–EF2 radii too small to reach the car, then drivePlayer slammed Y to ground.
  const LIFT_BY_EF = [1.1, 5.2, 14, 26, 42, 64, 118];
  function efStats(ef){
    const e=clamp(ef|0,0,6);
    const t=e/6;
    return {
      r: lerp(48, 132, t),
      speed: lerp(14, 46, t),
      throw: lerp(22, 96, t),
      pull: lerp(18, 62, t),
      lift: LIFT_BY_EF[e],
      spin: lerp(1.6, 16, t),
      dmg: lerp(2.2, 14, t),
      height: lerp(22, 72, t),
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
  function spawnTornado(ef, fromNet, x, z){
    stopTornado(true);
    const e=clamp(ef==null?city.tornadoEf:ef,0,6);
    city.tornadoEf=e;
    const me=getMe && getMe();
    const px=x!=null?x:(me?me.G.position.x+6:0);
    const pz=z!=null?z:(me?me.G.position.z+4:0);
    tornado={ef:e, x:px, z:pz, vx:rand(-4,4), vz:rand(-4,4), mesh:makeFunnel(e), t:0, chaseT:2.8};
    scene.add(tornado.mesh);
    placeTornado();
    const lab=EF_LABELS[e];
    popup('TORNADO!<small>'+lab.name+(e===6?' · made-up mega level':'')+'</small>');
    say(e===6 ? 'MEGA tornado! Hold on kitty — way up in the air!' : 'Tornado in the city! Whoosh whoosh!');
    if(!fromNet) broadcast(true);
    paintPanel();
    return tornado;
  }
  function releaseCaughtCars(){
    for(const e of ents){
      if(e && e.tornadoCaught) e.tornadoIn=false;
    }
  }
  function stopTornado(fromNet){
    if(!tornado) return false;
    if(tornado.mesh && tornado.mesh.parent) tornado.mesh.parent.remove(tornado.mesh);
    tornado=null;
    releaseCaughtCars();
    if(!fromNet){ popup('Tornado gone<small>sky is calm</small>'); broadcast(true); }
    return true;
  }

  function gyAt(x,z, e){
    const base = typeof groundY==='function' ? groundY(x,z) : 0;
    return base + (e && e.com!=null ? e.com : 1);
  }

  function affectCar(e, dt, st){
    if(!e || !e.G || e.isTrain || e.responder || e.net) return;
    const me=getMe && getMe();
    const P=e.G.position;
    const dx=P.x-tornado.x, dz=P.z-tornado.z, d=Math.hypot(dx,dz);
    const catchR=st.r+22;
    if(d>catchR && !e.tornadoCaught) return;
    const nx=d<0.15?0:dx/d, nz=d<0.15?0:dz/d;
    const fall=clamp(1-d/(st.r+8), 0, 1);
    if(d<=catchR){
      e.tornadoCaught=true;
      e.tornadoIn=true;
      e.tornadoEf=tornado.ef;
      e.air=true;
      if(!e.V) e.V=new V3();
      const pull=st.pull*(0.45+0.55*clamp(d/(st.r+8),0,1));
      const swirl=st.throw*(0.35+0.65*fall);
      e.V.x = -nx*pull + (-nz)*swirl;
      e.V.z = -nz*pull + (nx)*swirl;
      e.tornadoSpin = st.spin*(0.4+0.6*fall);
      const targetY = gyAt(P.x,P.z,e) + st.lift*(0.28+0.72*Math.max(fall, 0.35));
      e.vy = (targetY - P.y)*4.2;
      if(e===me && getForm()==='car'){
        applyDamage(e, st.dmg*dt*(0.2+0.8*fall), 'tornado');
        if(typeof nudgeShake==='function') nudgeShake(0.06+tornado.ef*0.035);
      }
    } else if(e.tornadoCaught){
      e.tornadoIn=false;
    }
    integrateCaught(e, dt);
  }

  function integrateCaught(e, dt){
    if(!e || !e.tornadoCaught || e.net) return;
    const me=getMe && getMe();
    if(!(hostOk() || e===me)) return;
    const P=e.G.position;
    if(!e.V) e.V=new V3();
    P.x += (e.V.x||0)*dt;
    P.z += (e.V.z||0)*dt;
    P.y += (e.vy||0)*dt;
    e.vy = (e.vy||0)-22*dt;
    if(!e.tornadoIn){
      e.V.x *= Math.pow(0.55, dt);
      e.V.z *= Math.pow(0.55, dt);
    }
    e.yaw += (e.tornadoSpin||0)*dt;
    e.tornadoPitch=(e.tornadoPitch||0)+(e.tornadoSpin||0)*dt*.3;
    e.tornadoRoll=(e.tornadoRoll||0)+(e.tornadoSpin||0)*dt*.2;
    e.G.rotation.set(e.tornadoPitch, e.yaw, e.tornadoRoll);
    e.fwd=e.V.length();
    const gy=gyAt(P.x,P.z,e);
    if(!e.tornadoIn && P.y<=gy+.25){
      const ef=e.tornadoEf|0;
      P.y=gy; e.air=false; e.vy=0; e.tornadoCaught=false; e.tornadoIn=false; e.tornadoPitch=0; e.tornadoRoll=0;
      e.G.rotation.set(0,e.yaw,0);
      if(e===me && ef>=6) applyDamage(e, 200, 'tornado-land');
    }
  }

  function tickTornado(dt){
    if(!tornado){
      for(const e of ents) if(e && e.tornadoCaught){ e.tornadoIn=false; integrateCaught(e, dt); }
      return;
    }
    tornado.t+=dt;
    const st=efStats(tornado.ef);
    if(hostOk()){
      const me=getMe && getMe();
      if(tornado.chaseT>0 && me && me.G){
        tornado.chaseT-=dt;
        const cdx=me.G.position.x-tornado.x, cdz=me.G.position.z-tornado.z, cd=Math.hypot(cdx,cdz)||1;
        const sp=st.speed*1.35;
        tornado.vx=cdx/cd*sp;
        tornado.vz=cdz/cd*sp;
      } else {
        tornado.vx += rand(-8,8)*dt;
        tornado.vz += rand(-8,8)*dt;
        const sp=Math.hypot(tornado.vx, tornado.vz)||1;
        const cap=st.speed;
        if(sp>cap){ tornado.vx*=cap/sp; tornado.vz*=cap/sp; }
      }
      tornado.x += tornado.vx*dt;
      tornado.z += tornado.vz*dt;
      const lim=CITY-30;
      if(Math.abs(tornado.x)>lim){ tornado.vx*=-1; tornado.x=clamp(tornado.x,-lim,lim); }
      if(Math.abs(tornado.z)>lim){ tornado.vz*=-1; tornado.z=clamp(tornado.z,-lim,lim); }
    }
    placeTornado();
    if(tornado.mesh){
      tornado.mesh.userData.spin=(tornado.mesh.userData.spin||0)+dt*(1.6+tornado.ef*.35);
      tornado.mesh.rotation.y=tornado.mesh.userData.spin;
    }
    for(const e of ents) affectCar(e, dt, st);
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
        d.vy=(d.vy||0)+st.lift*dt*.35*fall;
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
    if(fire){
      popup('FIRE! Help is coming<small>trucks follow the roads</small>');
      say('Crash! Police, fire friends, ambulance, and a tow truck are on the way!');
    } else {
      popup('CRASH! Help is coming<small>police · ambulance · tow</small>');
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
    const driving=getForm()==='car' && me && getMode && getMode()==='play';
    wrap.classList.toggle('hidden', !driving);
    if(!driving) return;
    const hp=ensureHp(me);
    const fill=$('hpFill');
    if(fill){
      fill.style.width=Math.max(0,hp)+'%';
      fill.style.background = hp>60?'#4cff6a':hp>30?'#ffd21e':'#ff4040';
    }
    const st=$('hpStage');
    if(st) st.textContent = hp<=0?'TOTALED!':stageOf(hp);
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
    if(e.hp<=0) totalCar(e);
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

  function preTick(dt){
    tickTornado(dt);
  }
  function tick(dt){
    if(getMode && getMode()!=='play') return;
    walkCat(dt);
    if(hostOk()){
      crashT+=dt;
      tickIncidents(dt);
    }
    if(xmas && xmas.on && xmas.tick){
      const me=getMe && getMe();
      xmas.tick(dt, me?me.G.position.x:0, me?me.G.position.z:0);
    }
    tickRain(dt);
    const me=getMe && getMe();
    if(me && me.hp!=null && me.hp>0 && me.hp<=40 && me.mode==='drive'){
      if(me.hp<=20 && FIRE && Math.random()<.4){
        FIRE.add(me.G.position.clone().add(new V3(rand(-.4,.4),.6,rand(-.4,.4))), new V3(0,2,0), 0xff7a00, .4, .8, -2, 1);
      }
    }
    paintHp();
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
    if(now){ now.hp=100; now.totaled=false; now.tornadoCaught=false; now.tornadoIn=false; now.air=false; now.vy=0; }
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
  }

  spawnDebris();
  if(city.snow) setSnow(true, true);
  if(city.rain) setRain(true, true);
  bindUi();

  return {
    city, packCity, applyCity, SAVE_KEY, REPAIR_COST, EF_LABELS,
    VOLT_WEDGE, POLICE_WEDGE,
    openPanel, closePanel, togglePanel, paintPanel,
    setTraffic, setTrafficSpeed, setTrafficCrashes, setSnow, setRain,
    spawnTornado, stopTornado, preTick, efStats,
    get tornado(){ return tornado?{ef:tornado.ef,x:tornado.x,z:tornado.z,on:true,chaseT:tornado.chaseT||0}:null; },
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
    get kitty(){ return getKitty && getKitty(); },
  };
}
