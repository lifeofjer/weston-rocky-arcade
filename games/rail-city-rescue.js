// Rail City 3D: Gold Robo-Cabs, stray-cat rescue + Cat Shelters, Storm Scanner truck.
// Host simulates; guests mirror the packed snapshot (Play Together kinds 'cab', 'cat', 'scanner').
// Kid rules: cats are never hurt or thrown. Strays hide in a box when a tornado gets close.

export const EF_MPH = [
  [65, 85], [86, 110], [111, 135], [136, 165], [166, 200], [201, 300], [310, 340],
];
export function efMph(ef, frac){
  const r = EF_MPH[Math.max(0, Math.min(6, ef|0))];
  const f = Math.max(0, Math.min(1, frac == null ? 0.5 : frac));
  return Math.round(r[0] + (r[1] - r[0]) * f);
}

const LANE = 3.3;
const CURB = 9.5;
const PULL = 5.4;
const STOP_R = 14;
const GRAB_R = 7.5;
const ZONE_R = 8.5;
const CAP = 8;
const CAP_WEDGE = 12;
const CAB_SPEED = 12;
const SCAN_SPEED = 15;
const CAT_TOTAL = 16;
const TEAM_SHARE = 8;
const SAVE_KEY = 'railCity3dRescue';
const TEAM_COL = [
  {hex:0xff7ad9, css:'#ff7ad9', name:'pink'},
  {hex:0x4cff6a, css:'#4cff6a', name:'green'},
];

function clamp(v, a, b){ return Math.max(a, Math.min(b, v)); }
function lerp(a, b, t){ return a + (b - a) * t; }
function angDiff(a, b){ let d = a - b; return Math.atan2(Math.sin(d), Math.cos(d)); }

export function installRailCityRescue(ctx){
  const {
    THREE, $, scene, camera, GX, XS, RZ, ents, say, popup, rand, pick,
    getMe, getMode, getForm, getKitty, hopOutCat, makeCat,
    hostOk, netOn, sendEvent, broadcast, getPid, findCarByPid,
    getTornado, efStats, getHazards, getTraps, getCrossings, getTrain,
    isWedge, groundY, getPlayers,
  } = ctx;
  const V3 = THREE.Vector3;
  const N = GX.length;
  const gi = v => Math.round((v - GX[0]) / (GX[1] - GX[0]));
  const nodeXZ = (i, j) => [GX[i], GX[j]];
  const okIdx = k => k >= 1 && k <= N - 2; // skip the outer highways

  // ---------- road graph ----------
  function edgeOK(i, j, ni, nj){
    if(!okIdx(ni) || !okIdx(nj)) return false;
    if(ni !== i) return true;
    if(Math.min(GX[j], GX[nj]) === 0 && !XS.includes(GX[i])) return false; // track row: only at crossings
    return true;
  }
  function trapNodes(){
    const s = new Set();
    for(const t of (getTraps() || [])){
      if(t.sprung) continue;
      s.add(gi(t.x) + ',' + gi(t.z));
    }
    return s;
  }
  function hazardList(){ return (getHazards && getHazards()) || []; }
  function inHazard(x, z, hz, pad = 0){
    for(const h of hz) if(Math.hypot(x - h.x, z - h.z) < h.r + pad) return true;
    return false;
  }
  // Dijkstra from node `from` (prev = node we came from, no instant U-turn) to node `to`.
  function planRoute(from, to, prev){
    const hz = hazardList(), traps = trapNodes();
    const key = (i, j) => i * N + j;
    const dist = new Float64Array(N * N).fill(Infinity);
    const par = new Int32Array(N * N).fill(-1);
    const done = new Uint8Array(N * N);
    dist[key(from[0], from[1])] = 0;
    for(let it = 0; it < N * N; it++){
      let bk = -1, bd = Infinity;
      for(let k = 0; k < N * N; k++) if(!done[k] && dist[k] < bd){ bd = dist[k]; bk = k; }
      if(bk < 0) break;
      done[bk] = 1;
      const i = Math.floor(bk / N), j = bk % N;
      if(i === to[0] && j === to[1]) break;
      for(const [di, dj] of [[1,0],[-1,0],[0,1],[0,-1]]){
        const ni = i + di, nj = j + dj;
        if(!edgeOK(i, j, ni, nj)) continue;
        if(bk === key(from[0], from[1]) && prev && ni === prev[0] && nj === prev[1]) continue;
        const [x, z] = nodeXZ(ni, nj);
        let c = 1;
        const isTo = ni === to[0] && nj === to[1];
        if(!isTo && traps.has(ni + ',' + nj)) c += 40;
        if(inHazard(x, z, hz)) c += 60;
        const mx = (x + GX[i]) / 2, mz = (z + GX[j]) / 2;
        if(inHazard(mx, mz, hz)) c += 30;
        const nk = key(ni, nj);
        if(dist[bk] + c < dist[nk]){ dist[nk] = dist[bk] + c; par[nk] = bk; }
      }
    }
    const tk = key(to[0], to[1]);
    if(!isFinite(dist[tk])){
      if(prev) return planRoute(from, to, null);
      return [from];
    }
    const out = [];
    for(let k = tk; k >= 0; k = par[k]){ out.push([Math.floor(k / N), k % N]); if(k === key(from[0], from[1])) break; }
    return out.reverse();
  }
  function segDir(a, b){ return [Math.sign(b[0] - a[0]), Math.sign(b[1] - a[1])]; }
  function lanePt(a, b, along, off){
    const [ax, az] = nodeXZ(a[0], a[1]);
    const f = segDir(a, b), rg = [-f[1], f[0]];
    return [ax + f[0] * along + rg[0] * off, az + f[1] * along + rg[1] * off];
  }
  function segLen(a, b){ const [ax, az] = nodeXZ(a[0], a[1]), [bx, bz] = nodeXZ(b[0], b[1]); return Math.hypot(bx - ax, bz - az); }
  // Waypoints from the vehicle's current edge (a->b) along `nodes` (starting at b).
  function buildWps(edge, nodes, final){
    const wps = [];
    const L0 = segLen(edge.a, edge.b);
    const e0 = lanePt(edge.a, edge.b, L0 - 9, LANE);
    wps.push({x: e0[0], z: e0[1], edge: {a: edge.a, b: edge.b}});
    for(let k = 0; k < nodes.length - 1; k++){
      const a = nodes[k], b = nodes[k + 1], L = segLen(a, b);
      const en = lanePt(a, b, 9, LANE);
      wps.push({x: en[0], z: en[1], edge: {a, b}});
      const isLast = k === nodes.length - 2;
      if(isLast && final){
        const p = final(a, b);
        if(p){ wps.push({x: p[0], z: p[1], edge: {a, b}, end: true}); continue; }
      }
      const ex = lanePt(a, b, L - 9, LANE);
      wps.push({x: ex[0], z: ex[1], edge: {a, b}, end: isLast});
    }
    if(nodes.length < 2){
      if(final){ const p = final(edge.a, edge.b); if(p) wps.push({x: p[0], z: p[1], edge: {a: edge.a, b: edge.b}, end: true}); }
      wps[wps.length - 1].end = true;
    }
    return wps;
  }

  // ---------- shared visuals ----------
  function canvasTex(w, h, draw){
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'); draw(g, w, h);
    const t = new THREE.CanvasTexture(c);
    if(THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }
  function roundRect(g, x, y, w, h, r){ g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
  function bubbleMat(text, bg, fg){
    const tex = canvasTex(256, 128, (g, w, h) => {
      g.fillStyle = bg; g.strokeStyle = '#000'; g.lineWidth = 8;
      roundRect(g, 8, 8, w - 16, h - 40, 26); g.fill(); g.stroke();
      g.beginPath(); g.moveTo(w / 2 - 18, h - 34); g.lineTo(w / 2, h - 6); g.lineTo(w / 2 + 18, h - 34); g.closePath(); g.fill(); g.stroke();
      g.fillStyle = bg; g.fillRect(w / 2 - 14, h - 40, 28, 10);
      g.fillStyle = fg; g.font = 'bold 54px Arial Black, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(text, w / 2, (h - 32) / 2 + 4);
    });
    return new THREE.SpriteMaterial({map: tex, depthTest: true, transparent: true});
  }
  const HELP_MAT = bubbleMat('HELP!', '#fff', '#e01818');
  const SAFE_MAT = bubbleMat('SAFE', '#bff7c6', '#126b22');
  function pawSign(title, color){
    return canvasTex(256, 128, (g, w, h) => {
      g.fillStyle = color; g.fillRect(0, 0, w, h);
      g.strokeStyle = '#fff'; g.lineWidth = 10; g.strokeRect(5, 5, w - 10, h - 10);
      g.fillStyle = '#fff';
      const px = 52, py = 64;
      g.beginPath(); g.ellipse(px, py + 12, 22, 18, 0, 0, 7); g.fill();
      for(const [dx, dy] of [[-22, -12], [-8, -26], [8, -26], [22, -12]]){ g.beginPath(); g.ellipse(px + dx, py + dy, 8, 10, 0, 0, 7); g.fill(); }
      g.font = 'bold 30px Arial Black, Arial, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'middle';
      g.fillText('CAT', 96, 46); g.fillText(title, 96, 84);
    });
  }
  const STOP_TEX = canvasTex(256, 128, (g, w, h) => {
    g.fillStyle = '#1b1b22'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#ffcc33'; g.lineWidth = 10; g.strokeRect(5, 5, w - 10, h - 10);
    g.fillStyle = '#ffcc33'; g.font = 'bold 40px Arial Black, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('ROBO-CAB', w / 2, 46); g.font = 'bold 30px Arial, sans-serif'; g.fillText('STOP', w / 2, 92);
  });
  const MAT = {
    gold: new THREE.MeshStandardMaterial({color: 0xffc43a, metalness: .45, roughness: .3, emissive: 0x4a3200, emissiveIntensity: .55}),
    goldDark: new THREE.MeshStandardMaterial({color: 0xd99a1c, metalness: .45, roughness: .35, emissive: 0x2a1800, emissiveIntensity: .5}),
    glass: new THREE.MeshStandardMaterial({color: 0x10161f, metalness: .6, roughness: .12}),
    tire: new THREE.MeshStandardMaterial({color: 0x161616, roughness: .9}),
    lightW: new THREE.MeshStandardMaterial({color: 0xffffff, emissive: 0xfff3c0, emissiveIntensity: 1.6}),
    lightR: new THREE.MeshStandardMaterial({color: 0xff2020, emissive: 0xff1010, emissiveIntensity: 1.2}),
    sensor: new THREE.MeshStandardMaterial({color: 0x30d0ff, emissive: 0x1090ff, emissiveIntensity: 1.4}),
    pole: new THREE.MeshStandardMaterial({color: 0x3a3d44, metalness: .6, roughness: .4}),
    sign: new THREE.MeshBasicMaterial({map: STOP_TEX}),
    white: new THREE.MeshStandardMaterial({color: 0xf4f6f8, roughness: .5}),
    orange: new THREE.MeshStandardMaterial({color: 0xff7a1a, roughness: .5}),
    steel: new THREE.MeshStandardMaterial({color: 0x9aa3ad, metalness: .7, roughness: .35}),
    amber: new THREE.MeshStandardMaterial({color: 0xffb000, emissive: 0xff9000, emissiveIntensity: 1}),
    box: new THREE.MeshStandardMaterial({color: 0xc8955a, roughness: .9}),
    boxDark: new THREE.MeshStandardMaterial({color: 0x9c6c3a, roughness: .9}),
  };
  function wheel(x, z, r = .42){
    const w = new THREE.Mesh(new THREE.CylinderGeometry(r, r, .32, 14), MAT.tire);
    w.rotation.z = Math.PI / 2; w.position.set(x, r, z); return w;
  }

  // Generic angular gold self-driving cab (no real brand).
  function makeCab(){
    const g = new THREE.Group();
    const sh = new THREE.Shape();
    sh.moveTo(-2.4, .38); sh.lineTo(2.45, .38); sh.lineTo(2.45, .82); sh.lineTo(.25, 1.62); sh.lineTo(-2.4, 1.3); sh.closePath();
    const geo = new THREE.ExtrudeGeometry(sh, {depth: 1.96, bevelEnabled: false});
    geo.rotateY(-Math.PI / 2); geo.translate(.98, 0, 0);
    const body = new THREE.Mesh(geo, MAT.gold); body.castShadow = true; g.add(body);
    // glass band
    const gsh = new THREE.Shape();
    gsh.moveTo(-1.9, 1.12); gsh.lineTo(1.5, 1.12); gsh.lineTo(.25, 1.56); gsh.lineTo(-1.9, 1.32); gsh.closePath();
    const ggeo = new THREE.ExtrudeGeometry(gsh, {depth: 2.0, bevelEnabled: false});
    ggeo.rotateY(-Math.PI / 2); ggeo.translate(1.0, 0, 0);
    g.add(new THREE.Mesh(ggeo, MAT.glass));
    const strip = new THREE.Mesh(new THREE.BoxGeometry(1.9, .06, .08), MAT.lightW); strip.position.set(0, .8, 2.46); g.add(strip);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(1.9, .08, .08), MAT.lightR); tail.position.set(0, 1.18, -2.42); g.add(tail);
    const sensor = new THREE.Mesh(new THREE.CylinderGeometry(.22, .26, .22, 12), MAT.sensor); sensor.position.set(0, 1.62, .2); g.add(sensor);
    const roofSign = new THREE.Mesh(new THREE.BoxGeometry(.9, .26, .34), MAT.goldDark); roofSign.position.set(0, 1.7, -.6); g.add(roofSign);
    for(const [x, z] of [[-.92, 1.55], [.92, 1.55], [-.92, -1.55], [.92, -1.55]]) g.add(wheel(x, z));
    const doors = [];
    for(const s of [-1, 1]){
      const piv = new THREE.Group(); piv.position.set(s * .99, 1.42, .1); g.add(piv);
      const d = new THREE.Mesh(new THREE.BoxGeometry(.07, .9, 1.5), MAT.goldDark); d.position.set(0, -.46, 0); piv.add(d);
      piv.userData.side = s; doors.push(piv);
    }
    g.userData = {doors, sensor};
    return g;
  }
  function setDoors(mesh, k){
    for(const p of mesh.userData.doors) p.rotation.z = p.userData.side * k * 1.35;
  }

  const SHIRTS = [0xff4d4d, 0x3aa0ff, 0x5ad35a, 0xffb020, 0xb05aff, 0xff7ad9];
  const SKINS = [0xf2c9a0, 0xd9a072, 0xa86a3f, 0x7a4a2a, 0xffe0bd];
  const HAIRS = [0x2a1a0e, 0x6b3e1a, 0xe8c66a, 0x111111, 0xa0522d];
  function makePerson(seed){
    const r = n => ((seed * 9301 + n * 49297) % 233280) / 233280;
    const g = new THREE.Group();
    const shirt = new THREE.MeshStandardMaterial({color: SHIRTS[Math.floor(r(1) * SHIRTS.length)], roughness: .7});
    const skin = new THREE.MeshStandardMaterial({color: SKINS[Math.floor(r(2) * SKINS.length)], roughness: .7});
    const hair = new THREE.MeshStandardMaterial({color: HAIRS[Math.floor(r(3) * HAIRS.length)], roughness: .8});
    const pants = new THREE.MeshStandardMaterial({color: 0x2c3e66, roughness: .8});
    const eye = new THREE.MeshBasicMaterial({color: 0x111111});
    for(const s of [-1, 1]){ const l = new THREE.Mesh(new THREE.BoxGeometry(.2, .7, .22), pants); l.position.set(s * .13, .35, 0); g.add(l); }
    const body = new THREE.Mesh(new THREE.CylinderGeometry(.3, .34, .8, 10), shirt); body.position.y = 1.1; body.castShadow = true; g.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(.3, 12, 10), skin); head.position.y = 1.78; g.add(head);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(.31, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2.2), hair); cap.position.y = 1.82; g.add(cap);
    for(const s of [-1, 1]){ const e = new THREE.Mesh(new THREE.SphereGeometry(.045, 6, 4), eye); e.position.set(s * .1, 1.82, .27); g.add(e); }
    const arms = [];
    for(const s of [-1, 1]){
      const p = new THREE.Group(); p.position.set(s * .38, 1.42, 0); g.add(p);
      const a = new THREE.Mesh(new THREE.BoxGeometry(.14, .62, .16), shirt); a.position.y = -.3; p.add(a);
      const hnd = new THREE.Mesh(new THREE.SphereGeometry(.09, 6, 5), skin); hnd.position.y = -.64; p.add(hnd);
      p.userData.side = s; arms.push(p);
    }
    g.userData = {arms, person: true};
    return g;
  }
  const CAT_COLORS = [
    {fur: 0x8c8f96, str: 0x5c5f66}, {fur: 0x2a2a2e, str: 0x111114}, {fur: 0xf5f1ea, str: 0xd8cfc2},
    {fur: 0x9a6a3c, str: 0x5e3a1c}, {fur: 0xd8d0c0, str: 0x6e5a48}, {fur: 0xc9c9cf, str: 0x7a7a84},
  ];
  // Stray cats share the tabby's shape but never its orange colors (the orange tabby stays the main cat).
  function makeStrayCat(col){
    const c = makeCat(THREE);
    const cc = CAT_COLORS[(col|0) % CAT_COLORS.length];
    c.traverse(o => {
      if(!o.isMesh || !o.material || !o.material.color) return;
      const hex = o.material.color.getHex();
      if(hex === 0xf0983c){ o.material = o.material.clone(); o.material.color.setHex(cc.fur); }
      else if(hex === 0xa4521a){ o.material = o.material.clone(); o.material.color.setHex(cc.str); }
    });
    c.scale.setScalar(1.6);
    return c;
  }
  function animWave(m, t){
    const u = m.userData;
    if(u.arms){ for(const a of u.arms){ a.rotation.z = a.userData.side > 0 ? -(2.4 + Math.sin(t * 9) * .45) : .12; } }
    else if(u.head){ u.head.rotation.z = Math.sin(t * 6) * .25; if(u.tail) u.tail.rotation.y = Math.sin(t * 7) * .6; }
  }
  function animWalk(m, t){
    const u = m.userData;
    if(u.legs) u.legs.forEach((l, i) => { l.rotation.x = Math.sin(t * 16 + (i % 3 === 0 ? 0 : Math.PI)) * .6; });
    if(u.arms) u.arms.forEach(a => { a.rotation.z = 0; a.rotation.x = Math.sin(t * 10 + a.userData.side) * .5; });
  }

  // ---------- stops ----------
  const STOP_DEFS = [
    {name: 'Maple', a: [-60, -120], b: [-60, -60]},
    {name: 'Depot', a: [60, 60], b: [120, 60]},
    {name: 'Park', a: [-120, -180], b: [-180, -180]},
    {name: 'Market', a: [180, -60], b: [180, 0]},
    {name: 'Hill', a: [-60, 120], b: [-60, 180]},
  ];
  const stops = STOP_DEFS.map((d, id) => {
    const a = [gi(d.a[0]), gi(d.a[1])], b = [gi(d.b[0]), gi(d.b[1])];
    const L = segLen(a, b);
    const mid = lanePt(a, b, L / 2, 0), curb = lanePt(a, b, L / 2, CURB), pull = lanePt(a, b, L / 2, PULL);
    const f = segDir(a, b);
    return {id, name: d.name, a, b, x: mid[0], z: mid[1], curb, pull, yaw: Math.atan2(f[0], f[1]), f, riders: [], meshes: [], spawnT: 1 + id, sig: ''};
  });
  function buildStopMesh(s){
    const g = new THREE.Group();
    const rg = [-s.f[1], s.f[0]];
    g.position.set(s.curb[0] + rg[0] * 1.6, 0, s.curb[1] + rg[1] * 1.6);
    g.rotation.y = s.yaw;
    const roof = new THREE.Mesh(new THREE.BoxGeometry(2.6, .16, 5.2), MAT.gold); roof.position.y = 2.9; roof.castShadow = true; g.add(roof);
    for(const z of [-2.3, 2.3]){ const p = new THREE.Mesh(new THREE.CylinderGeometry(.08, .08, 2.9, 8), MAT.pole); p.position.set(.9, 1.45, z); g.add(p); }
    const back = new THREE.Mesh(new THREE.BoxGeometry(.08, 2.2, 5), new THREE.MeshStandardMaterial({color: 0x9fd8ff, transparent: true, opacity: .35, roughness: .1}));
    back.position.set(1.0, 1.5, 0); g.add(back);
    const bench = new THREE.Mesh(new THREE.BoxGeometry(.6, .12, 3.4), MAT.goldDark); bench.position.set(.55, .55, 0); g.add(bench);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(.08, .08, 4.2, 8), MAT.pole); pole.position.set(-1.1, 2.1, 3.2); g.add(pole);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.2), MAT.sign); sign.position.set(-1.1, 4.0, 3.2); sign.rotation.y = -Math.PI / 2; g.add(sign);
    const sign2 = sign.clone(); sign2.rotation.y = Math.PI / 2; sign2.position.x = -1.06; g.add(sign2);
    const pad = new THREE.Mesh(new THREE.RingGeometry(3.2, 3.6, 32), new THREE.MeshBasicMaterial({color: 0xffcc33, transparent: true, opacity: .75, side: THREE.DoubleSide}));
    pad.rotation.x = -Math.PI / 2; pad.position.set(-2.4, .06, 0); g.add(pad);
    scene.add(g);
    s.group = g;
  }
  stops.forEach(buildStopMesh);
  function riderSpot(s, k){
    const rg = [-s.f[1], s.f[0]];
    const off = (k - 1) * 1.3;
    return [s.curb[0] + rg[0] * .6 + s.f[0] * off, s.curb[1] + rg[1] * .6 + s.f[1] * off];
  }
  function syncRiderMeshes(s){
    const sig = s.riders.map(r => r.k + r.s).join('|');
    if(sig === s.sig) return;
    s.sig = sig;
    for(const m of s.meshes) scene.remove(m);
    s.meshes = s.riders.map((r, k) => {
      const m = r.k === 'c' ? makeStrayCat(r.s) : makePerson(r.s);
      const [x, z] = riderSpot(s, k);
      m.position.set(x, 0, z);
      m.rotation.y = s.yaw - Math.PI / 2;
      scene.add(m);
      return m;
    });
  }

  // ---------- shelters ----------
  const SHELTER_DEFS = [
    {a: [-60, -60], b: [-60, 0], color: '#ff7ab8', hex: 0xffb3d4, title: 'SHELTER'},
    {a: [120, -120], b: [120, -60], color: '#3ab8a8', hex: 0x9fe8dc, title: 'SHELTER'},
    {a: [-180, 120], b: [-120, 120], color: '#8a62d8', hex: 0xd2c2ff, title: 'SHELTER'},
    {a: [180, 120], b: [240, 120], color: '#46a84a', hex: 0xbdf0b0, title: 'SHELTER'},
  ];
  const shelters = SHELTER_DEFS.map((d, id) => {
    const a = [gi(d.a[0]), gi(d.a[1])], b = [gi(d.b[0]), gi(d.b[1])];
    const L = segLen(a, b), f = segDir(a, b), rg = [-f[1], f[0]];
    const mid = lanePt(a, b, L / 2, 0);
    const s = {id, x: mid[0], z: mid[1], f, rg, color: d.color};
    const g = new THREE.Group();
    g.position.set(mid[0] + rg[0] * 13.2, 0, mid[1] + rg[1] * 13.2);
    g.rotation.y = Math.atan2(-rg[0], -rg[1]); // front faces the road
    g.scale.setScalar(1.3);
    const wall = new THREE.MeshStandardMaterial({color: d.hex, roughness: .8});
    const house = new THREE.Mesh(new THREE.BoxGeometry(6, 3.6, 4.2), wall); house.position.y = 1.8; house.castShadow = true; house.receiveShadow = true; g.add(house);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(4.6, 2.2, 4), new THREE.MeshStandardMaterial({color: 0xd94a3a, roughness: .7}));
    roof.position.y = 4.7; roof.rotation.y = Math.PI / 4; roof.scale.set(1, 1, .75); g.add(roof);
    const door = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.1, .1), new THREE.MeshStandardMaterial({color: 0x7a4a26})); door.position.set(0, 1.05, 2.12); g.add(door);
    const signM = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 1.7), new THREE.MeshBasicMaterial({map: pawSign(d.title, d.color)}));
    signM.position.set(0, 3.0, 2.13); g.add(signM);
    for(const x of [-2.2, 2.2]){ const w = new THREE.Mesh(new THREE.BoxGeometry(1, .9, .08), MAT.glass); w.position.set(x, 1.9, 2.13); g.add(w); }
    scene.add(g);
    const zg = new THREE.Group(); zg.position.set(mid[0], .07, mid[1]);
    const zoneMat = new THREE.MeshBasicMaterial({color: 0x5cff7a, transparent: true, opacity: .28, side: THREE.DoubleSide, depthWrite: false});
    const disc = new THREE.Mesh(new THREE.CircleGeometry(ZONE_R, 40), zoneMat); disc.rotation.x = -Math.PI / 2; zg.add(disc);
    const ringMat = new THREE.MeshBasicMaterial({color: 0x9dffb0, transparent: true, opacity: .9, side: THREE.DoubleSide, depthWrite: false});
    const ring = new THREE.Mesh(new THREE.RingGeometry(ZONE_R - .5, ZONE_R, 48), ringMat); ring.rotation.x = -Math.PI / 2; ring.position.y = .02; zg.add(ring);
    const beamMat = new THREE.MeshBasicMaterial({color: 0x7dff96, transparent: true, opacity: .12, side: THREE.DoubleSide, depthWrite: false});
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(ZONE_R, ZONE_R, 7, 32, 1, true), beamMat); beam.position.y = 3.5; zg.add(beam);
    const paw = new THREE.Mesh(new THREE.PlaneGeometry(5, 2.5), new THREE.MeshBasicMaterial({map: pawSign('DROP', '#2f9a44'), transparent: true, opacity: .85, depthWrite: false}));
    paw.rotation.x = -Math.PI / 2; paw.position.y = .04; zg.add(paw);
    scene.add(zg);
    s.group = g; s.zone = zg; s.zoneMat = zoneMat; s.ringMat = ringMat; s.beamMat = beamMat; s.ring = ring;
    return s;
  });

  // ---------- state ----------
  const st = {saved: 0, rides: 0, lockSeq: 0, best: 0, done: false, seeded: false, savedBy: {}};
  try{
    const raw = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
    if(raw){
      st.rides = Math.max(0, raw.rides|0);
      st.best = Math.max(0, raw.best|0);
    }
  }catch(e){}
  function persist(){ try{ localStorage.setItem(SAVE_KEY, JSON.stringify({best: st.best, rides: st.rides})); }catch(e){} }

  let testPlayers = null;
  function setTestPlayers(list){ testPlayers = list; }
  function playerList(){
    if(testPlayers) return testPlayers;
    if(typeof getPlayers==='function') return getPlayers() || [];
    return [{id: myPid(), name:'You'}];
  }
  function together(){ return playerList().length >= 2; }
  function myTeam(){
    if(!together()) return -1;
    const ids = playerList().map(p=>p.id).sort();
    const i = ids.indexOf(myPid());
    return i < 0 ? 0 : (i % 2);
  }
  function canScoop(s){ return !together() || (s.team|0) === myTeam(); }

  // ---------- vehicles (custom meshes, not traffic ents: no tornado lift, no traps) ----------
  function makeVehicle(kind, mesh, edge, along){
    const p = lanePt(edge.a, edge.b, along, LANE);
    const f = segDir(edge.a, edge.b);
    const v = {kind, mesh, x: p[0], z: p[1], yaw: Math.atan2(f[0], f[1]), spd: 0, edge: {a: edge.a, b: edge.b}, wps: [], wpi: 0,
      blockT: 0, ghostT: 0, replanT: 0, tx: p[0], tz: p[1], tyaw: Math.atan2(f[0], f[1])};
    mesh.position.set(v.x, 0, v.z); mesh.rotation.y = v.yaw;
    scene.add(mesh);
    return v;
  }
  function setRoute(v, nodesTo, final){
    const nodes = planRoute(v.edge.b, nodesTo, v.edge.a);
    v.wps = buildWps(v.edge, nodes, final);
    v.wpi = 0;
    v.route = nodes;
  }
  function crossingBlock(v){
    const Xs = (getCrossings && getCrossings()) || [];
    const tr = getTrain && getTrain();
    const fz = Math.cos(v.yaw);
    if(Math.abs(fz) < .5) return false;
    const toRail = (RZ - v.z) * Math.sign(fz);
    if(toRail < 4 || toRail > 20) return false;
    for(const X of Xs){
      if(Math.abs(v.x - X.x) > 10) continue;
      if(X.active) return true;
      if(tr && tr.derailed){
        for(const p of tr.parts || []){
          const P = p.ent && p.ent.G ? p.ent.G.position : p.c;
          if(P && Math.hypot(P.x - X.x, P.z - RZ) < 30) return true;
        }
      }
    }
    return false;
  }
  function aheadBlock(v){
    const Fx = Math.sin(v.yaw), Fz = Math.cos(v.yaw);
    let gap = Infinity;
    const test = (x, z, L) => {
      const rx = x - v.x, rz = z - v.z;
      if(Math.abs(rx) > 20 || Math.abs(rz) > 20) return;
      const ah = rx * Fx + rz * Fz; if(ah <= .5) return;
      const lt = Math.abs(rx * Fz - rz * Fx); if(lt > 2.4) return;
      gap = Math.min(gap, ah - (L || 4.8) / 2 - 2.4);
    };
    for(const e of ents){ if(!e || !e.G || e.isTrain) continue; test(e.G.position.x, e.G.position.z, e.L); }
    for(const o of allVehicles()) if(o !== v) test(o.x, o.z, 5);
    return gap;
  }
  function driveVehicle(v, dt, base){
    if(!v.wps.length || v.wpi >= v.wps.length){ v.spd = Math.max(0, v.spd - 14 * dt); return true; }
    let wp = v.wps[v.wpi];
    let dx = wp.x - v.x, dz = wp.z - v.z, d = Math.hypot(dx, dz);
    while(d < (wp.end ? 1.1 : 4.2)){
      v.edge = {a: wp.edge.a, b: wp.edge.b};
      if(wp.end){ v.wpi = v.wps.length; v.spd = 0; return true; }
      v.wpi++;
      if(v.wpi >= v.wps.length) return true;
      wp = v.wps[v.wpi]; dx = wp.x - v.x; dz = wp.z - v.z; d = Math.hypot(dx, dz);
    }
    // steer around armed traps (cats and riders never get snapped)
    let tx = wp.x, tz = wp.z;
    for(const t of (getTraps() || [])){
      if(t.sprung) continue;
      const ox = v.x - t.x, oz = v.z - t.z, od = Math.hypot(ox, oz);
      if(od < 10 && od > .01){ const push = (10 - od) * 1.1; tx += ox / od * push; tz += oz / od * push; }
    }
    const want = Math.atan2(tx - v.x, tz - v.z);
    const df = angDiff(want, v.yaw);
    let tgt = base * clamp(1 - Math.abs(df) / 1.5, .3, 1);
    if(wp.end) tgt = Math.min(tgt, Math.max(2.2, Math.sqrt(2 * 7 * Math.max(0, d - .6))));
    if(crossingBlock(v)) tgt = 0;
    if(v.ghostT > 0) v.ghostT -= dt;
    else {
      const gap = aheadBlock(v);
      if(gap < 10){
        tgt = Math.min(tgt, Math.max(0, gap * 1.1));
        if(tgt < .5){ v.blockT += dt; if(v.blockT > 3) { v.ghostT = 2.2; v.blockT = 0; } }
      } else v.blockT = 0;
    }
    v.spd += clamp(tgt - v.spd, -14 * dt, 5 * dt);
    if(v.spd < 0) v.spd = 0;
    v.yaw += clamp(df, -2.6 * dt, 2.6 * dt) * clamp(v.spd / 3, .25, 1);
    v.x += Math.sin(v.yaw) * v.spd * dt;
    v.z += Math.cos(v.yaw) * v.spd * dt;
    return false;
  }
  function poseVehicle(v){
    const y = groundY ? Math.max(0, groundY(v.x, v.z)) : 0;
    v.mesh.position.set(v.x, y, v.z);
    v.mesh.rotation.y = v.yaw;
  }

  // Robo-Cabs
  const CAB_N = 3;
  const cabs = [];
  for(let k = 0; k < CAB_N; k++){
    const s = stops[(k * 2) % stops.length];
    const c = makeVehicle('cab', makeCab(), {a: s.a, b: s.b}, 12);
    Object.assign(c, {id: k, st: 'idle', stop: -1, dest: -1, pid: '', door: 0, timer: 0, load: [], seat: 0});
    cabs.push(c);
  }

  // Storm Scanner truck
  function makeScanner(){
    const g = new THREE.Group();
    const bed = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.3, 4.6), MAT.white); bed.position.set(0, 1.25, -.9); bed.castShadow = true; g.add(bed);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.42, .3, 4.62), MAT.orange); stripe.position.set(0, 1.25, -.9); g.add(stripe);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.6, 1.9), MAT.white); cab.position.set(0, 1.4, 2.35); cab.castShadow = true; g.add(cab);
    const ws = new THREE.Mesh(new THREE.BoxGeometry(2.1, .7, .06), MAT.glass); ws.position.set(0, 1.8, 3.31); g.add(ws);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(1.6, .16, .3), MAT.amber); bar.position.set(0, 2.28, 2.35); g.add(bar);
    for(const [x, z] of [[-1.05, 2.3], [1.05, 2.3], [-1.05, -.4], [1.05, -.4], [-1.05, -2.1], [1.05, -2.1]]) g.add(wheel(x, z, .48));
    // 4 stabilizer outriggers: beam slides out, leg drops, foot pad plants.
    const legs = [];
    for(const [sx, z] of [[-1, 1.1], [1, 1.1], [-1, -2.9], [1, -2.9]]){
      const root = new THREE.Group(); root.position.set(sx * 1.1, .85, z); g.add(root);
      const beam = new THREE.Mesh(new THREE.BoxGeometry(1, .38, .4), MAT.orange); root.add(beam);
      const legG = new THREE.Group(); root.add(legG);
      const leg = new THREE.Mesh(new THREE.BoxGeometry(.3, 1, .3), MAT.steel); leg.position.y = -.5; legG.add(leg);
      const foot = new THREE.Mesh(new THREE.CylinderGeometry(.55, .65, .14, 12), MAT.orange); legG.add(foot);
      legs.push({root, beam, legG, leg, foot, sx});
    }
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(.14, .18, 1, 10), MAT.steel); mast.position.set(0, 1.9, -1.4); g.add(mast);
    const dishG = new THREE.Group(); g.add(dishG);
    const dish = new THREE.Mesh(new THREE.SphereGeometry(1.15, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2.6), new THREE.MeshStandardMaterial({color: 0xf0f3f6, metalness: .4, roughness: .3, side: THREE.DoubleSide}));
    dish.rotation.x = Math.PI / 2 + .35; dishG.add(dish);
    const horn = new THREE.Mesh(new THREE.CylinderGeometry(.05, .05, .9, 6), MAT.steel); horn.rotation.x = Math.PI / 2 + .35; horn.position.set(0, .15, .45); dishG.add(horn);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(.12, 8, 6), MAT.lightR); tip.position.set(0, .3, .85); dishG.add(tip);
    g.userData = {legs, mast, dishG, bar};
    return g;
  }
  const SCAN_HOME = {a: [gi(-120), gi(-180)], b: [gi(-120), gi(-120)]};
  const scanner = makeVehicle('scanner', makeScanner(), SCAN_HOME, 30);
  Object.assign(scanner, {st: 'home', legs: 0, dish: 0, dishSpin: 0, mph: 0, ef: 0, frac: .5, lockedFor: null, farT: 0, tid: null});
  function poseScanner(){
    const u = scanner.mesh.userData;
    const k = clamp(scanner.legs, 0, 1);
    const out = clamp(k * 2, 0, 1), down = clamp(k * 2 - 1, 0, 1);
    for(const L of u.legs){
      const ext = .5 + out * 1.4;
      L.beam.scale.x = ext; L.beam.position.x = L.sx * ext * .5;
      L.legG.position.x = L.sx * ext;
      const len = .2 + down * .66;
      L.leg.scale.y = len; L.leg.position.y = -len / 2;
      L.foot.position.y = -len;
      L.foot.visible = down > .02;
    }
    const d = clamp(scanner.dish, 0, 1);
    u.mast.scale.y = .4 + d * 2.6; u.mast.position.y = 1.9 + (u.mast.scale.y - 1) / 2;
    u.dishG.position.set(0, 2.1 + d * 2.7, -1.4);
    u.dishG.rotation.y = scanner.dishSpin;
    u.dishG.visible = d > .05;
    const fl = Math.floor(performance.now() / 180) % 2;
    u.bar.material.emissiveIntensity = scanner.st === 'home' ? .2 : (fl ? 2.2 : .3);
  }
  function allVehicles(){ return [...cabs, scanner]; }

  // ---------- strays ----------
  let strays = [];
  let strayId = 1;
  function snapToRoad(x, z){
    const lim = GX[N - 2] - 12;
    x = clamp(x, -lim, lim); z = clamp(z, -lim, lim);
    const nx = GX.reduce((b, g) => Math.abs(g - x) < Math.abs(b - x) ? g : b, GX[1]);
    const nz = GX.reduce((b, g) => Math.abs(g - z) < Math.abs(b - z) ? g : b, GX[1]);
    let axis;
    if(Math.abs(nx - x) < Math.abs(nz - z)){ axis = 'z'; x = nx + (Math.random() < .5 ? -1 : 1) * 4.5; }
    else { axis = 'x'; z = nz + (Math.random() < .5 ? -1 : 1) * 4.5; }
    if(Math.abs(z - RZ) < 14) z = RZ + (z < RZ ? -16 : 16);
    return {x, z, axis};
  }
  function makeStrayMesh(s){
    const m = makeStrayCat(s.col);
    const help = new THREE.Sprite(HELP_MAT); help.scale.set(2.6, 1.3, 1); help.position.y = 1.7; m.add(help);
    const safe = new THREE.Sprite(SAFE_MAT); safe.scale.set(2.4, 1.2, 1); safe.position.y = 1.9; safe.visible = false; m.add(safe);
    const collar = new THREE.Mesh(new THREE.TorusGeometry(.22, .045, 6, 12), new THREE.MeshStandardMaterial({color: TEAM_COL[s.team|0].hex, emissive: TEAM_COL[s.team|0].hex, emissiveIntensity: .55, roughness: .4}));
    collar.rotation.x = Math.PI/2; collar.position.set(0, .52, .18); m.add(collar);
    const box = new THREE.Group();
    const bw = .75;
    for(const [x, z, w, d] of [[0, -bw / 2, bw, .04], [0, bw / 2, bw, .04], [-bw / 2, 0, .04, bw], [bw / 2, 0, .04, bw]]){
      const p = new THREE.Mesh(new THREE.BoxGeometry(w, .55, d), MAT.box); p.position.set(x, .3, z); box.add(p);
    }
    const lid = new THREE.Mesh(new THREE.BoxGeometry(bw, .04, bw), MAT.boxDark); lid.position.set(0, .6, 0); box.add(lid);
    box.visible = false; m.add(box);
    m.userData.help = help; m.userData.safe = safe; m.userData.box = box; m.userData.collar = collar;
    m.position.set(s.x, 0, s.z);
    scene.add(m);
    s.mesh = m;
  }
  function spawnStray(x, z, opts = {}){
    const p = (opts.raw) ? {x, z, axis: Math.random() < .5 ? 'x' : 'z'} : snapToRoad(x, z);
    const team = opts.team != null ? (opts.team|0) : (strays.length < TEAM_SHARE ? 0 : 1);
    const s = {id: strayId++, x: p.x, z: p.z, axis: p.axis, st: opts.st || 'run', col: Math.floor(Math.random() * CAT_COLORS.length), by: '', runT: opts.runT != null ? opts.runT : rand(5, 9), yaw: 0, ph: Math.random() * 6, team};
    makeStrayMesh(s);
    strays.push(s);
    return s;
  }
  function removeStray(s){
    if(s.mesh) scene.remove(s.mesh);
    strays = strays.filter(q => q !== s);
  }
  function inTrouble(s){ return s.st === 'run' || s.st === 'hide' || s.st === 'lost'; }

  // ---------- local player helpers ----------
  function myPid(){ return (getPid && getPid()) || 'local'; }
  function playerPos(){
    const kitty = getKitty && getKitty();
    if(getForm() === 'cat' && kitty && kitty.visible) return {x: kitty.position.x, z: kitty.position.z, cat: true};
    if(ride && ride.phase === 'ride'){ const c = cabs[ride.cab]; if(c) return {x: c.x, z: c.z}; }
    const me = getMe && getMe();
    if(me && me.G) return {x: me.G.position.x, z: me.G.position.z};
    return {x: camera.position.x, z: camera.position.z};
  }
  function myCar(){ const me = getMe && getMe(); return me && me.G && getForm() === 'car' && me.mode === 'drive' ? me : null; }
  function capOf(car){ return car && isWedge(car) ? CAP_WEDGE : CAP; }
  function carriedBy(pid){ return strays.filter(s => s.st === 'carried' && s.by === pid).length; }
  function near(x, z, r){ const p = playerPos(); return Math.hypot(p.x - x, p.z - z) < r; }

  // ---------- cab AI (host) ----------
  const calls = []; // {stop, dest, pid}
  function stopFinal(s){ return () => s.pull; }
  function sendCab(c, stopIdx, state = 'toStop'){
    const s = stops[stopIdx];
    c.stop = stopIdx; c.st = state;
    const route = planRoute(c.edge.b, s.a, c.edge.a);
    const nodes = [...route, s.b];
    c.route = nodes;
    c.wps = buildWps(c.edge, nodes, (a, b) => (a[0] === s.a[0] && a[1] === s.a[1] && b[0] === s.b[0] && b[1] === s.b[1]) ? s.pull : null);
    c.wpi = 0;
  }
  function pickJob(c){
    const call = calls.find(q => !cabs.some(o => o !== c && o.pid === q.pid && o.st !== 'idle'));
    if(call){
      calls.splice(calls.indexOf(call), 1);
      c.pid = call.pid; c.dest = call.dest;
      sendCab(c, call.stop);
      return;
    }
    let best = -1, bd = Infinity;
    for(const s of stops){
      if(!s.riders.length) continue;
      if(cabs.some(o => o !== c && o.stop === s.id && (o.st === 'toStop' || o.st === 'board'))) continue;
      const d = Math.hypot(s.x - c.x, s.z - c.z);
      if(d < bd){ bd = d; best = s.id; }
    }
    if(best < 0) best = pick(stops.filter(s => Math.hypot(s.x - c.x, s.z - c.z) > 40)).id;
    c.pid = ''; c.dest = -1;
    sendCab(c, best);
  }
  let npcPopT = 0;
  function npcPopOk(c){
    if(ride || !near(c.x, c.z, 45) || t - npcPopT < 12) return false;
    npcPopT = t; return true;
  }
  function startBoard(c){
    const s = stops[c.stop];
    c.st = 'board'; c.timer = 2.4; c.spd = 0;
    c.load = s.riders.splice(0, 3);
    c.seat = c.load.length;
    walkers.push(...c.load.map((r, k) => {
      const m = s.meshes[k];
      if(m){ s.meshes[k] = null; return {m, x0: m.position.x, z0: m.position.z, x1: c.x, z1: c.z, t: 0, life: 1.1, fade: true}; }
      return null;
    }).filter(Boolean));
    s.meshes = s.meshes.filter(Boolean);
    s.sig = s.riders.map(r => r.k + r.s).join('|');
    // re-seat remaining rider meshes
    for(const m of s.meshes) scene.remove(m);
    s.meshes = []; s.sig = '';
    syncRiderMeshes(s);
    if(c.dest < 0){
      const others = stops.filter(o => o.id !== c.stop);
      c.dest = pick(others).id;
    }
    const mine = c.pid && c.pid === myPid();
    if(c.seat > 0 && !mine && npcPopOk(c)) popup('ROBO-CAB PICKUP!<small>riders hop in · gold cab drives itself</small>');
    broadcast(true);
  }
  function startUnload(c){
    c.st = 'unload'; c.timer = 2.2; c.spd = 0;
    const s = stops[c.stop];
    walkers.push(...c.load.map((r, k) => {
      const m = r.k === 'c' ? makeStrayCat(r.s) : makePerson(r.s);
      scene.add(m);
      const [x1, z1] = riderSpot(s, k);
      const rg = [-s.f[1], s.f[0]];
      return {m, x0: c.x, z0: c.z, x1: x1 + rg[0] * 4, z1: z1 + rg[1] * 4, t: 0, life: 2.4, fade: true, delay: .5 + k * .25};
    }));
    const hadRiders = c.seat > 0 || !!c.pid;
    if(hadRiders){ st.rides++; persist(); }
    const mine = c.pid && c.pid === myPid();
    if(c.seat > 0 && !mine && npcPopOk(c)) popup('DROP-OFF!<small>riders hop out at ' + s.name + ' Stop</small>');
    c.load = []; c.seat = 0;
    broadcast(true);
  }
  function tickCabHost(c, dt){
    if(c.st === 'idle'){ pickJob(c); return; }
    if(c.st === 'toStop' || c.st === 'toDest'){
      c.replanT -= dt;
      if(c.replanT <= 0){
        c.replanT = 2;
        const hz = hazardList();
        if(hz.length) sendCab(c, c.stop, c.st);
      }
      const arrived = driveVehicle(c, dt, CAB_SPEED);
      if(arrived){
        const s = stops[c.stop];
        if(Math.hypot(c.x - s.pull[0], c.z - s.pull[1]) > 3){ sendCab(c, c.stop, c.st); return; }
        if(c.st === 'toStop') startBoard(c); else startUnload(c);
      }
      return;
    }
    if(c.st === 'board'){
      c.timer -= dt;
      if(c.timer <= 0){
        const dest = c.dest;
        sendCab(c, dest, 'toDest');
      }
      return;
    }
    if(c.st === 'unload'){
      c.timer -= dt;
      if(c.timer <= 0){ c.pid = ''; c.dest = -1; c.st = 'idle'; }
    }
  }
  function doorTarget(c){ return (c.st === 'board' || c.st === 'unload') ? 1 : 0; }

  // NPC rider walking animation
  const walkers = [];
  function tickWalkers(dt){
    for(let i = walkers.length - 1; i >= 0; i--){
      const w = walkers[i];
      if(w.delay > 0){ w.delay -= dt; w.m.visible = false; continue; }
      w.m.visible = true;
      w.t += dt;
      const k = clamp(w.t / w.life, 0, 1);
      w.m.position.x = lerp(w.x0, w.x1, k); w.m.position.z = lerp(w.z0, w.z1, k);
      w.m.rotation.y = Math.atan2(w.x1 - w.x0, w.z1 - w.z0);
      animWalk(w.m, w.t);
      if(k >= 1){ scene.remove(w.m); walkers.splice(i, 1); }
    }
  }
  function tickStopsHost(dt){
    for(const s of stops){
      s.spawnT -= dt;
      if(s.spawnT <= 0){
        s.spawnT = rand(7, 12);
        if(s.riders.length < 3){ s.riders.push({k: Math.random() < .45 ? 'c' : 'p', s: Math.floor(Math.random() * 9999)}); }
      }
      syncRiderMeshes(s);
    }
  }

  // ---------- player ride (local, host or guest) ----------
  let ride = null; // {phase:'wait'|'ride', stop, dest, cab, home}
  function nearestStop(x, z, r){
    let best = null, bd = r;
    for(const s of stops){ const d = Math.hypot(s.curb[0] - x, s.curb[1] - z); if(d < bd){ bd = d; best = s; } }
    return best;
  }
  function cabButton(){
    if(!(getMode && getMode() === 'play')) return false;
    if(ride && ride.phase === 'ride'){ say('Riding the Robo-Cab! Sit back, friend.'); return false; }
    if(ride && ride.phase === 'wait'){ say('Robo-Cab is coming! Wait at the gold stop.'); return true; }
    const p = playerPos();
    const s = nearestStop(p.x, p.z, STOP_R);
    if(!s){ say('Go to a gold ROBO-CAB STOP sign first, then press B!'); return false; }
    if(getForm() === 'car'){ hopOutCat(); }
    const kitty = getKitty && getKitty();
    if(kitty){ const [x, z] = riderSpot(s, 3); kitty.position.set(x, 0, z); kitty.visible = true; kitty.rotation.y = s.yaw - Math.PI / 2; }
    const me = getMe && getMe();
    const carStop = me && me.G ? nearestStop(me.G.position.x, me.G.position.z, 30) : null;
    const goHome = carStop && carStop.id !== s.id;
    const dest = goHome ? carStop.id : (s.id + 1) % stops.length;
    ride = {phase: 'wait', stop: s.id, dest, cab: -1, home: goHome};
    const pid = myPid();
    if(hostOk()) cabOp({kind: 'cab', op: 'call', stop: s.id, dest, pid}, pid);
    else if(netOn && netOn()) sendEvent({kind: 'cab', op: 'call', stop: s.id, dest, pid});
    say(goHome ? 'Robo-Cab called! It takes you back to your car.' : 'Robo-Cab called to ' + s.name + ' Stop! Wait for the gold cab.');
    paintHud();
    return true;
  }
  function cancelRide(){
    if(!ride) return;
    const pid = myPid();
    if(hostOk()) cabOp({kind: 'cab', op: 'cancel', pid}, pid);
    else if(netOn && netOn()) sendEvent({kind: 'cab', op: 'cancel', pid});
    ride = null;
  }
  function tickRide(){
    if(!ride) return;
    const pid = myPid();
    const kitty = getKitty && getKitty();
    if(ride.phase === 'wait'){
      if(getForm() !== 'cat' || !kitty){ cancelRide(); return; }
      const s = stops[ride.stop];
      if(Math.hypot(kitty.position.x - s.curb[0], kitty.position.z - s.curb[1]) > 22){ say('You walked away. Robo-Cab canceled.'); cancelRide(); return; }
      const c = cabs.find(q => q.pid === pid && q.st === 'board' && Math.hypot(q.x - s.pull[0], q.z - s.pull[1]) < 8);
      if(c){
        ride.phase = 'ride'; ride.cab = c.id;
        kitty.visible = false;
        popup('ROBO-CAB PICKUP!<small>you hopped in · next stop ' + stops[ride.dest].name + '</small>');
        say('In the gold Robo-Cab! It drives itself. Amaze!');
      }
      return;
    }
    if(ride.phase === 'ride'){
      const c = cabs[ride.cab];
      if(!c){ ride = null; return; }
      if(kitty){ kitty.position.set(c.x, 0, c.z); kitty.visible = false; }
      if(c.st === 'unload' && c.stop === ride.dest){
        const s = stops[ride.dest];
        const me = getMe && getMe();
        let x, z;
        const nearCar = me && me.G && Math.hypot(me.G.position.x - s.curb[0], me.G.position.z - s.curb[1]) < 32;
        if(nearCar){ const yaw = me.yaw || 0; x = me.G.position.x + Math.cos(yaw) * 2.8; z = me.G.position.z - Math.sin(yaw) * 2.8; }
        else { [x, z] = riderSpot(s, 3); }
        if(kitty){ kitty.position.set(x, 0, z); kitty.visible = true; kitty.rotation.y = s.yaw; }
        popup(nearCar ? 'DROP-OFF!<small>your car is right here · press E to hop in</small>'
                      : 'DROP-OFF!<small>' + s.name + ' Stop · press B to ride back to your car</small>');
        say(nearCar ? 'Drop-off! Hop back in your car with E.' : 'Drop-off at ' + s.name + ' Stop! Press B to ride back.');
        ride = null;
      }
    }
  }
  function cabCam(){
    if(!ride || ride.phase !== 'ride') return null;
    const c = cabs[ride.cab];
    return c ? {x: c.x, z: c.z, yaw: c.yaw} : null;
  }

  // ---------- strays (host) ----------
  function seedPositions(){
    const spots=[];
    const rings=[90, 150, 210, 280];
    for(let i=0;i<CAT_TOTAL;i++){
      const a = i * (Math.PI*2/CAT_TOTAL) + 0.31;
      const r = rings[i%rings.length] + (i%3)*8;
      let x = Math.sin(a)*r, z = Math.cos(a)*r;
      if(Math.hypot(x+3.3, z+45)<50){ x += 70; z -= 40; }
      spots.push({x,z});
    }
    return spots;
  }
  function seedCatGame(force){
    if(st.done && !force) return;
    for(const s of [...strays]) removeStray(s);
    st.saved = 0; st.savedBy = {}; st.done = false; st.seeded = true;
    hideWin();
    const spots = seedPositions();
    for(let i=0;i<CAT_TOTAL;i++){
      spawnStray(spots[i].x, spots[i].z, {st:'lost', team: i < TEAM_SHARE ? 0 : 1, raw:false});
    }
    if(hostOk()) broadcast(true);
    paintHud();
  }
  function onStartPlay(){ if(hostOk()) seedCatGame(true); }
  function playAgain(){
    if(hostOk()){ seedCatGame(true); broadcast(true); }
    else if(netOn && netOn()) sendEvent({kind:'cat', op:'again', pid: myPid()});
    else seedCatGame(true);
    popup('NEW CATS!<small>16 more kitties need a lift to the shelters</small>');
    say('New cats! 16 kitties need a ride to the shelter. Go go!');
  }
  function burstConfetti(){
    const box = $('confetti'); if(!box) return;
    box.classList.remove('hidden'); box.innerHTML='';
    const colors=['#ff4d4d','#ffd21e','#4cff6a','#3aa0ff','#ff7ad9','#fff'];
    for(let i=0;i<90;i++){
      const p=document.createElement('i');
      p.style.left=(Math.random()*100)+'%';
      p.style.background=colors[i%colors.length];
      p.style.animationDelay=(Math.random()*0.8)+'s';
      p.style.animationDuration=(2.2+Math.random()*1.6)+'s';
      p.style.transform='rotate('+Math.random()*360+'deg)';
      box.appendChild(p);
    }
    setTimeout(()=>{ if(box) box.classList.add('hidden'); }, 4200);
  }
  function showWin(fromNet){
    const el=$('catWin'); if(el) el.classList.remove('hidden');
    const b=$('catWinBest'); if(b) b.textContent = st.best ? ('Best: '+st.best+' / '+CAT_TOTAL) : '';
    if(!fromNet){ popup('ALL CATS SAFE!<small>16 kitties cozy in the shelters</small>'); say('All 16 kitties are safe in the shelters! Amaze, friend!'); }
    burstConfetti();
  }
  function hideWin(){
    const el=$('catWin'); if(el) el.classList.add('hidden');
    const box=$('confetti'); if(box) box.classList.add('hidden');
  }
  function celebrate(){
    if(st.done) return;
    st.done = true;
    if(st.saved > st.best){ st.best = st.saved; persist(); }
    showWin(false);
    if(hostOk()) broadcast(true);
  }
  function bindWin(){
    const btn=$('catWinAgain'); if(btn && !btn._bound){ btn._bound=true; btn.onclick=()=>playAgain(); }
  }
  bindWin();

  function tickStraysHost(dt){
    if(!st.seeded && !st.done) seedCatGame(false);
    const tor = getTornado();
    const ts = tor ? efStats(tor.ef) : null;
    for(const s of strays){
      if(s.st === 'carried') continue;
      const dT = tor ? Math.hypot(s.x - tor.x, s.z - tor.z) : Infinity;
      if(tor && dT < ts.r + 14){ s.st = 'hide'; continue; } // hides in a box: never thrown
      if(s.st === 'hide'){ if(!tor || dT > ts.r + 26){ s.st = 'lost'; } else continue; }
      if(tor && s.st === 'lost' && dT < ts.r + 60){ s.st = 'run'; s.runT = rand(5, 9); }
      if(s.st === 'run'){
        s.runT -= dt;
        if(tor){
          const sign = s.axis === 'x' ? Math.sign(s.x - tor.x || 1) : Math.sign(s.z - tor.z || 1);
          const sp = 4.2;
          if(s.axis === 'x') s.x += sign * sp * dt; else s.z += sign * sp * dt;
          s.yaw = s.axis === 'x' ? (sign > 0 ? Math.PI / 2 : -Math.PI / 2) : (sign > 0 ? 0 : Math.PI);
          const lim = GX[N - 2] - 10;
          s.x = clamp(s.x, -lim, lim); s.z = clamp(s.z, -lim, lim);
          if(Math.abs(s.z - RZ) < 12) s.z = RZ + (s.z < RZ ? -12 : 12);
        }
        if(s.runT <= 0 || !tor) s.st = 'lost';
      }
    }
  }
  function poseStray(s, t){
    const m = s.mesh; if(!m) return;
    if(s.st === 'carried'){ m.visible = false; return; }
    m.visible = true;
    m.position.set(s.x, 0, s.z);
    const u = m.userData;
    if(u.collar){ const col = TEAM_COL[s.team|0]; u.collar.material.color.setHex(col.hex); u.collar.material.emissive.setHex(col.hex); u.collar.material.emissiveIntensity = together() ? 1.1 : .35; }
    u.help.visible = s.st === 'run' || s.st === 'lost';
    u.safe.visible = s.st === 'hide';
    u.box.visible = s.st === 'hide';
    if(s.st === 'hide'){ m.scale.set(1.6, 1.15, 1.6); u.box.scale.set(1.25, 1.6, 1.25); }
    else m.scale.setScalar(1.6);
    if(s.st === 'run'){ m.rotation.y = s.yaw; animWalk(m, t + s.ph); }
    else if(s.st === 'lost'){ animWave(m, t + s.ph); u.help.position.y = 1.7 + Math.abs(Math.sin((t + s.ph) * 3)) * .2; }
  }
  function grabNear(pid, x, z, car){
    const cap = capOf(car);
    if(carriedBy(pid) >= cap) return {full: true};
    const own = pid === myPid();
    let best = null, bd = GRAB_R + (own ? 0 : 4), blocked = null;
    for(const s of strays){
      if(s.st === 'carried') continue;
      const d = Math.hypot(s.x - x, s.z - z);
      if(d >= bd && !(own && d < GRAB_R + 1)) continue;
      if(together() && pid === myPid() && !canScoop(s)){ if(!blocked || d < Math.hypot(blocked.x-x, blocked.z-z)) blocked = s; continue; }
      if(together() && pid !== myPid()){
        const ids = playerList().map(p=>p.id).sort();
        const team = Math.max(0, ids.indexOf(pid)) % 2;
        if((s.team|0) !== team) continue;
      }
      if(d < bd){ bd = d; best = s; }
    }
    if(!best) return blocked ? {friend: true} : null;
    best.st = 'carried'; best.by = pid;
    return {cat: best, n: carriedBy(pid), cap};
  }
  function dropAt(pid, shelterId){
    const mine = strays.filter(s => s.st === 'carried' && s.by === pid);
    if(!mine.length) return 0;
    for(const s of mine) removeStray(s);
    st.saved += mine.length;
    st.savedBy[pid] = (st.savedBy[pid]|0) + mine.length;
    if(st.saved > st.best){ st.best = st.saved; }
    persist();
    if(st.saved >= CAT_TOTAL) celebrate();
    return mine.length;
  }
  function tryGrab(){
    if(!(getMode && getMode() === 'play')) return false;
    if(ride) return false;
    const car = myCar();
    const p = playerPos();
    const nearCat = strays.find(s => s.st !== 'carried' && Math.hypot(s.x - p.x, s.z - p.z) < GRAB_R && canScoop(s));
    const nearFriend = !nearCat && strays.find(s => s.st !== 'carried' && Math.hypot(s.x - p.x, s.z - p.z) < GRAB_R);
    if(!nearCat){
      if(nearFriend){ say("That's a friend's kitty! Scoop your own " + TEAM_COL[myTeam()].name + " ones."); return true; }
      return false;
    }
    if(!car){ say('Hop in a car to scoop up cats! Press E.'); return true; }
    const pid = myPid();
    if(hostOk()){
      const r = grabNear(pid, p.x, p.z, car);
      if(r && r.full){ say('Car is full of cats! Drive to a Cat Shelter.'); return true; }
      if(r && r.friend){ say("That's a friend's kitty! Scoop your own " + TEAM_COL[myTeam()].name + " ones."); return true; }
      if(r){ popup('CAT SCOOPED!<small>' + r.n + '/' + r.cap + ' on board · drive to a Cat Shelter</small>'); say('Got the kitty! Find the paw-print shelter.'); broadcast(true); }
    } else {
      const cap = capOf(car);
      if(carriedBy(pid) >= cap){ say('Car is full of cats! Drive to a Cat Shelter.'); return true; }
      nearCat.st = 'carried'; nearCat.by = pid;
      if(netOn && netOn()) sendEvent({kind: 'cat', op: 'grab', id: nearCat.id, pid});
      popup('CAT SCOOPED!<small>' + carriedBy(pid) + '/' + cap + ' on board · drive to a Cat Shelter</small>');
    }
    paintHud();
    return true;
  }
  let dropCd = 0;
  function tickShelterDrop(dt){
    if(dropCd > 0){ dropCd -= dt; return; }
    const car = myCar(); if(!car) return;
    const pid = myPid();
    const n = carriedBy(pid); if(!n) return;
    const P = car.G.position;
    const sh = shelters.find(s => Math.hypot(P.x - s.x, P.z - s.z) < ZONE_R);
    if(!sh) return;
    dropCd = 1;
    let k = n;
    if(hostOk()) k = dropAt(pid, sh.id);
    else {
      for(const s of strays.filter(q => q.st === 'carried' && q.by === pid)) removeStray(s);
      st.saved += n;
      if(netOn && netOn()) sendEvent({kind: 'cat', op: 'drop', shelter: sh.id, pid});
    }
    popup('CAT SAVED! x' + k + '<small>' + (k === 1 ? 'the kitty is' : k + ' kitties are') + ' safe and cozy at the shelter</small>');
    say('Cat saved! Safe and cozy. More cats need help!');
    if(hostOk()) broadcast(true);
    paintHud();
  }

  // ---------- scanner (host) ----------
  function scannerStandoff(tor, ts){
    const dx = scanner.x - tor.x, dz = scanner.z - tor.z, d = Math.hypot(dx, dz) || 1;
    const R = ts.r + 48;
    const px = tor.x + dx / d * R, pz = tor.z + dz / d * R;
    const lim = GX[N - 2];
    let bi = gi(clamp(px, -lim, lim)), bj = gi(clamp(pz, -lim, lim));
    bi = clamp(bi, 1, N - 2); bj = clamp(bj, 1, N - 2);
    return [bi, bj];
  }
  function tickScannerHost(dt){
    const tor = getTornado();
    const ts = tor ? efStats(tor.ef) : null;
    scanner.dishSpin += dt * (scanner.dish > .5 ? 3.2 : 0);
    if(tor){
      const tid = tor.heading + ':' + tor.ef;
      if(scanner.tid !== tid){ scanner.tid = tid; scanner.frac = ((Math.sin(tor.heading * 977.13) + 1) / 2); scanner.lockedFor = null; }
      scanner.ef = tor.ef;
      const r = EF_MPH[tor.ef];
      const wob = Math.sin(performance.now() / 700) * 2.5;
      scanner.mph = Math.round(clamp(efMph(tor.ef, scanner.frac) + wob, r[0], r[1]));
    }
    const d = tor ? Math.hypot(scanner.x - tor.x, scanner.z - tor.z) : Infinity;
    const bandIn = tor && d > ts.r + 22 && d < ts.r + 120;
    switch(scanner.st){
      case 'home':
        if(tor){ scanner.st = 'chase'; scanner.replanT = 0; }
        break;
      case 'chase': {
        if(!tor){ scanner.st = 'return'; scanner.replanT = 0; break; }
        if(bandIn && scanner.spd < 6){ scanner.st = 'deploy'; scanner.spd = 0; break; }
        scanner.replanT -= dt;
        if(scanner.replanT <= 0){ scanner.replanT = 1.5; setRoute(scanner, scannerStandoff(tor, ts), null); }
        const base = bandIn ? 3 : SCAN_SPEED;
        const arrived = driveVehicle(scanner, dt, base);
        if(arrived) scanner.replanT = 0;
        break;
      }
      case 'deploy':
        scanner.spd = 0;
        scanner.legs = Math.min(1, scanner.legs + dt / 1.4);
        if(scanner.legs >= 1) scanner.dish = Math.min(1, scanner.dish + dt / 1.0);
        if(scanner.legs >= 1 && scanner.dish >= 1){ scanner.st = 'scan'; lockOn(); }
        if(!tor) scanner.st = 'retract';
        break;
      case 'scan':
        scanner.spd = 0;
        if(!tor){ scanner.st = 'retract'; break; }
        if(scanner.lockedFor !== scanner.tid) lockOn();
        if(d > ts.r + 200) scanner.farT += dt; else scanner.farT = 0;
        if(scanner.farT > 6){ scanner.farT = 0; scanner.st = 'retract'; scanner.chaseAgain = true; }
        break;
      case 'retract':
        scanner.dish = Math.max(0, scanner.dish - dt / .8);
        if(scanner.dish <= 0) scanner.legs = Math.max(0, scanner.legs - dt / 1.2);
        if(scanner.dish <= 0 && scanner.legs <= 0){
          scanner.st = (tor && scanner.chaseAgain) ? 'chase' : 'return'; scanner.chaseAgain = false; scanner.replanT = 0;
        }
        break;
      case 'return': {
        if(tor){ scanner.st = 'chase'; scanner.replanT = 0; break; }
        if(scanner.replanT <= 0 && !scanner.wps.length){ }
        if(!scanner.homing){ scanner.homing = true; setRoute(scanner, SCAN_HOME.b, null); }
        const arrived = driveVehicle(scanner, dt, SCAN_SPEED * .8);
        if(arrived){ scanner.st = 'home'; scanner.homing = false; scanner.spd = 0; broadcast(true); }
        break;
      }
    }
    if(scanner.st !== 'return') scanner.homing = false;
  }
  let lastLockSeen = 0;
  function lockOn(){
    scanner.lockedFor = scanner.tid;
    st.lockSeq++;
    lastLockSeen = st.lockSeq;
    const lab = 'EF' + scanner.ef;
    popup('SCANNER LOCKED!<small>' + lab + ' · ' + scanner.mph + ' mph</small>');
    say('Storm Scanner locked on! Legs down, radar spinning. ' + lab + ', ' + scanner.mph + ' miles per hour!');
    if(netOn && netOn()) sendEvent({kind: 'scanner', op: 'lock', ef: scanner.ef, mph: scanner.mph, seq: st.lockSeq});
    broadcast(true);
  }

  // ---------- network ----------
  function pack(){
    return {
      cabs: cabs.map(c => ({id: c.id, x: +c.x.toFixed(1), z: +c.z.toFixed(1), yaw: +c.yaw.toFixed(2), st: c.st, stop: c.stop, dest: c.dest, pid: c.pid, seat: c.seat})),
      stops: stops.map(s => s.riders.map(r => r.k + r.s)),
      strays: strays.map(s => ({id: s.id, x: +s.x.toFixed(1), z: +s.z.toFixed(1), st: s.st, col: s.col, by: s.by, yaw: +(s.yaw || 0).toFixed(2), axis: s.axis, team: s.team|0})),
      saved: st.saved, rides: st.rides, lockSeq: st.lockSeq, best: st.best, done: !!st.done, seeded: !!st.seeded, savedBy: {...st.savedBy},
      scanner: {x: +scanner.x.toFixed(1), z: +scanner.z.toFixed(1), yaw: +scanner.yaw.toFixed(2), st: scanner.st,
        legs: +scanner.legs.toFixed(2), dish: +scanner.dish.toFixed(2), ef: scanner.ef, mph: scanner.mph},
    };
  }
  function apply(snap){
    if(!snap || hostOk()) return;
    for(const sc of snap.cabs || []){
      const c = cabs[sc.id]; if(!c) continue;
      c.tx = sc.x; c.tz = sc.z; c.tyaw = sc.yaw; c.st = sc.st; c.stop = sc.stop; c.dest = sc.dest; c.pid = sc.pid || ''; c.seat = sc.seat | 0;
      if(Math.hypot(c.x - sc.x, c.z - sc.z) > 40){ c.x = sc.x; c.z = sc.z; c.yaw = sc.yaw; }
    }
    (snap.stops || []).forEach((list, i) => {
      const s = stops[i]; if(!s) return;
      s.riders = list.map(t => ({k: t[0], s: +t.slice(1)}));
    });
    const keep = new Set();
    for(const q of snap.strays || []){
      keep.add(q.id);
      let s = strays.find(o => o.id === q.id);
      if(!s){ s = {id: q.id, x: q.x, z: q.z, st: q.st, col: q.col, by: q.by, axis: q.axis, team: q.team|0, ph: Math.random() * 6}; makeStrayMesh(s); strays.push(s); }
      s.tx = q.x; s.tz = q.z; s.yaw = q.yaw;
      // keep the guest's optimistic grab until the host confirms or rejects
      const optimistic = s.st === 'carried' && s.by === myPid() && q.st !== 'carried';
      if(optimistic){ s.optT = (s.optT || 0) + 1; }
      if(!optimistic || s.optT >= 8){ s.st = q.st; s.by = q.by || ''; s.optT = 0; }
    }
    for(const s of [...strays]) if(!keep.has(s.id) && !(s.st === 'carried' && s.by === myPid())) removeStray(s);
    const wasDone = st.done;
    if(snap.saved != null) st.saved = snap.saved | 0;
    if(snap.savedBy) st.savedBy = {...snap.savedBy};
    if(snap.rides != null) st.rides = snap.rides | 0;
    if(snap.best != null) st.best = Math.max(st.best, snap.best | 0);
    st.seeded = !!snap.seeded;
    st.done = !!snap.done;
    if(st.done && !wasDone) showWin(true);
    if(!st.done && wasDone) hideWin();
    if(snap.scanner){
      const q = snap.scanner;
      scanner.tx = q.x; scanner.tz = q.z; scanner.tyaw = q.yaw; scanner.st = q.st;
      scanner.legs = q.legs; scanner.dish = q.dish; scanner.ef = q.ef; scanner.mph = q.mph;
    }
    if((snap.lockSeq | 0) > lastLockSeen){
      lastLockSeen = snap.lockSeq | 0; st.lockSeq = lastLockSeen;
      if(snap.scanner && snap.scanner.st === 'scan') popup('SCANNER LOCKED!<small>EF' + snap.scanner.ef + ' · ' + snap.scanner.mph + ' mph</small>');
    }
  }
  function cabOp(ev, from){
    if(!ev) return false;
    const pid = ev.pid || from || 'guest';
    if(ev.kind === 'scanner'){
      if(hostOk()) return false;
      if((ev.seq | 0) > lastLockSeen){ lastLockSeen = ev.seq | 0; popup('SCANNER LOCKED!<small>EF' + ev.ef + ' · ' + ev.mph + ' mph</small>'); }
      return true;
    }
    if(!hostOk()) return false;
    if(ev.kind === 'cab'){
      if(ev.op === 'call'){
        const stop = clamp(ev.stop | 0, 0, stops.length - 1), dest = clamp(ev.dest | 0, 0, stops.length - 1);
        for(let i = calls.length - 1; i >= 0; i--) if(calls[i].pid === pid) calls.splice(i, 1);
        // grab the nearest cab that has no player rider; otherwise queue
        let best = null, bd = Infinity;
        for(const c of cabs){
          if(c.pid || c.st === 'board' || c.st === 'unload' || (c.st === 'toDest' && c.seat > 0)) continue;
          const d = Math.hypot(c.x - stops[stop].x, c.z - stops[stop].z);
          if(d < bd){ bd = d; best = c; }
        }
        if(best){ best.pid = pid; best.dest = dest; best.load = []; best.seat = 0; sendCab(best, stop); }
        else calls.push({stop, dest, pid});
        broadcast(true);
        return true;
      }
      if(ev.op === 'cancel'){
        for(let i = calls.length - 1; i >= 0; i--) if(calls[i].pid === pid) calls.splice(i, 1);
        for(const c of cabs) if(c.pid === pid && (c.st === 'toStop' || c.st === 'board')){ c.pid = ''; if(c.st === 'toStop' && !stops[c.stop].riders.length){ c.dest = -1; } }
        return true;
      }
    }
    if(ev.kind === 'cat'){
      if(ev.op === 'grab'){
        const s = strays.find(q => q.id === (ev.id | 0));
        const car = findCarByPid && findCarByPid(pid);
        if(s && s.st !== 'carried' && carriedBy(pid) < capOf(car)){ s.st = 'carried'; s.by = pid; broadcast(true); return true; }
        return false;
      }
      if(ev.op === 'drop'){ const n = dropAt(pid, ev.shelter | 0); broadcast(true); return n > 0; }
      if(ev.op === 'again'){ seedCatGame(true); broadcast(true); return true; }
    }
    return false;
  }

  // ---------- HUD ----------
  function ensureHud(){
    if($('rescueHud')) return;
    const h = document.createElement('div');
    h.id = 'rescueHud'; h.className = 'hidden';
    h.innerHTML = '<div id="rhRides">Robo-Cab rides: 0</div><div id="rhBoard">Cats on board: 0/8</div><div id="rhFaces"></div><div id="rhSaved">Cats saved: 0/16</div><div id="rhYou" class="hidden">You: 0/8</div><div id="rhBest"></div><div id="rhArrowRow" class="hidden"><span id="rhArrow">▲</span> <span id="rhArrowTxt"></span></div>';
    const ui = $('ui') || document.body; ui.appendChild(h);
    const sc = document.createElement('div'); sc.id = 'scanHud'; sc.className = 'hidden'; ui.appendChild(sc);
  }
  function hudVisible(){ return getMode && getMode() === 'play'; }
  function paintHud(){
    ensureHud();
    const play = hudVisible();
    const h = $('rescueHud');
    h.classList.toggle('hidden', !play);
    const pid = myPid();
    const car = getMe && getMe();
    const cap = capOf(car);
    const n = carriedBy(pid);
    $('rhRides').textContent = 'Robo-Cab rides: ' + st.rides;
    $('rhBoard').textContent = 'Cats on board: ' + n + '/' + cap;
    $('rhFaces').textContent = n ? '🐱'.repeat(n) + '·'.repeat(Math.max(0, cap - n)) : '';
    $('rhSaved').textContent = 'Cats saved: ' + st.saved + '/' + CAT_TOTAL;
    const you = $('rhYou'), bestEl = $('rhBest');
    if(you){
      if(together()){
        you.classList.remove('hidden');
        you.textContent = 'You: ' + (st.savedBy[pid]|0) + '/' + TEAM_SHARE;
      } else you.classList.add('hidden');
    }
    if(bestEl) bestEl.textContent = st.best ? ('Best: ' + st.best) : '';
    // arrow: nearest cat in trouble, or nearest shelter when cats are on board
    const p = playerPos();
    let tgt = null, label = '';
    if(n > 0){
      let bd = Infinity; for(const s of shelters){ const d = Math.hypot(s.x - p.x, s.z - p.z); if(d < bd){ bd = d; tgt = s; } }
      label = 'Shelter ' + Math.round(bd) + ' m';
    } else {
      let bd = Infinity; for(const s of strays){ if(!inTrouble(s) || !canScoop(s)) continue; const d = Math.hypot(s.x - p.x, s.z - p.z); if(d < bd){ bd = d; tgt = s; } }
      if(tgt) label = 'Cat needs help ' + Math.round(bd) + ' m';
    }
    const row = $('rhArrowRow');
    row.classList.toggle('hidden', !play || !tgt);
    if(tgt && play){
      const fwd = new V3(); camera.getWorldDirection(fwd);
      const fl = Math.hypot(fwd.x, fwd.z) || 1, fx = fwd.x / fl, fz = fwd.z / fl;
      const dx = tgt.x - p.x, dz = tgt.z - p.z;
      const lat = dx * (-fz) + dz * fx, ah = dx * fx + dz * fz;
      $('rhArrow').style.transform = 'rotate(' + Math.atan2(lat, ah).toFixed(3) + 'rad)';
      $('rhArrowTxt').textContent = label;
    }
    rescueArrowTarget = tgt ? {x: tgt.x, z: tgt.z, shelter: n > 0} : null;
    const sc = $('scanHud');
    const show = play && scanner.st === 'scan' && getTornado && (getTornado() || !hostOk());
    sc.classList.toggle('hidden', !show);
    if(show) sc.textContent = 'STORM SCANNER: EF' + scanner.ef + ' · ' + scanner.mph + ' mph';
    // iPad buttons
    const pc = $('padCab'), pg = $('padGrab');
    if(pc){ const s = nearestStop(p.x, p.z, STOP_R); pc.classList.toggle('hidden', !play || !(s || ride)); pc.textContent = ride ? (ride.phase === 'ride' ? 'RIDING…' : 'CAB COMING') : 'ROBO-CAB'; }
    if(pg){ const c = strays.find(s => s.st !== 'carried' && canScoop(s) && Math.hypot(s.x - p.x, s.z - p.z) < GRAB_R); pg.classList.toggle('hidden', !play || !c); }
  }
  let rescueArrowTarget = null;

  // ---------- main ticks ----------
  let t = 0;
  function tick(dt){
    t += dt;
    const host = hostOk();
    const playing = getMode && getMode() === 'play';
    if(host){
      tickStopsHost(dt);
      for(const c of cabs) tickCabHost(c, dt);
      tickStraysHost(dt);
      tickScannerHost(dt);
    } else {
      for(const s of stops) syncRiderMeshes(s);
      const k = Math.min(1, dt * 8);
      for(const v of allVehicles()){
        if(v.tx == null) continue;
        v.x += (v.tx - v.x) * k; v.z += (v.tz - v.z) * k; v.yaw += angDiff(v.tyaw, v.yaw) * k;
      }
      for(const s of strays){ if(s.tx == null) continue; s.x += (s.tx - s.x) * k; s.z += (s.tz - s.z) * k; }
      scanner.dishSpin += dt * (scanner.dish > .5 ? 3.2 : 0);
    }
    for(const c of cabs){
      poseVehicle(c);
      c.door += clamp(doorTarget(c) - c.door, -dt * 2.5, dt * 2.5);
      setDoors(c.mesh, c.door);
      c.mesh.userData.sensor.rotation.y += dt * 4;
    }
    poseVehicle(scanner); poseScanner();
    for(const s of stops) s.meshes.forEach((m, i) => animWave(m, t + i * .7 + s.id));
    for(const s of strays) poseStray(s, t);
    for(const sh of shelters){
      const pulse = .5 + .5 * Math.sin(t * 3 + sh.id);
      sh.zoneMat.opacity = .18 + pulse * .2; sh.beamMat.opacity = .06 + pulse * .1; sh.ring.scale.setScalar(1 + pulse * .04);
    }
    tickWalkers(dt);
    if(playing){ tickRide(); tickShelterDrop(dt); }
    paintHud();
  }

  // ---------- test / debug helpers ----------
  function placeCabAtStop(id, stopIdx){
    const c = cabs[id | 0], s = stops[stopIdx | 0]; if(!c || !s) return null;
    c.x = s.pull[0]; c.z = s.pull[1]; c.yaw = s.yaw; c.edge = {a: s.a, b: s.b}; c.spd = 0;
    c.stop = s.id; c.st = 'toStop'; c.wps = [{x: s.pull[0], z: s.pull[1], edge: {a: s.a, b: s.b}, end: true}]; c.wpi = 0;
    poseVehicle(c);
    return state().cabs[c.id];
  }
  function placeScanner(x, z){
    scanner.x = x; scanner.z = z; scanner.spd = 0; scanner.wps = []; scanner.wpi = 0; poseVehicle(scanner);
    return state().scanner;
  }
  function addRider(stopIdx, kind){ const s = stops[stopIdx | 0]; if(!s) return 0; s.riders.push({k: kind === 'c' ? 'c' : 'p', s: Math.floor(Math.random() * 9999)}); syncRiderMeshes(s); return s.riders.length; }
  function clearStrays(){ for(const s of [...strays]) removeStray(s); }
  function state(){
    const pid = myPid();
    return {
      cabs: cabs.map(c => ({id: c.id, x: c.x, z: c.z, yaw: c.yaw, st: c.st, stop: c.stop, dest: c.dest, pid: c.pid, seat: c.seat, door: c.door, spd: c.spd, route: (c.route || []).map(n => nodeXZ(n[0], n[1])), y: c.mesh.position.y})),
      stops: stops.map(s => ({id: s.id, name: s.name, x: s.x, z: s.z, curb: s.curb, pull: s.pull, waiting: s.riders.length})),
      shelters: shelters.map(s => ({id: s.id, x: s.x, z: s.z, r: ZONE_R})),
      strays: strays.map(s => ({id: s.id, x: s.x, z: s.z, st: s.st, by: s.by, y: s.mesh ? s.mesh.position.y : 0})),
      saved: st.saved, rides: st.rides, onBoard: carriedBy(pid), cap: capOf(getMe && getMe()),
      best: st.best, done: !!st.done, seeded: !!st.seeded, savedBy: {...st.savedBy}, total: CAT_TOTAL, together: together(), team: myTeam(),
      scanner: {x: scanner.x, z: scanner.z, st: scanner.st, legs: scanner.legs, dish: scanner.dish, ef: scanner.ef, mph: scanner.mph, y: scanner.mesh.position.y, lockSeq: st.lockSeq},
      ride: ride ? {...ride} : null,
      arrow: rescueArrowTarget,
    };
  }
  ensureHud();
  return {
    tick, pack, apply, cabOp, cabButton, tryGrab, cabCam, planRoute: (fx, fz, tx, tz) => planRoute([gi(fx), gi(fz)], [gi(tx), gi(tz)], null).map(n => nodeXZ(n[0], n[1])),
    state, spawnStray, clearStrays, seedCatGame, playAgain, onStartPlay, setTestPlayers, celebrate, CAT_TOTAL, TEAM_SHARE,
    placeCabAtStop, placeScanner, addRider, efMph, EF_MPH,
    get stops(){ return stops; }, get shelters(){ return shelters; }, get cabs(){ return cabs; }, get scanner(){ return scanner; },
    get strays(){ return strays; }, get counters(){ return {...st}; },
    resetCounters(){ st.saved = 0; st.rides = 0; st.done = false; st.savedBy = {}; hideWin(); persist(); },
    CAP, CAP_WEDGE, GRAB_R, ZONE_R, STOP_R,
  };
}
