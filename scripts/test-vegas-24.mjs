#!/usr/bin/env node
// Exercise UI, real WebGL and two WebSocket clients. ?test only replaces the
// animation clock. No teleports, forced laps, edited fuel or fake peers.
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {once} from 'node:events';
import {WebSocket} from 'ws';
import fs from 'node:fs';
import path from 'node:path';
import {grid,step,order,STEP,END,HOUR} from '../games/vegas-24-kit.js';
import {oval} from '../games/vegas-24-oval.js';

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
if(shots)fs.mkdirSync(shots,{recursive:true});
async function shot(page,name) {
  if(shots)await page.screenshot({path:path.join(shots,name+'.png')});
}

function strategyChecks() {
  const pace=[];
  for(const level of [0,1,2]){
    const r=grid([{number:11}],false,level);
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
  const race=grid([{number:11}],true);
  const c=race.cars[0];
  for(let i=1;i<=END/STEP;i++) {
    step(race,[{gas:true}],oval);
    if(c.pit&&c.dist-c.pitLine>=oval.pit.start)assert(c.v<=oval.pit.limit+.01);
    if(i===60/STEP)assert(Math.abs(race.elapsed/HOUR-1)<.0001);
    if(i<END/STEP)assert(!race.done);
  }
  assert(race.done&&race.elapsed===1440&&c.swaps>=5&&race.cars.every(o=>o.lap>30));
  console.log('ok · full 24 minutes, speed limiter and repeated driver changes');
}
strategyChecks();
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
  assert(await page.evaluate(()=>VEGAS.stats.triangles>1000&&document.querySelector('#road').width>0));
  await shot(page,'garage');
  await launch(page);
  const initial=await data(page);
  assert(initial.c.color==='#ec1525'&&initial.c.number===11&&!initial.c.gt);
  assert.equal(initial.race.cars.filter(c=>!c.human).length,11);
  assert.equal(initial.race.level,1);
  await van(page);await toGrid(page);
  await sim(page,10);
  const bank=await data(page);
  assert(oval.bend(bank.c.dist)>.9&&bank.c.v>60);
  await shot(page,'banking');
  if(process.env.VEGAS_CARD)await page.screenshot({path:path.join(root,'og/vegas-24.jpg'),quality:86});
  await sim(page,32);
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
  await service(page);
  await sim(page,3.85);
  await shot(page,'driver-swap');
  await sim(page,5);
  const swap=await data(page);assert(swap.c.mate&&swap.c.swaps===1&&swap.c.fuel===1&&swap.c.tires===1);
  await page.keyboard.up('ArrowUp');await sim(page,26);
  assert((await data(page)).c.dist>swap.c.dist+480);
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

  await page.click('#again');await sim(page);
  await page.click('#modes button:first-child');
  await page.click('#together');await page.click('#create');
  await page.waitForFunction(()=>document.querySelector('#roomStatus').innerText.startsWith('ROOM '));
  const code=await page.$eval('#roomStatus',el=>el.textContent.split(' ')[1]);
  const guest=await open(await browser.createBrowserContext(),url+'&room='+code,true);
  const roomCount=async()=> (await (await fetch(base+'/api/play/room/'+code)).json()).players;
  assert.equal(await roomCount(),1);
  await guest.tap('#age6-yes');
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
  await guest.tap('#classes button:last-child');
  await guest.$eval('#number',el=>{el.value='27';el.dispatchEvent(new Event('input'));});
  await guest.tap('#quality');await guest.tap('#quality');
  await launch(guest);
  await toGrid(guest);await guest.keyboard.up('ArrowUp');
  await launch(page);await toGrid(page);await sim(page,4);
  await guest.waitForFunction(()=>VEGAS.state.phase==='race');
  await sim(guest);
  const b=await data(guest);
  assert(b.id===1&&b.c.number===27&&b.c.team===1&&b.c.gt);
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
  assert.deepEqual(errors,[]);
  console.log('Vegas 24 e2e passed · no console errors');
} finally {
  if(errors.length)console.error(errors);
  if(browser)await browser.close();
  server.kill('SIGTERM');
}
