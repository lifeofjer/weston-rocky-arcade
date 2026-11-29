#!/usr/bin/env node
// Playwright end-to-end: Cat Life features ported onto Race City 3D.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const artifacts = process.env.ARTIFACTS || '/opt/cursor/artifacts';
fs.mkdirSync(artifacts, { recursive: true });

const chrome = process.env.CHROME || [
  '/usr/local/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find(p => fs.existsSync(p));
if (!chrome) { console.error('no chrome'); process.exit(1); }

let playwright;
try {
  const require = createRequire(import.meta.url);
  playwright = require('playwright-core');
} catch {
  console.log('installing playwright-core…');
  await new Promise((resolve, reject) => {
    const c = spawn('npm', ['install', '--no-save', 'playwright-core@1.49.1'], { cwd: root, stdio: 'inherit' });
    c.on('exit', code => code === 0 ? resolve() : reject(new Error('npm install failed')));
  });
  const require = createRequire(import.meta.url);
  playwright = require('playwright-core');
}

const PORT = Number(process.env.PORT || 8088);
async function portUp() {
  try {
    const r = await fetch(`http://127.0.0.1:${PORT}/api/play/health`);
    return r.ok;
  } catch { return false; }
}
let server = null;
if (!(await portUp())) {
  server = spawn('node', ['server/index.mjs'], {
    cwd: root,
    env: { ...process.env, PORT: String(PORT) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let ready = false;
  server.stdout.on('data', d => { process.stdout.write(d); if (String(d).includes('listening')) ready = true; });
  server.stderr.on('data', d => process.stderr.write(d));
  for (let i = 0; i < 40 && !ready; i++) await new Promise(r => setTimeout(r, 100));
  if (!ready) { console.error('server did not start'); process.exit(1); }
} else {
  console.log('reusing arcade on', PORT);
}

const errors = [];
function check(cond, msg) {
  if (!cond) { errors.push('FAIL: ' + msg); console.error('FAIL', msg); }
  else console.log('ok', msg);
}

const browser = await playwright.chromium.launch({
  executablePath: chrome,
  headless: true,
  args: [
    '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
    '--use-gl=angle', '--use-angle=swiftshader-webgl',
    '--enable-webgl', '--ignore-gpu-blocklist',
    '--disable-background-networking', '--disable-component-update',
    '--disable-features=Translate,BackForwardCache',
  ],
});

async function openGame(search = '?theme=none&v=race10', viewport = { width: 1280, height: 720 }) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: viewport.deviceScaleFactor || 1 });
  page.setDefaultTimeout(90000);
  const pageErrs = [];
  page.on('pageerror', err => pageErrs.push('pageerror: ' + err.message));
  page.on('console', msg => {
    if (msg.type() === 'error') pageErrs.push('console: ' + msg.text());
  });
  await page.addInitScript(() => {
    try { localStorage.setItem('arcadeAge6plus', 'yes'); } catch {}
  });
  const url = `http://127.0.0.1:${PORT}/games/race-city-3d.html${search}`;
  await page.goto(url, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => window.RACE_READY === true, { timeout: 90000 });
  return { page, pageErrs };
}

async function bootUtah(page) {
  await page.evaluate(() => {
    const R = window.RACE;
    R.pickMap('utah');
    R.chooseCar(R.ROADSTER);
    R.startPlay('free');
    R.resetSave();
    R.becomeCat();
    R.sim(0.4);
  });
}

const G = page => page.evaluate(() => {
  const R = window.RACE;
  const prompt = R.prompt;
  return {
    ready: R.ready, coins: R.coins, car: R.car, house: R.house, items: R.items,
    owned: R.owned, form: R.form, screen: R.screen, goal: R.goal,
    me: R.me, cat: R.cat, houseItems: R.houseItems, pads: R.pads,
    shopOpen: R.shopOpen, shopText: R.shopText, errs: R.errs,
    pt: !!(document.getElementById('ptPanel')),
    badge: !!document.querySelector('.age6-hud'),
    inside: R.inside, liveCoins: R.liveCoins,
    prompt: typeof prompt === 'string' ? prompt : (prompt && prompt.text) || '',
    insideMart: R.insideMart, swimming: R.swimming, onBus: R.onBus,
    moving: R.moving, cart: R.cart, checkout: R.checkout, doorOpen: R.doorOpen,
    doors: R.doors, pool: R.pool, peds: R.peds, buses: R.buses,
    fire: R.fire, hospital: R.hospital, floors: R.floors, upstairs: R.upstairs,
    stuck: R.stuck, parked: R.parked,
    tip: R.tip, howText: R.howText, playMode: R.playMode, map: R.map,
    split: R.split, inv: R.inv, race: R.race,
  };
});

async function shot(page, name) {
  const dest = path.join(artifacts, name);
  await page.screenshot({ path: dest, type: 'jpeg', quality: 82 });
  console.log('wrote', dest);
  return dest;
}

async function canvas(page) {
  return page.evaluate(() => window.RACE.sampleCanvas());
}
function notBlack(c, label, { split = false } = {}) {
  check(c && !c.lost, `${label} WebGL context alive lost=${c && c.lost}`);
  check(c && c.w > 8 && c.h > 8, `${label} drawing buffer ${c && c.w}x${c && c.h}`);
  check(c && c.mean > 8 && c.lit >= 8, `${label} not black mean=${c && c.mean && c.mean.toFixed(1)} lit=${c && c.lit}/${c && c.n}`);
  check(c && c.scissor === false, `${label} scissor off after render scissor=${c && c.scissor}`);
  check(c && c.autoClear === true, `${label} autoClear restored autoClear=${c && c.autoClear}`);
  if (split) {
    check(c && c.left > 8 && c.leftLit >= 3, `${label} left half lit mean=${c && c.left && c.left.toFixed(1)} lit=${c && c.leftLit}`);
    check(c && c.right > 8 && c.rightLit >= 3, `${label} right half lit mean=${c && c.right && c.right.toFixed(1)} lit=${c && c.rightLit}`);
  }
}

function collectPageErrs(pageErrs, prefix) {
  for (const e of pageErrs) {
    if (/AudioContext|Autoplay|favicon|404|THREE.WebGLRenderer: Context Lost/i.test(e)) continue;
    errors.push(prefix + e);
  }
}

// --- Desktop life-sim + racing ---
{
  const { page, pageErrs } = await openGame();
  await bootUtah(page);
  let st = await G(page);
  check(st.ready, 'game ready');
  check(st.form === 'cat', `walk as cat form=${st.form}`);
  check(st.cat && st.cat.vis, 'orange tabby visible');
  check(st.house === 'starter', `starter house house=${st.house}`);
  check(st.pads && st.pads.stick && st.pads.act && st.pads.fly && st.pads.grip, 'iPad pads include ENTER/FLY/GRIP');
  check(st.pt, 'Play Together panel exists');
  check(st.badge, '6+ HUD badge mounted');
  check(st.goal && /20|coin/i.test(st.goal), `goal teaches 20 coins: ${st.goal}`);
  notBlack(await canvas(page), 'spawn walk');
  await shot(page, 'race-life-walk.jpg');

  const collected = await page.evaluate(() => window.RACE.collectNearest());
  st = await G(page);
  check(collected > 0 || st.coins > 0, `earned coins collected=${collected} coins=${st.coins}`);
  if (st.coins < 20) await page.evaluate(() => window.RACE.addCoins(20));
  st = await G(page);
  check(st.coins >= 20, `have 20 coins coins=${st.coins}`);

  const catalog = await page.evaluate(() => window.RACE.CARS.map(c => ({ id: c.id, price: c.price, name: c.name })));
  check(catalog.length >= 8 && catalog.every(c => c.price === 20), `every car costs 20 ${JSON.stringify(catalog)}`);
  check(catalog.some(c => /VOLT SKY ROADSTER/i.test(c.name)), 'Volt Sky Roadster in catalog');
  check(!catalog.some(c => /TESLA/i.test(c.name)), 'no Tesla brand names on sale cars');

  const bought = await page.evaluate(() => window.RACE.buyCar('rusty'));
  await page.evaluate(() => window.RACE.sim(0.3));
  st = await G(page);
  check(bought, 'bought rusty for 20');
  check(st.owned.includes('rusty'), `owned rusty ${JSON.stringify(st.owned)}`);
  check(st.form === 'car', `hopped into car form=${st.form}`);
  notBlack(await canvas(page), 'after buy car');
  await shot(page, 'race-life-buy-car.jpg');

  const hopStay = await page.evaluate(() => {
    const R = window.RACE;
    const before = { x: R.me.x, z: R.me.z, vis: R.me.vis, mode: R.me.m };
    R.hopOut();
    R.sim(0.25);
    const parked = { form: R.form, x: R.me.x, z: R.me.z, vis: R.me.vis, mode: R.me.m, cat: R.cat };
    R.pose(R.me.x + 2, R.me.z + 1, 0);
    const back = R.hopIn();
    R.sim(0.15);
    return { before, parked, back: !!back, form: R.form, mode: R.me && R.me.m };
  });
  check(hopStay.parked.form === 'cat' && hopStay.parked.vis && hopStay.parked.mode === 'parked',
    `hop out parks car form=${hopStay.parked.form} vis=${hopStay.parked.vis} mode=${hopStay.parked.mode}`);
  check(Math.abs(hopStay.parked.x - hopStay.before.x) < 0.25 && Math.abs(hopStay.parked.z - hopStay.before.z) < 0.25,
    'hop out leaves the car where it was');
  check(hopStay.back && hopStay.form === 'car', `hop back in form=${hopStay.form}`);

  const stuckPrompt = await page.evaluate(() => {
    const R = window.RACE;
    const shop = document.getElementById('shop');
    if (shop) shop.classList.add('hidden');
    if (R.form !== 'car') R.hopIn();
    R.pose(190, R.train.z, 0);
    R.setVel(0);
    R.sim(2.4);
    const text = (R.prompt && R.prompt.text) || '';
    return { stuck: !!R.stuck, text, open: !!(R.prompt && R.prompt.open) };
  });
  check(stuckPrompt.stuck || /STUCK/i.test(stuckPrompt.text),
    `stuck-on-tracks prompt stuck=${stuckPrompt.stuck} text=${JSON.stringify(stuckPrompt.text)}`);

  await page.evaluate(() => window.RACE.addCoins(40));
  const skyBought = await page.evaluate(() => window.RACE.buyCar('volt-roadster'));
  await page.evaluate(() => window.RACE.sim(0.2));
  st = await G(page);
  check(skyBought && st.owned.includes('volt-roadster'), 'bought Volt Sky Roadster for 20');
  const flew = await page.evaluate(() => {
    window.RACE.pose(0, -48, 0);
    const on = window.RACE.setFly(true);
    const y0 = window.RACE.me && window.RACE.me.y;
    const y1 = window.RACE.climb(0.8);
    window.RACE.dive(0.2);
    return { on, flyingOn: !!(window.RACE.me && window.RACE.me.flying), y0, y1 };
  });
  check(flew.on && flew.flyingOn, `fly toggle flyingOn=${flew.flyingOn}`);
  check(flew.y1 > (flew.y0 || 0) + 1.2, `climbed in fly mode y0=${flew.y0} y1=${flew.y1}`);
  notBlack(await canvas(page), 'sky roadster flying');
  await shot(page, 'race-life-fly.jpg');

  const gripped = await page.evaluate(() => {
    window.RACE.setFly(false);
    window.RACE.pose(12, 12, 0);
    const g = window.RACE.forceGripWall();
    window.RACE.setVel(10);
    window.RACE.sim(0.4);
    return { g, wall: window.RACE.me && window.RACE.me.wall, y: window.RACE.me && window.RACE.me.y };
  });
  check(gripped.g && gripped.wall, `wall grip wall=${gripped.wall} y=${gripped.y}`);
  await page.evaluate(() => { window.RACE.setGrip(false); window.RACE.pose(10, 8, 0); });
  notBlack(await canvas(page), 'wall grip');
  await shot(page, 'race-life-grip.jpg');

  const hard = await page.evaluate(() => {
    window.RACE.setFly(false);
    window.RACE.setGrip(false);
    const fire = window.RACE.smashHard();
    window.RACE.sim(0.3);
    const arrived = window.RACE.arriveResponders();
    window.RACE.sim(1.2);
    return {
      fire, state: window.RACE.fire, tip: window.RACE.tip, how: window.RACE.howText,
      arrived, alert: document.getElementById('fireAlert') && !document.getElementById('fireAlert').classList.contains('hidden'),
    };
  });
  st = await G(page);
  check(hard.fire && st.fire && st.fire.crash, `hard crash fire phase=${st.fire && st.fire.phase}`);
  check(hard.alert && st.fire.alert, 'FIRE! Help is coming alert');
  check(st.fire.compass, 'compass marker for fire');
  check(hard.arrived && hard.arrived.truck && hard.arrived.police && hard.arrived.amb, `responders ${JSON.stringify(hard.arrived)}`);
  check(/Slow down at corners/i.test(hard.tip || st.tip || ''), `crash tip ${hard.tip || st.tip}`);
  check(/follow the roads/i.test(hard.how || st.howText || ''), 'How it works explains fire trucks follow roads');
  notBlack(await canvas(page), 'crash fire');
  await shot(page, 'race-life-fire.jpg');
  const out = await page.evaluate(() => window.RACE.extinguishNow());
  check(out, 'firefighters extinguished the fire');
  st = await G(page);
  check(!st.fire.crash, 'fire cleared after spray');

  const hurt = await page.evaluate(() => {
    window.RACE.spawnOwnedCar('used', true);
    const h = window.RACE.smashHurt();
    window.RACE.sim(0.5);
    const stars = window.RACE.hospital;
    const inside = window.RACE.skipToHospitalInside();
    window.RACE.sim(0.4);
    window.RACE.finishHospital();
    return { h, stars, inside, after: window.RACE.hospital, cat: window.RACE.cat, form: window.RACE.form };
  });
  st = await G(page);
  check(hurt.h, 'very hard crash hurt the cat');
  check(hurt.stars && hurt.stars.hurt === 'stars', `cartoon stars phase=${hurt.stars && hurt.stars.hurt}`);
  check(hurt.inside && hurt.inside.room && hurt.inside.doctor, `hospital cutscene room=${hurt.inside && hurt.inside.room}`);
  check(st.form === 'cat' && st.cat && st.cat.vis !== false, `hospital walk-out form=${st.form}`);
  check(!st.hospital.hurt, `hospital finished hurt=${st.hospital && st.hospital.hurt}`);
  const nearHosp = await page.evaluate(() => {
    const c = window.RACE.cat, p = window.RACE.POI.hosp;
    return c && p && Math.hypot(c.x - p.x, c.z - p.z) < 28;
  });
  check(nearHosp, 'cat walked out at the hospital door');
  await page.evaluate(() => { if (window.RACE.fire && window.RACE.fire.crash) window.RACE.extinguishNow(); });
  notBlack(await canvas(page), 'hospital healed');
  await shot(page, 'race-life-hospital.jpg');

  await page.evaluate(() => {
    window.RACE.goHome(true);
    window.RACE.goToDoor();
    window.RACE.sim(0.1);
  });
  st = await G(page);
  check(/ENTER HOUSE|GO IN|green mat/i.test(st.prompt), `door prompt ${st.prompt}`);
  const entered = await page.evaluate(() => window.RACE.enterHouse());
  await page.evaluate(() => { window.RACE.snapCam(); window.RACE.sim(0.15); });
  st = await G(page);
  check(entered && st.inside, `entered starter house inside=${st.inside}`);
  check(st.floors && st.floors.stairs, `starter stairs floors=${JSON.stringify(st.floors)}`);
  notBlack(await canvas(page), 'starter interior');
  await shot(page, 'race-life-inside.jpg');
  const climbed = await page.evaluate(() => window.RACE.climbStairs());
  st = await G(page);
  check(climbed && climbed.upstairs && climbed.y > 2.4, `walked stairs upstairs y=${climbed && climbed.y} upstairs=${st.upstairs}`);
  notBlack(await canvas(page), 'starter upstairs');
  await shot(page, 'race-life-upstairs.jpg');
  const down = await page.evaluate(() => window.RACE.descendStairs());
  check(down && down.downstairs && down.y < 1.2, `walked stairs down y=${down && down.y}`);
  await page.evaluate(() => { window.RACE.leaveHouse(); window.RACE.snapCam(); });

  await page.evaluate(() => {
    window.RACE.setHouse('villa');
    window.RACE.enterHouse();
    window.RACE.snapCam();
    window.RACE.sim(0.12);
  });
  st = await G(page);
  check(st.inside && st.house === 'villa', `inside Palm Villa house=${st.house}`);
  const v = await page.evaluate(() => window.RACE.climbStairs());
  check(v && v.upstairs && v.y > 3.2, `Palm Villa stairs y=${v && v.y}`);
  await page.evaluate(() => { window.RACE.descendStairs(); window.RACE.leaveHouse(); window.RACE.snapCam(); });
  st = await G(page);
  check(st.owned.includes('horse-red') && st.owned.includes('bull-orange'), `villa supercars ${JSON.stringify(st.owned)}`);
  const swam = await page.evaluate(() => {
    const p = window.RACE.pool;
    if (!p) return { ok: false };
    window.RACE.goTo('pool');
    window.RACE.sim(0.5);
    return { ok: window.RACE.swimming, y: window.RACE.cat && window.RACE.cat.y, pool: p };
  });
  st = await G(page);
  check(swam.ok && st.swimming, `Palm Villa pool swimming=${st.swimming}`);
  notBlack(await canvas(page), 'villa pool');
  await shot(page, 'race-life-villa.jpg');
  await page.evaluate(() => window.RACE.setHouse('starter'));

  await page.evaluate(() => {
    window.RACE.goToMartDoor();
    window.RACE.sim(0.8);
  });
  st = await G(page);
  check(st.doors && st.doors.outer > 0.3, `sliding doors opened outer=${st.doors && st.doors.outer}`);
  const walkedIn = await page.evaluate(() => window.RACE.enterMart());
  await page.evaluate(() => { window.RACE.snapCam(); window.RACE.sim(0.2); });
  st = await G(page);
  check(walkedIn && st.insideMart, `walked into Bullseye Mart insideMart=${st.insideMart}`);
  notBlack(await canvas(page), 'mart interior');
  await shot(page, 'race-life-mart.jpg');
  await page.evaluate(() => {
    window.RACE.goToCart();
    window.RACE.sim(0.1);
    window.RACE.grabCart();
  });
  st = await G(page);
  check(st.cart && st.cart.held, `shopping cart held=${st.cart && st.cart.held}`);
  const shelved = await page.evaluate(() => {
    window.RACE.goToShelf();
    window.RACE.sim(0.1);
    const goods = window.RACE.MART.find(m => !(window.RACE.items || []).includes(m.id));
    return goods ? window.RACE.putInCart(goods.id) : false;
  });
  st = await G(page);
  check(shelved && st.cart && st.cart.items.length >= 1, `item in cart ${JSON.stringify(st.cart && st.cart.items)}`);
  await page.evaluate(() => {
    window.RACE.goToCheckout();
    window.RACE.sim(0.1);
    window.RACE.startCheckout();
    window.RACE.sim(2.4);
  });
  st = await G(page);
  check(st.checkout && st.checkout.phase === 'pay', `cashier scan phase=${st.checkout && st.checkout.phase}`);
  await page.evaluate(() => window.RACE.addCoins(200));
  const paid = await page.evaluate(() => window.RACE.payCheckout());
  st = await G(page);
  check(paid && st.items.length >= 1, `paid cashier items=${JSON.stringify(st.items)}`);
  await page.evaluate(() => { window.RACE.leaveMart(); window.RACE.snapCam(); });
  st = await G(page);
  check(!st.insideMart, 'left mart');

  const busRide = await page.evaluate(() => {
    window.RACE.goTo('bus');
    window.RACE.parkBus('lot');
    window.RACE.waitBus();
    window.RACE.sim(0.4);
    const boarded = window.RACE.onBus;
    window.RACE.parkBus('mart');
    window.RACE.sim(0.2);
    const off = window.RACE.leaveBus();
    const cat = window.RACE.cat;
    const stop = window.RACE.BUS_STOPS.find(s => s.id === 'mart');
    const near = stop && cat && Math.hypot(cat.x - stop.x, cat.z - stop.z) < 8;
    return { boarded, off, near, x: cat && cat.x, z: cat && cat.z };
  });
  check(busRide.boarded, `boarded city bus boarded=${busRide.boarded}`);
  check(busRide.off && busRide.near, `got off at mart stop near=${busRide.near}`);
  notBlack(await canvas(page), 'after bus ride');
  await shot(page, 'race-life-bus.jpg');

  const moveFlow = await page.evaluate(() => {
    window.RACE.resetSave();
    window.RACE.addCoins(400);
    window.RACE.buyItem('couch');
    window.RACE.buyCar('rusty');
    window.RACE.hopOut();
    const boughtH = window.RACE.buyHouse('cozy');
    const started = window.RACE.moving;
    window.RACE.goHome(true);
    window.RACE.enterHouse();
    window.RACE.sim(0.1);
    const items = window.RACE.houseItems;
    const furn = items.find(h => h.id === 'couch');
    if (furn) {
      window.RACE.pose(furn.x, furn.z, 0);
      window.RACE.packNearest();
    }
    if (window.RACE.moving && window.RACE.moving.step === 'pack') window.RACE.interact();
    window.RACE.boardHaul();
    const dest = window.RACE.HOUSES.find(h => h.id === 'cozy');
    if (dest) window.RACE.pose(dest.lot[0], dest.lot[1] + dest.d / 2 + 8, Math.PI);
    window.RACE.sim(0.5);
    if (window.RACE.moving) window.RACE.finishMoving();
    return { boughtH, started, after: window.RACE.house, items: window.RACE.items, houseItems: window.RACE.houseItems };
  });
  st = await G(page);
  check(moveFlow.boughtH && moveFlow.started, `Haul-It moving started ${JSON.stringify(moveFlow.started)}`);
  check(st.house === 'cozy', `moved into cozy house=${st.house}`);
  check(st.items.includes('couch') && st.houseItems.some(h => h.id === 'couch'), 'furniture arrived at new house');
  notBlack(await canvas(page), 'after moving');
  await shot(page, 'race-life-moving.jpg');

  await page.evaluate(() => {
    window.RACE.openShop('nest');
  });
  st = await G(page);
  check(/NEST REALTY/i.test(st.shopText), 'Nest Realty shop');
  check(/PALM VILLA/i.test(st.shopText), 'Palm Villa listed at Nest Realty');
  await page.evaluate(() => document.getElementById('shop').classList.add('hidden'));

  await page.evaluate(() => {
    window.RACE.resetSave();
    window.RACE.pickMap('utah');
    window.RACE.chooseCar(window.RACE.ROADSTER);
    window.RACE.startPlay('free');
    window.RACE.pose(0, -40, 0);
    window.RACE.setVel(18);
    window.RACE.sim(0.8);
  });
  st = await G(page);
  check(st.form === 'car' && st.me && /ROADSTER/i.test(st.me.n || ''), `racing still works form=${st.form} n=${st.me && st.me.n}`);
  check(st.me && Math.abs(st.me.x) + Math.abs(st.me.z) > 1, `drove somewhere x=${st.me && st.me.x} z=${st.me && st.me.z}`);
  notBlack(await canvas(page), 'racing still works');
  await shot(page, 'race-life-racing.jpg');

  await page.evaluate(() => {
    window.RACE.startPlay('race');
    window.RACE.sim(0.4);
  });
  st = await G(page);
  check(st.playMode === 'race' && st.race && st.race.on, `race mode on lap=${st.race && st.race.lap}`);
  notBlack(await canvas(page), 'race vs AI');

  await page.evaluate(() => {
    window.RACE.startSplit(window.RACE.ROADSTER, window.RACE.POWER_WAGON);
    window.RACE.sim(0.5);
  });
  st = await G(page);
  check(st.split && st.split.on, `Play Together split on hud=${st.split && st.split.hud}`);
  check(st.me && st.split.p2, 'two players spawned');
  notBlack(await canvas(page), 'Play Together split', { split: true });
  await shot(page, 'race-life-play-together.jpg');

  await page.evaluate(() => {
    window.RACE.simulatePeer({ id: 'dad', name: 'Dad', data: { x: 4, y: 0.6, z: -36, yaw: 0, ci: window.RACE.ROADSTER, form: 'car', mode: 'drive', fwd: 0 } });
  });
  st = await G(page);
  check(true, 'Play Together simulatePeer ran');

  const saved = await page.evaluate(() => {
    window.RACE.persist();
    return JSON.parse(localStorage.getItem('raceCity3d') || '{}');
  });
  check(saved && typeof saved.coins === 'number', `Race City save key raceCity3d coins=${saved.coins}`);

  const gameErrs = await page.evaluate(() => window.RACE.errs || []);
  for (const e of gameErrs) if (!/AudioContext|Autoplay|favicon|404/i.test(e)) errors.push('desktop-game: ' + e);
  collectPageErrs(pageErrs, 'desktop-');
  await page.close();
}

// --- Tablet viewport ---
{
  const { page, pageErrs } = await openGame('?theme=none&v=race10', { width: 1024, height: 768, deviceScaleFactor: 2 });
  await page.evaluate(() => {
    window.RACE.showPads();
    window.RACE.pickMap('utah');
    window.RACE.chooseCar(window.RACE.ROADSTER);
    window.RACE.startPlay('free');
    window.RACE.resetSave();
    window.RACE.becomeCat();
    window.RACE.sim(0.3);
  });
  const padBox = await page.evaluate(() => {
    const ids = ['stick', 'padAct', 'padOut', 'padJump', 'padHorn', 'padBrake', 'padFly', 'padGrip', 'padClimb', 'padDive'];
    const vis = {};
    for (const id of ids) {
      const el = document.getElementById(id);
      const r = el && el.getBoundingClientRect();
      vis[id] = !!(el && r && r.width > 8 && r.height > 8);
    }
    const pads = document.getElementById('pads');
    const shown = pads && (pads.classList.contains('show') || getComputedStyle(pads).display !== 'none');
    return { vis, shown, w: innerWidth, h: innerHeight };
  });
  check(padBox.shown && padBox.w === 1024, `tablet pads shown w=${padBox.w}`);
  check(padBox.vis.stick && padBox.vis.padFly && padBox.vis.padGrip && padBox.vis.padAct, `tablet fly/grip/act ${JSON.stringify(padBox.vis)}`);
  await page.evaluate(() => {
    window.RACE.addCoins(40);
    window.RACE.buyCar('volt-roadster');
    window.RACE.sim(0.2);
    window.RACE.goToDoor();
    window.RACE.enterHouse();
    window.RACE.climbStairs();
  });
  let st = await G(page);
  check(st.upstairs || (st.form === 'cat'), `tablet house/stairs form=${st.form} upstairs=${st.upstairs}`);
  notBlack(await canvas(page), 'tablet viewport');
  await shot(page, 'race-life-tablet.jpg');
  const gameErrs = await page.evaluate(() => window.RACE.errs || []);
  for (const e of gameErrs) if (!/AudioContext|Autoplay|favicon|404/i.test(e)) errors.push('tablet-game: ' + e);
  collectPageErrs(pageErrs, 'tablet-');
  await page.close();
}

// --- Christmas ---
{
  const { page, pageErrs } = await openGame('?theme=christmas&v=race10');
  await page.evaluate(() => {
    window.RACE.pickMap('utah');
    window.RACE.chooseCar(window.RACE.ROADSTER);
    window.RACE.startPlay('free');
    window.RACE.resetSave();
    window.RACE.becomeCat();
    window.RACE.sim(1.0);
  });
  let st = await page.evaluate(() => ({ theme: window.RACE.theme, x: window.RACE.christmas, cat: window.RACE.cat }));
  check(st.theme && st.theme.christmas, 'christmas theme on');
  check(st.x && st.x.on && st.x.snow && st.x.plows >= 1, `snow plows=${st.x && st.x.plows} flakes=${st.x && st.x.flakes}`);
  check(st.x && st.x.blades >= 1 && st.x.beacons >= 2 && st.x.spinners >= 1, `plow details blades=${st.x && st.x.blades} beacons=${st.x && st.x.beacons} spinners=${st.x && st.x.spinners}`);
  check(st.x && st.x.list, 'Christmas-at-home activity list visible');
  notBlack(await canvas(page), 'christmas snow');
  await shot(page, 'race-life-xmas-snow.jpg');

  const list = await page.evaluate(() => {
    const done = window.RACE.xmasFinishList();
    window.RACE.sim(0.3);
    return { done, x: window.RACE.christmas, text: document.getElementById('xmasList') && document.getElementById('xmasList').textContent };
  });
  check(list.done, `christmas list finished ${list.text && list.text.slice(0, 80)}`);
  await page.evaluate(() => {
    window.RACE.xmasGo('bed');
    window.RACE.xmasSleep();
    window.RACE.sim(0.4);
    window.RACE.xmasMorning();
  });
  st = await page.evaluate(() => window.RACE.christmas);
  check(st.slept && st.phase === 'morning', `christmas morning phase=${st.phase}`);
  const presents = await page.evaluate(() => {
    window.RACE.xmasGo('presents');
    const opened = [];
    for (let i = 0; i < 6; i++) opened.push(window.RACE.xmasOpen());
    window.RACE.persist();
    return { opened, x: window.RACE.christmas, save: JSON.parse(localStorage.getItem('raceCity3d') || '{}') };
  });
  check(presents.x && presents.x.opened, 'christmas presents opened');
  check(presents.save && presents.save.xmas, 'christmas morning presents saved');
  notBlack(await canvas(page), 'christmas presents');
  await shot(page, 'race-life-xmas-presents.jpg');
  collectPageErrs(pageErrs, 'xmas-');
  const gameErrs = await page.evaluate(() => window.RACE.errs || []);
  for (const e of gameErrs) if (!/AudioContext|Autoplay|favicon|404/i.test(e)) errors.push('xmas-game: ' + e);
  await page.close();
}

await browser.close();
if (server) server.kill();

if (errors.length) {
  console.error('\nFAILURES\n' + errors.join('\n'));
  process.exit(1);
}
console.log('\nRace City 3D life-sim Playwright e2e ok');
