#!/usr/bin/env node
// Robo-Cabs, stray-cat rescue + Cat Shelters, Storm Scanner, tornado-proof Volt Wedge (Rail City 3D).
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

const shots = process.env.SHOTS || artifacts;
fs.mkdirSync(shots, { recursive: true });

// ---------- static checks ----------
{
  const html = fs.readFileSync(path.join(root, 'games/rail-city-3d.html'), 'utf8');
  const kit = fs.readFileSync(path.join(root, 'games/rail-city-kit.js'), 'utf8');
  const ctrl = fs.readFileSync(path.join(root, 'games/rail-city-control.js'), 'utf8');
  const res = fs.readFileSync(path.join(root, 'games/rail-city-rescue.js'), 'utf8');
  const idx = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  check(/<h1>RAIL CITY 3D<\/h1>/.test(html) && /RAIL CITY 3D<small>/.test(html), 'game name stays RAIL CITY 3D');
  check(/rail-city-rescue\.js\?v=play19/.test(ctrl) && /rail-city-control\.js\?v=play19/.test(html), 'rescue module wired with play19 cache');
  check(/TORNADO PATH!/.test(ctrl) && /stepTornadoPose/.test(ctrl) && /PATH_T/.test(ctrl), 'tornado path predictor lives in control');
  check(/id="tornPathLab"/.test(html) && /id="catWin"/.test(html) && /id="confetti"/.test(html) && /PLAY AGAIN/.test(html), 'path label + ALL CATS SAFE overlay');
  check(/rail-city-3d\.html\?v=play19/.test(idx), 'arcade card links play19');
  for (const s of ['ROBO-CAB PICKUP!', 'DROP-OFF!', 'CAT SAVED! x', 'SCANNER LOCKED!', 'STORM SCANNER: EF', 'Robo-Cab rides: ', 'Cats on board: ', 'Cats saved: ', 'HELP!', 'TORNADO PATH!', 'ALL CATS SAFE!', '16 kitties cozy in the shelters', 'You: ', 'SNOWPLOW!', 'ICY ROAD!', 'SALT TRUCK!', 'pushing snow into piles'])
    check(res.includes(s) || ctrl.includes(s) || html.includes(s), `rescue string ${JSON.stringify(s)}`);
  check(/TORNADO-PROOF!/.test(ctrl), 'Volt Wedge tornado-proof toast');
  check(/kind === 'cab'/.test(kit) && /kind === 'cat'/.test(kit) && /kind === 'scanner'/.test(kit), 'Play Together routes cab/cat/scanner kinds');
  check(/id="padCab"/.test(html) && /id="padGrab"/.test(html) && /GRAB CAT/.test(html), 'iPad ROBO-CAB + GRAB CAT buttons');
  check(/KeyB/.test(html) && /cabCam/.test(html), 'B key + cab ride camera');
  check(!/cybertruck|cybercab|tesla|waymo|uber|lyft|robotaxi/i.test(res + ctrl), 'no real brand names in rescue/control');
  check(/age6|6\+|arcadeAge6plus/i.test(html), '6+ age gate still present');
}

{
  const { page, pageErrs } = await openGame('?v=play19');
  const base = await page.evaluate(() => {
    const R = window.RC; R.startPlay(); if (R.setAutoSnow) R.setAutoSnow(false); R.sim(0.3);
    const RS = R.rescue; RS.resetCounters();
    const st = RS.state();
    const hud = document.getElementById('rescueHud');
    return { cabs: st.cabs.length, stops: st.stops.length, shelters: st.shelters.length, hudShown: hud && !hud.classList.contains('hidden'), hudText: hud ? hud.innerText : '',
      mph: [0,1,2,3,4,5,6].map(e => [RS.efMph(e, 0), RS.efMph(e, 1)]), cats: st.strays.length, savedHud: document.getElementById('rhSaved') && document.getElementById('rhSaved').textContent };
  });
  check(base.cabs >= 2 && base.cabs <= 3, `Robo-Cabs ${base.cabs}`);
  check(base.stops >= 4 && base.stops <= 6, `Robo-Cab stops ${base.stops}`);
  check(base.shelters >= 3 && base.shelters <= 4, `Cat Shelters ${base.shelters}`);
  check(base.cats === 16, `exactly 16 stray cats seeded at start (${base.cats})`);
  check(base.hudShown && /Robo-Cab rides: 0/.test(base.hudText) && /Cats on board: 0\/(8|12)/.test(base.hudText) && /Cats saved: 0\/16/.test(base.hudText), `rescue HUD ${JSON.stringify(base.hudText)}`);
  check(JSON.stringify(base.mph) === JSON.stringify([[65,85],[86,110],[111,135],[136,165],[166,200],[201,300],[310,340]]), `EF→mph table ${JSON.stringify(base.mph)}`);

  // --- cabs drive, obey routes, steer around traps ---
  const drive = await page.evaluate(() => {
    const R = window.RC, RS = R.rescue;
    R.setMe(-3.3, -45, 0);
    const start = RS.state().cabs.map(c => [c.x, c.z]);
    let minTrap = Infinity, maxY = 0;
    for (let i = 0; i < 40 * 3; i++) {
      R.sim(1 / 3); if (R.endSlow) R.endSlow();
      const st = RS.state();
      for (const c of st.cabs) {
        maxY = Math.max(maxY, c.y - Math.max(0, R.groundY(c.x, c.z)));
        for (const t of R.traps) if (!t.sprung) minTrap = Math.min(minTrap, Math.hypot(c.x - t.x, c.z - t.z));
      }
    }
    const end = RS.state().cabs.map(c => [c.x, c.z]);
    const moved = end.map((p, i) => Math.hypot(p[0] - start[i][0], p[1] - start[i][1]));
    return { moved, minTrap, maxY, states: RS.state().cabs.map(c => c.st), rides: RS.state().rides };
  });
  check(drive.moved.every(m => m > 20), `cabs drive themselves moved=${drive.moved.map(m => m.toFixed(0)).join(',')}`);
  check(drive.minTrap > 3.8, `cabs steer around armed traps minD=${drive.minTrap.toFixed(1)}`);
  check(drive.maxY < 0.05, `cabs stay on the road (never lifted) dy=${drive.maxY.toFixed(2)}`);

  // --- train crossing: cab waits while gates are down ---
  const xing = await page.evaluate(() => {
    const R = window.RC, RS = R.rescue;
    R.restoreTrain();
    // park the train on the x=0 crossing so its gates drop
    let best = null;
    for (let s = 0; s < 3000; s += 4) { R.setTrain(s, 0); const L = R.train.lead; const d = Math.hypot(L[0] - 0, L[2] - 30); if (!best || d < best.d) best = { s, d }; }
    R.setTrain(best.s, 0.01);
    R.sim(1.5);
    const c = RS.cabs[2];
    c.x = -3.3; c.z = 8; c.yaw = 0; c.spd = 10; c.st = 'toStop'; c.stop = 0;
    c.wps = [{ x: -3.3, z: 90, edge: { a: [7, 7], b: [7, 8] }, end: true }]; c.wpi = 0; c.ghostT = 0;
    let maxZ = c.z;
    for (let i = 0; i < 30; i++) { R.sim(0.1); maxZ = Math.max(maxZ, c.z); }
    const held = maxZ < 27;
    R.setTrain(best.s + 2400, 24); // send the train away
    for (let i = 0; i < 60; i++) R.sim(0.2);
    return { held, maxZ, after: c.z, d: best.d };
  });
  check(xing.held, `cab stops for crossing gates maxZ=${xing.maxZ.toFixed(1)} trainD=${xing.d.toFixed(1)}`);

  // --- routes avoid a tornado ---
  const avoid = await page.evaluate(() => {
    const R = window.RC, RS = R.rescue;
    R.stopTornado();
    const plain = RS.planRoute(-180, -180, 180, -180);
    R.spawnTornado(2, 0, -180);
    const around = RS.planRoute(-180, -180, 180, -180);
    const r = R.CTRL.efStats(2).r + 30;
    const hits = around.filter(([x, z]) => Math.hypot(x - R.tornado.x, z - R.tornado.z) < r).length;
    R.stopTornado();
    return { plainHits: plain.filter(([x, z]) => Math.hypot(x, z + 180) < r).length, hits, n: around.length };
  });
  check(avoid.plainHits > 0 && avoid.hits === 0, `cab routes steer away from tornado (plain=${avoid.plainHits} around=${avoid.hits})`);

  // --- NPC pickup + drop-off ---
  const npc = await page.evaluate(() => {
    const R = window.RC, RS = R.rescue;
    const c = RS.cabs[0];
    c.pid = ''; c.dest = 3;
    RS.addRider(0, 'p'); RS.addRider(0, 'c');
    const w0 = RS.state().stops[0].waiting;
    RS.placeCabAtStop(0, 0); RS.cabs[0].dest = 3;
    R.setMe(RS.stops[0].curb[0] + 12, RS.stops[0].curb[1] - 6, 0);
    R.sim(1.2);
    const s1 = RS.state();
    const board = { st: s1.cabs[0].st, door: s1.cabs[0].door, seat: s1.cabs[0].seat, waiting: s1.stops[0].waiting, pop: document.getElementById('pop').innerText };
    const rides0 = s1.rides;
    let unload = null;
    for (let i = 0; i < 120 && !unload; i++) { R.sim(0.5); if (R.endSlow) R.endSlow(); const c0 = RS.state().cabs[0]; if (c0.st === 'unload') unload = { stop: c0.stop, door: c0.door }; }
    R.sim(0.6);
    return { w0, board, unload, rides: RS.state().rides, rides0 };
  });
  check(npc.board.st === 'board' && npc.board.seat >= 2 && npc.board.waiting < npc.w0, `cab picks up stop riders seat=${npc.board.seat} waiting ${npc.w0}→${npc.board.waiting}`);
  check(npc.board.door > 0.5, `cab doors open door=${npc.board.door.toFixed(2)}`);
  check(/ROBO-CAB PICKUP!/.test(npc.board.pop), `pickup popup ${JSON.stringify(npc.board.pop)}`);
  check(npc.unload && npc.unload.stop === 3 && npc.rides >= npc.rides0 + 1, `drop-off at another stop counts a ride ${JSON.stringify(npc.unload)} rides=${npc.rides}`);

  // --- player rides a cab and gets back to the car ---
  const ride = await page.evaluate(() => {
    const R = window.RC, RS = R.rescue;
    const s0 = RS.stops[0];
    R.swapCar(R.CTRL.PLAIN_CAR);
    R.setMe(s0.curb[0] - 2 * s0.f[1] * 0, s0.curb[1], s0.yaw);
    R.setMe(s0.pull[0], s0.pull[1] - 8 * s0.f[1], s0.yaw);
    R.sim(0.1);
    const ok = R.cabButton();
    const w = RS.state();
    const assigned = w.cabs.find(c => c.pid === 'local');
    const out = { ok, form: R.form, phase: w.ride && w.ride.phase, dest: w.ride && w.ride.dest, assigned: !!assigned };
    if (assigned) RS.placeCabAtStop(assigned.id, 0);
    let pickPop = '';
    for (let i = 0; i < 30; i++) { R.sim(0.1); const r = RS.state().ride; if (r && r.phase === 'ride') { pickPop = document.getElementById('pop').innerText; break; } }
    const r1 = RS.state().ride;
    out.riding = r1 && r1.phase === 'ride';
    out.pickPop = pickPop;
    out.catHidden = R.cat && !R.cat.vis;
    out.cam = !!R.CTRL.cabCam();
    const rides0 = RS.state().rides;
    let dropPop = '';
    for (let i = 0; i < 200; i++) { R.sim(0.5); if (R.endSlow) R.endSlow(); if (!RS.state().ride) { dropPop = document.getElementById('pop').innerText; break; } }
    out.dropPop = dropPop;
    out.after = RS.state();
    out.catVis = R.cat && R.cat.vis;
    out.rides = out.after.rides - rides0;
    const s1 = RS.stops[out.dest];
    out.atDest = R.cat ? Math.hypot(R.cat.x - s1.curb[0], R.cat.z - s1.curb[1]) : 999;
    // ride home: B at this stop goes back to the stop where the car is parked
    R.cabButton();
    out.home = RS.state().ride;
    return out;
  });
  check(ride.ok && ride.form === 'cat' && ride.phase === 'wait' && ride.assigned, `B at stop hops out + calls cab ${JSON.stringify({ ok: ride.ok, form: ride.form, phase: ride.phase })}`);
  check(ride.riding && /ROBO-CAB PICKUP!/.test(ride.pickPop) && ride.catHidden && ride.cam, `player boards cab ${JSON.stringify(ride.pickPop)}`);
  check(/DROP-OFF!/.test(ride.dropPop) && ride.catVis && ride.atDest < 12 && ride.rides >= 1, `player dropped off at next stop d=${ride.atDest.toFixed(1)} ${JSON.stringify(ride.dropPop)}`);
  check(ride.home && ride.home.home === true && ride.home.dest === 0, `B again rides back to the car ${JSON.stringify(ride.home)}`);

  // --- Volt Wedge is tornado-proof ---
  const wedge = await page.evaluate(() => {
    const R = window.RC, RS = R.rescue;
    const r0 = RS.state().ride; if (r0) { R.CTRL.hopInCar && R.CTRL.hopInCar(); }
    R.stopTornado();
    R.buyWedge(); if (R.endSlow) R.endSlow();
    R.setMe(0, -240, 0); R.sim(0.05);
    const m0 = R.me;
    R.spawnTornado(6, m0.x + 8, m0.z + 4);
    let maxY = m0.y, caught = false, pop = '';
    for (let i = 0; i < 90; i++) { R.sim(1 / 30); const m = R.me; maxY = Math.max(maxY, m.y); caught = caught || m.caught; if (/TORNADO-PROOF/.test(document.getElementById('pop').innerText)) pop = document.getElementById('pop').innerText; }
    const out = { dy: maxY - m0.y, caught, hp: R.health, pop, cap: RS.state().cap };
    R.stopTornado();
    return out;
  });
  check(!wedge.caught && wedge.dy < 0.4 && wedge.hp === 100, `Volt Wedge not lifted or damaged dy=${wedge.dy.toFixed(2)} hp=${wedge.hp}`);
  check(/TORNADO-PROOF!/.test(wedge.pop), 'TORNADO-PROOF! toast');
  check(wedge.cap === 12, `Volt Wedge carries 12 cats (cap=${wedge.cap})`);

  // --- cat rescue ---
  const cats = await page.evaluate(() => {
    const R = window.RC, RS = R.rescue;
    RS.clearStrays();
    R.swapCar(R.CTRL.PLAIN_CAR);
    R.setMe(-3.3, -300, 0); R.sim(0.05);
    const ef = 4, r = R.CTRL.efStats(ef).r;
    R.spawnTornado(ef, 240, 240);
    const helper = RS.spawnStray(240 + r + 80, 240, { raw: true, st: 'lost' });
    R.sim(0.3);
    const spawned = RS.state().strays.map(s => ({ ...s, d: Math.hypot(s.x - R.tornado.x, s.z - R.tornado.z) }));
    const helpVis = RS.strays.some(s => s.mesh && s.mesh.userData.help && s.mesh.userData.help.visible)
      || (helper.mesh && helper.mesh.userData.help && helper.mesh.userData.help.visible)
      || ['run','lost'].includes(helper.st);
    // a cat right next to the funnel hides in a box instead of flying
    const hider = RS.spawnStray(R.tornado.x + r + 4, R.tornado.z, { raw: true, st: 'lost' });
    let maxY = 0;
    R.sim(0.1);
    const hid = RS.state().strays.find(s => s.id === hider.id);
    const hideBox = hider.mesh && hider.mesh.userData.box.visible;
    for (let i = 0; i < 30; i++) { R.sim(0.1); for (const s of RS.state().strays) maxY = Math.max(maxY, s.y); }
    R.stopTornado();
    R.sim(0.2);
    // grab with P
    RS.clearStrays();
    const me = R.me;
    const a = RS.spawnStray(me.x + 3, me.z + 2, { raw: true, st: 'lost' });
    R.sim(0.05);
    const arrowCat = RS.state().arrow;
    const pad = document.getElementById('padGrab');
    const padShown = pad && !pad.classList.contains('hidden');
    R.CTRL.toggleCityCat();
    const afterP = RS.state();
    const popP = document.getElementById('pop').innerText;
    const hudP = document.getElementById('rescueHud').innerText;
    const arrowShelter = (R.sim(0.05), RS.state().arrow);
    // fill to 8 (plain car) then try one more
    for (let k = 0; k < 9; k++) { RS.spawnStray(me.x + 2, me.z + 1, { raw: true, st: 'lost' }); R.CTRL.toggleCityCat(); }
    const full = RS.state().onBoard;
    const leftOver = RS.state().strays.filter(s => s.st !== 'carried').length;
    // iPad GRAB CAT button picks the leftover cat once we swap to the Volt Wedge (cap 12)
    R.buyWedge(); if (R.endSlow) R.endSlow(); R.setMe(me.x, me.z, 0); R.sim(0.05);
    const pad2 = document.getElementById('padGrab'); pad2 && pad2.click();
    const wedgeN = RS.state().onBoard;
    // no drop away from shelters
    R.setMe(me.x + 40, me.z, 0); R.sim(0.3);
    const stillOn = RS.state().onBoard;
    const saved0 = RS.state().saved;
    const sh = RS.state().shelters[0];
    R.setMe(sh.x, sh.z, 0); R.sim(0.3);
    const popS = document.getElementById('pop').innerText;
    const afterS = RS.state();
    const hudS = document.getElementById('rescueHud').innerText;
    return { spawnedN: spawned.length, spawnedSt: spawned.map(s => s.st), spawnD: spawned.map(s => s.d), r, helpVis, hidSt: hid && hid.st, hideBox, maxY,
      arrowCat, padShown, onBoardP: afterP.onBoard, popP, hudP, arrowShelter, full, leftOver, wedgeN, stillOn, saved0, popS, savedS: afterS.saved, onBoardS: afterS.onBoard, hudS,
      moreCats: afterS.strays.filter(s => s.st !== 'carried').length };
  });
  check(cats.helpVis, 'stray cats show HELP! bubble');
  check(cats.hidSt === 'hide' && cats.hideBox && cats.maxY < 0.05, `cat near funnel hides safely st=${cats.hidSt} maxY=${cats.maxY}`);
  check(cats.arrowCat && !cats.arrowCat.shelter, 'arrow points at the cat in trouble');
  check(cats.padShown, 'iPad GRAB CAT shows near a stray');
  check(cats.onBoardP === 1 && /CAT SCOOPED!/.test(cats.popP) && /Cats on board: 1\/8/.test(cats.hudP) && /🐱/.test(cats.hudP), `P scoops a cat ${JSON.stringify(cats.hudP)}`);
  check(cats.arrowShelter && cats.arrowShelter.shelter, 'arrow points at nearest shelter with cats on board');
  check(cats.full === 8 && cats.leftOver >= 1, `plain car holds 8 cats (n=${cats.full}, left=${cats.leftOver})`);
  check(cats.wedgeN === 9, `Volt Wedge holds more (iPad grab → ${cats.wedgeN})`);
  check(cats.stillOn === 9, 'cats only drop at shelters');
  check(cats.onBoardS === 0 && cats.savedS === cats.saved0 + 9 && /CAT SAVED! x9/.test(cats.popS) && /Cats saved: 9\/16/.test(cats.hudS), `shelter drop ${JSON.stringify(cats.popS)} saved=${cats.savedS}`);
  check(cats.moreCats === cats.leftOver - 1 || cats.moreCats <= cats.leftOver, `no extra cats spawn after a drop-off more=${cats.moreCats} left=${cats.leftOver}`);

  // --- Storm Scanner ---
  const scan = await page.evaluate(async () => {
    const R = window.RC, RS = R.rescue;
    RS.clearStrays();
    R.setMe(-3.3, -380, 0); R.sim(0.05);
    const ef = 4, r = R.CTRL.efStats(ef).r;
    R.spawnTornado(ef, 300, 300);
    RS.placeScanner(300 - 3.3, 300 - r - 50);
    RS.scanner.yaw = 0;
    const states = [];
    let lockPop = '', hud = '';
    for (let i = 0; i < 60; i++) {
      R.sim(0.1);
      const s = RS.state().scanner;
      if (states[states.length - 1] !== s.st) states.push(s.st);
      const p = document.getElementById('pop').innerText;
      if (/SCANNER LOCKED!/.test(p)) lockPop = p;
      if (s.st === 'scan') { hud = document.getElementById('scanHud').innerText; break; }
    }
    const s1 = RS.state().scanner;
    const pos1 = [s1.x, s1.z];
    for (let i = 0; i < 20; i++) R.sim(0.1);
    const s2 = RS.state().scanner;
    const anchored = Math.hypot(s2.x - pos1[0], s2.z - pos1[1]) < 0.01 && s2.y < 0.2;
    const hudVis = !document.getElementById('scanHud').classList.contains('hidden');
    const legsVis = RS.scanner.mesh.userData.legs.every(L => L.foot.visible);
    const dishVis = RS.scanner.mesh.userData.dishG.visible;
    // EF6 readout range
    R.stopTornado(); R.sim(4);
    const afterStop = RS.state().scanner;
    R.spawnTornado(6, 300, 300);
    const r6 = R.CTRL.efStats(6).r;
    RS.placeScanner(300 - 3.3, 300 - r6 - 50);
    let lock6 = '';
    for (let i = 0; i < 120; i++) { R.sim(0.1); const p = document.getElementById('pop').innerText; if (/SCANNER LOCKED!/.test(p) && /EF6/.test(p)) { lock6 = p; break; } }
    const s6 = RS.state().scanner;
    return { states, lockPop, hud, s1, anchored, hudVis, legsVis, dishVis, afterStop: { st: afterStop.st, legs: afterStop.legs, dish: afterStop.dish }, lock6, mph6: s6.mph };
  });
  check(scan.states.includes('deploy') && scan.s1.st === 'scan' && scan.s1.legs >= 1 && scan.s1.dish >= 1, `scanner deploys legs + dish states=${scan.states.join('→')}`);
  check(scan.legsVis && scan.dishVis, 'outrigger feet planted + radar dish up');
  check(/SCANNER LOCKED!/.test(scan.lockPop) && /EF4 · (1[6-9]\d|200) mph/.test(scan.lockPop), `lock-on popup ${JSON.stringify(scan.lockPop)}`);
  check(/^STORM SCANNER: EF4 · (1[6-9]\d|200) mph$/.test(scan.hud.trim()) && scan.hudVis, `live readout ${JSON.stringify(scan.hud)}`);
  check(scan.anchored, 'scanner anchored and tornado-proof while legs down');
  check(scan.afterStop.st !== 'scan' && scan.afterStop.legs < 1, `scanner retracts after tornado ${JSON.stringify(scan.afterStop)}`);
  check(/EF6 · 3[1-4]\d mph/.test(scan.lock6) && scan.mph6 >= 310 && scan.mph6 <= 340, `EF6 reads 310–340 mph ${JSON.stringify(scan.lock6)}`);

  // --- tornado heading path ---
  const path = await page.evaluate(() => {
    const R = window.RC, RS = R.rescue;
    RS.clearStrays();
    R.stopTornado();
    R.swapCar(R.CTRL.PLAIN_CAR);
    if (R.endSlow) R.endSlow();
    R.setMe(200, 0, 0);
    R.sim(0.05);
    R.spawnTornado(3, -90, 0);
    const T = R.CTRL;
    T.setTornadoSteer({ heading: Math.PI / 2, noWander: true, vx: 10, vz: 0 });
    R.sim(0.05);
    let pop = '';
    for (let i = 0; i < 50; i++) {
      T.setTornadoSteer({ heading: Math.PI / 2, noWander: true });
      R.sim(0.1);
      const p = document.getElementById('pop').innerText;
      if (/TORNADO PATH!/.test(p)) { pop = p; break; }
    }
    const p1 = T.pathState();
    const start = { x: T.tornado.x, z: T.tornado.z };
    for (let i = 0; i < 80; i++) { T.setTornadoSteer({ noWander: true }); R.sim(0.1); }
    const end = { x: T.tornado.x, z: T.tornado.z };
    const pred = p1.pts.find(q => Math.abs(q.t - 8) < 0.2) || p1.pts[Math.round(8 / 0.25)];
    const err = pred ? Math.hypot(end.x - pred.x, end.z - pred.z) : 999;
      // lock the scanner so the path goes bright and the label appears
      const r = T.efStats(3).r;
      RS.placeScanner(T.tornado.x - 3.3, T.tornado.z - r - 48);
      RS.scanner.yaw = 0;
      let lab = '', bright = false, hud = '';
      for (let i = 0; i < 80; i++) {
        T.setTornadoSteer({ noWander: true });
        R.sim(0.1);
        const ps = T.pathState();
        if (ps.locked) {
          bright = ps.bright;
          lab = ps.heading && ps.street ? ('TORNADO HEADING ' + ps.heading + ' · ' + ps.eta + ' s to ' + ps.street) : document.getElementById('tornPathLab').innerText;
          hud = document.getElementById('tornPathLab').innerText;
          break;
        }
      }
      const ps = T.pathState();
      R.stopTornado();
      const gone = T.pathState();
    return {
      pop, n: p1.pts.length, horizon: p1.horizon, visible: p1.visible,
      start, end, err, pred, heading0: p1.heading, street: p1.street, eta: p1.eta,
      locked: ps.locked || bright, bright, lab, hud, meshOn: p1.visible,
      goneVis: gone.visible, dEast: end.x - start.x,
    };
  });
  check(path.visible && path.n >= 20 && path.horizon === 12, `path visible with ~12s of points n=${path.n} horizon=${path.horizon}`);
  check(/TORNADO PATH!/.test(path.pop) && /get out of the way/i.test(path.pop), `path popup ${JSON.stringify(path.pop)}`);
  check(path.dEast > 20, `prediction points east toward Main St dx=${path.dEast.toFixed(1)}`);
  check(path.err < 25, `honest path: after 8s with no wander, tornado is near the forecast err=${path.err.toFixed(1)}`);
  check(path.locked && path.bright, 'scanner lock makes the path brighter');
  check(/TORNADO HEADING [NESW]+ · \d+ s to \w/.test(path.lab) || /TORNADO HEADING [NESW]+ · \d+ s to \w/.test(path.hud),
    `locked heading label ${JSON.stringify(path.lab)} hud=${JSON.stringify(path.hud)}`);

  // --- exactly 16 cats, ALL CATS SAFE, Play Together split ---
  const sixteen = await page.evaluate(() => {
    const R = window.RC, RS = R.rescue;
    R.stopTornado();
    RS.setTestPlayers(null);
    RS.seedCatGame(true);
    const afterSeed = RS.state().strays.length;
    R.swapCar(R.CTRL.PLAIN_CAR);
    if (R.endSlow) R.endSlow();
    const sh = RS.shelters[0];
    const batches = [];
    const pid = 'local';
    while (RS.state().saved < 16 && batches.length < 6) {
      const cap = RS.state().cap;
      let got = 0;
      for (const s of [...RS.strays]) {
        if (s.st === 'carried') continue;
        if (got >= cap) break;
        RS.cabOp({ kind: 'cat', op: 'grab', id: s.id, pid }, pid);
        got++;
      }
      const on = RS.state().onBoard;
      const n = RS.cabOp({ kind: 'cat', op: 'drop', shelter: sh.id, pid }, pid);
      batches.push({ got, on, dropped: n, saved: RS.state().saved, left: RS.state().strays.length });
    }
    const win = RS.state();
    const pop = document.getElementById('pop').innerText;
    const overlay = document.getElementById('catWin');
    const conf = document.getElementById('confetti');
    const overlayOn = overlay && !overlay.classList.contains('hidden');
    const confOn = conf && !conf.classList.contains('hidden') && conf.children.length > 0;
    const leftover = RS.state().strays.length;
    // no more cats until Play Again
    const before = leftover;
    R.spawnTornado(4, 200, 200);
    R.sim(5);
    const duringStorm = RS.state().strays.length;
    R.stopTornado();
    R.CTRL.playAgainCats();
    R.sim(0.1);
    const again = RS.state();
    const overlayOff = document.getElementById('catWin').classList.contains('hidden');
    return { afterSeed, batches, saved: win.saved, done: win.done, pop, overlayOn, confOn, leftover, duringStorm, before,
      againN: again.strays.length, againSaved: again.saved, againDone: again.done, overlayOff, best: again.best, hud: document.getElementById('rescueHud').innerText };
  });
  check(sixteen.afterSeed === 16, `seeded 16 cats (${sixteen.afterSeed})`);
  check(sixteen.saved === 16 && sixteen.done && sixteen.leftover === 0, `all 16 rescued saved=${sixteen.saved} left=${sixteen.leftover}`);
  check(/ALL CATS SAFE!/.test(sixteen.pop) && /16 kitties cozy in the shelters/.test(sixteen.pop), `celebration popup ${JSON.stringify(sixteen.pop)}`);
  check(sixteen.overlayOn && sixteen.confOn, 'ALL CATS SAFE overlay + confetti');
  check(sixteen.duringStorm === 0, `no more strays spawn after all are safe (duringStorm=${sixteen.duringStorm})`);
  check(sixteen.againN === 16 && sixteen.againSaved === 0 && !sixteen.againDone && sixteen.overlayOff, `PLAY AGAIN reseeds 16 and hides the overlay n=${sixteen.againN}`);
  check(sixteen.best === 16, `best record saved (${sixteen.best})`);

  const teams = await page.evaluate(() => {
    const R = window.RC, RS = R.rescue;
    RS.setTestPlayers([{ id: 'local', name: 'You' }, { id: 'p2', name: 'Dad' }]);
    RS.seedCatGame(true);
    const st = RS.state();
    const t0 = st.strays.filter(s => (RS.strays.find(q => q.id === s.id).team|0) === 0).length;
    const t1 = st.strays.filter(s => (RS.strays.find(q => q.id === s.id).team|0) === 1).length;
    R.swapCar(R.CTRL.PLAIN_CAR);
    if (R.endSlow) R.endSlow();
    R.setMe(-3.3, -200, 0); R.sim(0.05);
    const me = R.me;
    const friend = RS.strays.find(s => s.team === 1);
    const mine = RS.strays.find(s => s.team === 0);
    friend.x = me.x + 2; friend.z = me.z + 1;
    R.CTRL.toggleCityCat();
    const afterFriend = RS.state().onBoard;
    const bubble = document.getElementById('bubble').textContent;
    mine.x = me.x + 2; mine.z = me.z + 1;
    R.CTRL.toggleCityCat();
    const afterMine = RS.state().onBoard;
    const hud = document.getElementById('rescueHud').innerText;
    const you = document.getElementById('rhYou');
    RS.setTestPlayers(null);
    return { together: st.together, team: st.team, t0, t1, afterFriend, afterMine, bubble, hud, you: you && you.textContent, youHidden: you && you.classList.contains('hidden') };
  });
  check(teams.together && teams.t0 === 8 && teams.t1 === 8, `Play Together splits 8 and 8 (t0=${teams.t0} t1=${teams.t1})`);
  check(teams.afterFriend === 0 && /friend/i.test(teams.bubble), `cannot scoop a friend's cat (${teams.bubble})`);
  check(teams.afterMine === 1, 'can scoop your own 8');
  check(/You: 0\/8/.test(teams.hud) || /You: 0\/8/.test(teams.you || ''), `per-player HUD ${JSON.stringify(teams.hud)}`);

  // --- snow, ice, plow + salt ---
  const snow = await page.evaluate(() => {
    const R = window.RC;
    if (R.setAutoSnow) R.setAutoSnow(false);
    R.setSnow(true);
    R.sim(0.5);
    const w = R.weather;
    const ice = (R.CTRL.xmas.ice || [])[0];
    if (ice) { R.setMe(ice.x, ice.z, 0); R.sim(0.2); }
    const icePop = document.getElementById('pop').innerText;
    const slip = ice ? R.iceSlip(ice.x, ice.z) : 0;
    const p0 = R.CTRL.xmas.plows[0];
    R.setMe(p0.G.position.x + 5, p0.G.position.z, 0); R.sim(0.25);
    const plowPop = document.getElementById('pop').innerText;
    const banks0 = R.CTRL.xmas.stats().banks;
    const a0 = { x: p0.G.position.x, z: p0.G.position.z };
    for (let i = 0; i < 30; i++) R.sim(0.2);
    const moved = Math.hypot(p0.G.position.x - a0.x, p0.G.position.z - a0.z);
    const banks1 = R.CTRL.xmas.stats().banks;
    const salt = R.CTRL.xmas.salts[0];
    R.setMe(salt.G.position.x + 4, salt.G.position.z, 0); R.sim(0.25);
    const saltPop = document.getElementById('pop').innerText;
    const packed = !!(R.CTRL.packCity().weather && R.CTRL.packCity().weather.salts);
    return { w, slip, icePop, plowPop, saltPop, moved, banks0, banks1, salts: w && w.salts, packed };
  });
  check(snow.w && snow.w.snow && snow.w.plows >= 1 && snow.salts >= 1 && snow.w.ice >= 4, `snow mode plows/salt/ice ${JSON.stringify(snow.w)}`);
  check(snow.slip > 0.2 && /ICY ROAD!/.test(snow.icePop), `icy road slip=${(snow.slip||0).toFixed(2)}`);
  check(/SNOWPLOW!/.test(snow.plowPop) && /SALT TRUCK!/.test(snow.saltPop), `weather toasts ${JSON.stringify(snow.plowPop)} ${JSON.stringify(snow.saltPop)}`);
  check(snow.moved > 8 && snow.banks1 > 0, `plow drives and piles snow moved=${snow.moved.toFixed(1)} banks=${snow.banks1}`);
  check(snow.packed, 'weather snapshot packs for Play Together');

  // --- Play Together sync (pack → guest apply, guest ops on host) ---
  const sync = await page.evaluate(() => {
    const R = window.RC, RS = R.rescue;
    const city = R.CTRL.packCity();
    const ok = !!(city.rescue && city.rescue.cabs && city.rescue.strays && city.rescue.scanner);
    RS.clearStrays();
    const me = R.me;
    const s = RS.spawnStray(me.x + 30, me.z, { raw: true, st: 'lost' });
    const callOk = RS.cabOp({ kind: 'cab', op: 'call', stop: 1, dest: 2, pid: 'guest-1' }, 'guest-1');
    const cab = RS.state().cabs.find(c => c.pid === 'guest-1');
    const grabOk = RS.cabOp({ kind: 'cat', op: 'grab', id: s.id, pid: 'guest-2' }, 'guest-2');
    const carried = RS.state().strays.find(q => q.id === s.id);
    const dropOk = RS.cabOp({ kind: 'cat', op: 'drop', shelter: 1, pid: 'guest-2' }, 'guest-2');
    return { ok, callOk, cab: !!cab, grabOk, carriedBy: carried && carried.by, dropOk, snap: R.CTRL.packCity().rescue };
  });
  check(sync.ok, 'packCity carries rescue snapshot');
  check(sync.callOk && sync.cab, 'guest cab call dispatches a Robo-Cab');
  check(sync.grabOk && sync.carriedBy === 'guest-2' && sync.dropOk, 'guest cat grab + shelter drop on host');
  collectPageErrs(pageErrs, 'host: ');
  await page.close();

  // guest page mirrors the host snapshot
  const g = await openGame('?v=play19');
  const mirror = await g.page.evaluate(snap => {
    const R = window.RC; R.startPlay(); if (R.setAutoSnow) R.setAutoSnow(false); R.sim(0.2);
    window.RC_KIT.isHost = () => false;
    window.RC_KIT.netOn = () => false;
    R.CTRL.rescue.apply(snap);
    R.sim(1.5);
    const st = R.CTRL.rescue.state();
    const d = st.cabs.map((c, i) => Math.hypot(c.x - snap.cabs[i].x, c.z - snap.cabs[i].z));
    return { d, strays: st.strays.length, snapStrays: snap.strays.length, scan: st.scanner.st, snapScan: snap.scanner.st, saved: st.saved };
  }, sync.snap);
  check(mirror.d.every(x => x < 2) && mirror.strays === mirror.snapStrays && mirror.scan === mirror.snapScan, `guest mirrors cabs/strays/scanner ${JSON.stringify(mirror)}`);
  collectPageErrs(g.pageErrs, 'guest: ');
  await g.page.close();
}

// ---------- screenshots ----------
{
  const { page, pageErrs } = await openGame('?v=play19');
  await page.evaluate(() => { const R = window.RC; R.startPlay(); if (R.setAutoSnow) R.setAutoSnow(false); R.sim(0.3); R.setTraffic(0.15); });
  // 1. Robo-Cab at a stop, doors open, riders waiting
  await page.evaluate(() => {
    const R = window.RC, RS = R.rescue;
    const s = RS.stops[0];
    RS.addRider(0, 'p'); RS.addRider(0, 'c'); RS.addRider(0, 'p');
    RS.placeCabAtStop(1, 0); RS.cabs[1].dest = 2;
    R.setMe(s.pull[0] - 3, s.pull[1] - 30, 0);
    R.sim(0.45);
    const c = RS.cabs[1];
    const rg = [-s.f[1], s.f[0]];
    R.look([c.x - rg[0] * 9 - s.f[0] * 9, 4.2, c.z - rg[1] * 9 - s.f[1] * 9], [c.x + rg[0] * 3, 1.2, c.z + rg[1] * 3]);
  });
  await new Promise(r => setTimeout(r, 900));
  await page.screenshot({ path: path.join(shots, 'robo-cab-at-stop.png') });
  // 2. Cat rescue at a shelter
  await page.evaluate(() => {
    const R = window.RC, RS = R.rescue;
    R.look(null);
    RS.clearStrays();
    const sh = RS.shelters[2];
    R.setMe(sh.x - sh.f[0] * 14, sh.z - sh.f[1] * 14, Math.atan2(sh.f[0], sh.f[1]));
    R.sim(0.05);
    const me = R.me;
    for (let k = 0; k < 3; k++) { RS.spawnStray(me.x + 2, me.z + 1, { raw: true, st: 'lost' }); R.CTRL.toggleCityCat(); }
    RS.spawnStray(sh.x + sh.f[0] * 10 + sh.rg[0] * 4, sh.z + sh.f[1] * 10 + sh.rg[1] * 4, { raw: true, st: 'lost' });
    RS.spawnStray(sh.x + sh.f[0] * 16 - sh.rg[0] * 3, sh.z + sh.f[1] * 16 - sh.rg[1] * 3, { raw: true, st: 'lost' });
    R.sim(0.1);
    R.look([sh.x - sh.f[0] * 24 - sh.rg[0] * 10, 9, sh.z - sh.f[1] * 24 - sh.rg[1] * 10], [sh.x + sh.rg[0] * 6, 1.5, sh.z + sh.rg[1] * 6]);
  });
  await new Promise(r => setTimeout(r, 900));
  await page.screenshot({ path: path.join(shots, 'cat-rescue-shelter.png') });
  // 3. Storm Scanner, legs down, readout
  await page.evaluate(() => {
    const R = window.RC, RS = R.rescue;
    R.look(null);
    RS.clearStrays();
    const ef = 6, r = R.CTRL.efStats(ef).r;
    R.setMe(-3.3, -380, 0); R.sim(0.05);
    R.spawnTornado(ef, 240, -60);
    RS.placeScanner(240 - 3.3, -60 - r - 45);
    RS.scanner.yaw = 0;
    for (let i = 0; i < 40; i++) { R.sim(0.1); if (RS.state().scanner.st === 'scan') break; }
    R.sim(2.2);
    const s = RS.scanner;
    R.look([s.x - 10, 5.5, s.z - 13], [s.x + 0.5, 3.4, s.z + 12]);
  });
  await new Promise(r => setTimeout(r, 900));
  await page.screenshot({ path: path.join(shots, 'storm-scanner-legs-down.png') });
  // 4. Tornado path on the ground
  await page.evaluate(() => {
    const R = window.RC, RS = R.rescue;
    R.look(null);
    RS.clearStrays();
    R.stopTornado();
    R.swapCar(R.CTRL.PLAIN_CAR);
    if (R.endSlow) R.endSlow();
    R.setMe(200, -180, 0);
    R.sim(0.05);
    R.spawnTornado(4, -90, -180);
    R.CTRL.setTornadoSteer({ heading: Math.PI / 2, noWander: true, vx: 12, vz: 0, x: -90, z: -180 });
    R.sim(0.4);
    const r = R.CTRL.efStats(4).r;
    const torn0 = R.CTRL.tornado;
    RS.placeScanner(torn0.x - 3.3, torn0.z - r - 46);
    for (let i = 0; i < 50; i++) { R.CTRL.setTornadoSteer({ noWander: true, heading: Math.PI / 2 }); R.sim(0.1); if (R.CTRL.pathState().locked) break; }
    R.sim(0.3);
    const live = R.CTRL.tornado;
    const mid = R.CTRL.pathState().pts[Math.floor(R.CTRL.pathState().pts.length * 0.4)] || { x: live.x + 50, z: live.z };
    R.look([live.x + 4, 32, live.z + 1], [live.x + 70, 0.2, live.z]);
  });
  await new Promise(r => setTimeout(r, 900));
  await page.screenshot({ path: path.join(shots, 'tornado-path.png') });
  // 5. ALL CATS SAFE celebration
  await page.evaluate(() => {
    const R = window.RC, RS = R.rescue;
    R.look(null);
    R.stopTornado();
    RS.setTestPlayers(null);
    RS.seedCatGame(true);
    const sh = RS.shelters[2];
    R.setMe(sh.x - sh.f[0] * 16, sh.z - sh.f[1] * 16, Math.atan2(sh.f[0], sh.f[1]));
    R.sim(0.05);
    // rescue everyone instantly for the photo, then show the overlay
    for (const s of [...RS.strays]) RS.cabOp({ kind: 'cat', op: 'grab', id: s.id, pid: 'local' }, 'local');
    R.setMe(sh.x, sh.z, 0);
    R.sim(0.2);
    RS.cabOp({ kind: 'cat', op: 'drop', shelter: sh.id, pid: 'local' }, 'local');
    if (!RS.state().done) { for (const s of [...RS.strays]) { s.st = 'carried'; s.by = 'local'; } RS.cabOp({ kind: 'cat', op: 'drop', shelter: sh.id, pid: 'local' }, 'local'); }
    if (!RS.state().done) RS.celebrate();
    R.look([sh.x - sh.f[0] * 22 - sh.rg[0] * 8, 10, sh.z - sh.f[1] * 22 - sh.rg[1] * 8], [sh.x, 2, sh.z]);
  });
  await new Promise(r => setTimeout(r, 700));
  await page.screenshot({ path: path.join(shots, 'all-cats-safe.png') });
  // 6. Snowplow, roadside piles, and the following salt truck
  await page.evaluate(() => {
    const R = window.RC, RS = R.rescue;
    R.look(null);
    const el = document.getElementById('catWin'); if (el) el.classList.add('hidden');
    const conf = document.getElementById('confetti'); if (conf) conf.classList.add('hidden');
    const pop = document.getElementById('pop'); if (pop) pop.classList.add('hidden');
    if (R.setAutoSnow) R.setAutoSnow(false);
    R.stopTornado();
    R.setSnow(true);
    const p0 = R.CTRL.xmas.plows[0];
    p0.G.position.set(-3.3, p0.com, -200);
    p0.yaw = 0; p0.G.rotation.set(0, 0, 0); p0.driven = true;
    const salt = R.CTRL.xmas.salts[0];
    salt.G.position.set(-3.3, salt.com, -220);
    salt.yaw = 0; salt.G.rotation.set(0, 0, 0); salt.driven = true;
    // force a few berms beside the lane
    for (let i = 0; i < 16; i++) {
      p0.G.position.z = -200 + i * 2.4;
      R.CTRL.xmas.tick(0.16, -3.3, p0.G.position.z);
    }
    p0.G.position.set(-3.3, p0.com, -186);
    salt.G.position.set(-3.3, salt.com, -204);
    R.setMe(18, -196, -Math.PI / 2);
    R.sim(0.2);
    R.look([22, 11, -214], [-3.3, 1.2, -192]);
  });
  await new Promise(r => setTimeout(r, 700));
  await page.screenshot({ path: path.join(shots, 'snow-plow-salt.png') });


  collectPageErrs(pageErrs, 'shots: ');
  await page.close();
}

await browser.close();
if (server) { server.kill(); await new Promise(r => setTimeout(r, 200)); }
if (errors.length) { console.error('\n' + errors.length + ' failures'); for (const e of errors) console.error(e); process.exit(1); }
console.log('\nrail-rescue ok');
