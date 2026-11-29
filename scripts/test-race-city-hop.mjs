#!/usr/bin/env node
// Hop out / hop in / stuck-on-tracks for Race City 3D.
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

async function openGame(search = '?theme=none&v=race10') {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.setDefaultTimeout(90000);
  const pageErrs = [];
  page.on('pageerror', err => pageErrs.push('pageerror: ' + err.message));
  page.on('console', msg => {
    if (msg.type() === 'error') pageErrs.push('console: ' + msg.text());
  });
  await page.addInitScript(() => {
    try { localStorage.setItem('arcadeAge6plus', 'yes'); } catch {}
  });
  await page.goto(`http://127.0.0.1:${PORT}/games/race-city-3d.html${search}`, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => window.RACE_READY === true, { timeout: 90000 });
  return { page, pageErrs };
}

function collectPageErrs(pageErrs, prefix) {
  for (const e of pageErrs) {
    if (/AudioContext|Autoplay|favicon|404|THREE.WebGLRenderer: Context Lost/i.test(e)) continue;
    errors.push(prefix + e);
  }
}

{
  const { page, pageErrs } = await openGame();
  await page.evaluate(() => {
    const R = window.RACE;
    R.pickMap('utah');
    R.chooseCar(R.ROADSTER);
    R.startPlay('free');
    R.resetSave();
    R.sim(0.3);
  });

  const hop = await page.evaluate(() => {
    const R = window.RACE;
    const before = { form: R.form, x: R.me.x, z: R.me.z, vis: R.me.vis, mode: R.me.m };
    const out = R.hopOut();
    R.sim(0.25);
    const parked = { form: R.form, x: R.me.x, z: R.me.z, vis: R.me.vis, mode: R.me.m, cat: R.cat };
    const carX = R.me.x, carZ = R.me.z;
    R.pose(carX + 18, carZ + 18, 0);
    R.sim(0.4);
    const walked = { form: R.form, x: R.me.x, z: R.me.z, vis: R.me.vis, mode: R.me.m, cat: R.cat };
    R.pose(carX + 2, carZ + 1, 0);
    R.sim(0.1);
    const back = R.hopIn();
    R.sim(0.2);
    const inCar = { form: R.form, x: R.me.x, z: R.me.z, vis: R.me.vis, mode: R.me.m, cat: R.cat };
    const saved = JSON.parse(localStorage.getItem('raceCity3d') || '{}');
    return { before, out, parked, walked, back: !!back, inCar, saved, pad: R.pads && R.pads.outText };
  });

  check(hop.before.form === 'car', `start driving form=${hop.before.form}`);
  check(hop.parked.form === 'cat', `hop out is cat form=${hop.parked.form}`);
  check(hop.parked.vis, `parked car stays visible vis=${hop.parked.vis}`);
  check(hop.parked.mode === 'parked', `parked mode=${hop.parked.mode}`);
  check(Math.abs(hop.parked.x - hop.before.x) < 0.2 && Math.abs(hop.parked.z - hop.before.z) < 0.2,
    `car stays put hop ${hop.before.x.toFixed(2)},${hop.before.z.toFixed(2)} -> ${hop.parked.x.toFixed(2)},${hop.parked.z.toFixed(2)}`);
  check(hop.parked.cat && hop.parked.cat.vis, 'orange tabby visible after hop out');
  check(Math.abs(hop.walked.x - hop.parked.x) < 0.2 && Math.abs(hop.walked.z - hop.parked.z) < 0.2,
    `car still there after walking away ${hop.walked.x.toFixed(2)},${hop.walked.z.toFixed(2)}`);
  check(hop.walked.form === 'cat' && hop.walked.mode === 'parked', 'walking does not despawn the car');
  check(hop.back && hop.inCar.form === 'car' && hop.inCar.mode === 'drive', `hop back in form=${hop.inCar.form} mode=${hop.inCar.mode}`);
  check(hop.saved && hop.saved.parked, `save raceCity3d parked=${JSON.stringify(hop.saved.parked)}`);
  await page.screenshot({ path: path.join(artifacts, 'race-hop-out.jpg'), type: 'jpeg', quality: 82 });

  const jump = await page.evaluate(() => {
    const R = window.RACE;
    R.hopOut();
    R.sim(0.1);
    const y0 = R.cat && R.cat.y;
    const y1 = R.jump(0.22);
    return { y0, y1, form: R.form };
  });
  check(jump.form === 'cat' && jump.y1 > (jump.y0 || 0) + 0.35, `cat jump y0=${jump.y0} y1=${jump.y1}`);

  const owned = await page.evaluate(() => {
    const R = window.RACE;
    const shop = document.getElementById('shop');
    if (shop) shop.classList.add('hidden');
    R.addCoins(40);
    R.buyCar('rusty');
    if (shop) shop.classList.add('hidden');
    R.sim(0.2);
    const hoppedInBuy = R.form;
    R.hopOut();
    R.sim(0.15);
    R.pose(R.me.x + 2, R.me.z + 1, 0);
    const hopped = R.hopIn();
    R.sim(0.15);
    return { hoppedInBuy, hopped: !!hopped, form: R.form, name: R.me && R.me.n, mode: R.me && R.me.m };
  });
  check(owned.form === 'car', `hop into owned parked car form=${owned.form} name=${owned.name}`);

  const steal = await page.evaluate(() => {
    const R = window.RACE;
    R.hopOut();
    const mine = { x: R.me.x, z: R.me.z, n: R.me.n };
    const ai = (R.ents || []).find(e => e.m === 'ai');
    if (ai) R.pose(ai.x, ai.z, 0);
    R.sim(0.1);
    const got = R.hopIn();
    R.sim(0.1);
    const stoleAi = R.form === 'car' && ai && R.me && Math.abs(R.me.x - ai.x) < 1 && Math.abs(R.me.z - ai.z) < 1 && R.me.n === ai.n;
    if (R.form !== 'car') {
      R.pose(mine.x + 1.5, mine.z, 0);
      R.hopIn();
      R.sim(0.1);
    }
    return { ai: !!ai, form: R.form, name: R.me && R.me.n, mine: mine.n, stoleAi };
  });
  check(!steal.stoleAi, `does not steal traffic cars form=${steal.form} stole=${steal.stoleAi} ai=${steal.ai}`);

  const stuck = await page.evaluate(() => {
    const R = window.RACE;
    const shop = document.getElementById('shop');
    if (shop) shop.classList.add('hidden');
    if (R.form !== 'car') R.hopIn();
    const z = R.train.z;
    R.pose(190, z, 0);
    R.setVel(0);
    R.sim(2.4);
    const prompt = R.prompt;
    const stuckOn = !!R.stuck;
    const text = (prompt && prompt.text) || '';
    const open = !!(prompt && prompt.open);
    const out = R.hopOut();
    R.sim(0.15);
    const catForm = R.form;
    const carZ = R.me.z;
    R.pose(R.me.x + 2, R.me.z + 1, 0);
    const back = R.hopIn();
    R.sim(0.2);
    return {
      stuckOn, text, open, catForm, carZ, trainZ: z,
      after: { form: R.form, z: R.me.z, mode: R.me.m },
      back: !!back, pad: R.pads && R.pads.outText,
    };
  });
  check(stuck.stuckOn || /STUCK/i.test(stuck.text), `stuck prompt stuck=${stuck.stuckOn} text=${JSON.stringify(stuck.text)}`);
  check(/STUCK|HOP OUT/i.test(stuck.text), `stuck copy mentions hop out text=${JSON.stringify(stuck.text)}`);
  check(stuck.catForm === 'cat', `can hop out when stuck form=${stuck.catForm}`);
  check(Math.abs(stuck.after.z - stuck.trainZ) > 3, `tow nudges car off tracks z=${stuck.after.z} train=${stuck.trainZ}`);
  check(stuck.after.form === 'car', `hop back in after stuck form=${stuck.after.form}`);
  await page.screenshot({ path: path.join(artifacts, 'race-hop-stuck.jpg'), type: 'jpeg', quality: 82 });

  const crash = await page.evaluate(() => {
    const R = window.RACE;
    if (R.form !== 'car') R.hopIn();
    R.pose(0, -40, 0);
    R.smashHard();
    R.sim(0.2);
    const fire = R.fire;
    const out = R.hopOut();
    R.sim(0.15);
    return { fire: !!(fire && fire.crash), form: R.form, vis: R.me && R.me.vis, mode: R.me && R.me.m, ok: !!(out && out.ok) };
  });
  check(crash.fire, 'hard crash still starts fire');
  check(crash.form === 'cat' && crash.vis, `hop out after non-hospital crash form=${crash.form} vis=${crash.vis}`);

  const split = await page.evaluate(() => {
    const R = window.RACE;
    R.startSplit(R.ROADSTER, R.POWER_WAGON);
    R.sim(0.25);
    const a = { p1: R.form, p2: R.split.p2 && R.split.p2.form };
    R.hopOut(1);
    R.sim(0.1);
    const b = { p1: R.form, p2: R.split.p2 && R.split.p2.form, p1vis: R.me && R.me.vis, p2vis: R.p2 && R.p2.vis };
    R.hopOut(2);
    R.sim(0.1);
    const c = { p1: R.form, p2: R.split.p2 && R.split.p2.form, p1vis: R.me && R.me.vis, p2vis: R.p2 && R.p2.vis, p1m: R.me && R.me.m, p2m: R.p2 && R.p2.m };
    return { a, b, c };
  });
  check(split.a.p1 === 'car' && split.a.p2 === 'car', `split starts in cars p1=${split.a.p1} p2=${split.a.p2}`);
  check(split.b.p1 === 'cat' && split.b.p2 === 'car', `P1 hops out independently p1=${split.b.p1} p2=${split.b.p2}`);
  check(split.b.p1vis && split.b.p2vis, 'both cars stay visible in split after P1 hop out');
  check(split.c.p1 === 'cat' && split.c.p2 === 'cat' && split.c.p1vis && split.c.p2vis,
    `P2 hops out independently p1=${split.c.p1} p2=${split.c.p2} vis=${split.c.p1vis}/${split.c.p2vis}`);

  const gameErrs = await page.evaluate(() => window.RACE.errs || []);
  for (const e of gameErrs) if (!/AudioContext|Autoplay|favicon|404/i.test(e)) errors.push('hop-game: ' + e);
  collectPageErrs(pageErrs, 'hop-');
  await page.close();
}

{
  const { page, pageErrs } = await openGame();
  await page.evaluate(() => {
    window.RACE.showPads();
    window.RACE.pickMap('utah');
    window.RACE.chooseCar(window.RACE.ROADSTER);
    window.RACE.startPlay('free');
    window.RACE.sim(0.2);
  });
  const pads = await page.evaluate(() => {
    window.RACE.showPads();
    const ids = ['padOut', 'padJump', 'stick'];
    const vis = {};
    for (const id of ids) {
      const el = document.getElementById(id);
      const r = el && el.getBoundingClientRect();
      vis[id] = { ok: !!(el && r && r.width > 8 && r.height > 20), text: el && el.textContent, w: r && r.width, h: r && r.height };
    }
    return vis;
  });
  check(pads.padOut && pads.padOut.ok && /HOP OUT/i.test(pads.padOut.text || ''), `big Hop Out pad ${JSON.stringify(pads.padOut)}`);
  check(pads.padJump && pads.padJump.ok, `jump pad ${JSON.stringify(pads.padJump)}`);
  collectPageErrs(pageErrs, 'pads-');
  await page.close();
}

await browser.close();
if (server) server.kill();

if (errors.length) {
  console.error('\n' + errors.length + ' hop test(s) failed');
  for (const e of errors) console.error(e);
  process.exit(1);
}
console.log('\nok hop-out / hop-in / stuck-on-tracks');
