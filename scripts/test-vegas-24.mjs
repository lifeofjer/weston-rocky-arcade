#!/usr/bin/env node
// Exercise UI, real WebGL and two WebSocket clients. ?test only replaces the
// animation clock, fixes the seed and exposes incident and model inspection.
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {once} from 'node:events';
import {WebSocket} from 'ws';
import fs from 'node:fs';
import path from 'node:path';
import {grid,step,order,telemetry,requestBox,entry,STEP,END,HOUR} from '../games/vegas-24-kit.js';
import {street,streetPose} from '../games/vegas-24-street.js';
import {incident,flightPose,FLIGHT_TIME} from '../games/vegas-24-incidents.js';
import {oval,pose} from '../games/vegas-24-oval.js';

const root=fileURLToPath(new URL('../',import.meta.url));
const chrome=process.env.CHROME||[
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/local/bin/google-chrome','/usr/bin/google-chrome-stable','/usr/bin/google-chrome','/usr/bin/chromium'
].find(p=>fs.existsSync(p));
assert(chrome,'Set CHROME to the Chrome or Chromium executable');
const require=createRequire(import.meta.url);
try {require.resolve('puppeteer-core');}
catch {execFileSync('npm',['install','--no-save','--ignore-scripts','puppeteer-core@23'],{cwd:root,stdio:'inherit'});}
const puppeteer=require('puppeteer-core');
const PORT=Number(process.env.PORT||8734);
const base='http://127.0.0.1:'+PORT;
const url=base+'/games/vegas-24.html?test';
const errors=[];
const shots=process.env.VEGAS_SHOTS;
const streetShots=process.env.STREET_SHOTS;
const tuneShots=process.env.TUNE_SHOTS;
const damageShots=process.env.DAMAGE_SHOTS;
if(damageShots)fs.mkdirSync(damageShots,{recursive:true});
if(tuneShots)fs.mkdirSync(tuneShots,{recursive:true});
if(streetShots)fs.mkdirSync(streetShots,{recursive:true});
if(shots)fs.mkdirSync(shots,{recursive:true});
async function shot(page,name) {
  const dir=name.startsWith('damage-')?damageShots:name.startsWith('tune-')?tuneShots:name.startsWith('street-')?streetShots:shots;
  if(dir)await page.screenshot({path:path.join(dir,name+'.png')});
}

function tuningChecks() {
  assert.equal(entry({name:'  '}).name,'WESTON');
  assert.equal(entry({name:'<ab>c!123456789xyz'}).name,'ABC123456789');
  for(const track of [oval,street]){
    const setup=()=>grid([{number:11}],false,1,track===street,9321);
    for(const side of [-1,1])for(const mph of [21,26,195]){
      // Glancing contact at the very start, with an existing yellow and a
      // recent bump. None of these may mask an actual wall touch.
      const r=setup(),c=r.cars[0],edge=side<0?track.low:track.high;
      incident(r,r.cars[2],'contact',track);
      Object.assign(c,{dist:100,lane:edge-side*.0001,side:side*.5,heading:side*.01,v:mph*.44704,hit:.15});
      step(r,[{steer:side}],track);
      assert.equal(!!c.dnf,mph>=25);
      if(!c.dnf){assert(c.hit>0&&c.v>0);continue;}
      assert.equal(c.crash.wall,edge);
      assert.equal(c.v,0);
      step(r,[],track);
      assert(c.spin&&r.yellow.id===0);
    }
    const bump=setup();
    Object.assign(bump.cars[0],{dist:100,lane:track.high-.1,v:42});
    Object.assign(bump.cars[1],{dist:100,lane:track.high-1.8,v:42});
    step(bump,[{gas:true}],track);
    assert.equal(bump.cars[0].crash.wall,track.high);
    const r=setup(),c=r.cars[0],p=track.pit;
    c.dist=track.length+p.enter-2;
    c.v=89;
    requestBox(r,c);
    let entrySpeed=0,exitSpeed=0;
    for(let i=0;i<30/STEP;i++){
      step(r,[],track);
      if(!c.pit&&c.stops)break;
      const x=c.dist-c.pitLine;
      if(c.pit==='in'&&x>=p.start&&!entrySpeed)entrySpeed=telemetry(r,c).mph;
      if(c.pit==='exit'&&x<=p.end)exitSpeed=telemetry(r,c).mph;
    }
    assert(entrySpeed>150&&exitSpeed>100&&c.stops===1&&!c.pit&&!c.dnf);
    const race=setup(),peaks=race.cars.map(()=>0);
    for(let i=0;i<20/STEP;i++){
      step(race,[{gas:true}],track);
      for(const car of race.cars)peaks[car.id]=Math.max(peaks[car.id],car.v/.44704);
    }
    assert(peaks[0]>199&&Math.max(...peaks.slice(1))>199&&Math.max(...peaks)<200.1);
    console.log('ok ·',race.street?'street':'oval','· wall touch, slow scrape, 200 mph player and AI, pit entry/exit',entrySpeed,exitSpeed,'mph');
  }
}
function collisionChecks() {
  for(const track of [oval,street]) {
    const city=track===street,point=city?streetPose:pose;
    for(const swipe of [false,true])for(const hard of [false,true]) {
      const r=grid([{number:11}],false,1,city,9321),[player,ai]=r.cars;
      r.events=[]; // Late in a race, with no scheduled incidents left.
      const side=swipe?(hard?8:2):0;
      Object.assign(player,{dist:100,v:84,lane:2,side,heading:side/80});
      Object.assign(ai,{dist:swipe?100:104.92,lane:swipe?(hard?4.2:4.1):2.35,v:swipe?84:hard?43:76});
      step(r,[{gas:true,steer:swipe?1:0}],track);
      assert(!player.dnf&&player.hit&&player.v>0);
      assert.equal(!!ai.dnf,hard);
      if(!hard){assert(ai.hit&&!r.yellow);continue;}
      assert.equal(ai.crash.impact.by,player.id);
      assert.equal(ai.crash.impact.side,-1);
      assert.equal(ai.crash.kind,'contact');
      assert.equal(r.yellow.id,ai.id);
      for(let n=0;n<60;n++)step(r,[],track);
      assert(ai.spin>6&&ai.lane===track.high&&ai.v===0&&!player.dnf);
      assert.equal(order(r).at(-1),ai);
    }
    const together=grid([{number:11},{number:12}],false,1,city,9321);
    Object.assign(together.cars[0],{dist:100,v:84,lane:2});
    Object.assign(together.cars[1],{dist:105,v:35,lane:2});
    step(together,[{gas:true}],track);
    assert(together.cars.slice(0,2).every(c=>c.hit&&!c.dnf));
    for(const id of [0,1])for(const direction of [-1,1]){
      const r=grid([{number:11}],false,1,city,234),c=r.cars[id];
      Object.assign(c,{dist:595,v:74,lane:direction*3});
      incident(r,c,'explosion',track);
      const a=c.crash;
      assert(a.flight);
      const apex=flightPose(a,a.flight.land-FLIGHT_TIME/2,point);
      const ground=flightPose(a,a.flight.land+.2,point);
      assert(apex.y>15&&Math.abs(apex.lane)>track.high+1.5);
      assert(Math.abs(ground.lane)>track.high+8&&ground.y===0&&ground.u===1);
      assert.deepEqual(ground,flightPose(a,a.flight.land,point));
      assert.deepEqual(ground,flightPose(JSON.parse(JSON.stringify(a)),a.flight.land,point));
    }
    const still=grid([{number:11}],false,1,city,9321);
    incident(still,still.cars[0],'explosion',track);
    assert(!still.cars[0].crash.flight);
    console.log('ok ·',city?'street':'oval','· hard rear and side hits, light rubs, two players, airborne and grounded explosions');
  }
}
function strategyChecks() {
  const pace=[];
  for(const level of [0,1,2]){
    const r=grid([{number:11}],false,level,false,9321);
    const c=r.cars[0];
    let drafted=false,passed=false;
    for(let n=0;n<170/STEP&&!r.done;n++){
      step(r,[{gas:true,steer:Math.max(-1,Math.min(1,(oval.line(c.dist)-c.lane)*.53))}],oval);
      if(r.cars.some(o=>!o.human&&o.pass>0))passed=true;
      if(c.draft>.15)drafted=true;
    }
    assert(r.done&&passed&&drafted);
    pace.push(order(r).indexOf(c)+1);
  }
  assert(pace[0]<pace[2]);
  console.log('ok · drafting, AI passing and distinct difficulty',pace);
  const race=grid([{number:11}],true,1,false,9321);
  const c=race.cars[0];
  for(let i=1;i<=END/STEP;i++) {
    step(race,[{gas:true}],oval);
    if(i===60/STEP)assert(Math.abs(race.elapsed/HOUR-1)<.0001);
    if(i<END/STEP)assert(!race.done);
  }
  assert(race.done&&race.elapsed===1440&&c.swaps>=5&&race.cars.every(o=>o.dnf||o.lap>30));
  assert.equal(race.cars.filter(o=>o.dnf).length,4);
  console.log('ok · full 24 minutes and repeated driver changes');
}
function streetChecks(){
  assert(street.length>2150.69&&street.length>oval.length);
  assert(Math.abs(streetPose(-.001).z-.001)<.0001);
  const r=grid([{number:11}],true,1,true,234),c=r.cars[0];
  let steer=0,passing=false,braking=false,lap=0;
  const laps=[];
  // A digital driver samples the road ten times a second, just like keys.
  for(let i=0;i<1920/STEP&&!r.done;i++){
    if(i%6===0) {
      const aim=c.lane+c.side*.16;
      steer=Math.abs(aim)>4?-Math.sign(aim):-Math.sign(street.at(c.dist+5).k);
    }
    step(r,[{gas:true,steer,brake:r.warning?.id===0}],street);
    if(c.lap>lap) {lap=c.lap;laps.push(c.lapStart);}
    passing||=r.cars.some(o=>o.pass>0);
    braking||=c.lap>0&&street.bend(c.dist)>.6&&c.v<77;
  }
  const times=laps.slice(1).map((x,i)=>x-laps[i]).sort((a,b)=>a-b);
  assert(r.done&&c.lap===70&&c.stops===1&&!c.swaps&&braking&&passing);
  assert(times[34]>=25&&times[34]<26.1&&Math.abs(c.finish-1800)<50);
  assert(r.incidents>=2&&r.incidents<=4);
  console.log('ok · median flying lap',times[34].toFixed(2),'s · 70 laps',c.finish.toFixed(1),'s · one tire stop');
  const solo=grid([{number:11}],false,1,true,9321),driver=solo.cars[0];
  for(let n=0;n<4/STEP;n++)step(solo,[{gas:true}],street);
  incident(solo,driver,'puncture',street);
  for(let n=0;n<64;n++)step(solo,[{brake:true}],street);
  assert(!driver.dnf&&driver.savedUntil>solo.elapsed);
  for(let n=0;n<5/STEP;n++)step(solo,[{gas:true}],street);
  assert(Math.abs(driver.lane)>7||driver.hit||driver.dnf);
  console.log('ok · brake saves a puncture, unsteered car runs wide');
  // Exercise actual wall impacts without using the test incident trigger.
  for(const [track,seed] of [[oval,12],[street,1]]){
    const race=grid([{number:11}],false,2,track===street,seed),car=race.cars[0];
    for(let i=0;i<20/STEP&&!car.dnf;i++){
      const steer=i<410?0:(Math.floor(i/130)%2?-1:1);
      step(race,[{gas:true,steer}],track);
    }
    assert(car.dnf&&car.crash.lane===car.crash.wall&&car.v===0&&race.yellow.id===0);
    // A swipe on the way to the wall may already have retired another car.
    const board=order(race);
    assert(board.slice(board.indexOf(car)).every(o=>o.dnf&&o.dist<=car.dist));
    for(let n=0;n<8/STEP;n++)step(race,[],track);
    assert(!race.yellow&&car.v===0&&!car.finish);
  }
  console.log('ok · hard impacts cause retirements on both tracks and yellow clears');
}
tuningChecks();
collisionChecks();
strategyChecks();
streetChecks();
let browser;
const server=spawn(process.execPath,['server/index.mjs'],{cwd:root,env:{...process.env,PORT:String(PORT)},stdio:['ignore','pipe','inherit']});
async function open(context,link=url,tablet=false) {
  const page=await context.newPage();
  page.on('pageerror',e=>errors.push(e.stack||e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  page.setDefaultTimeout(90000);
  await page.setViewport(tablet?{width:1024,height:768,hasTouch:true,isMobile:true}:{width:1280,height:720});
  await page.goto(link,{waitUntil:'load'});
  await page.waitForFunction(()=>window.VEGAS_READY);
  await page.waitForSelector('.age6-hud .age6-badge');
  await page.waitForSelector('#age6-yes');
  return page;
}
const sim=(page,t=0)=>page.evaluate(t=>VEGAS.sim(t),t);
const data=page=>page.evaluate(()=>{
  const {phase,id,race,walk}=VEGAS.state;
  return {phase,id,race,walk,c:race?.cars[id]};
});
async function launch(page) {
  await page.click('#start');await sim(page,4);
  const s=await data(page);
  assert.equal(s.phase,'intro');assert.equal(s.race.cars.length,12);
  assert.equal(new Set(s.race.cars.map(c=>c.number)).size,12);
  await sim(page,3);
  assert.equal((await data(page)).phase,'walk');
}
async function van(page) {
  await page.click('#goVan');await sim(page,3);
  assert((await data(page)).walk.inside);
  await page.click('#action');await sim(page,.1);
  assert.equal(await page.$$eval('#standings span',els=>els.length),12);
  assert.match(await page.$eval('#summary',el=>el.innerText),/Stint/);
  await page.click('#resume');await page.click('#goVan');await sim(page,2);
  assert(!(await data(page)).walk.inside);
}
async function toGrid(page) {
  await page.click('#action');await sim(page,2);
  await page.click('#action');await sim(page);
  assert.equal((await data(page)).phase,'approach');
  await page.keyboard.down('ArrowUp');
  await sim(page,7.8);
}
async function service(page) {
  await page.evaluate(()=>VEGAS.sim(55,({race})=>race.cars[0].pit==='service'));
  const {c}=await data(page);
  assert.equal(c.pit,'service');assert(c.change&&c.v===0&&c.stint>180&&c.stint<240);
}
// Inspect what is actually drawn on the shared WebGL texture, including
// the background pixel of each row. Do not use a second standings model.
async function observeTower(page) {
  await page.evaluate(()=>{
    const ctx=document.querySelector('#towerScreen').getContext('2d');
    const draw=ctx.fillText.bind(ctx);
    ctx.fillText=(s,x,y,...args)=>{
      if(s==='VEGAS 24')window.labels=[];
      if(y>115)window.labels.push({s,y});
      draw(s,x,y,...args);
    };
  });
}
async function checkTower(page) {
  const rows=await page.evaluate(()=>{
    const ctx=document.querySelector('#towerScreen').getContext('2d');
    return window.labels.filter(({s})=>/^P\d+$/.test(s)).map(({y})=>({
      labels:window.labels.filter(a=>a.y===y).map(a=>a.s),
      gold:ctx.getImageData(12,y,1,1).data[0]===255
    }));
  });
  const {race,id}=await data(page);
  assert.equal(rows.length,12);
  for(const [i,car] of order(race).entries()){
    const {labels,gold}=rows[i];
    assert.deepEqual(labels.slice(0,2),['P'+(i+1),'#'+car.number]);
    assert.equal(gold,car.id===id);
    if(car.human)assert.equal(labels[2],car.name);
    assert(labels[2]&&/^(LEADER|OUT|\+\d)/.test(labels[3]));
  }
}
async function directStart(page) {
  await page.click('#start');await sim(page,.1);
  await page.click('#goGrid');await sim(page,3.2);
  assert.equal((await data(page)).phase,'race');
}
// Capture the original draw buffer before contact, not a damage counter.
async function rememberBody(page,id) {
  await page.evaluate(id=>{
    const {shell,paint}=VEGAS.model(id).userData;
    const body=shell.children.find(m=>m.material===paint);
    window.originalBody={body,positions:body.geometry.attributes.position.array.slice()};
  },id);
}
async function checkDent(page,id) {
  const result=await page.evaluate(id=>{
    const {shell,frontLip,spoiler,wheels}=VEGAS.model(id).userData;
    const {side,end}=VEGAS.state.race.cars[id].crash.impact;
    const {body,positions}=window.originalBody;
    const p=body.geometry.attributes.position.array;
    let moved=0,opposite=0;
    for(let i=0;i<p.length;i+=3){
      if(Math.hypot(p[i]-positions[i],p[i+1]-positions[i+1],p[i+2]-positions[i+2])>.08){
        moved++;
        if(positions[i]*side<-.6&&positions[i+2]*end<-.6)opposite++;
      }
    }
    const part=end>0?spoiler:frontLip;
    const tire=wheels.find(w=>w.position.x*side>0&&w.position.z*end>0);
    return {moved,opposite,visible:body.visible&&shell.visible&&body.parent===shell,
      detached:part.visible&&part.parent?.visible&&part.parent!==shell,tilted:Math.abs(tire.rotation.z)>.4};
  },id);
  assert(result.visible&&result.moved>30&&!result.opposite&&result.detached&&result.tilted,JSON.stringify(result));
}
async function damageScenes(page){
  // Arrange closing speeds, then use the normal collision and wall code.
  for(const city of [false,true]){
    if(city)await page.click('#tracks button:last-child');
    await directStart(page);
    await rememberBody(page,1);
    await page.evaluate(()=>{
      const [me,other]=VEGAS.state.race.cars;
      Object.assign(me,{dist:100,lane:2,v:84});
      Object.assign(other,{dist:105,lane:2.35,v:43});
    });
    await page.keyboard.down('ArrowUp');
    await sim(page,.19);
    const {race,c}=await data(page),ai=race.cars[1];
    assert(ai.dnf===1&&ai.spin&&!c.dnf&&race.yellow.id===1);
    assert.equal(await page.$eval('#message',el=>el.textContent),'YOU CRASHED #'+ai.number+'!');
    if(!city)await shot(page,'damage-player-hit');
    await page.keyboard.up('ArrowUp');
    await sim(page,2.5);
    await checkDent(page,1);
    assert.match(await page.$eval('#callout',el=>el.textContent),/Driver is OK!/);
    await sim(page,5.5);
    assert(await page.evaluate(()=>VEGAS.responder(1).bits.visible&&!VEGAS.model(1).visible));
    if(!city) {
      // Another real rear hit, this time on the back straight with a seed
      // that launches the AI toward the infield. Track centre is X = -165.
      await page.evaluate(seed=>{
        const r=VEGAS.state.race;
        r.seed=seed;
        Object.assign(r.cars[0],{dist:1000,lane:-1.5,v:82,side:0});
        Object.assign(r.cars[2],{dist:1005,lane:-2,v:45});
        VEGAS.sim(2.7);
      },grid([{}],false,1,false,234).seed);
      const {race,c}=await data(page),other=race.cars[2];
      assert(!c.dnf&&other.dnf&&other.crash.flight&&other.crash.impact.by===0);
      assert(await page.evaluate(()=>VEGAS.model(2).visible&&VEGAS.model(2).position.y>20));
      await sim(page,1.8);
      const [x,y]=await page.evaluate(()=>VEGAS.model(2).position.toArray());
      assert(x>-130&&x<-90&&y<.06);
      await sim(page,3.5);
    }
    await rememberBody(page,0);
    await page.evaluate((city,seed,edge)=>{
      const r=VEGAS.state.race;
      r.seed=seed;
      Object.assign(r.cars[0],{dist:city?34:122,lane:edge-.005,side:8,heading:.1,v:72});
      VEGAS.sim(1/60);
    },city,grid([{}],false,1,city,city?234:9321).seed,(city?street:oval).high);
    const wall=(await data(page)).c;
    assert(wall.dnf&&wall.crash.wall===(city?street:oval).high);
    assert.match(await page.$eval('#message',el=>el.textContent),/Driver is OK!/);
    if(city) {
      assert(wall.crash.flight);
      const position=()=>page.evaluate(()=>VEGAS.model(0).position.toArray());
      await sim(page,.4);
      assert(await page.evaluate(()=>{
        const {actor,chute,flash}=VEGAS.responder(0);
        return actor.visible&&chute.visible&&flash.visible&&!VEGAS.model(0).userData.helm.visible;
      }));
      await sim(page,1.54);
      const [x,y]=await position();
      assert(x>street.high+1.5&&y>15);
      await shot(page,'damage-city-flight');
      await sim(page,1.68);
      const [lx,ly,lz]=await position();
      assert(lx>street.high+10&&ly<.06&&Math.abs(lz+58)<.1);
      assert(await page.evaluate(()=>{
        const {flash,smoke}=VEGAS.responder(0);
        return flash.visible&&smoke.visible&&flash.parent.scale.x<1&&
          flash.parent.position.distanceTo(VEGAS.model(0).position)<.01;
      }));
      await sim(page,.86);
      assert.deepEqual(await position(),[lx,ly,lz]);
    } else {
      assert.equal(wall.crash.kind,'contact');
      await sim(page,2.17);
      await checkDent(page,0);
      await shot(page,'damage-crumpled');
    }
    await page.click('#menu');await page.click('#reset');await sim(page);
  }
  await page.click('#tracks button:first-child');await sim(page);
  console.log('ok · both AI retirements and safe drivers, mesh dents, loose parts, city flight and landing in WebGL');
}
try {
  await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('server exited');})]);
  browser=await puppeteer.launch({executablePath:chrome,headless:true,args:[
    '--no-sandbox','--enable-webgl','--enable-unsafe-swiftshader','--ignore-gpu-blocklist',
    '--disable-background-networking','--disable-background-timer-throttling',
    '--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows'
  ]});
  const page=await open(browser);
  await page.click('#age6-yes');
  await sim(page);
  await observeTower(page);
  assert.equal(await page.$eval('#driverName',el=>el.value),'WESTON');
  assert(await page.evaluate(()=>VEGAS.stats.triangles>1000&&document.querySelector('#road').width>0));
  await shot(page,'garage');
  await damageScenes(page);
  await launch(page);
  const initial=await data(page);
  assert(initial.c.color==='#ec1525'&&initial.c.number===11&&!initial.c.gt);
  assert.equal(initial.race.cars.filter(c=>!c.human).length,11);
  assert.equal(initial.race.level,1);
  await van(page);await toGrid(page);
  await checkTower(page);
  assert.match(await page.$eval('#board .me',el=>el.textContent),/WESTON/);
  assert(await page.$eval('#swap',el=>el.hidden));
  await sim(page,10);
  const bank=await data(page);
  assert(oval.bend(bank.c.dist)>.9&&bank.c.v>60);
  await shot(page,'banking');
  if(process.env.VEGAS_CARD)await page.screenshot({path:path.join(root,'og/vegas-24.jpg'),quality:86});
  await page.evaluate(()=>VEGAS.sim(10,s=>s.race.elapsed>=15.6));
  assert.equal(await page.$eval('#speed',el=>el.textContent),'200');
  await shot(page,'tune-200-mph');
  await page.evaluate(d=>VEGAS.sim(18,s=>s.race.cars[0].dist>=d),oval.length-87);
  await checkTower(page);
  await shot(page,'tune-oval-tower');
  await page.click('#board');
  assert(!(await page.$eval('#tower',el=>el.hidden)));
  await shot(page,'tune-tower-screen');
  await page.click('#tower');
  await sim(page,13);
  const first=await data(page);
  assert(first.race.cars.every(c=>c.lap>=1));
  await sim(page,80);
  assert.equal((await data(page)).c.lap,4);
  await sim(page,36);
  const done=await data(page);
  assert(done.phase==='results'&&done.c.lap===5&&done.c.best>0);
  assert(await page.evaluate(()=>JSON.parse(localStorage['vegas24.best.5.1.0']).lap>0&&document.querySelector('#confetti').childElementCount>0));
  await page.keyboard.up('ArrowUp');
  console.log('ok · age gate, 12-car field, van, AI laps, 5-lap finish, podium and best record');
  await page.click('#again');await sim(page);await page.click('#modes button:last-child');
  await launch(page);await toGrid(page);
  await page.evaluate(()=>VEGAS.sim(65,({race})=>race.elapsed>=60));
  const hour=await data(page);assert(Math.abs(hour.race.elapsed-60)<.02);
  assert.match(await page.$eval('#time',el=>el.innerText),/01:00/);
  assert(hour.c.fuel<.9&&hour.c.tires<.95);
  await sim(page,120);
  assert.match(await page.$eval('#message',el=>el.innerText),/BOX THIS LAP/i);
  assert(await page.$eval('#swap',el=>el.classList.contains('due')));
  await shot(page,'tune-stint');
  await service(page);
  await page.click('#drive');assert((await data(page)).c.takeOver);
  await page.click('#changeDriver');assert(!(await data(page)).c.takeOver);
  await sim(page,3.85);
  await shot(page,'driver-swap');
  await shot(page,'tune-change-driver');
  await sim(page,5);
  const swap=await data(page);assert(swap.c.mate&&swap.c.swaps===1&&swap.c.fuel===1&&swap.c.tires===1);
  await page.keyboard.up('ArrowUp');await sim(page,26);
  assert((await data(page)).c.dist>swap.c.dist+480);
  assert.equal(await page.$eval('#driverAction',el=>el.innerText),'TAKE THE WHEEL');
  await van(page);
  await page.click('#watch');await sim(page,85);
  assert((await data(page)).race.elapsed>300);
  await page.click('#skip');await sim(page);
  assert.equal((await data(page)).c.pit,'service');
  await sim(page,6);
  const back=await data(page);
  assert(back.c.swaps===2&&!back.c.mate&&back.race.elapsed>370);
  await page.keyboard.down('ArrowUp');await sim(page,180);
  await service(page);
  await page.click('#drive');await sim(page,10);
  assert(!(await data(page)).c.mate);
  await sim(page,1000);
  const end=await data(page);
  assert(end.phase==='results'&&end.race.elapsed===1440);
  await page.keyboard.up('ArrowUp');
  console.log('ok · clock, service, AI stint, live van, skip, drive next and endurance finish');

  const ipad=await open(await browser.createBrowserContext(),url,true);
  await ipad.tap('#age6-yes');await sim(ipad);
  await ipad.tap('#modes button:last-child');
  await directStart(ipad);
  const swapBounds=await (await ipad.$('#changeDriver')).boundingBox();
  assert(swapBounds.width>=200&&swapBounds.height>=56);
  await shot(ipad,'tune-ipad');
  await ipad.tap('#changeDriver');
  await sim(ipad,8);
  const auto=await data(ipad);
  assert(auto.c.autoPit&&auto.c.box&&auto.c.v>55&&auto.c.dist>150);
  await ipad.evaluate(()=>VEGAS.sim(40,({race})=>race.cars[0].mate&&!race.cars[0].pit));
  const teammate=await data(ipad);
  assert(teammate.c.mate&&teammate.c.swaps===1&&teammate.c.stint<180);
  await sim(ipad,6);
  assert((await data(ipad)).c.dist>teammate.c.dist+300);
  assert(await ipad.evaluate(()=>VEGAS.state.phase==='race'&&VEGAS.state.follow==null));
  await shot(ipad,'tune-teammate');
  await ipad.keyboard.press('KeyC');
  assert((await data(ipad)).c.takeOver);
  await ipad.evaluate(()=>VEGAS.sim(45,({race})=>!race.cars[0].mate&&!race.cars[0].pit));
  const returned=await data(ipad);
  assert(!returned.c.mate&&returned.c.stops===2&&returned.c.swaps===2);
  await ipad.close();
  console.log('ok · one tap mid-stint, AI approaches, swaps and drives, C returns car next stop');

  await page.click('#again');await sim(page);
  await page.click('#modes button:first-child');
  await page.click('#driverName',{clickCount:3});
  await page.keyboard.type('ace-12!3456789extra');
  assert.equal(await page.$eval('#driverName',el=>el.value),'ACE123456789');
  await directStart(page);
  assert.equal((await data(page)).c.name,'ACE123456789');
  assert.match(await page.$eval('#board .me',el=>el.textContent),/ACE123456789/);
  await checkTower(page);
  await page.keyboard.down('ArrowUp');await page.keyboard.down('ArrowLeft');
  await page.evaluate(()=>VEGAS.sim(8,s=>s.race.cars[0].dnf));
  await sim(page,.38);
  const wall=await data(page);
  assert(wall.c.dnf&&wall.c.spin&&wall.c.crash.wall===oval.low);
  assert.match(await page.$eval('#message',el=>el.textContent),/OUT OF THE RACE - Driver is OK!/);
  await shot(page,'tune-oval-crash');
  await page.keyboard.up('ArrowUp');await page.keyboard.up('ArrowLeft');
  await sim(page,7);await page.click('#skipRace');await sim(page);
  await page.click('#again');await sim(page);
  await page.click('#driverName',{clickCount:3});await page.keyboard.press('Backspace');
  await page.click('#tracks button:last-child');
  assert.equal(await page.$eval('#driverName',el=>el.value),'WESTON');
  await directStart(page);
  await page.keyboard.down('ArrowUp');await sim(page,1.55);
  await shot(page,'tune-street-tower');
  await sim(page,.99);
  assert.equal(await page.$eval('#speed',el=>el.textContent),'200');
  await checkTower(page);
  await shot(page,'tune-street-200-mph');
  await page.keyboard.down('ArrowLeft');
  await page.evaluate(()=>VEGAS.sim(5,s=>s.race.cars[0].dnf));
  await sim(page,1.28);
  const streetWall=await data(page);
  assert(streetWall.c.dnf&&streetWall.c.crash.wall===street.low);
  assert.match(await page.$eval('#message',el=>el.textContent),/Driver is OK!/);
  await shot(page,'tune-barrier-crash');
  await page.keyboard.up('ArrowLeft');await page.keyboard.up('ArrowUp');
  await sim(page,7);await page.click('#skipRace');await sim(page);
  await page.click('#again');await sim(page);await page.click('#tracks button:first-child');
  console.log('ok · garage name, highlighted 12-row towers, 200 mph HUD and real barrier crashes on both tracks');
  await page.click('#together');await page.click('#create');
  await page.waitForFunction(()=>document.querySelector('#roomStatus').innerText.startsWith('ROOM '));
  const code=await page.$eval('#roomStatus',el=>el.textContent.split(' ')[1]);
  const guest=await open(await browser.createBrowserContext(),url+'&room='+code,true);
  const roomCount=async()=> (await (await fetch(base+'/api/play/room/'+code)).json()).players;
  assert.equal(await roomCount(),1);
  await guest.tap('#age6-yes');
  await observeTower(guest);
  await page.waitForFunction(()=>!document.querySelector('#start').disabled);
  assert.equal(await roomCount(),2);
  const extra=new WebSocket('ws://127.0.0.1:'+PORT+'/play');
  try {
    await once(extra,'message'); // welcome
    extra.send(JSON.stringify({t:'join',game:'vegas-24',code}));
    const [response]=await once(extra,'message');
    assert.equal(JSON.parse(response).t,'error');
    assert.equal(await roomCount(),2);
  } finally { extra.close(); }
  await guest.select('#team','1');
  await guest.click('#driverName',{clickCount:3});await guest.keyboard.type('star27');
  await guest.tap('#classes button:last-child');
  await guest.$eval('#number',el=>{el.value='27';el.dispatchEvent(new Event('input'));});
  await guest.tap('#quality');await guest.tap('#quality');
  await launch(guest);
  await toGrid(guest);await guest.keyboard.up('ArrowUp');
  await launch(page);await toGrid(page);await sim(page,4);
  await guest.waitForFunction(()=>VEGAS.state.phase==='race');
  await sim(guest);
  const b=await data(guest);
  assert(b.id===1&&b.c.number===27&&b.c.team===1&&b.c.gt&&b.c.name==='STAR27');
  assert.equal((await data(page)).race.cars[1].name,b.c.name);
  await checkTower(guest);
  assert.equal(b.race.cars.filter(c=>!c.human).length,10);
  const button=await guest.$('[data-key=ArrowUp]');
  const bounds=await button.boundingBox();
  assert(bounds&&bounds.width>44);
  await guest.touchscreen.touchStart(bounds.x+20,bounds.y+20);
  await page.waitForFunction(()=>VEGAS.friendInput?.gas);
  await sim(page,8);
  const host=await data(page);
  await guest.waitForFunction(t=>VEGAS.state.race.elapsed===t,{},host.race.elapsed);
  const synced=await data(guest);
  assert(synced.c.v>45&&synced.c.dist===host.race.cars[1].dist);
  assert(synced.race.cars[0].dist===host.c.dist&&synced.race.cars[8].dist===host.race.cars[8].dist);
  await guest.touchscreen.touchEnd();
  await page.waitForFunction(()=>!VEGAS.friendInput?.gas);
  const left=await (await guest.$('[data-key=ArrowLeft]')).boundingBox();
  await guest.touchscreen.touchStart(left.x+24,left.y+24);
  await page.waitForFunction(()=>VEGAS.friendInput?.steer===-1);
  await sim(page,.35);
  assert((await data(page)).race.cars[1].lane<synced.c.lane);
  await guest.touchscreen.touchEnd();
  await guest.keyboard.down('ArrowUp');
  await page.waitForFunction(()=>VEGAS.friendInput?.gas&&VEGAS.friendInput.steer===0);
  await sim(page,160);
  await guest.waitForFunction(()=>VEGAS.state.phase==='results');
  assert.deepEqual((await data(guest)).race.cars.map(c=>c.finish),(await data(page)).race.cars.map(c=>c.finish));
  console.log('ok · age-gated two-seat room, tablet throttle and steering, shared field and finish');
  await guest.close();
  await page.click('#again');await sim(page);
  await page.click('#tracks button:last-child');await page.click('#modes button:last-child');
  await sim(page);
  await shot(page,'street-garage');
  await launch(page);await toGrid(page);await sim(page,4.05);
  const race=await data(page);
  assert(race.race.street&&race.race.laps===70&&race.race.cars.every(c=>c.rocket));
  assert(race.c.number===11&&race.c.color==='#ec1525');
  await shot(page,'street-night');
  const force=(kind,id=0)=>page.evaluate((kind,id)=>VEGAS.force(kind,id),kind,id);
  const message=()=>page.$eval('#message',el=>el.textContent);
  await force('puncture');await sim(page,.15);
  assert.match(await message(),/tire vibration!/i);
  await sim(page,2.16);
  assert.match(await message(),/TIRE POPPED!/);
  await shot(page,'street-tire-popped');
  await sim(page,.97);
  assert.match(await message(),/OUT OF THE RACE - Driver is OK!/);
  const crash=await data(page);
  assert(crash.c.dnf===1&&crash.c.v===0&&Math.abs(crash.c.lane)===street.high);
  await sim(page,5.7);
  assert.equal(await page.evaluate(()=>VEGAS.state.follow),order((await data(page)).race)[0].id);
  await page.click('#skipRace');await sim(page);
  assert.equal((await data(page)).phase,'results');
  assert.match(await page.$eval('#finish',el=>el.textContent),/DNF · Lap 1/);
  assert.match(await page.$eval('#resultTitle',el=>el.textContent),/Good try! Next race!/);
  assert.equal(await page.$$eval('#classification span',els=>els.length),12);
  await page.keyboard.up('ArrowUp');
  console.log('ok · vibration, pop, wall, driver OK, spectator leader, skip and DNF');

  await page.click('#again');await sim(page);
  await page.click('#modes button:first-child');
  await launch(page);await toGrid(page);await sim(page,5.1);
  assert.equal((await data(page)).race.laps,5);
  await force('explosion');await sim(page,1.7);
  assert.match(await message(),/Driver is OK!/);
  assert.equal((await data(page)).c.crash.kind,'explosion');
  await shot(page,'street-explosion');
  await sim(page,6);await page.click('#skipRace');await sim(page);
  await page.keyboard.up('ArrowUp');
  await page.click('#again');await sim(page);
  await page.click('#tracks button:first-child');
  await launch(page);await toGrid(page);await sim(page,7);
  await force('contact',4);await sim(page,1.7);
  const caution=await data(page);
  assert(caution.race.cars[4].dnf&&caution.race.yellow.id===4&&!caution.race.street);
  assert.match(await page.$eval('#callout',el=>el.textContent),/Driver is OK!/);
  await sim(page,151);
  assert.equal((await data(page)).phase,'results');
  assert.match(await page.$eval('#classification',el=>el.textContent),/DNF L1/);
  await page.keyboard.up('ArrowUp');
  console.log('ok · explosion and oval AI crash, yellow zone and AI DNF');
  await page.click('#again');await sim(page);
  await page.click('#tracks button:last-child');await page.click('#modes button:last-child');
  await launch(page);await toGrid(page);await sim(page,2.91);
  if(process.env.VEGAS_PERF){
    for(const quality of ['High','Medium']) {
      await page.keyboard.down('ArrowUp');
      const stats=await page.evaluate(async()=>{
        const times=[];
        for(let i=0;i<125;i++){
          const now=await new Promise(requestAnimationFrame);
          if(i>3)times.push(now);
          VEGAS.sim(1/60);
        }
        return {fps:Math.round(120000/(times.at(-1)-times[0])),calls:VEGAS.stats.calls,triangles:VEGAS.stats.triangles};
      });
      console.log('render sample ·',quality,stats);
      await page.click('#menu');await page.click('#quality2');await page.click('#resume');
    }
    await page.keyboard.up('ArrowUp');await page.keyboard.down('ArrowUp');
  }
  // Exercise a complete 70-lap UI run, using only the keyboard handlers
  // for gas, steering and braking. Stop the clock to inspect tire service.
  const driveStreet=untilPit=>page.evaluate(async untilPit=>{
    const {street}=await import('/games/vegas-24-street.js');
    const input=new Set();
    function key(code,down){
      if(input.has(code)===down)return;
      dispatchEvent(new KeyboardEvent(down?'keydown':'keyup',{code}));
      if(down)input.add(code);else input.delete(code);
    }
    let n=0;
    VEGAS.sim(1100,({race:r})=>{
      const c=r.cars[0];
      if(n++%6===0){
        const aim=c.lane+c.side*.16;
        const turn=Math.abs(aim)>4?-Math.sign(aim):-Math.sign(street.at(c.dist+5).k);
        key('ArrowLeft',turn<0);
        key('ArrowRight',turn>0);
        key('ArrowDown',r.warning?.id===0);
      }
      return r.done||untilPit&&c.pit==='service';
    });
    for(const code of input)key(code,false);
  },untilPit);
  await driveStreet(true);
  const pit=await data(page);
  assert(pit.c.pit==='service'&&pit.c.lap===34&&!pit.c.change&&pit.c.v===0);
  assert.equal(await page.$eval('#stop',el=>el.hidden),false);
  await driveStreet(false);
  const finished=await data(page);
  assert(finished.phase==='results'&&finished.c.lap===70&&finished.c.stops===1);
  assert(Math.abs(finished.c.finish-1800)<50);
  assert.equal(await page.$$eval('#classification span',els=>els.filter(e=>e.textContent.includes('DNF')).length),finished.race.incidents);
  console.log('ok · headless 70-lap keyboard race, tire service and finish in',finished.c.finish.toFixed(1),'s');
  await page.keyboard.up('ArrowUp');
  await page.click('#again');await sim(page);
  await page.click('#tracks button:first-child');await page.click('#modes button:first-child');
  // Two real clients switch tracks with the host. The host can retire and
  // open results without skipping a second driver's live race.
  await page.click('#together');await page.click('#create');
  await page.waitForFunction(()=>document.querySelector('#roomStatus').innerText.startsWith('ROOM '));
  const next=await page.$eval('#roomStatus',el=>el.textContent.split(' ')[1]);
  const tablet=await open(await browser.createBrowserContext(),url+'&room='+next,true);
  await tablet.tap('#age6-yes');
  await page.waitForFunction(()=>!document.querySelector('#start').disabled);
  await page.click('#tracks button:last-child');
  await tablet.waitForFunction(()=>document.querySelector('#tracks button:last-child').getAttribute('aria-pressed')==='true');
  await launch(tablet);await toGrid(tablet);
  await launch(page);await toGrid(page);await sim(page,3.4);
  await tablet.waitForFunction(()=>VEGAS.state.phase==='race');
  await sim(tablet);
  assert((await data(tablet)).race.cars.every(c=>c.rocket));
  // Stop on the straight during the host's yellow. Holding gas with no
  // steering through the first bend is now a guaranteed retirement.
  await tablet.keyboard.down('ArrowDown');
  await page.waitForFunction(()=>VEGAS.friendInput?.brake);
  await force('explosion');await sim(page,2);
  const impact=await data(page);
  await tablet.waitForFunction(t=>VEGAS.state.race.elapsed===t,{},impact.race.elapsed);
  assert.deepEqual((await data(tablet)).race.cars[0].crash,impact.c.crash);
  await sim(tablet);
  assert.match(await tablet.$eval('#callout',el=>el.textContent),/Driver is OK!/);
  await sim(page,6);await page.click('#skipRace');await sim(page);
  assert(await page.evaluate(()=>VEGAS.state.live&&VEGAS.state.phase==='results'));
  await tablet.keyboard.up('ArrowDown');
  await page.waitForFunction(()=>VEGAS.friendInput?.gas&&!VEGAS.friendInput.brake);
  const before=await data(tablet);
  await sim(page,2);
  await tablet.waitForFunction(t=>VEGAS.state.race.elapsed>t,{},before.race.elapsed+1);
  const after=await data(tablet);
  assert(!after.c.dnf&&after.c.dist>before.c.dist+50&&after.phase==='race');
  await sim(page,205);
  await tablet.waitForFunction(()=>VEGAS.state.phase==='results');
  const shared=await data(tablet);
  assert.equal(shared.race.cars[0].dnf,1);
  assert.deepEqual(shared.race.cars,(await data(page)).race.cars);
  console.log('ok · street host retires, guest keeps driving, identical DNF standings');
  assert.deepEqual(errors,[]);
  console.log('Vegas 24 e2e passed · no console errors');
} finally {
  if(errors.length)console.error(errors);
  if(browser)await browser.close();
  server.kill('SIGTERM');
}
