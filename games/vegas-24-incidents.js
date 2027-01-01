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
export const CAUTION_TIME=7;
export const FLIGHT_TIME=2.8;
// The race position stops at the wall (standings, radar and yellow zone).
// Only the empty shell flies. Sample the host's clock, including late joins.
export function flightPose(a,elapsed,pose) {
  const {lane,land,peak}=a.flight;
  const u=Math.max(0,Math.min(1,1+(elapsed-land)/FLIGHT_TIME));
  const dist=a.dist+a.speed*(a.hit-a.start)*.5;
  const start=pose(dist,a.wall);
  // Rise clear of the catch fence before tumbling out over it. The oval
  // banking ends at the wall, so never extrapolate its height into the desert.
  const offset=a.wall+(lane-a.wall)*u*u*(2-u);
  const p=pose(dist+u*24,offset);
  return {...p,lane:offset,u,y:start.y*(1-u)+4*peak*u*(1-u),bank:start.bank*(1-u)};
}

function flight(r,a,track) {
  const s=(a.dist+a.speed*(a.hit-a.start)*.5+track.length)%track.length;
  // Across the pit straight, use the open side away from the timing tower,
  // service bays and fountain. Clear the grandstand roofs on the oval.
  const pit=s<track.pit.leave||s>track.length+track.pit.enter-24;
  const outside=pit||a.wall>0;
  const lane=r.street?(outside?21:-21):(outside?78:-59);
  return {lane,land:a.hit+.48+FLIGHT_TIME,peak:r.street?19:outside?43:24};
}
// Each screen follows its own driver through a crash, even if a second
// driver hits the wall during the same yellow flag.
export function localIncident(r,c) {
  if(c.dnf&&r.elapsed<c.crash.hit+WATCH_AFTER)return c;
  if(!r.yellow)return null;
  const current=r.cars[r.yellow.id];
  if(current.crash.impact.by===c.id)return current;
  return r.cars.find(o=>o.crash?.impact.by===c.id&&r.elapsed<o.crash.hit+WATCH_AFTER)||current;
}
export function wallContact(r,c,track) {
  incident(r,c,random(r)<.25?'explosion':'contact',track,true);
}
export function incident(r,c,kind,track,impact=false,contact=null) {
  const wallHit=impact&&kind!=='puncture'&&(c.lane===track.low||c.lane===track.high);
  if(c.pit||c.dnf||c.finish||(!wallHit&&!contact&&(r.yellow||r.warning)))return;
  if(wallHit||contact)r.warning=null;
  if(kind==='puncture'&&!impact) {
    r.warning={id:c.id,until:r.elapsed+1,speed:c.v,slowing:0};
    return;
  }
  const slide=kind==='puncture'?1.65:wallHit?0:.82;
  const side=contact?.toward||Math.sign(c.lane)||1;
  c.crash={kind,start:r.elapsed,hit:r.elapsed+slide,lane:c.lane,
    wall:side<0?track.low:track.high,dist:c.dist,speed:c.v,
    impact:contact||{side,end:kind==='puncture'?1:-1}};
  if(kind==='explosion'&&random(r)<.5)c.crash.flight=flight(r,c.crash,track);
  c.dnf=c.lap+1;
  c.box=c.mate=c.autoPit=false;
  c.side=0;
  r.incidents++;
  r.yellow={id:c.id,until:Math.max(r.yellow?.until||0,c.crash.hit+CAUTION_TIME)};
  if(!slide)c.v=0;
}
export function crashStep(r,c) {
  const a=c.crash;
  const t=r.elapsed-a.start,duration=a.hit-a.start;
  const u=duration?Math.min(1,t/duration):1;
  const side=Math.sign(a.wall),hitByPlayer=a.impact.by!=null;
  const pop=a.kind==='puncture';
  const swing=pop?Math.sin(t*23)*(1-u)*.8:0;
  const lane=a.lane+(a.wall-a.lane)*(hitByPlayer?u*(2-u):u*u)+side*swing;
  c.lane=side*Math.min(side*lane,Math.abs(a.wall));
  c.dist=a.dist+a.speed*duration*(u-.5*u*u);
  const slideSpin=hitByPlayer?Math.PI*2*u*(2-u):swing*.21-u*u*(pop?Math.PI*2:duration?.55:0);
  // Turn the struck panel back toward the road as the car settles.
  const settle=Math.max(0,Math.min(1,(r.elapsed-a.hit)/.74));
  const turn=hitByPlayer?.16:a.kind==='explosion'?2.08*Math.PI:duration?Math.PI:3*Math.PI;
  c.spin=side*(slideSpin+turn*settle*(2-settle));
  c.v=a.speed*(1-u);
}
export function slowZone(r,c,length) {
  if(!r.yellow)return false;
  for(const car of r.cars){
    if(!car.dnf||r.elapsed>=car.crash.hit+CAUTION_TIME)continue;
    const delta=Math.abs((c.dist-car.dist)%length);
    if(Math.min(delta,length-delta)<104)return true;
  }
  return false;
}
// Relative speeds in m/s. A deliberate lane change can reach 8 m/s on
// the oval. Require the player to be moving into the other car.
export function playerContact(r,player,ai,track,dx,dz) {
  const across=Math.sign(dx);
  const rear=dz>3&&player.v-ai.v>=14;
  const swipe=Math.abs(dz)<=3.6&&player.side*across>3&&(player.side-ai.side)*across>=7;
  if(!rear&&!swipe)return false;
  const toward=across||Math.sign(ai.lane)||1;
  // Transfer momentum before recording the spin, so the struck car moves
  // ahead and out of the way instead of passing through the player.
  if(rear)ai.v=player.v;
  incident(r,ai,random(r)<.25?'explosion':'contact',track,false,
    {by:player.id,toward,side:-toward,end:dz>=0?1:-1,
      x:rear?Math.max(-.9,Math.min(.9,-dx)):-toward,z:rear?2.35:dz*.5});
  r.events.shift();
  player.hit=.24;
  player.v*=rear?.87:.94;
  return true;
}

// AI pileups may use up a scheduled incident early. A player's own
// retirement still requires a barrier touch or an unsaved puncture.
export function impactRisk(r,c,track,severity) {
  if(c.human||!r.events.length)return;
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
