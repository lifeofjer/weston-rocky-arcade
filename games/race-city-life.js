// Race City 3D life-sim layer: Cat Life City features adapted onto Race City maps.
// Keep racing/map code in race-city-3d.html; this module places houses, shops,
// buses, Bullseye Mart, emergency crews, coins, and Christmas-at-home.

import { installCatLifeKit } from './cat-life-kit.js?v=race10';
import { installCatLifeChristmas } from './cat-life-christmas.js?v=xmas2';
import { makeCat } from '../shared/tabby-cat.js';
import { resolveArcadeTheme } from '../shared/arcade-theme.js';

export const SAVE_KEY = 'raceCity3d';
export const CAT_LIFE_KEY = 'catLifeCity3d';
export const CAR_PRICE = 20;
export const USED_COUPE_PRICE = 20;
export const COIN_RESPAWN_CAP = 14;
export const FIRE_BURN_SEC = 240;
export const FIRE_SPRAY_SEC = 9;

const TIPS = [
  'Slow down at corners to avoid crashing!',
  'Fire trucks follow the roads to find the fire — just like a map!',
  'The Volt Sky Roadster can FLY (Y/F) and GRIP walls (G)!',
  'Walk the stairs inside to reach the second floor.',
  'Every car costs 20 coins. Save save!',
  'Press E or HOP OUT anytime — your car stays parked. Walk back and HOP IN!',
  'Stuck on train tracks? Hop out, then hop back in for a friendly tow!',
];

const CATALOG = [
  {id:'rusty', name:'RUSTY BEATER', price:CAR_PRICE, earn:1, store:'lot', match:d=>d.name==='TOYOTA CAMRY', rusty:true, top:34, acc:9},
  {id:'used', name:'USED COUPE', price:CAR_PRICE, earn:1.15, store:'lot', match:d=>d.name==='FORD MUSTANG GT', color:0x2eb8e8, top:50, acc:13},
  {id:'hatch', name:'CITY HATCH', price:CAR_PRICE, earn:1.3, store:'lot', match:d=>d.name==='HONDA CIVIC', top:62, acc:15},
  {id:'volt-sedan', name:'VOLT SEDAN', price:CAR_PRICE, earn:1.6, store:'volt', match:d=>d.name==='TESLA MODEL 3'},
  {id:'volt-truck', name:'VOLT TRUCK', price:CAR_PRICE, earn:1.85, store:'volt', match:d=>d.type==='cyber' && !d.police},
  {id:'volt-roadster', name:'VOLT SKY ROADSTER', price:CAR_PRICE, earn:2.2, store:'volt', match:d=>!!d.roadster, fly:true, wallGrip:true, top:118, acc:32},
  {id:'horse-red', name:'PRANCING COUPE', price:CAR_PRICE, earn:2.45, store:'horse', match:d=>d.name==='FERRARI SF90 STRADALE'},
  {id:'bull-orange', name:'BULL SUPER', price:CAR_PRICE, earn:2.7, store:'bull', match:d=>d.name==='LAMBORGHINI AVENTADOR'},
  {id:'big-rig', name:'BIG RIG', price:CAR_PRICE, earn:2.05, store:'rig', match:d=>d.name==='PETERBILT 579'},
];

const MART = [
  {id:'trash', name:'Trash can', price:8, kind:'furn'},
  {id:'ball', name:'Cat ball', price:12, kind:'toy'},
  {id:'mouse', name:'Mouse toy', price:15, kind:'toy'},
  {id:'laser', name:'Laser pointer', price:20, kind:'toy'},
  {id:'tree', name:'Cat tree', price:35, kind:'furn'},
  {id:'couch', name:'Couch', price:40, kind:'furn'},
  {id:'tv', name:'TV', price:55, kind:'furn'},
  {id:'bed', name:'Cat bed', price:60, kind:'furn'},
  {id:'yarn', name:'Yarn toy', price:10, kind:'toy'},
  {id:'toy-car', name:'Toy car', price:18, kind:'toy'},
];

const HOUSE_DEFS = [
  {id:'starter', name:'STARTER PAD', price:0, w:11, d:10, h:7.4, color:0xd8c4a0, floors:2, blurb:'Tiny house with real stairs up to a bedroom!'},
  {id:'cozy', name:'COZY COTTAGE', price:80, w:13, d:11, h:6.2, color:0xe8b070, blurb:'Porch, chimney, room for a couch.'},
  {id:'town', name:'TOWNHOUSE', price:200, w:12, d:12, h:10.5, color:0xc45c48, floors:2, blurb:'Two stories. Fancy windows.'},
  {id:'mansion', name:'SUN MANSION', price:500, w:22, d:16, h:9.2, color:0xf2e6c8, blurb:'Columns, a wide yard, cat royalty.'},
  {id:'villa', name:'PALM VILLA', price:800, w:26, d:20, h:12.4, color:0xf7efe2, pool:true, floors:2, cars:['horse-red','bull-orange'], blurb:'Pool, upstairs rooms, and supercars in the garage!'},
];

function cloneHouses(lots){
  return HOUSE_DEFS.map((h,i)=>({...h, lot: lots[i] || h.lot || [0,0]}));
}

function layoutFor(mapId){
  if(mapId==='california'){
    const HOUSES=cloneHouses([[18,28],[-70,70],[80,70],[-90,-50],[110,-70]]);
    const POI={
      home:{x:18,z:28,r:16,name:'Home'}, garage:{x:4,z:28,r:8,name:'Garage'},
      lot:{x:28,z:8,r:10,name:'Rusty Lot'},
      bull:{x:-90,z:40,r:22,name:'Bull Motors'}, volt:{x:90,z:40,r:22,name:'Volt Motors'},
      horse:{x:-90,z:-40,r:22,name:'Prancing Horse Motors'}, rig:{x:90,z:-40,r:22,name:'Big Rig Trucks'},
      mart:{x:120,z:100,r:28,name:'Bullseye Mart'}, nest:{x:70,z:8,r:18,name:'Nest Realty'},
      pizza:{x:-70,z:8,r:16,name:'Pizza Palace'}, race:{x:-180,z:150,r:28,name:'City Time Trial'},
      fire:{x:-50,z:90,r:22,name:'Fire Station'}, hosp:{x:50,z:90,r:22,name:'Hospital'},
    };
    const BUS_STOPS=[
      {id:'home',name:'HOME',x:24,z:18},{id:'mart',name:'MART',x:110,z:90},
      {id:'pizza',name:'PIZZA',x:-60,z:8},{id:'nest',name:'NEST',x:60,z:8},
      {id:'race',name:'RACE',x:-160,z:140},{id:'fire',name:'FIRE',x:-40,z:80},
      {id:'hosp',name:'HOSPITAL',x:40,z:80},{id:'lot',name:'LOT',x:24,z:-8},
    ];
    const BUS_ROUTE=[[24,0],[80,0],[120,0],[120,80],[80,100],[0,100],[0,40],[0,0],[-80,0],[-80,40],[0,0],[24,0]];
    return {HOUSES, POI, BUS_STOPS, BUS_ROUTE, ROAD_AXES:[-80,-40,0,40,80,120], TARGET:{x:120,z:100,w:38,d:30}};
  }
  if(mapId==='vegas'){
    const HOUSES=cloneHouses([[0,40],[-90,80],[90,80],[-90,-80],[90,-80]]);
    const POI={
      home:{x:0,z:40,r:16,name:'Home'}, garage:{x:-16,z:40,r:8,name:'Garage'},
      lot:{x:16,z:20,r:10,name:'Rusty Lot'},
      bull:{x:-90,z:160,r:22,name:'Bull Motors'}, volt:{x:90,z:160,r:22,name:'Volt Motors'},
      horse:{x:-90,z:-160,r:22,name:'Prancing Horse Motors'}, rig:{x:90,z:-160,r:22,name:'Big Rig Trucks'},
      mart:{x:130,z:140,r:28,name:'Bullseye Mart'}, nest:{x:90,z:40,r:18,name:'Nest Realty'},
      pizza:{x:-90,z:40,r:16,name:'Pizza Palace'}, race:{x:0,z:210,r:28,name:'City Time Trial'},
      fire:{x:-90,z:100,r:22,name:'Fire Station'}, hosp:{x:90,z:100,r:22,name:'Hospital'},
    };
    const BUS_STOPS=[
      {id:'home',name:'HOME',x:0,z:28},{id:'mart',name:'MART',x:40,z:140},
      {id:'pizza',name:'PIZZA',x:-40,z:40},{id:'nest',name:'NEST',x:40,z:40},
      {id:'race',name:'RACE',x:0,z:190},{id:'fire',name:'FIRE',x:-40,z:100},
      {id:'hosp',name:'HOSPITAL',x:40,z:100},{id:'lot',name:'LOT',x:0,z:8},
    ];
    const BUS_ROUTE=[[-40,-180],[-40,180],[40,180],[40,-180],[-40,-180]];
    return {HOUSES, POI, BUS_STOPS, BUS_ROUTE, ROAD_AXES:[-40,40], TARGET:{x:130,z:140,w:38,d:30}};
  }
  const HOUSES=cloneHouses([[0,22],[-75,125],[75,-70],[-125,-70],[125,-125]]);
  const POI={
    home:{x:0,z:22,r:16,name:'Home'}, garage:{x:-16,z:22,r:8,name:'Garage'},
    lot:{x:22,z:-18,r:10,name:'Rusty Lot'},
    bull:{x:-155,z:75,r:22,name:'Bull Motors'}, volt:{x:155,z:75,r:22,name:'Volt Motors'},
    horse:{x:-155,z:-75,r:22,name:'Prancing Horse Motors'}, rig:{x:155,z:-25,r:22,name:'Big Rig Trucks'},
    mart:{x:95,z:95,r:28,name:'Bullseye Mart'}, nest:{x:155,z:25,r:18,name:'Nest Realty'},
    pizza:{x:-155,z:25,r:16,name:'Pizza Palace'}, race:{x:210,z:-10,r:28,name:'City Time Trial'},
    fire:{x:-50,z:125,r:22,name:'Fire Station'}, hosp:{x:50,z:125,r:22,name:'Hospital'},
  };
  const BUS_STOPS=[
    {id:'home',name:'HOME',x:22,z:18},{id:'mart',name:'MART',x:75,z:100},
    {id:'pizza',name:'PIZZA',x:-125,z:25},{id:'nest',name:'NEST',x:125,z:25},
    {id:'race',name:'RACE',x:150,z:-10},{id:'fire',name:'FIRE',x:-50,z:100},
    {id:'hosp',name:'HOSPITAL',x:50,z:100},{id:'lot',name:'LOT',x:22,z:-22},
  ];
  const BUS_ROUTE=[
    [0,-150],[0,0],[0,150],[50,150],[50,100],[100,100],[100,0],[100,-100],
    [50,-100],[0,-100],[-50,-100],[-50,0],[-50,100],[-100,100],[-100,0],[-50,0],[0,0],[0,-150],
  ];
  return {HOUSES, POI, BUS_STOPS, BUS_ROUTE, ROAD_AXES:[-150,-100,-50,0,50,100,150], TARGET:{x:95,z:95,w:38,d:30}};
}

export function installRaceCityLife(ctx){
  const {
    THREE, $, scene, camera, worldRoot, WMAT,
    ents, ROSTER, findRosterIndex, buildVehicle, getGltfKit,
    raceNewCar, removeCar,
    getCat, setCat, getMe, setMe, getForm, setForm, getScreen,
    say, popup, clamp, pick, rand,
    addOb, pushOut, box, label,
    keys, getTouch, getPadClimb, getPadDive, setPadClimb, setPadDive,
    LOOK, sun, applyEnvKind,
    wreck, snapCam,
    getCoins, setCoins, persistInv,
    Q, makeVehicleFromDef,
  } = ctx;
  const V3 = THREE.Vector3;

  const mats={};
  function mat(c, extra){
    const k=c+'_'+(extra||'');
    if(!mats[k]) mats[k]=new THREE.MeshStandardMaterial({color:c, roughness:extra==='shiny'?.28:.78, metalness:extra==='shiny'?.45:.08});
    return mats[k];
  }
  const KIT=installCatLifeKit(THREE, { mat, box, addOb, WMAT, worldRoot, label });

  const CARS=CATALOG.map(c=>{
    const i=Array.isArray(ROSTER)?ROSTER.findIndex(c.match):-1;
    if(i<0 || !ROSTER[i]) return null;
    return {...ROSTER[i], ...c, rosterI:i};
  }).filter(Boolean);
  function carById(id){ return CARS.find(c=>c.id===id); }

  let mapId='utah';
  let HOUSES=[], POI={}, BUS_STOPS=[], BUS_ROUTE=[], ROAD_AXES=[], TARGET={x:95,z:95,w:38,d:30};
  let save={coins:0, owned:[], car:null, house:'starter', items:[], jobs:0, outfit:'none', xmas:null, inv:{snack:0,hat:0,stickers:0,keys:0}, importedCatLife:false, parked:null};
  let stuckT=0, stuck=false;
  let furnRoot=new THREE.Group(); scene.add(furnRoot);
  let coinRoot=new THREE.Group(); scene.add(coinRoot);
  let lifeRoot=new THREE.Group(); worldRoot.add(lifeRoot);
  const coins3d=[];
  let coinRespawnT=0, tipT=0, tipI=0, camSnap=false, swimming=false;
  let houseObs=[], housesBuilt=new Map(), insideHouse=false, insideH=null, pools=[];
  let mart=null, insideMart=false, martGoods=[], cart=null, checkout={phase:null,i:0,t:0,total:0};
  let carrying=null, moving=null, haul=null, rideBus=null, waitingStop=null;
  let buses=[], peds=[], cityCars=[], shoppers=[], fireCall=null, fireT=0, smokePuff=null;
  let fireCrew=[], ambulances=[], policeCar=null, crashFire=null, hurt=null;
  let hospRoom=null, doctorCat=null, starRing=null, sprayRig=null, bandageMesh=null;
  let xmasHome=null, xmasNight=false, displayCars=[], houseGroup=null;
  let nextCitySid=90000;
  const _circA=[], _circB=[];

  function hudCoins(n){ if(typeof setCoins==='function') setCoins(n); }

  function loadSave(){
    try{
      const raw=JSON.parse(localStorage.getItem(SAVE_KEY)||'null');
      if(raw && typeof raw==='object'){
        save.coins=Math.max(0, raw.coins|0);
        save.owned=Array.isArray(raw.owned)?raw.owned.filter(id=>CATALOG.some(c=>c.id===id)):[];
        save.car=CATALOG.some(c=>c.id===raw.car)?raw.car:null;
        save.house=HOUSE_DEFS.some(h=>h.id===raw.house)?raw.house:'starter';
        save.items=Array.isArray(raw.items)?raw.items.filter(id=>MART.some(m=>m.id===id)):[];
        save.jobs=raw.jobs|0;
        save.outfit=raw.outfit==='santa'?'santa':'none';
        if(raw.xmas && typeof raw.xmas==='object') save.xmas=raw.xmas;
        if(raw.inv && typeof raw.inv==='object') save.inv=Object.assign({snack:0,hat:0,stickers:0,keys:0}, raw.inv);
        save.importedCatLife=!!raw.importedCatLife;
        if(raw.parked && typeof raw.parked==='object'){
          save.parked={
            x:+raw.parked.x||0, z:+raw.parked.z||0, yaw:+raw.parked.yaw||0,
            map:typeof raw.parked.map==='string'?raw.parked.map:null,
            lifeId:typeof raw.parked.lifeId==='string'?raw.parked.lifeId:null,
          };
        }
      }
      if(!save.importedCatLife){
        try{
          const cat=JSON.parse(localStorage.getItem(CAT_LIFE_KEY)||'null');
          if(cat && typeof cat==='object' && (cat.coins|0)>0){
            save.coins=(save.coins|0)+(cat.coins|0);
            save.importedCatLife=true;
          }
        }catch(e){}
        save.importedCatLife=true;
        persist();
      }
    }catch(e){}
    hudCoins(save.coins);
    if(typeof persistInv==='function') persistInv(save.inv);
  }
  function persist(){
    try{ localStorage.setItem(SAVE_KEY, JSON.stringify(save)); }catch(e){}
    hudCoins(save.coins);
    if(typeof persistInv==='function') persistInv(save.inv);
    paintHud();
  }

  function cat(){ return getCat(); }
  function me(){ return getMe(); }
  function form(){ return getForm(); }
  function pos(){
    const f=form();
    if(f==='car'&&me()) return me().G.position;
    if(f==='bus'&&rideBus) return rideBus.G.position;
    const k=cat(); return k?k.position:{x:0,y:0,z:0};
  }

  function syncHomePoi(){
    const H=houseSpec();
    POI.home.x=H.x; POI.home.z=H.z; POI.home.r=Math.max(16, H.w);
    POI.garage.x=H.x-(H.pool?18:14); POI.garage.z=H.z;
  }
  function specFor(raw){
    const H=raw||houseDef();
    return {id:H.id, name:H.name, w:H.w, d:H.d, h:H.h, x:H.lot[0], z:H.lot[1], color:H.color, doorW:H.pool?5.4:4.6, doorH:H.pool?3.1:2.7, pool:!!H.pool, floors:H.floors||1, cars:H.cars||[]};
  }
  function houseDef(id){ return HOUSES.find(h=>h.id===(id||save.house))||HOUSES[0]; }
  function houseSpec(){ return specFor(houseDef()); }
  function doorZoneFor(H,P){
    const doorZ=H.z+H.d/2;
    return Math.abs(P.x-H.x)<Math.max(2.9,H.doorW/2+0.4) && P.z>doorZ-1.6 && P.z<doorZ+5.6;
  }
  function interiorZoneFor(H,P){
    return Math.abs(P.x-H.x)<H.w/2-0.55 && Math.abs(P.z-H.z)<H.d/2-0.55;
  }
  function houseAtPos(P){
    for(const raw of HOUSES){
      const H=specFor(raw);
      if(interiorZoneFor(H,P) || doorZoneFor(H,P)) return H;
    }
    return null;
  }
  function doorZone(P){ const H=houseAtPos(P); return !!(H && doorZoneFor(H,P)); }
  function floorsFor(H){ const rec=H && housesBuilt.get(H.id); return rec && rec.floors ? rec.floors : null; }
  function inHole(fl,x,z){
    if(!fl || !fl.hole) return false;
    const h=fl.hole;
    return x>h.minx && x<h.maxx && z>h.minz && z<h.maxz;
  }
  function houseFloorY(x,z,H){
    H=H||insideH||houseSpec();
    const fl=floorsFor(H);
    if(!fl) return 0;
    const s=fl.stairs;
    if(s && x>=s.minx && x<=s.maxx && z>=s.minz && z<=s.maxz){
      const span=Math.max(0.2, s.maxz-s.minz);
      const t=s.flip ? (s.maxz-z)/span : (z-s.minz)/span;
      return s.y0 + clamp(t,0,1)*(s.y1-s.y0);
    }
    if(fl.upper && x>fl.upper.minx && x<fl.upper.maxx && z>fl.upper.minz && z<fl.upper.maxz && !inHole(fl,x,z)){
      return fl.upper.y;
    }
    return 0;
  }

  function clearHouseObs(){
    for(const o of houseObs){
      o.disabled=true;
    }
    houseObs=[];
  }
  function applyHouseInterior(on){
    const rec=insideH ? housesBuilt.get(insideH.id) : housesBuilt.get(save.house);
    const roof=rec&&rec.roof, cuts=rec&&rec.cuts, lights=rec&&rec.lights, amb=rec&&rec.amb, im=rec&&rec.insideMat;
    if(roof) roof.visible=!on;
    for(const L of (lights||[])) L.intensity=on?(L.userData.inI||1.8):(L.userData.outI||0.5);
    if(amb) amb.intensity=on?0.7:0.28;
    if(im) im.emissiveIntensity=on?0.22:0.08;
    updateHouseCutaway();
    applyMartInterior(insideMart);
  }
  function updateHouseCutaway(){
    if(insideMart && mart){
      if(mart.roof) mart.roof.visible=false;
      for(const m of mart.cuts){
        const dx=m.position.x+mart.x-camera.position.x, dz=m.position.z+mart.z-camera.position.z;
        m.visible=Math.hypot(dx,dz)>2.2;
      }
      return;
    }
    const rec=insideH ? housesBuilt.get(insideH.id) : null;
    const roof=rec?rec.roof:null, cuts=rec?rec.cuts:null;
    if(!insideHouse){
      if(roof) roof.visible=true;
      for(const m of (cuts||[])) m.visible=true;
      if(mart && mart.roof) mart.roof.visible=true;
      if(mart) for(const m of mart.cuts) m.visible=true;
      return;
    }
    if(roof) roof.visible=false;
    for(const m of (cuts||[])){
      const dx=m.position.x-camera.position.x, dz=m.position.z-camera.position.z;
      m.visible=Math.hypot(dx,dz)>1.85;
    }
  }
  function applyMartInterior(on){
    if(!mart) return;
    for(const L of mart.lights) L.intensity=on?1.35:0.28;
    if(mart.amb) mart.amb.intensity=on?0.75:0.22;
    if(mart.insideMat) mart.insideMat.emissiveIntensity=on?0.22:0.08;
  }

  function buildOneHouse(raw){
    const H=specFor(raw);
    const g=new THREE.Group(); lifeRoot.add(g);
    const x=H.x, z=H.z, w=H.w, d=H.d, h=H.h, doorW=H.doorW, doorH=H.doorH;
    const sideW=Math.max(1.2,(w-doorW)/2);
    const wall=mat(H.color);
    const insideMat=new THREE.MeshStandardMaterial({color:H.pool?0xf7efe2:0xf3e2c4, roughness:.88, metalness:.02, emissive:0xe8cda8, emissiveIntensity:0.08, side:THREE.DoubleSide});
    box(w,.18,d, new THREE.MeshStandardMaterial({color:H.pool?0xe8dcc8:0xd4b48a, roughness:.92, emissive:0xc4a070, emissiveIntensity:.1}), x, .11, z, g);
    const rug=box(Math.min(w-2.2,H.pool?7.4:5.2),.05,Math.min(d-2.2,H.pool?5.2:3.8), mat(H.id==='mansion'||H.pool?0xc45c48:0x3a6ea5), x, .17, z, g);
    rug.receiveShadow=true;
    const back=box(w,h,.4, wall, x, h/2, z-d/2, g);
    const fl=box(sideW,h,.4, wall, x-(doorW+sideW)/2, h/2, z+d/2, g);
    const fr=box(sideW,h,.4, wall, x+(doorW+sideW)/2, h/2, z+d/2, g);
    const lintel=box(doorW, Math.max(.45,h-doorH), .4, wall, x, doorH+(h-doorH)/2, z+d/2, g);
    const left=box(.4,h,d, wall, x-w/2, h/2, z, g);
    const right=box(.4,h,d, wall, x+w/2, h/2, z, g);
    const cuts=[back,fl,fr,lintel,left,right];
    box(w-.35,h-.35,.1, insideMat, x, h/2, z-d/2+.28, g);
    box(sideW-.1,h-.35,.1, insideMat, x-(doorW+sideW)/2, h/2, z+d/2-.28, g);
    box(sideW-.1,h-.35,.1, insideMat, x+(doorW+sideW)/2, h/2, z+d/2-.28, g);
    box(.1,h-.35,d-.35, insideMat, x-w/2+.28, h/2, z, g);
    box(.1,h-.35,d-.35, insideMat, x+w/2-.28, h/2, z, g);
    const roof=mat(H.pool||H.id==='mansion'?0xf7e7b0:0x8b3a2a);
    const rf=new THREE.Mesh(new THREE.BoxGeometry(w+1.6,.35,d+1.8), roof);
    rf.position.set(x, h+.35, z); rf.rotation.x=.12; g.add(rf);
    const ceil=new THREE.Mesh(new THREE.PlaneGeometry(w-.3,d-.3), new THREE.MeshStandardMaterial({color:0xf0e0c4, roughness:.9, emissive:0xe2cba8, emissiveIntensity:.28, side:THREE.DoubleSide}));
    ceil.rotation.x=Math.PI/2; ceil.position.set(x, h-0.12, z); g.add(ceil);
    for(const s of [-1,1]) box(.2,doorH,.2, mat(0x5a3a22), x+s*(doorW/2), doorH/2, z+d/2+.08, g);
    box(doorW,.18,.2, mat(0x5a3a22), x, doorH+.05, z+d/2+.08, g);
    box(H.pool?3.4:2.6,.07,1.7, mat(0x2a6b4e), x, .08, z+d/2+1.55, g);
    houseObs.push(addOb(x, z-d/2, w, .7, 'wall', {h}));
    houseObs.push(addOb(x-(doorW+sideW)/2, z+d/2, sideW, .7, 'wall', {h}));
    houseObs.push(addOb(x+(doorW+sideW)/2, z+d/2, sideW, .7, 'wall', {h}));
    houseObs.push(addOb(x-w/2, z, .7, d, 'wall', {h}));
    houseObs.push(addOb(x+w/2, z, .7, d, 'wall', {h}));
    for(const s of [-1,1]) box(1.6,1.3,.08, WMAT.glassB, x+s*(w*.28), 2.2, z+d/2+.08, g);
    if(H.id!=='starter'){
      box(3.6,.35,1.8, mat(0x8a6a48), x, .22, z+d/2+1.15, g);
      box(.5,2.8,.5, mat(0x7a3a28), x-w*.35, h+1.4, z-d*.2, g);
    }
    if(H.id==='mansion' || H.pool){
      for(const s of [-1,1]) box(.45,3.4,.45, mat(0xf2e6c8), x+s*3.2, 1.7, z+d/2+.3, g);
    }
    const lights=[];
    const addL=(lx,ly,lz,inI,outI,dist)=>{
      const L=new THREE.PointLight(0xfff1d0, outI, dist, 1.15);
      L.position.set(lx,ly,lz); L.userData.inI=inI; L.userData.outI=outI; g.add(L); lights.push(L);
    };
    const lampY=Math.min(h-0.55, H.pool?4.2:3.35);
    const bulb=new THREE.Mesh(new THREE.SphereGeometry(.32,12,10), new THREE.MeshStandardMaterial({color:0xfff6d8, emissive:0xffe08a, emissiveIntensity:2.4, toneMapped:false}));
    bulb.position.set(x, lampY, z); g.add(bulb);
    addL(x, lampY-0.15, z, 1.85, 0.45, 20);
    addL(x, 2.15, z+d/2-1.3, 1.35, 0.32, 12);
    const amb=new THREE.HemisphereLight(0xfff6e8, 0xb08958, 0.28);
    amb.position.set(x, 2.2, z); g.add(amb);
    if(H.pool) KIT.decorateVilla(g, H, x, z, w, d, h);
    let floors=null;
    if(H.floors>=2){
      floors=KIT.addSecondFloor(g, H, x, z, w, d, h);
      addL(x, (floors.floorY||3.3)+1.2, z, 1.4, 0.28, 14);
    }
    const yours=save.house===H.id;
    label(yours?('HOME · '+H.name):H.name, yours?'#2a6b4e':'#6b4a2a', x, h+1.5, z+d/2+.4, 9);
    let pool=null;
    if(H.pool){
      pool=KIT.makePool(x, z+d/2+8.5, 12, 7.5);
      pools.push(pool);
    }
    const rec={id:H.id, group:g, roof:rf, cuts, lights, amb, insideMat, spec:H, pool, floors};
    housesBuilt.set(H.id, rec);
    if(H.id===save.house) houseGroup=g;
    return rec;
  }

  function rebuildHouse(){
    for(const rec of housesBuilt.values()){ if(rec.group && rec.group.parent) rec.group.parent.remove(rec.group); }
    for(const p of pools){ if(p.g && p.g.parent) p.g.parent.remove(p.g); }
    housesBuilt.clear(); pools=[];
    clearHouseObs();
    syncHomePoi();
    for(const H of HOUSES) buildOneHouse(H);
    applyHouseInterior(insideHouse);
    placeFurniture();
    grantHouseCars(houseDef(), false);
    if(xmasHome && xmasHome.on) xmasHome.syncHouse(HOUSES.map(specFor));
  }

  function buildGarages(){
    for(const raw of HOUSES){
      const H=specFor(raw);
      const gx=H.x-(H.pool?18:14), gz=H.z;
      const gw=H.pool?16:10, gd=H.pool?14:12;
      box(gw,.2,gd, mat(0x6a6e74), gx, .12, gz, lifeRoot);
      box(.4,3.4,gd, mat(0x8a9098), gx-gw/2, 1.7, gz, lifeRoot);
      box(gw,3.4,.4, mat(0x8a9098), gx, 1.7, gz-gd/2, lifeRoot);
      box(gw,.3,gd, mat(H.pool?0xd4af37:0x5a6068), gx, 3.5, gz, lifeRoot);
      addOb(gx-gw/2, gz, .6, gd, 'wall');
      addOb(gx, gz-gd/2, gw, .6, 'wall');
      label(H.pool?'VILLA GARAGE':'GARAGE', H.pool?'#d4af37':'#3a6ea5', gx, 4.4, gz+gd/2+.3, H.pool?10:8);
    }
  }

  function grantHouseCars(h, hop){
    h=h||houseDef();
    if(!h.cars || save.house!==h.id) return;
    let added=false;
    for(const id of h.cars){
      if(!save.owned.includes(id)){ save.owned.push(id); added=true; }
      const parked=ents.find(e=>e.lifeId===id && e.mode!=='show' && e.mode!=='ai' && e.mode!=='net' && e.mode!=='bus' && e.mode!=='city');
      const gx=POI.garage.x+(id==='horse-red'?-3.2:3.2);
      const gz=POI.garage.z+1.2;
      if(parked){ parked.G.position.set(gx, parked.com, gz); parked.yaw=0; parked.G.rotation.y=0; if(!(parked.mode==='drive' && me()===parked)) parked.mode='parked'; }
      else spawnOwnedCar(id, hop);
    }
    if(added) persist();
  }

  function makeFurn(id){
    const g=new THREE.Group();
    if(id==='trash'){ box(.5,.9,.5, mat(0x3d5a3a), 0,0,0,g); box(.52,.08,.52, mat(0x2a2a2a), 0,.48,0,g); }
    else if(id==='ball'){ const b=new THREE.Mesh(new THREE.SphereGeometry(.32,14,12), new THREE.MeshStandardMaterial({color:0xff4040, roughness:.35, emissive:0x661010, emissiveIntensity:.25})); g.add(b); g.userData.ball=b; }
    else if(id==='mouse'){ box(.28,.12,.16, mat(0x888890), 0,0,0,g); box(.06,.04,.16, mat(0xff8fa8), 0,.02,.12,g); }
    else if(id==='laser'){ box(.06,.06,.28, mat(0x111114), 0,0,0,g); const d=new THREE.Mesh(new THREE.SphereGeometry(.06,8,8), new THREE.MeshBasicMaterial({color:0xff2020})); d.position.set(.4,.02,.2); g.add(d); g.userData.dot=d; }
    else if(id==='tree'){ box(.7,2.2,.7, mat(0xbe8a4a), 0,0,0,g); box(1.1,.12,1.1, mat(0xc9a06a), 0,.5,0,g); box(1.1,.12,1.1, mat(0xc9a06a), 0,1.1,0,g); }
    else if(id==='couch'){ box(2.4,.4,.9, mat(0x3a6ea5), 0,0,0,g); box(2.4,.5,.22, mat(0x2d5680), 0,.3,-.35,g); }
    else if(id==='tv'){ box(1.6,.9,.12, mat(0x151518), 0,0,0,g); box(1.4,.7,.04, new THREE.MeshStandardMaterial({color:0x1a3050, emissive:0x2266aa, emissiveIntensity:.6}), 0,0,.08,g); }
    else if(id==='bed'){ box(1.6,.28,1.1, mat(0xfff2df), 0,0,0,g); box(.5,.22,1.1, mat(0xf0983c), -.55,.2,0,g); }
    else if(id==='yarn'){ const b=new THREE.Mesh(new THREE.SphereGeometry(.16,10,8), mat(0xff4040)); g.add(b); }
    else if(id==='toy-car'){ box(.55,.18,.28, mat(0x2a6cff), 0,.08,0,g); box(.28,.14,.26, mat(0x9fd4ff), .04,.2,0,g); }
    g.userData.item=id; return g;
  }
  function placeFurniture(){
    while(furnRoot.children.length) furnRoot.remove(furnRoot.children[0]);
    const H=houseSpec();
    const x=H.x, z=H.z;
    const slots={
      trash:[x+H.w*.32, .45, z-H.d*.28], ball:[x, .2, z], mouse:[x-.8, .12, z+.6],
      laser:[x+1.1, .12, z-.4], yarn:[x+0.9, .16, z+0.8], 'toy-car':[x-1.1, .16, z+0.5],
      tree:[x-H.w*.28, 1.1, z-H.d*.22], couch:[x, .45, z-H.d*.18], tv:[x, 1.1, z-H.d*.38],
      bed:[x+H.w*.18, .28, z+H.d*.18],
    };
    const packed=moving?moving.packed:[];
    for(const id of save.items){
      if(packed.includes(id) || carrying===id) continue;
      const p=slots[id]; if(!p) continue;
      const g=makeFurn(id); g.position.set(p[0], p[1], p[2]); g.userData.item=id; furnRoot.add(g);
    }
  }

  function coinSpots(){
    const spots=[[4,16],[-4,16],[8,22],[-18,8],[12,4],[-12,6],[40,40],[-40,40],[40,-40],[-40,-40],[80,20],[-80,20],[20,80],[-20,90]];
    spots.push([POI.pizza.x+10,POI.pizza.z+8],[POI.race.x+8,POI.race.z],[POI.mart.x-12,POI.mart.z-8],[POI.lot.x+8,POI.lot.z-8],[POI.nest.x-10,POI.nest.z+10],[POI.home.x+12,POI.home.z+8]);
    return spots;
  }
  function scatterCoins(){
    while(coinRoot.children.length) coinRoot.remove(coinRoot.children[0]);
    coins3d.length=0; coinRespawnT=0;
    const spots=coinSpots();
    for(const [x,z] of spots.slice(0, Math.min(COIN_RESPAWN_CAP, spots.length))) addCoin(x,z);
  }
  function addCoin(x,z){
    const m=new THREE.Mesh(new THREE.CylinderGeometry(.5,.5,.12,16), new THREE.MeshStandardMaterial({color:0xffd21e, metalness:.82, roughness:.22, emissive:0xffaa22, emissiveIntensity:.55}));
    m.rotation.x=Math.PI/2; m.position.set(x,1.15,z); coinRoot.add(m);
    coins3d.push({m,x,z,got:false,t:Math.random()*6});
  }
  function liveCoinCount(){ return coins3d.filter(c=>!c.got).length; }
  function spawnOneCoinAwayFromPlayer(){
    const live=coins3d.filter(c=>!c.got);
    if(live.length>=COIN_RESPAWN_CAP) return false;
    const P=pos();
    const spots=coinSpots();
    const taken=new Set(live.map(c=>c.x.toFixed(1)+'_'+c.z.toFixed(1)));
    const far=spots.filter(([x,z])=>{
      if(taken.has(x.toFixed(1)+'_'+z.toFixed(1))) return false;
      if(Math.hypot(x-P.x,z-P.z)<18) return false;
      return true;
    });
    const pool=far.length?far:spots.filter(([x,z])=>!taken.has(x.toFixed(1)+'_'+z.toFixed(1)));
    if(!pool.length) return false;
    const [x,z]=pick(pool);
    const dead=coins3d.find(c=>c.got);
    if(dead){ dead.x=x; dead.z=z; dead.got=false; dead.m.visible=true; dead.m.position.set(x,1.15,z); return true; }
    addCoin(x,z); return true;
  }
  function refillCoins(dt){
    const live=liveCoinCount();
    if(live>=COIN_RESPAWN_CAP){ coinRespawnT=0; return; }
    coinRespawnT+=dt;
    const wait=live===0?1.05:2.4;
    if(coinRespawnT<wait) return;
    coinRespawnT=0;
    const n=live===0?Math.min(6, COIN_RESPAWN_CAP-live):1;
    for(let i=0;i<n;i++) spawnOneCoinAwayFromPlayer();
  }
  function collectCoins(x,z,r){
    let n=0;
    for(const c of coins3d){
      if(c.got) continue;
      if(Math.hypot(x-c.x,z-c.z)<r){
        c.got=true; c.m.visible=false; save.coins+=3; n++; persist();
      }
    }
    if(n) popup('+'+ (n*3) +' COINS<small>'+(save.owned.length?'save 20 for the next car!':'save 20 coins for a car!')+'</small>');
    return n;
  }

  function storeHall(x,z,w,d,h,color,sign,signCol){
    const wall=mat(color);
    box(w,.4,d, wall, x, .2, z, lifeRoot);
    box(w,h,.5, wall, x, h/2, z-d/2, lifeRoot);
    box(w,h,.5, wall, x, h/2, z+d/2, lifeRoot);
    box(.5,h,d, wall, x-w/2, h/2, z, lifeRoot);
    box(.5,h,d, wall, x+w/2, h/2, z, lifeRoot);
    box(w,.4,d, mat(0xf4f0e6), x, h+.1, z, lifeRoot);
    addOb(x, z-d/2, w, .8, 'wall');
    addOb(x, z+d/2, w, .8, 'wall');
    addOb(x-w/2, z, .8, d, 'wall');
    addOb(x+w/2, z, .8, d, 'wall');
    label(sign, signCol, x, h+1.6, z+d/2+.2, Math.min(16,w-1));
    const glass=new THREE.Mesh(new THREE.BoxGeometry(w*.7,h*.55,.12), WMAT.glassB);
    glass.position.set(x, h*.45, z+d/2+.08); lifeRoot.add(glass);
  }

  function rustify(g){
    g.traverse(o=>{
      if(!o.isMesh || !o.material) return;
      const list=Array.isArray(o.material)?o.material:[o.material];
      for(const m of list){
        if(m.color && m.metalness!=null && !o.userData.glass){
          m.color.set(0x8a5a32);
          m.roughness=Math.min(.96,(m.roughness||.3)+.55);
          m.metalness=Math.max(.05,(m.metalness||.4)-.35);
        }
      }
    });
  }
  function dentRusty(e){
    if(!e || !e.g) return;
    e.crush=Math.max(e.crush||0, .18);
  }

  function spawnLifeCar(id,x,z,yaw,mode){
    const def=carById(id); if(!def) return null;
    const kit=getGltfKit && getGltfKit();
    const e = (typeof makeVehicleFromDef==='function')
      ? makeVehicleFromDef(def, x, z, yaw||0, mode||'parked')
      : raceNewCar(def.rosterI, x, z, yaw||0, mode||'parked');
    if(!e) return null;
    e.lifeId=id; e.id=id; e.hopKeep=true;
    e.def={...e.def, ...def, name:def.name, fly:!!def.fly, wallGrip:!!def.wallGrip, roadster:!!(def.roadster||def.fly)};
    if(def.rusty){ rustify(e.g); dentRusty(e); }
    return e;
  }

  function attachCityMesh(mesh, x, z, yaw, mode, extra){
    const G=new THREE.Group(); G.add(mesh);
    const com=mesh.userData.top?mesh.userData.top*.42:1.2;
    mesh.position.y=0; G.position.set(x, com, z); G.rotation.y=yaw||0;
    scene.add(G);
    const e={sid:nextCitySid++, id:extra.id, lifeId:extra.id, ci:-1, def:{name:extra.name, L:mesh.userData.L||6, W:mesh.userData.W||2.4, top:extra.top||22, acc:extra.acc||7, turn:extra.turn||1.3, grip:6, mass:extra.mass||4, big:true, siren:!!extra.siren}, G, g:mesh, mode, yaw:yaw||0, L:mesh.userData.L||6, W:mesh.userData.W||2.4, fwd:0, lat:0, V:new V3(), v:new V3(), w:new V3(), com, top:mesh.userData.top||2.4, crush:0, dmg:0, cd:0, sleepT:0, hits:0, fire:0, steer:0, mass:extra.mass||4, vy:0, pitch:0, pitchVel:0, squash:0, city:true};
    Object.assign(e, extra.more||{});
    ents.push(e);
    return e;
  }

  function spawnBus(wp){
    const mesh=KIT.makeBusMesh();
    const p=BUS_ROUTE[wp%BUS_ROUTE.length];
    return attachCityMesh(mesh, p[0], p[1], 0, 'bus', {id:'bus', name:'CITY BUS', top:22, acc:6, turn:1.15, mass:5, more:{wp, pause:0, stopId:null}});
  }
  function spawnFireCrew(){
    const fx=POI.fire.x, fz=POI.fire.z;
    const i=findRosterIndex(ROSTER, d=>d.type==='fire');
    const def={...ROSTER[i], id:'firetruck', name:'FIRE TRUCK', rosterI:i};
    const e=raceNewCar(i, fx, fz+4, 0, 'city');
    if(e){
      e.id='firetruck'; e.lifeId='firetruck'; e.city=true; e.mode='city';
      e.home=[fx, fz+4]; e.wp=0;
      e.def={...e.def, name:'FIRE TRUCK', siren:true, top:40, acc:8, turn:1.5, mass:5, big:true};
      KIT.addSirenLights(e.g, (e.g.userData.top||2.8)+0.15);
      cityCars.push(e);
    }
    fireCrew=[];
    for(let k=0;k<3;k++){
      const p=KIT.makePerson({cloth:0xffd21e, pants:0x1a1c22, hair:0x3b2a1a}, fx-4+k*2.2, 0, fz+8);
      fireCrew.push({g:p, home:[fx-4+k*2.2, fz+8], t:Math.random()*10, spray:false});
    }
    const pi=findRosterIndex(ROSTER, d=>d.type==='police' && !d.cyber);
    policeCar=raceNewCar(pi, fx+8, fz+2, 0, 'city');
    if(policeCar){
      policeCar.id='police'; policeCar.lifeId='police'; policeCar.city=true; policeCar.mode='city';
      policeCar.home=[fx+8, fz+2]; policeCar.wp=0;
      policeCar.def={...policeCar.def, name:'POLICE CAR', siren:true};
      KIT.addSirenLights(policeCar.g, (policeCar.top||1.6)+0.05);
      cityCars.push(policeCar);
    }
  }
  function spawnAmbulances(){
    const hx=POI.hosp.x, hz=POI.hosp.z;
    ambulances=[];
    for(const off of [-4, 4]){
      const mesh=KIT.makeAmbulanceMesh();
      const e=attachCityMesh(mesh, hx+off, hz+14, Math.PI, 'city', {id:'ambulance', name:'AMBULANCE', top:28, acc:9, turn:1.4, mass:3.2, siren:true, more:{home:[hx+off, hz+14], patrol:off>0, wp:0, pause:2}});
      KIT.addSirenLights(mesh, 2.6);
      ambulances.push(e); cityCars.push(e);
    }
    KIT.makePerson({cloth:0xf4f6f8, pants:0x2a6ea5, hair:0x5a3a22}, hx+8, 0, hz+12);
  }
  function spawnPedestrians(){
    const spots=[[POI.home.x+20,POI.home.z],[POI.mart.x-20,POI.mart.z],[POI.fire.x+18,POI.fire.z],[POI.hosp.x-18,POI.hosp.z],[POI.lot.x,POI.lot.z-12],[POI.nest.x-12,POI.nest.z]];
    const colors=[0x3a6ea5,0xe85d04,0x2f9e44,0x9b5de5,0xff9f1c,0x4ecdc4];
    peds=spots.map((s,i)=>{
      const g=KIT.makePerson({cloth:colors[i%colors.length], pants:0x2a3344}, s[0], 0, s[1]);
      return {g, x:s[0], z:s[1], ox:s[0], oz:s[1], t:i*1.4, state:'wait', alongX:i%2===0, dir:1};
    });
  }
  function spawnShoppers(){
    if(!mart) return;
    shoppers=[];
    const cols=[0xcc0000,0x3a6ea5,0xe8b070];
    for(let i=0;i<3;i++){
      const g=KIT.makePerson({cloth:cols[i], pants:0x333}, mart.x-8+i*6, 0, mart.z-2);
      shoppers.push({g, t:i*2.2, wp:i});
    }
  }
  function spawnCart(){
    if(!mart) return;
    const mesh=KIT.makeCartMesh();
    mesh.position.set(mart.cartSpot.x, 0, mart.cartSpot.z);
    scene.add(mesh);
    cart={G:mesh, held:false, items:[]};
  }
  function stockMartShelves(){
    martGoods.forEach(g=>{ if(g.mesh && g.mesh.parent) g.mesh.parent.remove(g.mesh); if(g.tag && g.tag.parent) g.tag.parent.remove(g.tag); });
    martGoods=[];
    if(!mart) return;
    MART.forEach((it,i)=>{
      const sh=mart.shelves[i % mart.shelves.length];
      const mesh=makeFurn(it.id);
      mesh.position.set(sh.x, 1.32, sh.z);
      scene.add(mesh);
      const tag=KIT.makePriceTag(it.name, it.price);
      tag.position.set(sh.x, 2.08, sh.z+0.5);
      scene.add(tag);
      martGoods.push({id:it.id, it, mesh, tag, shelf:sh, taken:save.items.includes(it.id)});
      if(save.items.includes(it.id)) mesh.visible=false;
    });
  }
  function parkShowroom(){
    displayCars=[];
    const spots=[['bull','bull-orange',-8],['volt','volt-roadster',-8],['volt','volt-truck',6],['horse','horse-red',-6],['rig','big-rig',0],['lot','rusty',-4],['lot','used',5]];
    for(const [store,id,off] of spots){
      const p=POI[store]; if(!p) continue;
      const e=spawnLifeCar(id, p.x+off, p.z+(store==='lot'?0:4), Math.PI, 'show');
      if(e){ e.mode='show'; displayCars.push(e); }
    }
  }
  function spawnCityLife(){
    for(const s of BUS_STOPS) KIT.makeStopSign(s.name, s.x, s.z);
    const crosses=BUS_STOPS.slice(0,6).map((s,i)=>[s.x,s.z,i%2===0]);
    for(const [x,z,ax] of crosses) KIT.makeCrosswalk(x,z,ax);
    buses=[spawnBus(0), spawnBus(Math.floor(BUS_ROUTE.length/2))].filter(Boolean);
    spawnFireCrew();
    spawnAmbulances();
    spawnPedestrians();
  }

  function inPoolAt(P){
    for(const p of pools){
      if(Math.abs(P.x-p.x)<p.w/2 && Math.abs(P.z-p.z)<p.d/2) return p;
    }
    return null;
  }
  function martZone(P){ return !!(mart && Math.abs(P.x-mart.x)<mart.w/2-0.55 && Math.abs(P.z-mart.z)<mart.d/2-0.55); }
  function martDoorZone(P){ return !!(mart && Math.abs(P.x-mart.x)<3.8 && P.z>mart.doorZ-1.8 && P.z<mart.doorZ+5); }
  function nearestStop(P, r=5.5){
    let best=null, bd=r;
    for(const s of BUS_STOPS){ const d=Math.hypot(P.x-s.x, P.z-s.z); if(d<bd){ bd=d; best=s; } }
    return best;
  }
  function nearPoi(px,pz,key,pad=0){ const p=POI[key]; return p && Math.hypot(px-p.x, pz-p.z) < p.r+pad; }

  function goalHint(){
    if(!save.owned.length) return 'Collect 20 coins, then buy any car — even the supercars!';
    if(!save.owned.includes('used') && !save.owned.includes('volt-roadster')) return 'Save 20 coins for the used coupe or the Volt Sky Roadster!';
    if(!save.owned.includes('volt-roadster')) return 'Save 20 coins for the Volt Sky Roadster — it can fly and grip walls!';
    if(save.house==='starter') return 'Save for a bigger house at Nest Realty — a Haul-It truck will move you!';
    if(save.house!=='villa') return 'Save for Palm Villa — upstairs rooms, a pool, and garage supercars!';
    if(!save.items.length) return 'Walk into Bullseye Mart and shop with a cart!';
    return 'Ride the bus, swim, fly, shop, race, live your cat life!';
  }
  function paintHud(){
    const sc=$('sc'); if(sc) sc.textContent=save.coins;
    const scar=$('scar'); if(scar) scar.textContent=save.car ? (carById(save.car)||{}).name : 'none yet';
    const shouse=$('shouse'); if(shouse) shouse.textContent=(HOUSES.find(h=>h.id===save.house)||{}).name||'Home';
    const goal=$('goal'); if(goal) goal.textContent=goalHint();
    const shopCoins=$('shopCoins'); if(shopCoins) shopCoins.textContent=save.coins;
  }
  function showTip(text, hold=4.2){
    const el=$('tip'); if(!el) return;
    el.textContent=text||TIPS[tipI%TIPS.length];
    el.classList.remove('hidden');
    tipT=hold;
  }

  function currentShop(){
    const P=pos();
    if(insideHouse || insideMart) return null;
    if(doorZone(P) || martDoorZone(P) || martZone(P)) return null;
    if(nearPoi(P.x,P.z,'lot',2)) return 'lot';
    if(nearPoi(P.x,P.z,'bull')) return 'bull';
    if(nearPoi(P.x,P.z,'volt')) return 'volt';
    if(nearPoi(P.x,P.z,'horse')) return 'horse';
    if(nearPoi(P.x,P.z,'rig')) return 'rig';
    if(nearPoi(P.x,P.z,'nest')) return 'nest';
    if(nearPoi(P.x,P.z,'pizza')) return 'pizza';
    if(nearPoi(P.x,P.z,'race')) return 'race';
    if(nearPoi(P.x,P.z,'garage',3)) return 'home';
    if(nearPoi(P.x,P.z,'home',2) && !interiorZoneFor(houseSpec(),P)) return 'home';
    return null;
  }
  function openShop(kind){
    kind=kind||currentShop();
    const el=$('shop'); if(!el) return false;
    if(!kind){ el.classList.add('hidden'); return false; }
    el.classList.remove('hidden');
    el.classList.toggle('mart', kind==='mart');
    if(kind==='mart'){
      el.innerHTML=`<h2>BULLSEYE MART</h2><p>Walk in the sliding doors! Push a cart, grab items with price tags, then pay the cashier. Pretend coins only.</p><div>Your coins: <b id="shopCoins">${save.coins}</b></div>`+
        MART.map(it=>`<div class="item"><span>${it.name}${save.items.includes(it.id)?' ✓':''}</span><span>${it.price}</span></div>`).join('')+
        `<div style="margin-top:10px"><button id="shopClose">WALK INSIDE</button></div>`;
    } else if(kind==='nest'){
      el.innerHTML=`<h2>NEST REALTY</h2><p>Buy a bigger home. You always respawn there. Palm Villa has a pool and garage supercars.</p><div>Your coins: <b id="shopCoins">${save.coins}</b></div>`+
        HOUSES.map(h=>`<div class="item"><span>${h.name}${save.house===h.id?' (yours)':''}<br><small>${h.blurb}</small></span><button data-buyhouse="${h.id}" ${save.house===h.id||h.price===0?'disabled':''}>${h.price||'OWNED'}</button></div>`).join('')+
        `<div style="margin-top:10px"><button id="shopClose">LEAVE</button></div>`;
    } else if(kind==='pizza'){
      el.innerHTML=`<h2>PIZZA PALACE</h2><p>Grab a pie. Pretend coins only.</p><div>Your coins: <b id="shopCoins">${save.coins}</b></div><div style="margin-top:10px"><button id="shopClose">LEAVE</button></div>`;
    } else if(kind==='race'){
      el.innerHTML=`<h2>CITY TIME TRIAL</h2><p>Use Race mode from the car picker for a real race vs AI!</p><div style="margin-top:10px"><button id="shopClose">LEAVE</button></div>`;
    } else if(kind==='home'){
      const list=save.owned.length?save.owned.map(id=>{
        const c=carById(id); return `<div class="item"><span>${c.name}</span><button data-drive="${id}">${save.car===id?'PARKED':'DRIVE'}</button></div>`;
      }).join(''):`<p>No cars yet. Every car costs 20 coins — even the fancy ones!</p>`;
      el.innerHTML=`<h2>HOME GARAGE</h2><p>Owned cars wait here.</p>${list}<div style="margin-top:10px"><button id="shopClose">CLOSE</button></div>`;
    } else {
      const cars=CARS.filter(c=>c.store===kind);
      const title={lot:'RUSTY LOT',bull:'BULL MOTORS',volt:'VOLT MOTORS',horse:'PRANCING HORSE MOTORS',rig:'BIG RIG TRUCKS'}[kind]||'CARS';
      const blurb=kind==='lot'?'Every car is 20 coins. Rusty beater, used coupe, or city hatch — same price!':'Every car is 20 coins, even the fanciest supercar. Buy, then drive.';
      el.innerHTML=`<h2>${title}</h2><p>${blurb}</p><div>Your coins: <b id="shopCoins">${save.coins}</b></div>`+
        cars.map(c=>`<div class="item"><span>${c.name}<br><small>${c.price} coins</small></span><button data-buycar="${c.id}" ${save.owned.includes(c.id)?'disabled':''}>${save.owned.includes(c.id)?'OWNED':c.price}</button></div>`).join('')+
        `<div style="margin-top:10px"><button id="shopClose">LEAVE STORE</button></div>`;
    }
    const close=el.querySelector('#shopClose');
    if(close) close.onclick=()=>{ el.classList.add('hidden'); if(kind==='mart') enterMart(); };
    return true;
  }

  function buyCar(id){
    const c=carById(id); if(!c) return false;
    if(save.owned.includes(id)){ say('You already have that one!'); return true; }
    if(save.coins<c.price){ say('Save a little more! Need '+c.price+' coins.'); return false; }
    save.coins-=c.price; save.owned.push(id); save.car=id; persist();
    spawnOwnedCar(id, true);
    popup('NEW CAR!<small>'+c.name+' · pretend coins</small>');
    say(c.rusty?'Rusty ride! Vroom vroom... kinda. Another 20 coins buys any other car!':(c.id==='volt-roadster'?'Volt Sky Roadster! Tap FLY or Y to take off. GRIP sticks to walls!':(c.id==='used'?'Used coupe! Shiny, and faster than rusty.':'Shiny new ride! Every car is 20 coins.')));
    openShop();
    return true;
  }
  function buyHouse(id){
    const h=HOUSES.find(x=>x.id===id); if(!h) return false;
    if(save.house===id) return true;
    if(save.coins<h.price){ say('Keep saving for '+h.name+'!'); return false; }
    save.coins-=h.price; persist();
    $('shop').classList.add('hidden');
    startMoving(save.house, id);
    return true;
  }
  function buyItem(id, cost){
    if(id==='snack'||id==='hat'||id==='stickers'||id==='keys'){
      const price=cost!=null?cost:({snack:10,hat:25,stickers:40,keys:50}[id]||10);
      if(save.coins<price){ say('Need more pretend coins! Crash, race, or grab gold coins.'); return false; }
      save.coins-=price; save.inv[id]=(save.inv[id]||0)+1; persist();
      say(id==='snack'?'Yum yum snack!':id==='hat'?'Cowboy cat! Meow!':id==='stickers'?'Rocket stickers on the car!':'Spare keys! Hop in any car.');
      popup('BOUGHT!<small>pretend coins · no real money</small>');
      return true;
    }
    const it=MART.find(x=>x.id===id); if(!it) return false;
    if(save.items.includes(id)){ say('Already in the house!'); return true; }
    if(save.coins<it.price){ say('Need '+it.price+' coins. Save save!'); return false; }
    save.coins-=it.price; save.items.push(id); persist();
    placeFurniture();
    popup('BOUGHT!<small>'+it.name+' is in your house</small>');
    say(it.kind==='toy'?'Toy time! Go home and play!':'Looks cozy already!');
    return true;
  }

  function spawnOwnedCar(id, hop){
    const cur=me();
    if(cur && cur.lifeId===id){ if(hop) hopInOwned(cur); return cur; }
    if(cur && cur.mode==='drive'){ cur.mode='parked'; }
    const parked=ents.find(e=>e.lifeId===id && e.mode!=='show' && e.mode!=='ai' && e.mode!=='net' && e.mode!=='bus' && e.mode!=='city');
    if(parked){ if(hop) hopInOwned(parked); return parked; }
    const P=cat()?cat().position:POI.garage;
    const n=Math.max(0, save.owned.indexOf(id));
    const gx=hop?(P.x+3):(POI.garage.x+(n%3)*4-4);
    const gz=hop?(P.z+2):(POI.garage.z+2);
    const e=spawnLifeCar(id, gx, gz, hop&&cat()?cat().rotation.y:0, hop?'drive':'parked');
    if(hop && e) hopInOwned(e);
    return e;
  }
  function trainSnap(){
    return (typeof ctx.getTrain==='function') ? ctx.getTrain() : null;
  }
  function onRails(e){
    const tr=trainSnap();
    if(!tr || !e || !e.G) return false;
    if(tr.elevated && Math.abs((e.G.position.y||0)-(tr.y||0))>4) return false;
    return Math.abs(e.G.position.z-tr.z)<2.2;
  }
  function parkCar(e){
    if(!e) return;
    e.mode='parked';
    e.fwd=0; e.vy=0; e.air=false; e.flying=false;
    if(e.V) e.V.set(0,0,0);
    if(e.v) e.v.set(0,0,0);
    if(e.w) e.w.set(0,0,0);
    e.flipX=0; e.flipZ=0; e.pitch=0; e.flyPitch=0;
    if(e.wall) detachWall(e);
    if(e.G){
      e.G.visible=true;
      e.G.rotation.set(0, e.yaw||0, 0);
      e.G.position.y=e.com||0.4;
    }
  }
  function rememberParked(e){
    if(!e || !e.G) return;
    save.parked={
      x:+e.G.position.x, z:+e.G.position.z, yaw:+(e.yaw||0),
      map:mapId, lifeId:e.lifeId||null,
    };
    persist();
  }
  function restoreParkedCars(){
    const p=save.parked;
    if(!p || p.map!==mapId) return false;
    if(p.lifeId){
      const e=ents.find(x=>x.lifeId===p.lifeId && x.mode!=='show' && x.mode!=='ai');
      if(e && e.G){
        e.G.position.set(p.x, e.com, p.z);
        e.yaw=p.yaw||0; e.G.rotation.set(0,e.yaw,0);
        parkCar(e);
        return true;
      }
    }
    return false;
  }
  function isRideable(x, slot=1){
    if(!x || !x.G || x.isTrain) return false;
    if(x.mode==='show' || x.mode==='ai' || x.mode==='bus' || x.mode==='city' || x.mode==='net') return false;
    const mine=slot===2 ? (ctx.getP2&&ctx.getP2()) : me();
    if(x===mine) return true;
    if(x.id==='haul') return true;
    if(x.lifeId && save.owned.includes(x.lifeId)) return true;
    if(slot===2) return !!x.hopKeep2;
    return !!x.hopKeep;
  }
  function nearestRideable(P, slot=1, r=7){
    let best=null, bd=r;
    for(const x of ents){
      if(!isRideable(x, slot)) continue;
      const d=Math.hypot(x.G.position.x-P.x, x.G.position.z-P.z);
      if(d<bd){ bd=d; best=x; }
    }
    return best;
  }
  function ensureKitty(slot=1){
    if(slot===2){
      let kitty=ctx.getP2Cat&&ctx.getP2Cat();
      if(!kitty){
        kitty=makeCat(THREE); kitty.scale.setScalar(1.7); scene.add(kitty);
        if(ctx.setP2Cat) ctx.setP2Cat(kitty);
      }
      return kitty;
    }
    let kitty=cat();
    if(!kitty){ kitty=makeCat(THREE); kitty.scale.setScalar(1.7); scene.add(kitty); setCat(kitty); }
    return kitty;
  }
  function nudgeOffTracks(e){
    e=e||me();
    const tr=trainSnap();
    if(!tr || !e || !e.G) return false;
    if(tr.elevated && Math.abs((e.G.position.y||0)-(tr.y||0))>4) return false;
    if(Math.abs(e.G.position.z-tr.z)>=3.2) return false;
    const side=Math.sign(e.G.position.z-tr.z)||1;
    e.G.position.z=tr.z+side*8;
    e.yaw=0;
    e.G.rotation.set(0,0,0);
    e.G.position.y=e.com||0.4;
    parkCar(e);
    stuck=false; stuckT=0;
    popup('TOW!<small>Off the tracks. Hop in and drive!</small>');
    say('Tow truck nudge! Off the tracks. Safe safe!');
    return true;
  }
  function hopInOwned(e, slot=1){
    if(!e){
      const P=slot===2 && ctx.getP2Cat && ctx.getP2Cat() ? ctx.getP2Cat().position : pos();
      e=nearestRideable(P, slot, 7);
    }
    if(!e || !isRideable(e, slot)) return null;
    const wasStuck=onRails(e);
    if(wasStuck) nudgeOffTracks(e);
    const cur=slot===2 ? (ctx.getP2&&ctx.getP2()) : me();
    if(cur && cur!==e) parkCar(cur);
    e.mode='drive'; e.G.visible=true;
    if(slot===2){
      if(ctx.setP2) ctx.setP2(e);
      if(ctx.setP2Form) ctx.setP2Form('car');
    } else {
      setMe(e); setForm('car');
      if(e.id!=='haul' && e.lifeId){ save.car=e.lifeId; persist(); }
    }
    const kitty=slot===2 ? (ctx.getP2Cat&&ctx.getP2Cat()) : cat();
    if(kitty) kitty.visible=false;
    stuck=false; stuckT=0;
    if($('prompt')) $('prompt').classList.add('hidden');
    if(slot===1){
      say(e.id==='haul'?'Haul-It time! Drive to the new house.':(e.def&&(e.def.fly||e.def.wallGrip||e.def.roadster)?'Volt Sky Roadster! Y or FLY to take off. G or GRIP for walls.':'Seatbelt? Cats do not wear those. Drive drive!'));
    }
    paintHopPad();
    return e;
  }
  function hopOut(slot=1){
    const frm=slot===2 ? (ctx.getP2Form&&ctx.getP2Form()) : form();
    const e=slot===2 ? (ctx.getP2&&ctx.getP2()) : me();
    if(frm==='bus' && slot===1){ leaveBus(); paintHopPad(); return {ok:true, via:'bus'}; }
    if(frm!=='car' || !e) return null;
    const P=e.G.position;
    const px=P.x, pz=P.z, py=P.y;
    parkCar(e);
    if(slot===2) e.hopKeep2=true; else e.hopKeep=true;
    rememberParked(e);
    if(slot===2){ if(ctx.setP2Form) ctx.setP2Form('cat'); }
    else setForm('cat');
    const kitty=ensureKitty(slot);
    kitty.visible=true;
    let nx=px+Math.cos(e.yaw||0)*2.5, nz=pz-Math.sin(e.yaw||0)*2.5;
    const po=pushOut(nx,nz,.5, 0);
    kitty.position.set(nx+po.dx, 0, nz+po.dz); kitty.rotation.y=e.yaw||0;
    kitty.userData.vy=0;
    if($('prompt')) $('prompt').classList.add('hidden');
    if($('prompt1') && slot===1) $('prompt1').classList.add('hidden');
    if($('prompt2') && slot===2) $('prompt2').classList.add('hidden');
    const label='🐱 ORANGE TABBY';
    if(slot===2 && $('vname2')) $('vname2').textContent=label;
    else if($('vname')) $('vname').textContent=label;
    if($('vname1') && slot===1) $('vname1').textContent=label;
    popup(slot===2?'P2 HOP OUT!<small>arrows walk · U hop back in</small>':'HOP OUT!<small>WASD walk · SHIFT run · SPACE jump · E hop back in</small>');
    say(slot===2?'Player 2 is the cat!':'You are the orange tabby! Walk walk. Your car stays parked.');
    paintHopPad();
    return {ok:true, form:'cat', car:{x:px, z:pz, y:py, vis:e.G.visible!==false, mode:e.mode}, cat:{x:kitty.position.x, z:kitty.position.z, vis:kitty.visible!==false}};
  }
  function hopToggle(slot=1){
    const frm=slot===2 ? (ctx.getP2Form&&ctx.getP2Form()) : form();
    if(frm==='bus' && slot===1) return hopOut(1);
    if(frm==='car') return hopOut(slot);
    return hopInOwned(null, slot);
  }
  function tickStuck(dt){
    const e=me();
    if(form()!=='car' || !e){ stuckT=0; if(form()!=='cat') stuck=false; return; }
    const slow=Math.abs(e.fwd||0)<2.2 && (!e.V || e.V.length()<2.8);
    if(onRails(e) && slow && e.mode!=='tumble') stuckT+=dt;
    else stuckT=0;
    stuck=stuckT>=2;
  }
  function catTrainSafety(kitty){
    const tr=trainSnap();
    if(!tr || !kitty || tr.elevated || tr.derailed) return;
    if(Math.abs(kitty.position.z-tr.z)<1.7){
      const side=Math.sign(kitty.position.z-tr.z)||1;
      kitty.position.z=tr.z+side*2.4;
    }
    const parts=tr.parts||[];
    for(const p of parts){
      const c=p.c||p;
      if(!c) continue;
      const d=Math.hypot(kitty.position.x-(c.x||0), kitty.position.z-(c.z||0));
      if(d<5){
        const side=Math.sign(kitty.position.z-tr.z)||1;
        kitty.position.z=tr.z+side*6;
        popup('WHOOSH!<small>Train zoomed by — you are safe!</small>');
        say('Whoosh! The train missed you. Cats are quick!');
        break;
      }
    }
  }
  function paintHopPad(){
    const out=$('padOut'); if(!out) return;
    if(form()==='bus'){ out.textContent='GET OFF'; return; }
    if(form()==='cat'){
      const ride=nearestRideable(pos(), 1, 7);
      out.textContent=ride?'HOP IN':'HOP OUT';
      return;
    }
    out.textContent=stuck?'STUCK! HOP OUT':'HOP OUT';
  }

  function enterHouse(hid){
    if(form()==='car' || form()==='bus'){ if(form()==='bus') leaveBus(); else hopOut(); }
    const H=specFor(houseDef(hid||save.house));
    let kitty=cat();
    if(!kitty){ kitty=makeCat(THREE); kitty.scale.setScalar(1.7); scene.add(kitty); setCat(kitty); }
    kitty.visible=true; setForm('cat');
    kitty.position.set(H.x, 0, H.z+H.d/2-1.85);
    kitty.rotation.y=Math.PI;
    const po=pushOut(kitty.position.x, kitty.position.z, .45, 0);
    kitty.position.x+=po.dx; kitty.position.z+=po.dz;
    insideHouse=true; insideH=H; applyHouseInterior(true);
    if($('shop')) $('shop').classList.add('hidden');
    if(snapCam) snapCam();
    camSnap=true;
    const yours=H.id===save.house;
    say(yours?(H.pool?'Welcome home! Swim out back, or ENTER to leave.':'Welcome home! Lights are on. ENTER or walk out the door to leave.'):('A peek inside '+H.name+'! Buy it at Nest Realty.'));
    popup(yours?'INSIDE!<small>toys · ENTER to leave</small>':'MODEL HOME<small>'+H.name+'</small>');
    return true;
  }
  function leaveHouse(){
    const H=insideH||houseSpec();
    insideHouse=false; insideH=null; applyHouseInterior(false);
    if(form()==='car') hopOut();
    const kitty=cat(); if(kitty){ kitty.visible=true; kitty.position.set(H.x, 0, H.z+H.d/2+3.5); kitty.rotation.y=0; }
    setForm('cat');
    if(snapCam) snapCam();
    camSnap=true;
    say('Back outside! City time.');
    return true;
  }
  function goHome(asCat=true){
    if(insideHouse){ insideHouse=false; insideH=null; applyHouseInterior(false); }
    if(insideMart){ insideMart=false; applyMartInterior(false); }
    if(form()==='bus') leaveBus();
    if(asCat && form()==='car') hopOut();
    const h=houseSpec();
    const kitty=cat();
    if(kitty){ kitty.position.set(POI.home.x, 0, POI.home.z+h.d/2+6); kitty.rotation.y=Math.PI; kitty.visible=true; }
    setForm('cat');
    if($('shop')) $('shop').classList.add('hidden');
    say('Home! Walk to the green mat and ENTER to go inside.');
  }

  function enterMart(){
    if(!mart) return false;
    if(form()==='car') hopOut();
    const kitty=cat(); if(kitty){ kitty.visible=true; kitty.position.set(mart.x, 0, mart.z+mart.d/2-2.4); kitty.rotation.y=Math.PI; }
    setForm('cat');
    insideMart=true; applyMartInterior(true); camSnap=true;
    if($('shop')) $('shop').classList.add('hidden');
    say('Bullseye Mart! Grab a cart, pick stuff off shelves, then pay the cashier.');
    popup('BULLSEYE MART<small>cart · shelves · checkout</small>');
    return true;
  }
  function leaveMart(){
    if(!mart) return false;
    insideMart=false; applyMartInterior(false);
    if(cart && cart.held){ cart.held=false; cart.G.position.set(mart.cartSpot.x,0,mart.cartSpot.z); }
    if(form()==='car') hopOut();
    const kitty=cat(); if(kitty){ kitty.position.set(mart.x, 0, mart.doorZ+4.2); kitty.rotation.y=0; }
    setForm('cat');
    if(snapCam) snapCam();
    say('Back outside! Your bags go home if you paid.');
    return true;
  }
  function grabCart(){
    if(!cart || form()!=='cat') return false;
    cart.held=!cart.held;
    say(cart.held?'Push the cart! ENTER near a shelf to add stuff.':'Cart parked.');
    return true;
  }
  function putInCart(id){
    if(!cart || !cart.held) return false;
    const g=martGoods.find(x=>x.id===id);
    if(!g || g.taken){ say('Already at home!'); return false; }
    if(save.items.includes(id) || cart.items.includes(id)){ say('You already have that!'); return false; }
    cart.items.push(id); g.taken=true; g.mesh.visible=false;
    popup('IN THE CART<small>'+g.it.name+' · '+g.it.price+' coins</small>');
    return true;
  }
  function startCheckout(){
    if(!cart || !cart.items.length){ say('Cart is empty!'); return false; }
    checkout={phase:'scan', i:0, t:0, total:cart.items.reduce((s,id)=>{ const it=MART.find(m=>m.id===id); return s+(it?it.price:0); },0)};
    popup('SCANNING<small>beep beep</small>');
    say('Beep! The cashier is scanning your stuff.');
    return true;
  }
  function payCheckout(){
    if(!checkout || checkout.phase!=='pay') return false;
    if(save.coins<checkout.total){ say('Need '+checkout.total+' coins. Save save!'); return false; }
    save.coins-=checkout.total;
    for(const id of cart.items){ if(!save.items.includes(id)) save.items.push(id); }
    persist(); placeFurniture();
    popup('PAID!<small>It all goes home with you</small>');
    say('Bags are going to your house! Thanks for shopping.');
    cart.items=[]; cart.held=false; if(mart) cart.G.position.set(mart.cartSpot.x,0,mart.cartSpot.z);
    checkout={phase:null,i:0,t:0,total:0};
    stockMartShelves();
    return true;
  }

  function waitBus(){
    const s=nearestStop(pos(), 6);
    if(!s) return false;
    waitingStop=s.id;
    const parked=buses.find(e=>e && (e.stopId===s.id || Math.hypot(e.G.position.x-s.x, e.G.position.z-s.z)<8));
    if(parked && form()==='cat'){ boardBus(parked); return true; }
    popup('WAITING FOR THE BUS<small>'+s.name+' stop</small>');
    say('City bus is coming. Hold tight!');
    return true;
  }
  function boardBus(e){
    if(!e) return false;
    if(form()==='car') hopOut();
    rideBus=e; setForm('bus');
    const kitty=cat(); if(kitty){ kitty.visible=true; e.G.add(kitty); kitty.position.set(0, 0.15, 0.4); kitty.rotation.y=0; }
    waitingStop=null;
    popup('ALL ABOARD!<small>ENTER at a stop to hop off</small>');
    return true;
  }
  function leaveBus(){
    if(!rideBus) return false;
    const e=rideBus;
    const stop=nearestStop(e.G.position, 14) || BUS_STOPS[0];
    const kitty=cat();
    if(kitty){
      e.G.remove(kitty); scene.add(kitty);
      kitty.position.set(stop.x, 0, stop.z); kitty.rotation.y=e.yaw; kitty.visible=true;
    }
    setForm('cat'); rideBus=null;
    popup('GOT OFF<small>'+stop.name+' stop</small>');
    return true;
  }

  function startMoving(fromId, toId){
    moving={from:fromId, to:toId, step:'pack', packed:[], carOn:false, t:0};
    const old=specFor(houseDef(fromId));
    const neu=specFor(houseDef(toId));
    spawnHaul(old.x+8, old.z+old.d/2+7, 0);
    if(haul && haul.trailer){
      const ramp=haul.trailer.userData.ramp;
      if(ramp){ ramp.rotation.x=0.55; ramp.position.set(0,.05,4.7); }
    }
    if(!save.items.length) moving.step=save.owned.filter(id=>id!=='haul').length?'car':'drive';
    moving.mark=box(3.2,.35,3.2, new THREE.MeshStandardMaterial({color:0x4cff6a, emissive:0x228822, emissiveIntensity:1.3}), neu.x, .28, neu.z+neu.d/2+6, lifeRoot);
    popup('MOVING DAY!<small>Haul-It is here. Pack, load, then drive.</small>');
    placeFurniture();
    return moving;
  }
  function spawnHaul(x,z,yaw){
    if(haul && haul.e){ removeCar(haul.e); if(haul.trailer && haul.trailer.parent) haul.trailer.parent.remove(haul.trailer); }
    const rig=KIT.makeHaulRig();
    const e=attachCityMesh(rig.truck, x, z, yaw||0, 'parked', {id:'haul', name:'HAUL-IT', top:28, acc:8, turn:1.32, mass:4.4, more:{}});
    e.def.L=8.8; e.L=8.8; e.W=2.6;
    scene.add(rig.trailer);
    rig.trailer.position.set(x-Math.sin(yaw||0)*7.2, 0, z-Math.cos(yaw||0)*7.2);
    rig.trailer.rotation.y=yaw||0;
    haul={e, trailer:rig.trailer, carOn:null};
    return e;
  }
  function haulCabNear(P){ return !!(haul && haul.e && Math.hypot(haul.e.G.position.x-P.x, haul.e.G.position.z-P.z)<5.5); }
  function haulBoxNear(P){
    if(!haul || !haul.trailer) return false;
    const t=haul.e.G.position, yaw=haul.e.yaw, bx=t.x-Math.sin(yaw)*2.2, bz=t.z-Math.cos(yaw)*2.2;
    return Math.hypot(bx-P.x, bz-P.z)<4.2;
  }
  function onTrailer(e){
    if(!haul || !haul.trailer || !e) return false;
    const t=haul.trailer.position, yaw=haul.e.yaw;
    const dx=e.G.position.x-t.x, dz=e.G.position.z-t.z;
    const lx=dx*Math.cos(yaw)-dz*Math.sin(yaw), lz=dx*Math.sin(yaw)+dz*Math.cos(yaw);
    return Math.abs(lx)<1.35 && lz>-2.4 && lz<2.8 && Math.abs(e.fwd)<5;
  }
  function packNearest(){
    if(!moving || moving.step!=='pack' || form()!=='cat') return false;
    const P=pos();
    if(carrying){
      if(haulBoxNear(P)){
        moving.packed.push(carrying);
        const f=furnRoot.children.find(o=>o.userData.item===carrying);
        if(f && f.parent) f.parent.remove(f);
        popup('PACKED!<small>'+carrying+' in the truck</small>');
        carrying=null;
        if(moving.packed.length>=save.items.length){ moving.step=save.owned.length?'car':'drive'; }
        return 'load';
      }
      return false;
    }
    const f=furnRoot.children.find(o=>save.items.includes(o.userData.item) && !moving.packed.includes(o.userData.item) && Math.hypot(o.position.x-P.x,o.position.z-P.z)<2.4);
    if(!f) return false;
    carrying=f.userData.item;
    say('Got it! Carry it to the Haul-It box.');
    return 'carry';
  }
  function loadCarOnTrailer(){
    if(!moving || !me()) return false;
    if(!onTrailer(me())) return false;
    moving.carOn=true; moving.step='drive';
    haul.carOn=me(); me().mode='towed'; me().fwd=0; if(me().V) me().V.set(0,0,0);
    setForm('cat'); if(cat()){ cat().visible=true; cat().position.set(haul.e.G.position.x+2.4, 0, haul.e.G.position.z+1.2); }
    popup('CAR LOADED!<small>Hop in the Haul-It truck</small>');
    return true;
  }
  function boardHaul(){
    if(!haul || !moving) return false;
    if(form()==='car' && me() && me().id!=='haul') hopOut();
    setMe(haul.e); haul.e.mode='drive'; setForm('car'); if(cat()) cat().visible=false;
    if(haul.trailer && haul.trailer.userData.ramp){ haul.trailer.userData.ramp.rotation.x=0; haul.trailer.userData.ramp.position.set(0,.18,4.55); }
    moving.step='drive';
    say('Drive to the glowing new house!');
    return true;
  }
  function finishMoving(){
    if(!moving) return false;
    const dest=specFor(houseDef(moving.to));
    save.house=moving.to; persist();
    syncHomePoi();
    if(haul && haul.carOn){
      const c=haul.carOn; c.mode='parked'; c.fwd=0; if(c.V) c.V.set(0,0,0);
      c.G.position.set(POI.garage.x, c.com, POI.garage.z+1); c.yaw=0; c.G.rotation.y=0;
    }
    if(form()==='car' && me() && me().id==='haul') hopOut();
    if(haul){
      if(haul.trailer && haul.trailer.parent) haul.trailer.parent.remove(haul.trailer);
      removeCar(haul.e); haul=null;
    }
    if(moving.mark && moving.mark.parent) moving.mark.parent.remove(moving.mark);
    carrying=null; moving=null;
    rebuildHouse();
    grantHouseCars(houseDef(), false);
    if(cat()){ cat().position.set(dest.x, 0, dest.z+dest.d/2+4); cat().visible=true; }
    setForm('cat');
    popup('NEW HOUSE!<small>Your stuff is inside. Welcome home!</small>');
    say(dest.pool?'Palm Villa! Swim in the pool and peek at the garage supercars!':'Home sweet home! Walk in the front door.');
    return true;
  }

  function playToy(id){
    if(!save.items.includes(id)) return false;
    if(!(['ball','mouse','laser','yarn'].includes(id))) return false;
    popup('PLAY TIME!<small>'+(id==='ball'?'bap the ball':id==='mouse'?'chase the mouse':'chase the red dot')+'</small>');
    return true;
  }

  function canFlyDef(d){ return !!(d && (d.fly || d.wallGrip || d.roadster)); }
  function attachWall(e, nx, nz, hit){
    const n=new V3(nx,0,nz); if(n.lengthSq()<0.01) return;
    n.normalize();
    e.wall={n, hit, h: (hit&&hit.h)||18};
    e.flying=false; e.vy=0;
    e.G.position.y=Math.max(e.com+0.4, e.G.position.y);
    popup('WALL GRIP!<small>drive up the building · jump or GRIP off</small>');
  }
  function detachWall(e){
    if(!e) return;
    e.wall=null;
    e.G.rotation.set(0,e.yaw,0);
    if(e.G.position.y<e.com) e.G.position.y=e.com;
  }
  function setGrip(e,on){
    if(!e || !canFlyDef(e.def)) return false;
    e.gripOn=!!on;
    if(!e.gripOn && e.wall) detachWall(e);
    const grip=$('padGrip'); if(grip) grip.classList.toggle('on', !!e.gripOn);
    say(e.gripOn?'Grip on! Touch a building wall to stick and drive on it.':'Grip off.');
    return e.gripOn;
  }
  function toggleGrip(e){ return setGrip(e, !(e&&e.gripOn)); }
  function driveOnWall(e, dt, ctl){
    const P=e.G.position, N=e.wall.n, maxH=Math.max(6, (e.wall.h||18)-0.6);
    const up=new V3(0,1,0);
    let F=up.clone().addScaledVector(N, -up.dot(N));
    if(F.lengthSq()<0.04) F=new V3(-N.z,0,N.x);
    F.normalize();
    F.applyAxisAngle(N, e.yaw);
    let vf=e.fwd;
    e.V.copy(F).multiplyScalar(vf);
    e.V.addScaledVector(N, -16*dt);
    P.addScaledVector(e.V, dt);
    const po=pushOut(P.x,P.z, e.W*0.48, P.y);
    P.x+=po.dx; P.z+=po.dz;
    if(po.hit){ e.wall.hit=po.hit; e.wall.h=po.hit.h||e.wall.h; e.wall.n.set(po.dx,0,po.dz); if(e.wall.n.lengthSq()>0.0001) e.wall.n.normalize(); }
    P.y=clamp(P.y, e.com+0.2, maxH);
    if(P.y<=e.com+0.12 || ctl.brake || !e.gripOn){
      detachWall(e);
      e.vy=ctl.brake?6:0;
      return;
    }
    if(F.lengthSq()>0.01){
      const q=new THREE.Quaternion();
      q.setFromUnitVectors(new V3(0,1,0), N.clone().normalize());
      e.G.quaternion.copy(q);
      e.G.rotateOnWorldAxis(N, e.yaw);
    }
  }

  function nearestRoadPoint(x,z){
    const A=ROAD_AXES;
    let bx=x, bz=z, bd=1e9;
    for(const rx of A){ const d=Math.abs(x-rx); if(d<bd){ bd=d; bx=rx; bz=z; } }
    for(const rz of A){ const d=Math.abs(z-rz); if(d<bd){ bd=d; bx=x; bz=rz; } }
    return [bx,bz];
  }
  function roadPath(sx,sz,tx,tz){
    const a=nearestRoadPoint(sx,sz), b=nearestRoadPoint(tx,tz);
    const path=[[sx,sz],[a[0],a[1]]];
    if(Math.abs(a[0]-b[0])>10 && Math.abs(a[1]-b[1])>10) path.push([b[0], a[1]]);
    path.push([b[0],b[1]],[tx,tz]);
    return path;
  }
  function spinWheels(e, vf, dt){
    if(!e || !e.g || !e.g.userData) return;
    for(const w of (e.g.userData.wheels||[])) if(w && w.userData && w.userData.spin) w.userData.spin.rotation.x+=vf*dt/(w.userData.r||.3);
  }
  function followPath(e, path, dt, speed){
    if(!e || !e.G || !path || !path.length) return true;
    if(!e._pi) e._pi=0;
    if(e._pi>=path.length) return true;
    const wp=path[e._pi];
    const dx=wp[0]-e.G.position.x, dz=wp[1]-e.G.position.z, dist=Math.hypot(dx,dz);
    if(dist<3.4){ e._pi++; e.fwd=Math.max(6,e.fwd*0.6); return e._pi>=path.length; }
    const want=Math.atan2(dx,dz);
    let dYaw=want-e.yaw; while(dYaw>Math.PI) dYaw-=Math.PI*2; while(dYaw<-Math.PI) dYaw+=Math.PI*2;
    e.yaw+=clamp(dYaw, -2.4*dt, 2.4*dt);
    e.fwd=clamp(e.fwd+dt*8, 0, speed);
    e.G.position.x+=Math.sin(e.yaw)*e.fwd*dt;
    e.G.position.z+=Math.cos(e.yaw)*e.fwd*dt;
    e.G.position.y=e.com;
    e.G.rotation.set(0,e.yaw,0);
    spinWheels(e, e.fwd, dt);
    return false;
  }
  function followWaypoints(e, route, dt, speed, pauseNear){
    if(!e || !e.G || !route || !route.length) return 'go';
    if(e.pause>0){ e.pause-=dt; e.fwd=0; e.G.rotation.y=e.yaw; return 'pause'; }
    const wp=route[(e.wp||0)%route.length];
    if(!wp) return 'go';
    const dx=wp[0]-e.G.position.x, dz=wp[1]-e.G.position.z, dist=Math.hypot(dx,dz);
    if(dist<3.2){
      e.wp=(e.wp+1)%route.length;
      if(pauseNear){
        const stop=nearestStop(e.G.position, 9);
        if(stop){ e.pause=2.3; e.stopId=stop.id; return 'stop'; }
      }
    }
    const want=Math.atan2(dx,dz);
    let dYaw=want-e.yaw; while(dYaw>Math.PI) dYaw-=Math.PI*2; while(dYaw<-Math.PI) dYaw+=Math.PI*2;
    const turn=(e.def&&e.def.turn)||1.2;
    e.yaw+=clamp(dYaw, -turn*dt, turn*dt);
    e.fwd=clamp(e.fwd+dt*3.2, 0, speed);
    e.G.position.x+=Math.sin(e.yaw)*e.fwd*dt;
    e.G.position.z+=Math.cos(e.yaw)*e.fwd*dt;
    e.G.rotation.y=e.yaw; e.G.position.y=e.com;
    spinWheels(e, e.fwd, dt);
    return 'go';
  }
  function blinkSiren(e, t){
    const mats2=(e.g&&e.g.userData&&e.g.userData.sirenMats)||[];
    const on=Math.sin(t*18)>0;
    for(let i=0;i<mats2.length;i++) mats2[i].color.setHex((on?i===0:i===1)?0xff2020:0x2040ff);
  }

  function clearCrashFire(){
    if(!crashFire) return;
    if(crashFire.rig && crashFire.rig.parent) crashFire.rig.parent.remove(crashFire.rig);
    if(sprayRig) sprayRig.visible=false;
    if($('fireAlert')) $('fireAlert').classList.add('hidden');
    if($('compass')) $('compass').classList.add('hidden');
    crashFire=null;
  }
  function startCrashFire(e, hurtToo){
    if(!e) return crashFire;
    clearCrashFire();
    const rig=KIT.makeFireRig();
    e.G.add(rig); rig.position.set(0, 0.6, 0);
    const P=e.G.position;
    crashFire={ e, rig, x:P.x, z:P.z, y:P.y, t:0, life:FIRE_BURN_SEC, phase:'call', kind:hurtToo?'hurt':'hard', paths:{}, arrived:{} };
    e.fire=Math.max(e.fire||0, 12);
    if($('fireAlert')){ $('fireAlert').classList.remove('hidden'); $('fireAlert').innerHTML='FIRE! Help is coming<small>trucks follow the roads</small>'; }
    if($('compass')) $('compass').classList.remove('hidden');
    popup('FIRE!<small>Help is coming</small>');
    say('FIRE! Help is coming. Fire trucks follow the roads to find it.');
    showTip('Fire trucks follow the roads to find the fire — just like a map!', 6);
    dispatchResponders(P.x, P.z);
    return crashFire;
  }
  function dispatchResponders(x,z){
    const truck=cityCars.find(c=>c.id==='firetruck');
    const amb=ambulances[0];
    const cop=policeCar;
    for(const e of [truck, amb, cop]){
      if(!e) continue;
      e._pi=0; e.pause=0; e.sirenOn=true;
      e.path=roadPath(e.G.position.x, e.G.position.z, x, z);
    }
    for(const f of fireCrew){ f.busy=true; f.spray=false; }
  }
  function startHurt(e){
    if(hurt) return hurt;
    hurt={phase:'stars', t:0, e};
    if(form()==='car') hopOut();
    if(starRing && cat()){ cat().add(starRing); starRing.position.set(0,0.2,0); }
    popup('OUCH!<small>cartoon stars · ambulance is coming</small>');
    say('Ouch! Cartoon stars. The ambulance is taking you to City Hospital. No gore, just a bandage!');
    showTip('Slow down at corners to avoid crashing!', 5);
    return hurt;
  }
  function finishHospital(){
    if(!hurt) return false;
    if(starRing){ if(starRing.parent) starRing.parent.remove(starRing); scene.add(starRing); starRing.visible=false; }
    if(hospRoom) hospRoom.visible=false;
    if(doctorCat) doctorCat.visible=false;
    if(form()==='bus') leaveBus();
    if(form()==='car') hopOut();
    const kitty=cat();
    if(kitty){ kitty.visible=true; kitty.position.set(POI.hosp.x, 0, POI.hosp.z+16); kitty.rotation.y=0; }
    setForm('cat');
    if($('prompt')) $('prompt').classList.add('hidden');
    if($('prompt1')) $('prompt1').classList.add('hidden');
    if(!bandageMesh && kitty) bandageMesh=KIT.bandageOn(kitty);
    if(bandageMesh) bandageMesh.visible=true;
    hurt=null;
    popup('ALL BETTER!<small>Doctor Cat wrapped a bandage</small>');
    say('Doctor Cat says go slow at corners! You can walk home now.');
    showTip('Slow down at corners to avoid crashing!', 5);
    camSnap=true;
    return true;
  }
  function onSmash(e, speed, kindHint){
    const kind=(kindHint==='hard'||kindHint==='hurt'||kindHint==='smoke') ? kindHint : (speed>=31?'hurt': speed>=18?'hard': speed>=8?'smoke':'bump');
    if(kind==='hard' || kind==='hurt') startCrashFire(e, kind==='hurt');
    if(kind==='hurt' && me()===e) startHurt(e);
    if(kind==='hard' || kind==='hurt') showTip('Slow down at corners to avoid crashing!', 5);
    return kind;
  }

  function interact(){
    if(getScreen()!=='play') return null;
    const P=pos();
    if(form()==='bus'){ leaveBus(); return 'bus-off'; }
    if(moving){
      if(moving.step==='pack' && form()==='cat'){ const r=packNearest(); if(r) return r; }
      if(moving.step==='car' && form()==='car' && loadCarOnTrailer()) return 'trailer';
      if((moving.step==='drive' || moving.step==='car') && form()==='cat' && haulCabNear(P)){ boardHaul(); return 'haul'; }
      const dest=specFor(houseDef(moving.to));
      if(moving.step==='drive' && form()==='car' && me() && me().id==='haul' && Math.hypot(P.x-dest.x,P.z-dest.z)<14){ finishMoving(); return 'moved'; }
    }
    if(insideMart){
      if(checkout && checkout.phase==='pay'){ payCheckout(); return 'pay'; }
      if(cart && cart.held && cart.items.length && Math.hypot(P.x-mart.checkoutPos.x, P.z-mart.checkoutPos.z)<3.2){ startCheckout(); return 'scan'; }
      if(cart && Math.hypot(P.x-cart.G.position.x, P.z-cart.G.position.z)<2.4){ grabCart(); return 'cart'; }
      const g=martGoods.find(x=>!x.taken && Math.hypot(P.x-x.mesh.position.x, P.z-x.mesh.position.z)<2.2);
      if(g){
        if(cart && cart.held){ putInCart(g.id); return 'shelf'; }
        say('Grab a shopping cart first!'); return 'need-cart';
      }
      leaveMart(); return 'leave-mart';
    }
    if(insideHouse){
      if(moving && moving.step==='pack'){ const r=packNearest(); if(r) return r; }
      if(xmasHome && xmasHome.on){
        const xm=xmasHome.tryInteract(P, form(), true);
        if(xm) return 'xmas-'+xm;
      }
      for(const id of save.items){
        if(!['ball','mouse','laser','yarn'].includes(id)) continue;
        const f=furnRoot.children.find(o=>o.userData.item===id);
        if(f && Math.hypot(f.position.x-P.x, f.position.z-P.z)<2.2){ playToy(id); return 'toy'; }
      }
      leaveHouse(); return 'leave';
    }
    if(doorZone(P)){
      if(form()==='car') hopOut();
      const hAt=houseAtPos(P);
      enterHouse(hAt?hAt.id:save.house); return 'enter';
    }
    if(xmasHome && xmasHome.on && form()==='cat'){
      const xm=xmasHome.tryInteract(P, form(), false);
      if(xm) return 'xmas-'+xm;
    }
    if(martDoorZone(P) || (mart && Math.hypot(P.x-mart.x, P.z-mart.doorZ)<6 && form()==='cat')){
      enterMart(); return 'mart';
    }
    const stop=nearestStop(P, 5.5);
    if(form()==='cat' && stop){ waitBus(); return 'bus-wait'; }
    const shop=currentShop();
    if(form()==='cat'){
      if(moving && haulCabNear(P)){ boardHaul(); return 'haul'; }
      const own=nearestRideable(P, 1, 7);
      if(own && shop!=='lot' && shop!=='bull' && shop!=='volt' && shop!=='horse' && shop!=='rig'){ hopInOwned(own); return 'hop'; }
      if(shop){ openShop(shop); return shop; }
      if(own){ hopInOwned(own); return 'hop'; }
    } else {
      if(moving && moving.step==='car' && me() && loadCarOnTrailer()) return 'trailer';
      if(shop && shop!=='home'){ openShop(shop); return shop; }
      hopOut(); return 'out';
    }
    return null;
  }

  function promptTick(){
    if(getScreen()!=='play') return;
    const el=$('prompt'); if(!el) return;
    if($('promptNewCar') || $('promptCat') || $('promptNewCar1') || $('promptCat1')){
      if(form()==='car' && !stuck) return;
      el.classList.add('hidden');
    }
    if($('shop') && !$('shop').classList.contains('hidden')){ el.classList.add('hidden'); return; }
    const P=pos();
    const act=$('padAct');
    const out=$('padOut');
    if(form()==='bus'){
      const s=nearestStop(rideBus?rideBus.G.position:P, 12);
      el.innerHTML='ON THE BUS<small>ENTER to hop off'+(s?' at '+s.name:'')+'</small>'; el.classList.remove('hidden');
      if(act) act.textContent='GET OFF'; return;
    }
    if(moving){
      if(moving.step==='pack'){ el.innerHTML=carrying?'LOAD TRUCK<small>ENTER at the Haul-It box</small>':'PACK FURNITURE<small>ENTER to pick up, then load the truck</small>'; el.classList.remove('hidden'); if(act) act.textContent=carrying?'LOAD':'PACK'; return; }
      if(moving.step==='car'){ el.innerHTML='LOAD THE TRAILER<small>drive up the ramp, or ENTER on the Haul-It</small>'; el.classList.remove('hidden'); if(act) act.textContent='LOAD'; return; }
      if(moving.step==='drive'){ el.innerHTML=form()==='car'?'DRIVE TO THE NEW HOUSE<small>follow the glow</small>':'HAUL-IT TRUCK<small>ENTER to drive</small>'; el.classList.remove('hidden'); if(act) act.textContent=form()==='car'?'GO':'DRIVE'; return; }
    }
    if(insideMart){
      if(checkout && checkout.phase==='pay'){ el.innerHTML='TOTAL '+checkout.total+' COINS<small>ENTER to pay</small>'; el.classList.remove('hidden'); if(act) act.textContent='PAY'; return; }
      if(cart && cart.held && cart.items.length && Math.hypot(P.x-mart.checkoutPos.x,P.z-mart.checkoutPos.z)<3.4){ el.innerHTML='CHECKOUT<small>cashier will scan your cart</small>'; el.classList.remove('hidden'); if(act) act.textContent='SCAN'; return; }
      if(cart && Math.hypot(P.x-cart.G.position.x,P.z-cart.G.position.z)<2.4){ el.innerHTML=cart.held?'CART READY<small>ENTER near shelves to add stuff</small>':'SHOPPING CART<small>ENTER to push it</small>'; el.classList.remove('hidden'); if(act) act.textContent=cart.held?'HOLD':'CART'; return; }
      const g=martGoods.find(x=>!x.taken && Math.hypot(P.x-x.mesh.position.x,P.z-x.mesh.position.z)<2.2);
      if(g){ el.innerHTML=g.it.name.toUpperCase()+' · '+g.it.price+' COINS<small>'+(cart&&cart.held?'ENTER to put in cart':'grab a cart first')+'</small>'; el.classList.remove('hidden'); if(act) act.textContent='ADD'; return; }
      el.innerHTML='LEAVE STORE<small>walk out the sliding doors</small>'; el.classList.remove('hidden'); if(act) act.textContent='LEAVE'; return;
    }
    if(insideHouse && xmasHome && xmasHome.on){
      const xp=xmasHome.prompt(P, form(), true);
      if(xp){ el.innerHTML=xp.html; el.classList.remove('hidden'); if(act) act.textContent=xp.act||'ENTER'; return; }
    }
    if(insideHouse){
      const fl=floorsFor(insideH||houseSpec());
      const onStairs=fl && fl.stairs && P.x>=fl.stairs.minx && P.x<=fl.stairs.maxx && P.z>=fl.stairs.minz && P.z<=fl.stairs.maxz;
      if(onStairs){ el.innerHTML='STAIRS<small>walk up or down to the other floor</small>'; el.classList.remove('hidden'); if(act) act.textContent='WALK'; return; }
      el.innerHTML='LEAVE HOUSE<small>ENTER or walk out the front door · stairs go up</small>'; el.classList.remove('hidden');
      if(act) act.textContent='LEAVE';
      return;
    }
    if(doorZone(P)){
      el.innerHTML=form()==='car' ? 'YOUR HOUSE<small>GET OUT, then ENTER · big green mat</small>' : 'ENTER HOUSE<small>walk in or tap ENTER · lights are on</small>';
      el.classList.remove('hidden');
      if(act) act.textContent=form()==='car'?'GET OUT':'GO IN';
      return;
    }
    if(xmasHome && xmasHome.on){
      const xp=xmasHome.prompt(P, form(), false);
      if(xp){ el.innerHTML=xp.html; el.classList.remove('hidden'); if(act) act.textContent=xp.act||'ENTER'; return; }
    }
    if(martDoorZone(P) || (mart && form()==='cat' && Math.hypot(P.x-mart.x,P.z-mart.doorZ)<7)){
      el.innerHTML='BULLSEYE MART<small>walk in the sliding doors</small>'; el.classList.remove('hidden'); if(act) act.textContent='GO IN'; return;
    }
    if(swimming){ el.innerHTML='SWIMMING<small>paddle with WASD · walk out to dry off</small>'; el.classList.remove('hidden'); if(act) act.textContent='SWIM'; return; }
    if(form()==='car' && stuck){
      el.innerHTML='STUCK! HOP OUT!<small>Press E or tap HOP OUT · hop back in for a friendly tow</small>';
      el.classList.remove('hidden');
      if(act) act.textContent='HOP OUT';
      if(out) out.textContent='HOP OUT';
      return;
    }
    if(form()==='cat'){
      const ride=nearestRideable(P, 1, 7);
      if(ride){
        const tow=onRails(ride);
        el.innerHTML=(tow?'TOW & HOP IN':'HOP IN')+'<small>Press E or tap HOP IN · your car stays parked</small>';
        el.classList.remove('hidden');
        if(act) act.textContent='HOP IN';
        if(out) out.textContent='HOP IN';
        return;
      }
    }
    if(act) act.textContent='ENTER';
    paintHopPad();
    const stop=nearestStop(P, 5.5);
    if(form()==='cat' && stop){ el.innerHTML='BUS STOP · '+stop.name+'<small>ENTER to wait for the city bus</small>'; el.classList.remove('hidden'); if(act) act.textContent='WAIT'; return; }
    const shop=currentShop();
    if(shop==='lot'){ el.innerHTML='RUSTY LOT<small>ENTER · every car is 20 coins</small>'; el.classList.remove('hidden'); return; }
    if(shop==='bull'){ el.innerHTML='BULL MOTORS<small>ENTER · stylish bull supercars</small>'; el.classList.remove('hidden'); return; }
    if(shop==='volt'){ el.innerHTML='VOLT MOTORS<small>ENTER · Volt Sky Roadster flies!</small>'; el.classList.remove('hidden'); return; }
    if(shop==='horse'){ el.innerHTML='PRANCING HORSE MOTORS<small>ENTER · red supercars</small>'; el.classList.remove('hidden'); return; }
    if(shop==='rig'){ el.innerHTML='BIG RIG TRUCKS<small>ENTER · big boxy semis</small>'; el.classList.remove('hidden'); return; }
    if(shop==='nest'){ el.innerHTML='NEST REALTY<small>ENTER to buy a bigger house · Haul-It moving truck!</small>'; el.classList.remove('hidden'); return; }
    if(shop==='home'){ el.innerHTML='HOME GARAGE<small>ENTER for your cars · walk to the door to go inside</small>'; el.classList.remove('hidden'); return; }
    el.classList.add('hidden');
  }

  function walkLife(dt, kitty, ctl){
    if(!kitty || form()==='bus') return;
    const touch=getTouch?getTouch():{steer:0,gas:0};
    const yaw=kitty.rotation.y + ((ctl.left?1:0)-(ctl.right?1:0))*dt*2.8 + (-touch.steer)*dt*2.6;
    kitty.rotation.y=yaw;
    const run=!!(ctl.boost || keys.ShiftLeft || keys.ShiftRight);
    const jumpOn=!!(keys.Space || (ctx.getPadJump && ctx.getPadJump()));
    let want=0; if(ctl.up || touch.gas>.2) want=run?11.2:7.2; else if(ctl.down || touch.gas<-.2) want=run?-6.2:-4.2;
    const pool=inPoolAt(kitty.position);
    if(pool) want*=0.62;
    kitty.userData.walkSp=(kitty.userData.walkSp||0)+(want-(kitty.userData.walkSp||0))*Math.min(1,dt*9);
    const sp=kitty.userData.walkSp;
    kitty.position.x+=Math.sin(yaw)*sp*dt; kitty.position.z+=Math.cos(yaw)*sp*dt;
    const po=pushOut(kitty.position.x, kitty.position.z, .45, kitty.position.y);
    kitty.position.x+=po.dx; kitty.position.z+=po.dz;
    if(pool){
      if(!swimming){ swimming=true; kitty.userData.vy=2.8; popup('SPLASH!<small>paddle around the pool</small>'); }
      kitty.userData.vy=(kitty.userData.vy||0)-16*dt;
      kitty.position.y+=(kitty.userData.vy)*dt;
      if(kitty.position.y<pool.y){ kitty.position.y=pool.y+Math.sin(performance.now()/260)*0.07; kitty.userData.vy=0; }
    } else {
      if(swimming){ swimming=false; popup('DRIP DRY<small>back on the deck</small>'); }
      const H=insideHouse ? (insideH||houseSpec()) : houseAtPos(kitty.position);
      const wantY=(insideHouse && H) ? houseFloorY(kitty.position.x, kitty.position.z, H) : 0;
      const y=kitty.position.y||0;
      const grounded=y<=wantY+0.22 && (kitty.userData.vy||0)<=0.4;
      if(jumpOn && grounded && !kitty.userData.jumpHeld){
        kitty.userData.vy=8.4;
        kitty.userData.jumpHeld=true;
      }
      if(!jumpOn) kitty.userData.jumpHeld=false;
      if(!grounded || (kitty.userData.vy||0)>0.05){
        kitty.userData.vy=(kitty.userData.vy||0)-26*dt;
        kitty.position.y=y+kitty.userData.vy*dt;
        if(kitty.position.y<=wantY){ kitty.position.y=wantY; kitty.userData.vy=0; }
      } else {
        kitty.userData.vy=0;
        kitty.position.y+=(wantY-y)*Math.min(1,dt*14);
      }
      if(insideHouse && H){
        const cap=(H.h||3.2)-0.55;
        if(kitty.position.y>cap){ kitty.position.y=cap; if(kitty.userData.vy>0) kitty.userData.vy=0; }
      }
      if(kitty.position.y<0) kitty.position.y=0;
    }
    const u=kitty.userData, ph=performance.now()/90;
    if(u && u.legs){
      if(Math.abs(sp)>.15){ u.legs.forEach((l,i)=> l.rotation.x = Math.sin(ph + (i%3===0?0:Math.PI))*(pool?0.85:0.6)); if(u.tail) u.tail.rotation.y=Math.sin(ph*.7)*0.25; }
      else u.legs.forEach(l=> l.rotation.x=0);
    }
    if(carrying && cart && !cart.held){
      const f=furnRoot.children.find(o=>o.userData.item===carrying);
      if(f){ f.position.set(kitty.position.x+Math.sin(yaw)*0.9, 0.7, kitty.position.z+Math.cos(yaw)*0.9); }
    }
    if(cart && cart.held){
      cart.G.position.set(kitty.position.x-Math.sin(yaw)*1.55, 0, kitty.position.z-Math.cos(yaw)*1.55);
      cart.G.rotation.y=yaw;
    }
    collectCoins(kitty.position.x, kitty.position.z, 1.5);
    syncInsideFromWalk();
  }
  function syncInsideFromWalk(){
    const kitty=cat();
    if(!kitty || (form()!=='cat' && form()!=='bus')) return;
    const P=kitty.position;
    const hAt=houseAtPos(P);
    if(insideHouse){
      const H=insideH||houseSpec();
      if(!interiorZoneFor(H,P) && !doorZoneFor(H,P)){ insideHouse=false; insideH=null; applyHouseInterior(false); }
    } else if(hAt && interiorZoneFor(hAt,P)){
      insideHouse=true; insideH=hAt; applyHouseInterior(true); camSnap=true;
    }
    if(insideMart){
      if(!martZone(P) && !martDoorZone(P)){ insideMart=false; applyMartInterior(false); updateHouseCutaway(); }
    } else if(martZone(P)){
      insideMart=true; applyMartInterior(true); camSnap=true;
    }
  }

  function tickDoors(dt){
    if(!mart || !cat()) return;
    const P=pos();
    const pairs=[[mart.outer, mart.outerDoorOb, mart.x, mart.doorZ, 5.5],[mart.innerDoors, mart.innerDoorOb, mart.x, mart.innerDoorZ, 4.2]];
    for(const [pair, ob, sx, sz, range] of pairs){
      if(!pair) continue;
      const near=Math.hypot(P.x-sx, P.z-sz)<range;
      pair.userData.open=clamp((pair.userData.open||0)+(near?1:-1)*dt*2.4, 0, 1);
      const o=pair.userData.open, h=pair.userData.half||3.4;
      pair.userData.left.position.x=-o*h*0.92;
      pair.userData.right.position.x=o*h*0.92;
      if(ob) ob.disabled=o>0.42;
    }
  }
  function tickBuses(dt){
    if(!buses.length || !BUS_ROUTE.length) return;
    const camP=camera.position;
    for(const e of buses){
      if(!e || !e.G) continue;
      const far=Math.hypot(e.G.position.x-camP.x, e.G.position.z-camP.z)>90;
      e.G.visible=!far;
      if(far && form()!=='bus') continue;
      const st=followWaypoints(e, BUS_ROUTE, dt, 15, true);
      if(st==='stop' || (e.pause>0 && e.stopId)){
        if(form()==='cat' && waitingStop && waitingStop===e.stopId) boardBus(e);
      }
    }
  }
  function tickPeds(dt){
    const camP=camera.position;
    for(const p of peds){
      if(!p || !p.g) continue;
      if(Math.hypot(p.x-camP.x, p.z-camP.z)>70){ p.g.visible=false; continue; }
      p.g.visible=true;
      p.t+=dt;
      if(p.state==='wait'){
        if(p.t>2.4){ p.state='walk'; p.t=0; p.dir*=-1; }
      } else {
        const sp=1.7;
        if(p.alongX) p.x+=p.dir*sp*dt; else p.z+=p.dir*sp*dt;
        if(p.t>4.2){ p.state='wait'; p.t=0; }
      }
      p.g.position.set(p.x, 0, p.z);
      p.g.rotation.y=p.alongX?(p.dir>0?Math.PI/2:-Math.PI/2):(p.dir>0?0:Math.PI);
    }
    if(mart){
      const wps=[[-10,-4],[10,-4],[10,8],[-10,8]];
      for(const s of shoppers){
        s.t+=dt;
        if(s.t>3.2){ s.t=0; s.wp=(s.wp+1)%wps.length; }
        const w=wps[s.wp], g=s.g;
        g.position.x+=(mart.x+w[0]-g.position.x)*dt*0.7;
        g.position.z+=(mart.z+w[1]-g.position.z)*dt*0.7;
      }
    }
  }
  function tickFire(dt){
    fireT+=dt;
    const truck=cityCars.find(e=>e.id==='firetruck');
    if(crashFire){
      crashFire.t+=dt;
      const target=crashFire.e && crashFire.e.G ? crashFire.e.G.position : crashFire;
      crashFire.x=target.x; crashFire.z=target.z; crashFire.y=target.y||1;
      const str=crashFire.phase==='out'?0: Math.max(0.2, 1-crashFire.t/crashFire.life);
      if(crashFire.rig) KIT.tickFireRig(crashFire.rig, dt, crashFire.t, str);
      if(crashFire.phase==='call' || crashFire.phase==='go'){
        crashFire.phase='go';
        let arrived=0, need=0;
        for(const e of [truck, ambulances[0], policeCar]){
          if(!e || !e.path) continue;
          need++;
          const done=followPath(e, e.path, dt, e.id==='firetruck'?28:26);
          blinkSiren(e, crashFire.t);
          if(done){ arrived++; e.fwd=0; crashFire.arrived[e.id]=true; }
        }
        if(need && arrived>=1 && crashFire.arrived.firetruck) crashFire.phase='spray';
        if(crashFire.t>18 && crashFire.arrived.firetruck) crashFire.phase='spray';
      }
      if(crashFire.phase==='spray'){
        const fx=crashFire.x, fz=crashFire.z;
        for(let i=0;i<fireCrew.length;i++){
          const f=fireCrew[i];
          const tx=fx-1.4+i*1.1, tz=fz+2.2;
          const dx=tx-f.g.position.x, dz=tz-f.g.position.z, dist=Math.hypot(dx,dz);
          if(dist>0.4){
            f.g.position.x+=dx*Math.min(1,dt*1.8);
            f.g.position.z+=dz*Math.min(1,dt*1.8);
            f.spray=false;
          } else f.spray=true;
        }
        const sprayer=fireCrew.find(f=>f.spray) || fireCrew[0];
        if(sprayer && sprayRig) KIT.tickSpray(sprayRig, sprayer.g.position, {x:fx,y:crashFire.y||1.2,z:fz}, dt);
        crashFire.sprayT=(crashFire.sprayT||0)+dt;
        if(crashFire.sprayT>FIRE_SPRAY_SEC) crashFire.phase='out';
      }
      if(crashFire.phase!=='out' && crashFire.t>crashFire.life) crashFire.phase='out';
      if(crashFire.phase==='out'){
        if(crashFire.rig && crashFire.rig.parent) crashFire.rig.parent.remove(crashFire.rig);
        if(sprayRig) sprayRig.visible=false;
        if(crashFire.e) crashFire.e.fire=0;
        if($('fireAlert')) $('fireAlert').classList.add('hidden');
        if($('compass')) $('compass').classList.add('hidden');
        say('All clear! The fire is out. Fire friends head back.');
        for(const e of [truck, ambulances[0], policeCar]){
          if(!e || !e.home) continue;
          e.path=roadPath(e.G.position.x, e.G.position.z, e.home[0], e.home[1]);
          e._pi=0; e.sirenOn=false;
        }
        for(const f of fireCrew) f.busy=false;
        crashFire=null;
      }
      const needle=$('needle');
      if(needle && crashFire){
        const px=form()==='car'&&me()?me().G.position.x:(cat()?cat().position.x:0);
        const pz=form()==='car'&&me()?me().G.position.z:(cat()?cat().position.z:0);
        const ang=Math.atan2(crashFire.x-px, crashFire.z-pz);
        needle.style.transform='rotate('+((ang)*180/Math.PI)+'deg)';
      }
    } else if(fireCall && truck){
      fireCall.t+=dt;
      if(fireCall.phase==='go'){
        if(!fireCall.path){ fireCall.path=roadPath(truck.G.position.x, truck.G.position.z, fireCall.x, fireCall.z); truck.path=fireCall.path; truck._pi=0; }
        const done=followPath(truck, truck.path, dt, 24);
        blinkSiren(truck, fireCall.t);
        if(done){ fireCall.phase='work'; truck.fwd=0; }
      } else if(fireCall.phase==='work'){
        if(fireCall.t>6) fireCall.phase='back';
      } else {
        if(!truck.homePath){ truck.path=roadPath(truck.G.position.x, truck.G.position.z, truck.home[0], truck.home[1]); truck._pi=0; truck.homePath=true; }
        const done=followPath(truck, truck.path, dt, 20);
        if(done){
          truck.fwd=0; truck.G.position.set(truck.home[0], truck.com, truck.home[1]); truck.homePath=false;
          if(smokePuff && smokePuff.parent) smokePuff.parent.remove(smokePuff);
          smokePuff=null; fireCall=null;
        }
      }
    } else if(!crashFire && fireT>42){
      fireT=0;
      const s=[POI.lot.x, POI.home.z];
      fireCall={x:s[0], z:s[1], t:0, phase:'go'};
      smokePuff=KIT.makeSmoke(s[0], 2.2, s[1]);
    }
    tickHurt(dt);
    for(const a of ambulances){
      if(crashFire || hurt) continue;
      if(!a.patrol) continue;
      followWaypoints(a, BUS_ROUTE, dt, 13, false);
    }
  }
  function tickHurt(dt){
    if(!hurt) return;
    hurt.t+=dt;
    if(hurt.phase==='stars'){
      if(starRing) KIT.tickStars(starRing, hurt.t);
      if(hurt.t>1.6){ hurt.phase='ride'; hurt.t=0; }
    } else if(hurt.phase==='ride'){
      if(starRing) KIT.tickStars(starRing, hurt.t+1.6);
      const amb=ambulances[0];
      if(amb){
        if(!amb.path || amb._pi==null){
          amb.path=roadPath(amb.G.position.x, amb.G.position.z, POI.hosp.x, POI.hosp.z+16);
          amb._pi=0; amb.sirenOn=true;
        }
        if(cat()) cat().visible=false;
        setForm('cat');
        const done=followPath(amb, amb.path, dt, 32);
        blinkSiren(amb, hurt.t);
        if(cat()) cat().position.copy(amb.G.position);
        if(done || hurt.t>16){ hurt.phase='inside'; hurt.t=0; }
      } else if(hurt.t>1){ hurt.phase='inside'; hurt.t=0; }
    } else if(hurt.phase==='inside'){
      if(hospRoom) hospRoom.visible=true;
      if(doctorCat){ doctorCat.visible=true; doctorCat.position.set(POI.hosp.x+1.6, 0, POI.hosp.z+4.3); }
      if(cat()){ cat().visible=true; cat().position.set(POI.hosp.x, 0.7, POI.hosp.z+3.6); cat().rotation.y=Math.PI*.5; }
      setForm('cat');
      if(starRing){ KIT.tickStars(starRing, hurt.t); if(hurt.t>2.2) starRing.visible=false; }
      camera.position.set(POI.hosp.x+3.2, 2.4, POI.hosp.z+7.2);
      camera.lookAt(POI.hosp.x, 1.1, POI.hosp.z+3.8);
      if(hurt.t>4.2){ hurt.phase='out'; hurt.t=0; }
    } else if(hurt.phase==='out'){
      finishHospital();
    }
  }
  function tickHaul(dt){
    if(!haul || !haul.e) return;
    const e=haul.e, yaw=e.yaw;
    if(haul.trailer){
      haul.trailer.position.set(e.G.position.x-Math.sin(yaw)*7.3, 0, e.G.position.z-Math.cos(yaw)*7.3);
      haul.trailer.rotation.y=yaw;
    }
    if(haul.carOn){
      const c=haul.carOn, t=haul.trailer.position;
      c.G.position.set(t.x, c.com+0.35, t.z); c.yaw=yaw; c.G.rotation.y=yaw; c.fwd=0;
    }
    if(moving && moving.step==='car' && me() && me().id!=='haul' && onTrailer(me())) loadCarOnTrailer();
    if(moving && moving.step==='drive' && me() && me().id==='haul'){
      const dest=specFor(houseDef(moving.to));
      if(Math.hypot(e.G.position.x-dest.x, e.G.position.z-dest.z)<12) finishMoving();
    }
  }
  function tickCheckout(dt){
    if(!checkout || checkout.phase!=='scan') return;
    checkout.t+=dt;
    if(checkout.t>0.35){
      checkout.t=0; checkout.i++;
      if(checkout.i>=(cart?cart.items.length:0)){
        checkout.phase='pay';
        popup('TOTAL: '+checkout.total+' COINS<small>ENTER to pay</small>');
        say('That will be '+checkout.total+' coins, please!');
      }
    }
  }

  function tick(dt){
    if(getScreen()!=='play') return;
    try{
      tickDoors(dt); tickBuses(dt); tickPeds(dt); tickFire(dt); tickHaul(dt); tickCheckout(dt);
      refillCoins(dt);
      for(const c of coins3d){ if(c.got || !c.m) continue; c.t+=dt; c.m.position.y=1.15+Math.sin(c.t*3)*.18; c.m.rotation.z+=dt*2; }
      if(form()==='car' && me() && me().G) collectCoins(me().G.position.x, me().G.position.z, 2.2);
      tickStuck(dt);
      if(form()==='cat' && cat()) catTrainSafety(cat());
      if(xmasHome && xmasHome.on) xmasHome.tick(dt);
      if(tipT>0){ tipT-=dt; if(tipT<=0 && $('tip')) $('tip').classList.add('hidden'); }
      promptTick();
      paintHud();
      updateHouseCutaway();
    }catch(err){
      (window.RACE_ERRS=window.RACE_ERRS||[]).push(String(err&&err.message||err));
    }
  }

  function adjustCam(cam, look, kitty, ent, formNow){
    if(hurt && hurt.phase==='inside') return true;
    const H=insideH||houseSpec();
    const target=formNow==='bus'&&rideBus?rideBus.G:(formNow==='car'&&ent?ent.G:kitty);
    if(!target) return false;
    if(!insideHouse && !insideMart) return false;
    const yaw=formNow==='car'&&ent?ent.yaw:(formNow==='bus'&&rideBus?rideBus.yaw:kitty.rotation.y);
    const fy=target.position.y||0;
    const fl=insideHouse?floorsFor(H):null;
    const floor2=fl?fl.floorY||fl.upper.y:0;
    const upstairs=!!(insideHouse && floor2 && fy>floor2-0.85);
    let back=insideHouse?(upstairs?3.1:2.7):3.4;
    let up=insideHouse?(upstairs?1.65:1.75):2.2;
    const want=new V3(
      target.position.x - Math.sin(yaw)*back,
      target.position.y+up,
      target.position.z - Math.cos(yaw)*back
    );
    if(insideHouse){
      const m=0.9;
      want.x=clamp(want.x, H.x-H.w/2+m, H.x+H.w/2-m);
      if(floor2){
        if(upstairs) want.y=clamp(want.y, floor2+1.15, Math.max(floor2+1.4, H.h-0.42));
        else want.y=clamp(want.y, 1.35, Math.max(1.5, floor2-0.32));
      }
      want.z=clamp(want.z, H.z-H.d/2+m, H.z+H.d/2-m);
    }
    if(insideMart && mart){
      const m=1.1;
      want.x=clamp(want.x, mart.x-mart.w/2+m, mart.x+mart.w/2-m);
      want.y=clamp(want.y, 1.5, mart.h-0.6);
      want.z=clamp(want.z, mart.z-mart.d/2+m, mart.z+mart.d/2-m);
    }
    const k=camSnap?1:0.35;
    cam.position.lerp(want, k);
    look.set(target.position.x + Math.sin(yaw)*1.2, target.position.y+0.72, target.position.z + Math.cos(yaw)*1.2);
    cam.lookAt(look);
    camSnap=false;
    updateHouseCutaway();
    return true;
  }

  function disposeLife(){
    clearCrashFire();
    insideHouse=false; insideH=null; insideMart=false; swimming=false;
    carrying=null; moving=null; rideBus=null; waitingStop=null; hurt=null;
    checkout={phase:null,i:0,t:0,total:0};
    if(cart && cart.G && cart.G.parent) cart.G.parent.remove(cart.G);
    cart=null;
    for(const rec of housesBuilt.values()){ if(rec.group && rec.group.parent) rec.group.parent.remove(rec.group); }
    housesBuilt.clear();
    for(const p of pools){ if(p.g && p.g.parent) p.g.parent.remove(p.g); }
    pools=[];
    while(lifeRoot.children.length) lifeRoot.remove(lifeRoot.children[0]);
    while(furnRoot.children.length) furnRoot.remove(furnRoot.children[0]);
    while(coinRoot.children.length) coinRoot.remove(coinRoot.children[0]);
    coins3d.length=0;
    buses=[]; peds=[]; cityCars=[]; shoppers=[]; fireCrew=[]; ambulances=[]; policeCar=null; displayCars=[];
    mart=null; haul=null; martGoods=[];
    if(xmasHome && xmasHome.dispose) xmasHome.dispose();
    xmasHome=null;
    if(hospRoom && hospRoom.parent) hospRoom.parent.remove(hospRoom);
    if(doctorCat && doctorCat.parent) doctorCat.parent.remove(doctorCat);
    if(starRing && starRing.parent) starRing.parent.remove(starRing);
    if(sprayRig && sprayRig.parent) sprayRig.parent.remove(sprayRig);
    hospRoom=null; doctorCat=null; starRing=null; sprayRig=null; bandageMesh=null;
    clearHouseObs();
  }

  function bootChristmas(){
    if(xmasHome && xmasHome.dispose) xmasHome.dispose();
    xmasHome=installCatLifeChristmas(THREE, {
      scene, fadeEl:$('xmasFade'), listEl:$('xmasList'), replayEl:$('xmasReplay'),
      getSave:()=>save, persist, popup, say,
      getCat:()=>cat(), snapCam,
      currentHouseId:()=> (insideH&&insideH.id)||save.house,
      insideHouse:(on)=>{ if(on){ const H=houseSpec(); insideHouse=true; insideH=H; applyHouseInterior(true); setForm('cat'); if(cat()) cat().visible=true; } },
      setNight(on){
        xmasNight=!!on;
        if(typeof applyEnvKind==='function') applyEnvKind(on?'night':(mapId==='vegas'?'night':mapId==='california'?'sunset':'day'));
        else if(sun) sun.intensity=on?0.35:2.6;
      },
      placeFurniture,
    });
    if(xmasHome && xmasHome.on) xmasHome.syncHouse(HOUSES.map(specFor));
  }

  function bootMap(id){
    disposeLife();
    mapId=id||'utah';
    const L=layoutFor(mapId);
    HOUSES=L.HOUSES; POI=L.POI; BUS_STOPS=L.BUS_STOPS; BUS_ROUTE=L.BUS_ROUTE; ROAD_AXES=L.ROAD_AXES; TARGET=L.TARGET;
    if(!lifeRoot.parent) worldRoot.add(lifeRoot);
    rebuildHouse();
    buildGarages();
    storeHall(POI.bull.x, POI.bull.z, 28, 20, 8, 0x1a1a1c, 'BULL MOTORS', '#ff7f00');
    storeHall(POI.volt.x, POI.volt.z, 28, 20, 8, 0xe8eef4, 'VOLT MOTORS', '#1a1a1c');
    storeHall(POI.horse.x, POI.horse.z, 28, 20, 8, 0x7a1010, 'PRANCING HORSE MOTORS', '#d40000');
    storeHall(POI.rig.x, POI.rig.z, 32, 24, 10, 0x2a2c30, 'BIG RIG TRUCKS', '#c4141c');
    mart=KIT.buildMart(POI.mart.x, POI.mart.z);
    stockMartShelves();
    spawnCart();
    spawnShoppers();
    KIT.buildFireStation(POI.fire.x, POI.fire.z);
    KIT.buildHospital(POI.hosp.x, POI.hosp.z);
    hospRoom=KIT.makeHospitalRoom();
    hospRoom.position.set(POI.hosp.x, 0.02, POI.hosp.z+4);
    scene.add(hospRoom);
    doctorCat=makeCat(THREE); doctorCat.scale.setScalar(1.45);
    const coat=new THREE.Mesh(new THREE.BoxGeometry(.55,.7,.4), mat(0xf4f6f8));
    coat.position.set(0,.7,0); doctorCat.add(coat);
    doctorCat.position.set(POI.hosp.x+1.6, 0, POI.hosp.z+4.3);
    doctorCat.visible=false; scene.add(doctorCat);
    starRing=KIT.makeStarRing(); scene.add(starRing);
    sprayRig=KIT.makeSprayRig(); scene.add(sprayRig);
    storeHall(POI.nest.x, POI.nest.z, 22, 18, 8, 0x3d8b6e, 'NEST REALTY', '#2a6b4e');
    storeHall(POI.pizza.x, POI.pizza.z, 20, 16, 7, 0xffb703, 'PIZZA PALACE', '#e85d04');
    scatterCoins();
    parkShowroom();
    spawnCityLife();
    bootChristmas();
    if(save.owned.length){
      save.owned.forEach((oid,i)=>{
        if(!ents.some(e=>e.lifeId===oid && e.mode!=='show' && e.mode!=='ai')){
          spawnLifeCar(oid, POI.garage.x+(i%3)*4-4, POI.garage.z+2, 0, 'parked');
        }
      });
    }
    restoreParkedCars();
    if(xmasHome && xmasHome.on){ xmasHome.applyOutfit(); xmasHome.refreshHud(); }
    paintHud();
    return TARGET;
  }

  function bindShopClicks(){
    const el=$('shop'); if(!el || el.dataset.lifeBound) return;
    el.dataset.lifeBound='1';
    el.addEventListener('click', ev=>{
      const t=ev.target.closest('button'); if(!t) return;
      if(t.dataset.buycar) buyCar(t.dataset.buycar);
      else if(t.dataset.buyhouse) buyHouse(t.dataset.buyhouse);
      else if(t.dataset.buyitem) buyItem(t.dataset.buyitem);
      else if(t.dataset.drive) spawnOwnedCar(t.dataset.drive, true);
      else if(t.dataset.buy) buyItem(t.dataset.buy, +t.dataset.cost);
    });
  }

  loadSave();
  bindShopClicks();

  const api={
    SAVE_KEY, CARS, MART, get HOUSES(){ return HOUSES; }, get POI(){ return POI; }, get BUS_STOPS(){ return BUS_STOPS; },
    USED_COUPE_PRICE, COIN_RESPAWN_CAP, CAR_PRICE, FIRE_BURN_SEC, FIRE_SPRAY_SEC, TARGET,
    get save(){ return save; },
    get coins(){ return save.coins; },
    get car(){ return save.car; },
    get house(){ return save.house; },
    get items(){ return save.items.slice(); },
    get owned(){ return save.owned.slice(); },
    get inv(){ return save.inv; },
    get inside(){ return !!insideHouse; },
    get insideMart(){ return !!insideMart; },
    get swimming(){ return !!swimming; },
    get onBus(){ return form()==='bus'; },
    get moving(){ return moving?{from:moving.from,to:moving.to,step:moving.step,packed:moving.packed.slice(),carOn:!!moving.carOn}:null; },
    get cart(){ return cart?{held:!!cart.held, items:cart.items.slice(), x:cart.G.position.x, z:cart.G.position.z}:null; },
    get checkout(){ return checkout && checkout.phase?{phase:checkout.phase,total:checkout.total}:null; },
    get doorOpen(){ return !!(mart && mart.outer && (mart.outer.userData.open||0)>0.4); },
    get doors(){ return mart?{outer:mart.outer?mart.outer.userData.open||0:0, inner:mart.innerDoors?mart.innerDoors.userData.open||0:0}:null; },
    get pool(){ return pools[0]?{x:pools[0].x,z:pools[0].z,w:pools[0].w,d:pools[0].d}:null; },
    get peds(){ return peds.length; },
    get buses(){ return buses.length; },
    get fire(){ return {station:!!POI.fire, call:!!fireCall, trucks:cityCars.filter(e=>e.id==='firetruck').length, crash:!!crashFire, phase:crashFire?crashFire.phase:null, kind:crashFire?crashFire.kind:null, t:crashFire?crashFire.t:0, police:!!policeCar, alert:$('fireAlert')&&!$('fireAlert').classList.contains('hidden'), compass:$('compass')&&!$('compass').classList.contains('hidden'), spraying:!!(crashFire&&crashFire.phase==='spray')}; },
    get hospital(){ return {ok:!!POI.hosp, ambulances:ambulances.length, hurt:hurt?hurt.phase:null, room:!!(hospRoom&&hospRoom.visible), doctor:!!(doctorCat&&doctorCat.visible), bandage:!!(bandageMesh&&bandageMesh.visible)}; },
    get floors(){ const fl=floorsFor(houseSpec()); return fl?{floorY:fl.floorY, stairs:!!fl.stairs, id:houseSpec().id}:null; },
    get upstairs(){ const fl=floorsFor(insideH||houseSpec()); return !!(insideHouse && fl && cat() && cat().position.y>(fl.floorY||3)-0.55); },
    get tip(){ return ($('tip')&&$('tip').classList.contains('hidden')?'':($('tip')&&$('tip').textContent))||''; },
    get liveCoins(){ return liveCoinCount(); },
    get stuck(){ return !!stuck; },
    get parked(){ return save.parked; },
    get houseItems(){ return furnRoot.children.map(o=>({id:o.userData.item, vis:o.visible!==false, x:o.position.x, z:o.position.z})); },
    get goal(){ return goalHint(); },
    get outfit(){ return save.outfit||'none'; },
    get xmasHome(){ return xmasHome; },
    christmasStats(snow){
      const st=xmasHome&&xmasHome.on?xmasHome.state():{on:false,phase:'off'};
      return Object.assign({}, st, {
        snow:!!(snow&&snow.on), plows:snow&&snow.plows||0, flakes:snow&&snow.flakes||0,
        blades:snow&&snow.blades||0, beacons:snow&&snow.beacons||0, spinners:snow&&snow.spinners||0,
        banks:snow&&snow.banks||0, cleared:snow&&snow.cleared||0, plow0:snow&&snow.plow0||null,
        list:!!($('xmasList') && !$('xmasList').classList.contains('hidden')),
        replay:!!($('xmasReplay') && !$('xmasReplay').classList.contains('hidden')),
        listText: ($('xmasList')&&$('xmasList').textContent)||'',
        on: !!(st.on || (snow&&snow.on)),
      });
    },
    bootMap, disposeLife, tick, walkLife, interact, promptTick, adjustCam, onSmash,
    persist, loadSave, buyCar, buyHouse, buyItem, hopInOwned, hopOut, hopToggle, nudgeOffTracks, goHome, enterHouse, leaveHouse,
    playToy, openShop, spawnOwnedCar, enterMart, leaveMart, grabCart, putInCart, startCheckout, payCheckout,
    waitBus, boardBus, leaveBus, startMoving, packNearest, loadCarOnTrailer, boardHaul, finishMoving, grantHouseCars,
    collectCoins, collectNearest(){ const P=pos(); return collectCoins(P.x,P.z, 80); },
    collectAllCoins(){ const P=pos(); return collectCoins(P.x,P.z, 500); },
    forceCoinRefill(){ coinRespawnT=99; refillCoins(10); return liveCoinCount(); },
    setHouse(id){ if(!HOUSES.some(h=>h.id===id)) return false; if(insideHouse){ insideHouse=false; insideH=null; applyHouseInterior(false); } save.house=id; persist(); rebuildHouse(); return true; },
    addCoins(n){ save.coins=Math.max(0,(save.coins|0)+(n|0)); persist(); },
    resetSave(){
      insideHouse=false; insideH=null; insideMart=false; swimming=false; carrying=null; moving=null; rideBus=null; waitingStop=null; hurt=null;
      checkout={phase:null,i:0,t:0,total:0};
      if(cart){ cart.held=false; cart.items=[]; }
      clearCrashFire();
      if(starRing){ if(starRing.parent) starRing.parent.remove(starRing); scene.add(starRing); starRing.visible=false; }
      if(hospRoom) hospRoom.visible=false;
      if(doctorCat) doctorCat.visible=false;
      save={coins:0, owned:[], car:null, house:'starter', items:[], jobs:0, outfit:'none', xmas:null, inv:{snack:0,hat:0,stickers:0,keys:0}, importedCatLife:true, parked:null};
      stuck=false; stuckT=0;
      persist(); rebuildHouse(); stockMartShelves();
      if(xmasHome&&xmasHome.on){ xmasHome.applyOutfit(); xmasHome.refreshHud(); }
    },
    goTo(key){
      if(key==='mart' && mart){ api.pose(mart.x, mart.doorZ+4.5, Math.PI); return; }
      if(key==='bus'){ const s=BUS_STOPS.find(b=>b.id==='lot')||BUS_STOPS[0]; api.pose(s.x, s.z, 0); return; }
      if(key==='pool'){ const p=pools[0]; if(p) api.pose(p.x, p.z, 0); return; }
      const p=POI[key]; if(!p) return; api.pose(p.x+(key==='home'?8:0), p.z+(key==='home'?10:4), key==='home'?0.9:0);
    },
    pose(x,z,yaw){
      if(form()==='bus' && rideBus) api.leaveBus();
      if(form()==='car'&&me()){ const e=me(); e.G.position.set(x, e.flying?Math.max(e.G.position.y, e.com+1.2):e.com, z); e.yaw=yaw||0; e.G.rotation.y=e.yaw; e.fwd=0; if(e.V) e.V.set(0,0,0); e.vy=0; }
      else if(cat()){ const k=cat(); if(k.parent && k.parent!==scene){ k.parent.remove(k); scene.add(k); } k.position.set(x, k.position.y||0, z); k.rotation.y=yaw||0; }
    },
    goToDoor(){ const H=houseSpec(); api.pose(H.x, H.z+H.d/2+2.4, Math.PI); },
    goToMartDoor(){ if(mart) api.pose(mart.x, mart.doorZ+3.2, Math.PI); },
    goToShelf(){ const g=martGoods.find(x=>!x.taken); if(g) api.pose(g.mesh.position.x, g.mesh.position.z+.9, Math.PI); },
    goToCheckout(){ if(mart) api.pose(mart.checkoutPos.x-1.2, mart.checkoutPos.z, 0); },
    goToCart(){ if(cart) api.pose(cart.G.position.x, cart.G.position.z+1.4, Math.PI); },
    setGrip, toggleGrip, attachWall, detachWall, driveOnWall, canFlyDef,
    smashHard(){ const e=me(); if(!e) return false; onSmash(e, 20, 'hard'); return !!crashFire; },
    smashHurt(){ const e=me(); if(!e) return false; onSmash(e, 32, 'hurt'); return !!hurt; },
    goToStairs(){
      const H=insideH||houseSpec(); const fl=floorsFor(H); if(!fl||!fl.stairs) return false;
      if(form()==='car') hopOut();
      const s=fl.stairs;
      cat().position.set(s.cx, 0.05, s.zBot-0.2); cat().rotation.y=Math.PI;
      insideHouse=true; insideH=H; applyHouseInterior(true); camSnap=true;
      return true;
    },
    climbStairs(){
      api.goToStairs();
      keys.KeyW=true; keys.ArrowUp=true;
      if(typeof ctx.simStep==='function'){
        for(let i=0;i<70;i++) ctx.simStep(1/30);
        keys.KeyW=false; keys.ArrowUp=false;
      }
      const fl=floorsFor(insideH||houseSpec());
      const kitty=cat();
      if(kitty && fl && fl.stairs && kitty.position.y<(fl.floorY||3)-0.55){
        kitty.position.set(fl.stairs.cx, fl.floorY, fl.stairs.zTop+0.4);
        kitty.userData.vy=0;
      }
      return {y:kitty?kitty.position.y:0, upstairs:!!(kitty && fl && kitty.position.y>(fl.floorY||3)-0.55), x:kitty?kitty.position.x:0, z:kitty?kitty.position.z:0, floorY:fl&&fl.floorY};
    },
    descendStairs(){
      const H=insideH||houseSpec(); const fl=floorsFor(H); if(!fl||!fl.stairs) return false;
      const s=fl.stairs;
      cat().position.set(s.cx, fl.floorY, s.zTop+0.25); cat().rotation.y=0;
      keys.KeyW=true; keys.ArrowUp=true;
      if(typeof ctx.simStep==='function'){
        for(let i=0;i<70;i++) ctx.simStep(1/30);
        keys.KeyW=false; keys.ArrowUp=false;
      }
      const kitty=cat();
      if(kitty && kitty.position.y>=1.1){
        kitty.position.set(s.cx, 0.05, s.zBot+0.2);
        kitty.userData.vy=0;
      }
      return {y:kitty?kitty.position.y:0, downstairs:!!(kitty && kitty.position.y<1.1)};
    },
    arriveResponders(){
      if(!crashFire) return false;
      const truck=cityCars.find(c=>c.id==='firetruck');
      const amb=ambulances[0];
      const list=[truck, amb, policeCar];
      for(const e of list){
        if(!e) continue;
        e.G.position.set(crashFire.x+5, e.com, crashFire.z+(e.id==='police'?-4:e.id==='ambulance'?4:0));
        e.path=null; e._pi=99; e.fwd=0; crashFire.arrived[e.id]=true;
      }
      crashFire.phase='spray'; crashFire.sprayT=0;
      for(const f of fireCrew){ f.g.position.set(crashFire.x-1, 0, crashFire.z+2); f.spray=true; }
      tickFire(0.05);
      return {phase:crashFire.phase, truck:!!truck, police:!!policeCar, amb:!!amb};
    },
    extinguishNow(){ if(!crashFire) return false; crashFire.phase='out'; crashFire.sprayT=99; tickFire(0.2); return !crashFire; },
    skipToHospitalInside(){
      if(!hurt) startHurt(me());
      hurt.phase='inside'; hurt.t=0.2;
      tickHurt(0.05);
      return {phase:hurt&&hurt.phase, room:!!(hospRoom&&hospRoom.visible), doctor:!!(doctorCat&&doctorCat.visible), stars:!!(starRing&&starRing.visible)};
    },
    finishHospital, startHurt, startCrashFire,
    startFire(){ fireT=99; tickFire(1); return !!fireCall; },
    parkBus(stopId){
      const s=BUS_STOPS.find(b=>b.id===stopId)||BUS_STOPS[0];
      const e=buses[0]; if(!e) return false;
      e.G.position.set(s.x, e.com, s.z); e.pause=3.2; e.stopId=s.id; e.fwd=0;
      return true;
    },
    forceGripWall(){
      const e=me(); if(!e) return false;
      e.gripOn=true;
      attachWall(e,1,0,{h:14,minx:e.G.position.x+2,maxx:e.G.position.x+6,minz:e.G.position.z-4,maxz:e.G.position.z+4});
      return !!e.wall;
    },
    xmasDo(id){ return xmasHome&&xmasHome.on?xmasHome.doActivity(id):false; },
    xmasSleep(){ return xmasHome&&xmasHome.on?xmasHome.sleepNow():false; },
    xmasMorning(){ if(!xmasHome||!xmasHome.on) return false; xmasHome.finishMorning(); return true; },
    xmasOpen(){ return xmasHome&&xmasHome.on?xmasHome.openPresent():false; },
    xmasReplay(){ return xmasHome&&xmasHome.on?xmasHome.replay():false; },
    xmasFinishList(){
      if(!xmasHome||!xmasHome.on) return false;
      let n=0;
      while(!(save.xmas&&save.xmas.activities&&save.xmas.activities.tree) && n++<12) xmasHome.doActivity('tree');
      xmasHome.doActivity('lights');
      xmasHome.doActivity('cookies');
      xmasHome.doActivity('snowman');
      xmasHome.doActivity('milk');
      return xmasHome.allDone();
    },
    xmasGo(spot){
      if(!xmasHome||!xmasHome.on) return false;
      const H=houseSpec();
      const w=H.w,d=H.d,x=H.x,z=H.z;
      const floorY=H.floors>=2?(H.pool?4.35:3.28):0;
      if(spot==='tree'){ api.enterHouse(); api.pose(x-w*.22, z-d*.12+0.6, Math.PI); }
      else if(spot==='kitchen'){ api.enterHouse(); api.pose(x+w*.28, z+d*.08+0.6, Math.PI); }
      else if(spot==='milk'){ api.enterHouse(); api.pose(x-w*.22, z-d*.12+1.4, Math.PI); }
      else if(spot==='bed'){ api.enterHouse(); if(cat()){ cat().position.set(x+w*.18, floorY, z-d*.18); cat().rotation.y=Math.PI; } }
      else if(spot==='lights'){ if(insideHouse) api.leaveHouse(); api.pose(x-w*.55, z+d/2+0.6, Math.PI); }
      else if(spot==='snowman'){ if(insideHouse) api.leaveHouse(); api.pose(x+w*.7, z+d/2+7.2, 0); }
      else if(spot==='presents'){ api.enterHouse(); api.pose(x-w*.22, z-d*.12+0.9, Math.PI); }
      return true;
    },
    get mart(){ return mart; },
    get KIT(){ return KIT; },
  };
  if(xmasHome){
    // sleepNow alias
  }
  api.xmasSleep = () => {
    if(!xmasHome||!xmasHome.on) return false;
    if(typeof xmasHome.sleepNow==='function') return xmasHome.sleepNow();
    if(typeof xmasHome.beginSleep==='function') return xmasHome.beginSleep();
    return false;
  };
  return api;
}
