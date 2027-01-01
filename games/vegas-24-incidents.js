// All event decisions and clocks travel with the race, including when a
// disconnected guest takes over locally. Visual effects use no simulation RNG.
function random(r) {
  r.seed=(Math.imul(1664525,r.seed)+1013904223)>>>0;
  return r.seed/4294967296;
}
export function plan(r) {
  const count=r.endurance||r.laps===70 ? 2+Math.floor(random(r)*3) : Number(random(r)<.48);
  r.events=Array.from({length:count},(_,i)=>(i+.32+random(r)*.45)/count);
  r.incidents=0;
}
export const WATCH_AFTER=6;
export function incident(r,c,kind,track,impact=false) {
  if(c.pit||c.dnf||c.finish||r.yellow||r.warning)return;
  if(kind==='puncture'&&!impact) {
    r.warning={id:c.id,until:r.elapsed+1,speed:c.v,slowing:0};
    return;
  }
  const atWall=c.lane===track.low||c.lane===track.high;
  const slide=kind==='puncture'?1.65:impact&&atWall?0:.82;
  const side=c.lane<0?-1:1;
  c.crash={kind,start:r.elapsed,hit:r.elapsed+slide,lane:c.lane,
    wall:side<0?track.low:track.high,dist:c.dist,speed:c.v};
  c.dnf=c.lap+1;
  c.box=c.mate=false;
  c.side=0;
  r.incidents++;
  r.yellow={id:c.id,until:c.crash.hit+7};
  if(!slide)c.v=0;
}
export function crashStep(r,c) {
  const a=c.crash;
  const t=r.elapsed-a.start,duration=a.hit-a.start;
  const u=duration?Math.min(1,t/duration):1;
  if(!duration){c.v=0;return;}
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
  const cap=r.endurance||r.laps===70?4:1;
  if(!c.human&&r.incidents>=cap)return;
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
  const eligible=r.cars.filter(c=>!c.finish&&!c.dnf&&!c.pit&&c.v>52&&
    (!c.human||pop&&!c.mate));
  if(!eligible.length)return;
  r.events.shift();
  const car=eligible[Math.floor(random(r)*eligible.length)];
  incident(r,car,pop?'puncture':random(r)<.4?'explosion':'contact',track);
}
