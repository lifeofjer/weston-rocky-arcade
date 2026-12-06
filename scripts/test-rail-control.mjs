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
  const cars = fs.readFileSync(path.join(root, 'games/arcade-cars.js'), 'utf8');
  check(/CITY CONTROL/.test(html) && /rail-city-control\.js\?v=play19/.test(html), 'City Control module + play19');
  check(/rail-city-3d\.html\?v=play19/.test(idx), 'index card cache play19');
  check(/SNAP!/.test(ctrl) && /BREAK FREE!/.test(ctrl) && /trapDrive/.test(ctrl), 'mouse trap SNAP + BREAK FREE');
  check(/kind === 'trap'/.test(kit), 'Play Together trap host event');
  check(/CAT ON BOARD/.test(html) && /PICK UP/.test(html) && /padPick/.test(html), 'cat HUD + iPad PICK UP');
  check(/KITTY GOT TOSSED/.test(ctrl) && /SAVED THE CAT/.test(ctrl) && /toggleCityCat/.test(ctrl), 'cat pickup + tornado toss');
  check(/kind === 'cityCat'/.test(kit), 'Play Together cityCat host event');
  check(/TRAIN DERAILED/.test(html) && /MEGA TANKER BOOM!/.test(ctrl), 'derail + mega tanker boom toasts');
  check(/kind==='oil'/.test(cars) && /letter\(g,'OIL'/.test(cars), 'generic OIL tanker car type');
  check(/tornadoCaught/.test(html) && /preTick/.test(ctrl) && /GRAV/.test(ctrl) && /launchCar/.test(ctrl), 'ballistic tornado skip ground clamp via preTick');
  check(/TORNADO NEARBY/.test(html) && /pickTornadoSpawn/.test(ctrl), 'far random spawn + nearby warning HUD');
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

async function openGame(search = '?v=play19', viewport = { width: 1280, height: 720 }) {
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
    R.startPlay(); if (R.setAutoSnow) R.setAutoSnow(false);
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
    if (R.endSlow) R.endSlow();
    if (R.restoreTrain) R.restoreTrain();
    R.setTrain(900, 8);
    const G = R.CTRL.GRAV;
    const levels = [];
    for (let ef = 0; ef <= 6; ef++) {
      R.swapCar(R.CTRL.PLAIN_CAR); // Volt Wedge is tornado-proof now; physics uses a plain truck
      if (R.endSlow) R.endSlow();
      R.setMe(0, -90, 0);
      R.sim(0.05);
      const me0 = R.me;
      R.spawnTornado(ef, me0.x + 8, me0.z + 4);
      let maxY = me0.y, maxDxz = 0, caught = false, phases = [];
      for (let i = 0; i < 90; i++) {
        R.sim(1 / 30);
        const m = R.me;
        if (!m) break;
        maxY = Math.max(maxY, m.y);
        maxDxz = Math.max(maxDxz, Math.hypot(m.x - me0.x, m.z - me0.z));
        if (m.caught) caught = true;
        if (m.phase && phases[phases.length - 1] !== m.phase) phases.push(m.phase);
      }
      levels.push({
        ef, y0: me0.y, maxY, dy: maxY - me0.y, maxDxz, caught, phases,
        hp: R.health, on: !!(R.tornado && R.tornado.on),
      });
      R.stopTornado();
    }

    R.swapCar(R.CTRL.PLAIN_CAR);
    if (R.endSlow) R.endSlow();
    R.setMe(0, -240, 0);
    R.sim(0.05);
    const start = { x: R.me.x, y: R.me.y, z: R.me.z, hp: R.health };
    R.spawnTornado(6, start.x + 8, start.z + 4);
    const samples = [];
    let landed = false, land = null;
    for (let i = 0; i < 420; i++) {
      R.sim(1 / 30);
      const m = R.me;
      if (!m) break;
      samples.push({ x: m.x, y: m.y, z: m.z, vy: m.vy, phase: m.phase, caught: m.caught });
      if (m.phase === 'bounce' || m.phase === 'settle' || (!m.caught && samples.some(s => s.phase === 'flight'))) {
        landed = true;
        land = m;
        break;
      }
    }
    const flight = samples.filter(s => s.phase === 'flight');
    const dvs = [];
    for (let i = 1; i < flight.length; i++) dvs.push(flight[i].vy - flight[i - 1].vy);
    const meanDv = dvs.length ? dvs.reduce((a, b) => a + b, 0) / dvs.length : 0;
    const varDv = dvs.length ? dvs.reduce((a, b) => a + (b - meanDv) * (b - meanDv), 0) / dvs.length : 0;
    const end = land || R.me;
    const dist = end ? Math.hypot(end.x - start.x, end.z - start.z) : 0;
    const gy = end && R.groundY ? R.groundY(end.x, end.z) : 0;
    const ly = end && R.landY ? R.landY(end.x, end.z) : gy;
    return {
      levels, G, flightN: flight.length, meanDv, stdDv: Math.sqrt(varDv),
      dist, start, end: end ? { x: end.x, y: end.y, z: end.z, phase: end.phase, hp: end.hp } : null,
      gy, ly, hp: R.health, startHp: start.hp, landed, totaled: R.totaled, form: R.form,
      peakY: Math.max(...samples.map(s => s.y), start.y),
    };
  });
  check(torn.levels.length === 7 && torn.levels.every(x => x.on), 'tornado spawns at every EF0–EF6');
  const ef0 = torn.levels[0], ef1 = torn.levels[1], ef2 = torn.levels[2], ef6 = torn.levels[6];
  check(ef0.maxDxz > 2 && ef0.dy < 4, `EF0 nudge dxz=${ef0.maxDxz.toFixed(2)} dy=${ef0.dy.toFixed(2)}`);
  check(ef1.caught && (ef1.dy > 0.8 || ef1.maxDxz > 4), `EF1 hop/slide dy=${ef1.dy.toFixed(2)} dxz=${ef1.maxDxz.toFixed(2)}`);
  check(ef2.dy > 1.5, `EF2 lifts/hops dy=${ef2.dy.toFixed(2)}`);
  check(torn.levels[3].dy > 3, `EF3 short hop dy=${torn.levels[3].dy.toFixed(2)}`);
  check(torn.levels[4].dy > 6, `EF4 hop/flip dy=${torn.levels[4].dy.toFixed(2)}`);
  check(torn.levels[5].caught && torn.levels[5].dy > 8, `EF5 capture dy=${torn.levels[5].dy.toFixed(2)}`);
  check(ef6.caught, `EF6 capture caught=${ef6.caught} dy=${ef6.dy.toFixed(2)}`);
  check(torn.flightN >= 8, `EF6 flight samples ${torn.flightN}`);
  const expectDv = -(torn.G || 22) / 30;
  check(Math.abs(torn.meanDv - expectDv) < 0.12, `parabola: mean Δvy=${torn.meanDv.toFixed(4)} expect ${expectDv.toFixed(4)}`);
  check(torn.stdDv < 0.08, `no hover jitter stdΔvy=${torn.stdDv.toFixed(4)}`);
  check(torn.dist > 50, `EF6 landing distance ${torn.dist.toFixed(1)} m`);
  check(torn.end && torn.end.y >= torn.gy - 0.05, `car not below ground y=${torn.end && torn.end.y.toFixed(2)} gy=${torn.gy.toFixed(2)} ly=${torn.ly.toFixed(2)}`);
  check(torn.hp < torn.startHp, `impact damage hp ${torn.hp} from ${torn.startHp} landed=${torn.landed}`);

  const far = await page.evaluate(() => {
    const R = window.RC;
    if (R.endSlow) R.endSlow();
    const CITY = 433;
    const seeds = [];
    for (let i = 0; i < 24; i++) {
      R.buyWedge();
      if (R.endSlow) R.endSlow();
      R.setMe(0, -40, 0);
      R.sim(0.03);
      const me = R.me;
      R.spawnTornado(2);
      const t = R.tornado;
      const d = t && me ? Math.hypot(t.x - me.x, t.z - me.z) : 0;
      seeds.push({
        d,
        x: t && t.x,
        z: t && t.z,
        y: t && t.y,
        inBound: t && Math.abs(t.x) <= CITY && Math.abs(t.z) <= CITY,
        far: d >= 80,
      });
      R.stopTornado();
    }
    R.buyWedge();
    R.setMe(0, 0, 0);
    R.spawnTornado(1);
    R.sim(0.08);
    const farEl = document.getElementById('tornWarn');
    const farHidden = !farEl || farEl.classList.contains('hidden');
    R.stopTornado();
    R.spawnTornado(1, 12, 4);
    R.sim(0.08);
    const nearEl = document.getElementById('tornWarn');
    const nearShown = nearEl && !nearEl.classList.contains('hidden');
    const nearText = nearEl ? nearEl.textContent : '';
    R.stopTornado();
    return {
      seeds,
      minD: Math.min(...seeds.map(s => s.d)),
      allFar: seeds.every(s => s.far),
      allBound: seeds.every(s => s.inBound),
      allGround: seeds.every(s => s.y === 0 || s.y == null),
      farHidden,
      nearShown,
      nearText,
    };
  });
  check(far.seeds.length === 24 && far.allFar, `random spawn ≥80 m from player minD=${far.minD.toFixed(1)}`);
  check(far.allBound, 'random spawn stays inside world bounds');
  check(far.allGround, 'random spawn sits on the ground');
  check(far.farHidden && far.nearShown && /TORNADO NEARBY/i.test(far.nearText),
    `nearby warning farHidden=${far.farHidden} nearShown=${far.nearShown}`);

  const derail = await page.evaluate(() => {
    const R = window.RC;
    if (R.endSlow) R.endSlow();
    R.stopTornado();
    R.restoreTrain();
    R.setTrain(40, 28);
    R.sim(0.08);
    const lead = R.train.lead;
    R.spawnTornado(6, lead[0], lead[2]);
    let derailed = false;
    for (let i = 0; i < 90 && !derailed; i++) {
      R.sim(1 / 30);
      derailed = !!R.train.derailed;
    }
    R.stopTornado();
    const afterEf6 = { derailed: R.train.derailed, oil: R.train.oil, lead: R.train.lead };

    if (R.endSlow) R.endSlow();
    R.buyWedge();
    R.restoreTrain();
    R.setTrain(80, 24);
    R.sim(0.05);
    R.derail({ fromTornado: true, ef: 6, quiet: true });
    const G = R.CTRL.GRAV;
    R.throwTanker({ nearPlayer: false, T: 2.4, tx: R.train.lead[0] + 40, tz: R.train.lead[2] + 10 });
    const samples = [];
    let exploded = false;
    for (let i = 0; i < 240; i++) {
      R.sim(1 / 30);
      const t = R.tanker;
      samples.push({ x: t.x, y: t.y, z: t.z, vy: t.vy, flying: t.flying, exploded: t.exploded });
      if (t.exploded) { exploded = true; break; }
    }
    const flight = samples.filter(s => s.flying && s.vy != null);
    const dvs = [];
    for (let i = 1; i < flight.length; i++) dvs.push(flight[i].vy - flight[i - 1].vy);
    const meanDv = dvs.length ? dvs.reduce((a, b) => a + b, 0) / dvs.length : 0;
    const land = samples[samples.length - 1];
    const gy = land && land.x != null && R.groundY ? R.groundY(land.x, land.z) : 0;
    const parabola = { meanDv, expectDv: -(G || 22) / 30, flightN: flight.length, exploded, landY: land && land.y, gy, landX: land && land.x, landZ: land && land.z };

    R.buyWedge();
    if (R.endSlow) R.endSlow();
    R.restoreTrain();
    R.setTrain(120, 24);
    R.setMe(20, -30, 0);
    R.sim(0.05);
    const meNear = { x: R.me.x, z: R.me.z, hp: R.health };
    R.derail({ fromTornado: true, ef: 6, quiet: true });
    R.throwTanker({ nearPlayer: true, dist: 12, ang: 0, T: 2.2 });
    for (let i = 0; i < 240; i++) {
      R.sim(1 / 30);
      if (R.tanker.exploded) break;
    }
    const near = {
      exploded: R.tanker.exploded,
      landX: R.tanker.landX, landZ: R.tanker.landZ,
      x: R.tanker.x, z: R.tanker.z,
      d: Math.hypot((R.tanker.landX ?? R.tanker.x) - meNear.x, (R.tanker.landZ ?? R.tanker.z) - meNear.z),
      hp: R.health, startHp: meNear.hp, dmg: meNear.hp - R.health,
      firetruck: R.incidents.some(i => i.firetruck || i.fire),
    };

    R.buyWedge();
    if (R.endSlow) R.endSlow();
    R.restoreTrain();
    R.setTrain(160, 24);
    R.setMe(-220, -220, 0);
    R.sim(0.05);
    const meFar = { x: R.me.x, z: R.me.z, hp: R.health };
    R.derail({ fromTornado: true, ef: 6, quiet: true });
    const lead2 = R.train.lead;
    R.throwTanker({ nearPlayer: false, T: 2.2, tx: lead2[0] + 30, tz: lead2[2] + 20 });
    for (let i = 0; i < 240; i++) {
      R.sim(1 / 30);
      if (R.tanker.exploded) break;
    }
    const farP = {
      exploded: R.tanker.exploded,
      hp: R.health, startHp: meFar.hp,
      d: Math.hypot((R.tanker.landX ?? R.tanker.x) - meFar.x, (R.tanker.landZ ?? R.tanker.z) - meFar.z),
    };

    const guaranteed = [];
    for (let k = 0; k < 5; k++) {
      R.restoreTrain();
      R.stopTornado();
      if (R.CTRL.resetTanker) R.CTRL.resetTanker();
      R.setTrain(40 + k * 12, 28);
      R.sim(0.04);
      const L = R.train.lead;
      R.spawnTornado(4, L[0], L[2]);
      let got = false;
      for (let i = 0; i < 50 && !got; i++) {
        R.sim(1 / 30);
        got = !!(R.tanker.flying || R.tanker.exploded || (R.tanker.flyingN > 0));
      }
      guaranteed.push(got);
      R.stopTornado();
    }

    R.restoreTrain();
    if (R.CTRL.resetTanker) R.CTRL.resetTanker();
    R.setTrain(90, 26);
    R.sim(0.04);
    R.derail({ fromTornado: true, ef: 5, quiet: true });
    R.sim(0.45);
    const airCars = R.E.filter(e => e.isTrain && e.G && (e.trainFly || e.tankerFly || e.G.position.y > 4));
    const scatter = { n: airCars.length, fly: airCars.filter(e => e.trainFly || e.tankerFly).length };

    R.restoreTrain();
    if (R.CTRL.resetTanker) R.CTRL.resetTanker();
    R.setTrain(110, 24);
    R.sim(0.04);
    R.derail({ fromTornado: true, ef: 4, quiet: true });
    for (const e of R.E) {
      if (e.isTrain) {
        e.oil = false;
        e.tankerFly = false;
        e.tankerUsed = false;
        e.trainFly = false;
        if (e.part) e.part.oil = false;
      }
    }
    if (R.CTRL.resetTanker) R.CTRL.resetTanker();
    const lead3 = R.train.lead;
    const promoted = R.throwTanker({ nearPlayer: false, T: 2.0, tx: lead3[0] + 24, tz: lead3[2] + 8 });
    const promote = {
      ok: !!(promoted && promoted.e),
      flying: !!(R.tanker.flying),
      named: !!(promoted && promoted.e && promoted.e.def && /TANKER/i.test(promoted.e.def.name)),
    };

    R.restoreTrain();
    if (R.CTRL.resetTanker) R.CTRL.resetTanker();
    R.setTrain(140, 24);
    R.sim(0.04);
    R.derail({ fromTornado: true, ef: 6, quiet: true });
    if (R.CTRL.resetTanker) R.CTRL.resetTanker();
    for (const e of R.E) {
      if (e.isTrain) { e.tankerFly = false; e.tankerUsed = false; e.trainFly = false; }
    }
    R.throwTanker({ nearPlayer: false });
    R.throwTanker({ nearPlayer: false });
    const dual = { count: R.tanker.count, flyingN: R.tanker.flyingN };

    R.stopTornado();
    return { afterEf6, parabola, near, farP, oil: afterEf6.oil, guaranteed, scatter, promote, dual };
  });
  check(derail.afterEf6.derailed === true, 'EF6 funnel on train derails (derailed=true)');
  check(derail.oil, 'train consist includes an oil tanker');
  check(derail.parabola.flightN >= 8, `tanker flight samples ${derail.parabola.flightN}`);
  check(Math.abs(derail.parabola.meanDv - derail.parabola.expectDv) < 0.16,
    `tanker parabola mean Δvy=${derail.parabola.meanDv.toFixed(4)} expect ${derail.parabola.expectDv.toFixed(4)}`);
  check(derail.parabola.exploded, 'tanker explodes at landing');
  check(derail.parabola.landY != null && derail.parabola.landY >= derail.parabola.gy - 0.2,
    `tanker lands on ground y=${derail.parabola.landY && derail.parabola.landY.toFixed(2)} gy=${derail.parabola.gy.toFixed(2)}`);
  check(derail.near.exploded && derail.near.d <= 20,
    `near-player throw lands ${derail.near.d && derail.near.d.toFixed(1)} m away`);
  check(derail.near.dmg > 0, `near-player blast damage dmg=${derail.near.dmg} hp=${derail.near.hp}`);
  check(derail.farP.exploded && derail.farP.hp === derail.farP.startHp,
    `far player takes no blast damage hp=${derail.farP.hp} d=${derail.farP.d && derail.farP.d.toFixed(1)}`);
  check(derail.near.firetruck, 'explosion dispatches a fire truck');
  check(derail.guaranteed && derail.guaranteed.length === 5 && derail.guaranteed.every(Boolean),
    `guaranteed tanker on every EF4+ derail ${JSON.stringify(derail.guaranteed)}`);
  check(derail.scatter && derail.scatter.n >= 4,
    `multiple cars thrown on EF5 n=${derail.scatter && derail.scatter.n} fly=${derail.scatter && derail.scatter.fly}`);
  check(derail.promote && derail.promote.ok && derail.promote.flying,
    `no-oil car acts as tanker flying=${derail.promote && derail.promote.flying} named=${derail.promote && derail.promote.named}`);
  check(derail.dual && derail.dual.flyingN >= 2,
    `EF5-6 can throw 2 tankers flyingN=${derail.dual && derail.dual.flyingN} count=${derail.dual && derail.dual.count}`);

  const kitty = await page.evaluate(() => {
    const R = window.RC;
    if (R.endSlow) R.endSlow();
    R.stopTornado();
    R.buyWedge();
    R.setMe(0, -80, 0);
    R.sim(0.05);
    const exists0 = R.cityCat;
    R.setCityCat(R.me.x + 1.2, R.me.z);
    R.sim(0.04);
    const near = R.cityCat;
    const picked = R.pickUpCat();
    R.sim(0.04);
    const afterPick = R.cityCat;
    const boardEl = document.getElementById('catBoard');
    const boardShown = !!(boardEl && !boardEl.classList.contains('hidden'));

    R.dropCat();
    R.setCityCat(200, 180);
    const G = R.CTRL.GRAV;
    R.spawnTornado(6, 200, 180);
    const samples = [];
    let landed = null;
    for (let i = 0; i < 420; i++) {
      R.sim(1 / 30);
      const c = R.cityCat;
      samples.push({ x: c.x, y: c.y, z: c.z, vy: c.vy, phase: c.phase, carried: c.carried, upright: c.upright });
      if (c.phase === 'dizzy' || (samples.some(s => s.phase === 'flight') && c.phase === 'sit')) {
        landed = c;
        break;
      }
    }
    const flight = samples.filter(s => s.phase === 'flight');
    const dvs = [];
    for (let i = 1; i < flight.length; i++) dvs.push(flight[i].vy - flight[i - 1].vy);
    const meanDv = dvs.length ? dvs.reduce((a, b) => a + b, 0) / dvs.length : 0;
    const land = landed || R.cityCat;
    const gy = land && R.groundY ? R.groundY(land.x, land.z) : 0;
    R.stopTornado();
    if (R.endSlow) R.endSlow();

    R.buyWedge();
    if (R.endSlow) R.endSlow();
    R.setMe(-200, -200, 0);
    R.setCityCat(R.me.x + 1, R.me.z);
    const pick2 = R.pickUpCat();
    const carriedBefore = R.cityCat;
    R.spawnTornado(6, R.me.x + 6, R.me.z + 3);
    for (let i = 0; i < 90; i++) R.sim(1 / 30);
    const carriedAfter = R.cityCat;
    R.stopTornado();
    if (R.endSlow) R.endSlow();
    R.buyWedge();
    return {
      exists: exists0,
      near,
      picked,
      afterPick,
      boardShown,
      G, meanDv, expectDv: -(G || 22) / 30, flightN: flight.length,
      land, gy, hopCat: R.cat,
      pick2, form: R.form, meMode: R.me && R.me.m,
      carriedBefore, carriedAfter,
    };
  });
  check(kitty.exists && kitty.exists.vis, `city cat exists vis=${kitty.exists && kitty.exists.vis} phase=${kitty.exists && kitty.exists.phase}`);
  check(kitty.picked && kitty.afterPick && kitty.afterPick.carried === true, `pick up near cat sets carried=true phase=${kitty.afterPick && kitty.afterPick.phase}`);
  check(kitty.boardShown, 'CAT ON BOARD HUD after pickup');
  check(kitty.flightN >= 8, `uncarried cat flight samples ${kitty.flightN}`);
  check(Math.abs(kitty.meanDv - kitty.expectDv) < 0.12, `cat parabola mean Δvy=${kitty.meanDv.toFixed(4)} expect ${kitty.expectDv.toFixed(4)}`);
  check(kitty.land && kitty.land.y >= kitty.gy - 0.12, `cat lands on ground y=${kitty.land && kitty.land.y.toFixed(2)} gy=${kitty.gy.toFixed(2)}`);
  check(kitty.land && kitty.land.upright, `cat lands upright pitch/roll phase=${kitty.land && kitty.land.phase}`);
  check(kitty.carriedBefore && kitty.carriedBefore.carried === true, 'carried cat before tornado');
  check(kitty.carriedAfter && kitty.carriedAfter.carried === true && kitty.carriedAfter.phase !== 'flight' && kitty.carriedAfter.phase !== 'capture',
    `carried cat stays in car (not tossed separately) phase=${kitty.carriedAfter && kitty.carriedAfter.phase}`);

  const traps = await page.evaluate(() => {
    const R = window.RC;
    if (R.endSlow) R.endSlow();
    R.stopTornado();
    R.buyWedge();
    R.setTraffic(0);
    R.setTrafficCrashes(false);
    const list = R.traps || [];
    const spawnD = list.map(t => Math.hypot(t.x + 3.3, t.z + 45));
    const xs = [-420, -240, -120, 0, 120, 240, 420];
    const onXing = list.filter(t => Math.abs(t.z - 30) < 16 && xs.some(c => Math.abs(t.x - c) < 16));
    const t0 = list[0];
    R.armTrap(t0.id);
    R.setMe(t0.x, t0.z, 0);
    R.sim(0.1);
    const snapPop = (document.getElementById('pop') || {}).innerHTML || '';
    const afterSnap = {
      stuck: !!(R.me && R.me.stuck),
      trapT: R.me && R.me.trapT,
      sprung: !!(R.traps.find(t => t.id === t0.id) || {}).sprung,
      hp: R.health, pop: snapPop, totaled: R.totaled,
    };
    let popAtFree = '';
    for (let i = 0; i < 90; i++) {
      R.sim(1 / 30);
      if (R.me && !R.me.stuck && !popAtFree) popAtFree = (document.getElementById('pop') || {}).innerHTML || '';
    }
    const afterWait = {
      stuck: !!(R.me && R.me.stuck),
      pop: popAtFree,
      immune: R.me && R.me.immune,
      sprung: !!(R.traps.find(t => t.id === t0.id) || {}).sprung,
    };
    R.sim(0.5);
    const duringImmune = { stuck: !!(R.me && R.me.stuck) };
    R.setMe(t0.x + 90, t0.z + 90, 0);
    for (let i = 0; i < 630; i++) R.sim(1 / 30);
    const rearmed = R.traps.find(t => t.id === t0.id);

    R.buyWedge();
    if (R.endSlow) R.endSlow();
    R.applyDamage(87, 'test');
    const hpLow = R.health;
    R.armTrap(t0.id);
    R.setTrap(t0.id, 50, -80);
    R.setMe(50, -80, 0);
    R.sim(0.12);
    const cap = { hpBefore: hpLow, hp: R.health, totaled: R.totaled, form: R.form, stuck: !!(R.me && R.me.stuck) };

    R.buyWedge();
    if (R.endSlow) R.endSlow();
    R.armTrap(t0.id);
    R.setTrap(t0.id, -50, -90);
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', bubbles: true }));
    R.setMe(-50, -90, 0);
    R.sim(0.08);
    const mash0 = R.me && R.me.trapT;
    R.sim(1.05);
    const mash1 = { stuck: !!(R.me && R.me.stuck), trapT: R.me && R.me.trapT, pop: (document.getElementById('pop') || {}).innerHTML || '' };
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW', bubbles: true }));

    R.hopOut();
    R.armTrap(t0.id);
    R.setTrap(t0.id, R.me.x, R.me.z);
    R.sim(0.12);
    const asCat = { form: R.form, stuck: !!(R.me && R.me.stuck), sprung: !!(R.traps.find(t => t.id === t0.id) || {}).sprung };

    return { n: list.length, spawnMin: Math.min(...spawnD), onXing: onXing.length, afterSnap, afterWait, duringImmune, rearmed, cap, mash0, mash1, asCat };
  });
  check(traps.n >= 8 && traps.n <= 12, `trap count ${traps.n} in 8–12`);
  check(traps.spawnMin > 40, `traps not on spawn minD=${traps.spawnMin && traps.spawnMin.toFixed(1)}`);
  check(traps.onXing === 0, 'traps not on train crossings');
  check(traps.afterSnap.stuck && traps.afterSnap.sprung, `drive over trap sticks the car trapT=${traps.afterSnap.trapT}`);
  check(/SNAP!/.test(traps.afterSnap.pop), 'SNAP! toast on trigger');
  check(traps.afterSnap.hp < 100 && traps.afterSnap.hp >= 12 && !traps.afterSnap.totaled,
    `light trap damage hp=${traps.afterSnap.hp} not totaled`);
  check(!traps.afterWait.stuck, 'stuck timer releases after ~1.8s');
  check(/BREAK FREE!/.test(traps.afterWait.pop), 'BREAK FREE! toast on release');
  check(!traps.duringImmune.stuck, 'brief immunity after escaping');
  check(traps.rearmed && traps.rearmed.armed && !traps.rearmed.sprung, `trap re-arms after ~20s sprung=${traps.rearmed && traps.rearmed.sprung}`);
  check(traps.cap.hpBefore <= 15 && traps.cap.hp >= 12 && !traps.cap.totaled && traps.cap.form === 'car',
    `damage cap hp ${traps.cap.hpBefore}→${traps.cap.hp} totaled=${traps.cap.totaled}`);
  check(!traps.mash1.stuck, `mashing gas breaks free faster mash0=${traps.mash0}`);
  check(traps.asCat.form === 'cat' && !traps.asCat.stuck && !traps.asCat.sprung, 'hop-out cat ignores traps');

  const snow = await page.evaluate(() => {
    const R = window.RC;
    R.setSnow(true);
    R.sim(0.4);
    const on = { snow: R.snow, xmas: !!(R.CTRL.xmas && R.CTRL.xmas.on), flakes: R.CTRL.xmas && R.CTRL.xmas.flakes };
    const w0 = R.weather;
    // sit on an icy patch — should feel slippery and toast
    const ice = (R.CTRL.xmas.ice || []).find(i => i.life > 0.5);
    let slip = 0, icePop = '';
    if (ice) {
      R.setMe(ice.x, ice.z, 0);
      R.sim(0.2);
      slip = R.iceSlip(ice.x, ice.z);
      icePop = document.getElementById('pop').innerText;
    }
    // near a plow
    const p0 = R.CTRL.xmas.plows[0];
    R.setMe(p0.G.position.x + 4, p0.G.position.z + 4, 0);
    R.sim(0.25);
    const plowPop = document.getElementById('pop').innerText;
    const startP = { x: p0.G.position.x, z: p0.G.position.z };
    const banks0 = (R.CTRL.xmas.stats && R.CTRL.xmas.stats().banks) || 0;
    for (let i = 0; i < 40; i++) R.sim(0.2);
    const endP = { x: p0.G.position.x, z: p0.G.position.z };
    const banks1 = R.CTRL.xmas.stats().banks;
    const salt = R.CTRL.xmas.salts[0];
    const saltMoved = salt && Math.hypot(salt.G.position.x - p0.G.position.x, salt.G.position.z - p0.G.position.z) < 40;
    R.setMe(salt.G.position.x + 3, salt.G.position.z + 3, 0);
    R.sim(0.3);
    const saltPop = document.getElementById('pop').innerText;
    // salt melts ice
    const patch = (R.CTRL.xmas.ice || []).find(i => i.life > 0.5);
    let melted = false, life0 = 0, life1 = 0;
    if (patch && salt) {
      life0 = patch.life;
      salt.G.position.x = patch.x; salt.G.position.z = patch.z;
      for (let i = 0; i < 20; i++) R.sim(0.2);
      life1 = patch.life;
      melted = life1 < life0;
    }
    const packed = R.CTRL.packCity();
    const snapOk = !!(packed.weather && packed.weather.plows && packed.weather.salts && packed.weather.ice);
    // hop into the plow
    R.setMe(p0.G.position.x + 2, p0.G.position.z, 0);
    R.sim(0.05);
    const hopped = R.CTRL.workButton();
    const riding = !!R.CTRL.workRide;
    R.CTRL.hopOffWork && R.CTRL.hopOffWork();
    R.setSnow(false);
    R.sim(0.2);
    const off = { snow: R.snow, on: !!(R.CTRL.xmas && R.CTRL.xmas.on) };
    return { on, off, w0, slip, icePop, plowPop, saltPop, startP, endP, banks0, banks1,
      saltMoved, melted, life0, life1, snapOk, hopped, riding };
  });
  check(snow.on.snow && snow.on.xmas, 'snow toggle installs flakes/plows');
  check(snow.w0 && snow.w0.plows >= 1 && snow.w0.salts >= 1 && snow.w0.ice >= 4, `plows, salt trucks, ice patches ${JSON.stringify(snow.w0)}`);
  check(snow.slip > 0.2 && /ICY ROAD!/.test(snow.icePop), `icy patch is slippery slip=${snow.slip && snow.slip.toFixed(2)} ${JSON.stringify(snow.icePop)}`);
  check(/SNOWPLOW!/.test(snow.plowPop) && /pushing snow into piles/.test(snow.plowPop), `plow popup ${JSON.stringify(snow.plowPop)}`);
  check(/SALT TRUCK!/.test(snow.saltPop) && /salt melts the ice/.test(snow.saltPop), `salt popup ${JSON.stringify(snow.saltPop)}`);
  check(Math.hypot(snow.endP.x - snow.startP.x, snow.endP.z - snow.startP.z) > 8, 'AI snowplow drives the roads');
  check(snow.banks1 > snow.banks0, `plow leaves roadside piles ${snow.banks0}→${snow.banks1}`);
  check(snow.saltMoved, 'salt truck follows the plow');
  check(snow.melted && snow.life1 < snow.life0, `salt melts ice ${snow.life0}→${snow.life1}`);
  check(snow.snapOk, 'Play Together packs plows, salt, and ice');
  check(snow.hopped && snow.riding, 'player can hop into a plow');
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
  const { page, pageErrs } = await openGame('?v=play19', { width: 1024, height: 768 });
  const pad = await page.evaluate(() => {
    document.body.classList.add('touch');
    const R = window.RC;
    R.startPlay(); if (R.setAutoSnow) R.setAutoSnow(false);
    R.sim(0.2);
    const city = document.getElementById('padCity');
    const hop = document.getElementById('padHop');
    const pick = document.getElementById('padPick');
    city && city.click();
    const open = R.panelOpen;
    R.closeCity();
    R.setCityCat(R.me.x + 1, R.me.z);
    R.sim(0.08);
    const pickShown = pick && !pick.classList.contains('hidden');
    return {
      city: !!(city && hop && pick),
      open,
      hopLabel: hop && hop.textContent,
      pickShown,
      pickLabel: pick && pick.textContent,
    };
  });
  check(pad.city && pad.open, 'iPad CITY button opens City Control');
  check(pad.pickShown && /PICK UP/i.test(pad.pickLabel || ''), `iPad PICK UP when close (${pad.pickLabel})`);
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
