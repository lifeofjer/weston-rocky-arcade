#!/usr/bin/env node
// City Control + Volt Wedge + damage-to-totaled for Rail City 3D.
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

{
  const html = fs.readFileSync(path.join(root, 'games/rail-city-3d.html'), 'utf8');
  const kit = fs.readFileSync(path.join(root, 'games/rail-city-kit.js'), 'utf8');
  const ctrl = fs.readFileSync(path.join(root, 'games/rail-city-control.js'), 'utf8');
  const idx = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  check(!/cybertruck/i.test(html + kit + ctrl), 'Rail City files have no Cybertruck text');
  check(/VOLT WEDGE/.test(html) && /POLICE WEDGE/.test(html), 'Volt Wedge / Police Wedge labels');
  check(/CITY CONTROL/.test(html) && /rail-city-control\.js\?v=play11/.test(html), 'City Control module + play11');
  check(/rail-city-3d\.html\?v=play11/.test(idx), 'index card cache play11');
  check(/tornadoCaught/.test(html) && /preTick/.test(ctrl) && /LIFT_BY_EF/.test(ctrl), 'tornado lift skips ground clamp via preTick');
  check(/police Volt Wedge/.test(idx), 'index card says Volt Wedge not Cybertruck');
  check(/packCity/.test(kit) && /kind === 'city'/.test(kit), 'shared world packs city settings');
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

async function openGame(search = '?v=play11', viewport = { width: 1280, height: 720 }) {
  const page = await browser.newPage({ viewport });
  page.setDefaultTimeout(90000);
  const pageErrs = [];
  page.on('pageerror', err => pageErrs.push('pageerror: ' + err.message));
  page.on('console', msg => {
    if (msg.type() === 'error') pageErrs.push('console: ' + msg.text());
  });
  await page.addInitScript(() => {
    try { localStorage.setItem('arcadeAge6plus', 'yes'); } catch {}
  });
  await page.goto(`http://127.0.0.1:${PORT}/games/rail-city-3d.html${search}`, { waitUntil: 'load', timeout: 60000 });
  try {
    await page.waitForFunction(() => window.RC_READY === true, { timeout: 90000 });
  } catch (err) {
    const extra = await page.evaluate(() => ({
      ready: !!window.RC_READY,
      errs: window.RC_ERRS || [],
      errBox: (document.getElementById('err') || {}).innerText || '',
    })).catch(() => ({}));
    pageErrs.push('boot timeout ' + err.message + ' extra=' + JSON.stringify(extra));
    throw new Error('boot failed: ' + JSON.stringify({ pageErrs, extra }));
  }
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
  const boot = await page.evaluate(() => {
    const R = window.RC;
    R.startPlay();
    R.sim(0.4);
    return {
      ready: !!window.RC_READY,
      mode: R.mode,
      wedge: R.VOLT_WEDGE,
      police: R.POLICE_WEDGE,
      names: window.RC.E.filter(e => e.def && /cybertruck|tesla cyber/i.test(e.def.name)).map(e => e.def.name),
      rosterCyber: (function(){
        const html = document.body.innerText;
        return /cybertruck/i.test(html);
      })(),
    };
  });
  check(boot.ready && boot.mode === 'play', 'game boots to play');
  check(boot.wedge >= 0 && boot.police >= 0, 'Volt Wedge + Police Wedge roster indexes');
  check(!boot.names.length && !boot.rosterCyber, 'no Cybertruck labels on screen');

  const panel = await page.evaluate(() => {
    const R = window.RC;
    R.openCity();
    const p = document.getElementById('cityPanel');
    const traffic = document.getElementById('cityTraffic');
    const speed = document.getElementById('citySpeed');
    const crashes = document.getElementById('cityCrashes');
    const snow = document.getElementById('citySnow');
    const efs = [...document.querySelectorAll('#cityEfBtns button')].map(b => b.textContent);
    return {
      open: R.panelOpen && p && !p.classList.contains('hidden'),
      hostHint: (document.getElementById('cityHostHint') || {}).textContent || '',
      hasSliders: !!(traffic && speed && crashes && snow),
      efs,
      mega: efs.some(t => /EF6/i.test(t) && /MEGA/i.test(t)),
      cityBtn: !!(document.getElementById('cityBtn') && document.getElementById('padCity')),
    };
  });
  check(panel.open && panel.hasSliders, 'City Control panel opens with sliders');
  check(panel.efs.length === 7 && panel.mega, 'EF0–EF6 including made-up MEGA');
  check(panel.cityBtn, 'on-screen + iPad CITY buttons');
  check(/HOST/i.test(panel.hostHint), 'host tutorial line');

  const traffic = await page.evaluate(() => {
    const R = window.RC;
    R.setTraffic(0);
    R.sim(3.2);
    const none = R.trafficN;
    R.setTraffic(1);
    R.sim(3.2);
    const lots = R.trafficN;
    R.setTrafficSpeed(0);
    const slowMul = R.CTRL.trafficSpeedMul();
    R.setTrafficSpeed(1);
    const fastMul = R.CTRL.trafficSpeedMul();
    return { none, lots, slowMul, fastMul, city: { ...R.city } };
  });
  check(traffic.none < traffic.lots, `traffic slider changes count none=${traffic.none} lots=${traffic.lots}`);
  check(traffic.slowMul < 0.6 && traffic.fastMul > 1.4, `traffic speed mul slow=${traffic.slowMul.toFixed(2)} fast=${traffic.fastMul.toFixed(2)}`);

  const crash = await page.evaluate(() => {
    const R = window.RC;
    R.setTrafficCrashes(true);
    const ok = R.forceAiCrash();
    R.sim(1.2);
    const inc = R.incidents[0] || null;
    const responders = R.responders;
    return {
      ok: !!ok,
      inc,
      responders: responders.map(r => r.id),
      hasPolice: responders.some(r => r.id === 'police'),
      hasTow: responders.some(r => r.id === 'tow'),
      hasAmb: responders.some(r => r.id === 'ambulance'),
    };
  });
  check(crash.ok && crash.inc, 'AI-AI crash starts an incident');
  check(crash.hasPolice && crash.hasTow && crash.hasAmb, `responders police/tow/ambulance (${crash.responders.join(',')})`);

  const torn = await page.evaluate(() => {
    const R = window.RC;
    const levels = [];
    for (let ef = 0; ef <= 6; ef++) {
      R.buyWedge();
      R.setMe(20, -40, 0);
      R.sim(0.05);
      const me0 = R.me;
      // Nearby, not on top — still inside the generous catch radius.
      R.spawnTornado(ef, me0.x + 10, me0.z + 8);
      let maxY = me0.y, maxDxz = 0, caught = false;
      for (let i = 0; i < 48; i++) {
        R.sim(1 / 30);
        const m = R.me;
        if (!m) break;
        maxY = Math.max(maxY, m.y);
        maxDxz = Math.max(maxDxz, Math.hypot(m.x - me0.x, m.z - me0.z));
        if (m.caught) caught = true;
      }
      levels.push({
        ef,
        y0: me0.y,
        maxY,
        dy: maxY - me0.y,
        maxDxz,
        caught,
        hp: R.health,
        on: !!(R.tornado && R.tornado.on),
      });
      R.stopTornado();
    }
    R.buyWedge();
    R.setMe(20, -40, 0);
    R.sim(0.05);
    const y0 = R.me.y;
    R.spawnTornado(6, R.me.x + 6, R.me.z + 4);
    let peakY = y0;
    for (let i = 0; i < 60; i++) {
      R.sim(1 / 30);
      if (R.me) peakY = Math.max(peakY, R.me.y);
    }
    R.stopTornado();
    let landed = false;
    for (let i = 0; i < 200; i++) {
      R.sim(1 / 30);
      if (R.totaled) { landed = true; break; }
      if (R.me && !R.me.caught && R.me.y < y0 + 1.5) { landed = true; break; }
    }
    return { levels, peakY, y0, totaled: R.totaled, form: R.form, hp: R.health, landed };
  });
  check(torn.levels.length === 7 && torn.levels.every(x => x.on), 'tornado spawns at every EF0–EF6');
  const ef0 = torn.levels[0], ef1 = torn.levels[1], ef6 = torn.levels[6];
  check(ef0.caught && ef0.maxDxz > 3, `EF0 slides the car dxz=${ef0.maxDxz.toFixed(2)} dy=${ef0.dy.toFixed(2)}`);
  check(ef1.caught && ef1.dy > 1.2, `EF1 lifts the car dy=${ef1.dy.toFixed(2)}`);
  check(torn.levels[2].dy > 6, `EF2 lifts higher dy=${torn.levels[2].dy.toFixed(2)}`);
  check(torn.levels[3].dy > torn.levels[2].dy * 0.9, `EF3 ≥ EF2 dy ${torn.levels[3].dy.toFixed(1)} vs ${torn.levels[2].dy.toFixed(1)}`);
  check(torn.levels[4].dy > 18, `EF4 high throw dy=${torn.levels[4].dy.toFixed(2)}`);
  check(torn.levels[5].dy > 28, `EF5 super throw dy=${torn.levels[5].dy.toFixed(2)}`);
  check(ef6.caught && ef6.dy > 50, `EF6 MEGA flies way up dy=${ef6.dy.toFixed(2)}`);
  check(torn.levels.every((a, i) => i === 0 || a.dy + 0.4 >= torn.levels[i - 1].dy * 0.85),
    `height scales with EF ${torn.levels.map(l => l.ef + ':' + l.dy.toFixed(1)).join(' ')}`);
  check(torn.peakY - torn.y0 > 50, `EF6 peak ${torn.peakY.toFixed(1)} from ${torn.y0.toFixed(1)}`);
  check(torn.totaled && torn.form === 'cat', `EF6 totals on land hp=${torn.hp} form=${torn.form} landed=${torn.landed}`);

  const snow = await page.evaluate(() => {
    const R = window.RC;
    R.setSnow(true);
    R.sim(0.4);
    const on = { snow: R.snow, xmas: !!(R.CTRL.xmas && R.CTRL.xmas.on), flakes: R.CTRL.xmas && R.CTRL.xmas.flakes };
    R.setSnow(false);
    R.sim(0.2);
    const off = { snow: R.snow, on: !!(R.CTRL.xmas && R.CTRL.xmas.on) };
    return { on, off };
  });
  check(snow.on.snow && snow.on.xmas, 'snow toggle installs flakes/plows');
  check(!snow.off.snow && !snow.off.on, 'snow toggle off disposes');

  const wedge = await page.evaluate(() => {
    const R = window.RC;
    R.buyWedge();
    R.sim(0.3);
    const n = R.me && R.me.n;
    const drive = R.me && R.me.m === 'drive';
    const stages = [];
    const hits = [20, 20, 20, 20, 25];
    for (const h of hits) {
      R.applyDamage(h, 'test');
      stages.push({ hp: R.health, stage: R.stage, totaled: R.totaled, form: R.form });
    }
    R.sim(0.8);
    return {
      n, drive,
      stages,
      form: R.form,
      cat: R.cat,
      totaled: R.totaled,
      incidents: R.incidents.map(i => ({ player: i.player, tow: i.tow, police: i.police })),
      vis: R.me && R.cars.find(c => c.me),
    };
  });
  check(/VOLT WEDGE/i.test(wedge.n) && wedge.drive, `Volt Wedge selected and driving (${wedge.n})`);
  const names = wedge.stages.map(s => s.stage);
  check(names.includes('CRACKED') || names.includes('DENTS'), `damage stages start ${names.join('→')}`);
  check(names.includes('SMOKE') && names.includes('SPARKS') && names.includes('FIRE'), `mid stages ${names.join('→')}`);
  check(wedge.totaled && names.includes('TOTALED') && wedge.form === 'cat', 'TOTALED hops out as cat');
  check(wedge.cat && wedge.cat.vis, 'walkable tabby visible after totaled');
  check(wedge.incidents.some(i => i.player && i.tow && i.police), 'player totaled brings police + tow');
  check(wedge.vis && wedge.vis.m !== 'drive', 'wrecked car stays in the world for the tow');

  collectPageErrs(pageErrs, 'desktop: ');
  await page.screenshot({ path: path.join(artifacts, 'rail-city-control.png') });
  await page.close();
}

{
  const { page, pageErrs } = await openGame('?v=play11', { width: 1024, height: 768 });
  const pad = await page.evaluate(() => {
    document.body.classList.add('touch');
    const R = window.RC;
    R.startPlay();
    R.sim(0.2);
    const city = document.getElementById('padCity');
    const hop = document.getElementById('padHop');
    city && city.click();
    return {
      city: !!(city && hop),
      open: R.panelOpen,
      hopLabel: hop && hop.textContent,
    };
  });
  check(pad.city && pad.open, 'iPad CITY button opens City Control');
  collectPageErrs(pageErrs, 'tablet: ');
  await page.close();
}

await browser.close();
if (server) {
  server.kill();
  await new Promise(r => setTimeout(r, 200));
}

if (errors.length) {
  console.error('\n' + errors.length + ' failures');
  process.exit(1);
}
console.log('\nrail-control ok');
