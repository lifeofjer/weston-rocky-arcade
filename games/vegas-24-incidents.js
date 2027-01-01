// All event decisions and clocks travel with the race, including when a
// disconnected guest takes over locally. Visual effects use no simulation RNG.
function random(r) {
  r.seed=(Math.imul(1664525,r.seed)+1013904223)>>>0;
  return r.seed/4294967296;
}
export function plan(r) {
  const count=r.endurance||r.laps===70 ? 2+Math.floor(random(r)*3) : 1+Math.floor(random(r)*2);
  r.events=Array.from({length:count},(_,i)=>(i+.32+random(r)*.45)/count);
  r.incidents=0;
}
export const WATCH_AFTER=6;
// Each screen follows its own driver through a crash, even if a second
// driver hits the wall during the same yellow flag.
export function localIncident(r,c) {
  return c.dnf&&r.elapsed<c.crash.hit+WATCH_AFTER?c:r.yellow&&r.cars[r.yellow.id];
}
export function wallContact(r,c,track) {
  incident(r,c,random(r)<.25?'explosion':'contact',track,true);
}
export function incident(r,c,kind,track,impact=false) {
  const wallHit=impact&&kind!=='puncture'&&(c.lane===track.low||c.lane===track.high);
  if(c.pit||c.dnf||c.finish||(!wallHit&&(r.yellow||r.warning)))return;
  if(wallHit)r.warning=null;
  if(kind==='puncture'&&!impact) {
    r.warning={id:c.id,until:r.elapsed+1,speed:c.v,slowing:0};
    return;
  }
  const slide=kind==='puncture'?1.65:wallHit?0:.82;
  const side=c.lane<0?-1:1;
  c.crash={kind,start:r.elapsed,hit:r.elapsed+slide,lane:c.lane,
    wall:side<0?track.low:track.high,dist:c.dist,speed:c.v};
  c.dnf=c.lap+1;
  c.box=c.mate=c.autoPit=false;
  c.side=0;
  r.incidents++;
  r.yellow={id:c.id,until:c.crash.hit+7};
  if(!slide)c.v=0;
}
export function crashStep(r,c) {
  const a=c.crash;
  const t=r.elapsed-a.start,duration=a.hit-a.start;
  const u=duration?Math.min(1,t/duration):1;
  if(!duration){
    const fraction=Math.min(1,t/.74);
    c.spin=Math.sign(a.wall)*Math.PI*2.08*fraction*(2-fraction);
    return;
  }
  const pop=a.kind==='puncture';
  const swing=pop?Math.sin(t*23)*(1-u)*.8:0;
  c.lane=Math.min(Math.abs(a.wall),Math.abs(a.lane)+(Math.abs(a.wall)-Math.abs(a.lane))*u*u+swing)*Math.sign(a.wall);
  c.dist=a.dist+a.speed*duration*(u-.5*u*u);
  c.spin=Math.sign(a.wall)*(swing*.21-u*u*(pop?6.8:.55));
  c.v=a.speed*(1-u);
}
export function slowZone(r,c,length) {
  if(!r.yellow)return false;
  const delta=(c.dist-r.cars[r.yellow.id].dist)%length;
  return Math.min(Math.abs(delta),length-Math.abs(delta))<104;
}
// Ignore rubbing, low-speed bumps, and repeated frames of one collision.
// Big impacts may use up a scheduled incident early.
export function impactRisk(r,c,track,severity) {
  if(!c.human&&!r.events.length)return;
  if(r.elapsed<6||c.hit||c.dnf||r.yellow||r.warning||severity<1||c.v<43)return;
  const odds=Math.min(.36,(severity-.8)*.15)*[.42,.75,1][r.level];
  if(random(r)<odds) {
    incident(r,c,random(r)<.25?'explosion':'contact',track,true);
    r.events.shift();
  }
}
export function eventsStep(r,track,progress,inputs,dt) {
  if(r.yellow){
    if(r.elapsed>=r.yellow.until)r.yellow=null;
    return;
  }
  if(r.warning){
    const w=r.warning,c=r.cars[w.id];
    const cmd=inputs[c.id];
    if(cmd?.brake||cmd&&!cmd.gas)w.slowing+=dt;
    if(r.elapsed<w.until)return;
    r.warning=null;
    if((w.slowing>.15&&c.v<w.speed*.9)||c.v<28||c.pit||c.finish) {
      c.savedUntil=r.elapsed+2;
      return;
    }
    incident(r,c,'puncture',track,true);
    return;
  }
  if(!r.events.length||progress<r.events[0])return;
  const pop=random(r)<.39;
  const playerPop=pop&&random(r)<.16;
  // Don't schedule a vibration warning for a car already called in for tires.
  const eligible=r.cars.filter(c=>!c.finish&&!c.dnf&&!c.pit&&!(pop&&c.box)&&c.v>52&&
    (!c.human||playerPop&&!c.mate&&!c.autoPit));
  if(!eligible.length)return;
  r.events.shift();
  const car=eligible[Math.floor(random(r)*eligible.length)];
  incident(r,car,pop?'puncture':random(r)<.4?'explosion':'contact',track);
}
