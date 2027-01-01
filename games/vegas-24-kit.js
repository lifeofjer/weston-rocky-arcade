// Fixed-step racing in track coordinates. Distances in metres, time in seconds.
// A circuit supplies length, road bounds, bend/line samples and pit geometry.
// No Three.js, DOM or networking required to run a race.
import {plan,eventsStep,crashStep,impactRisk,playerContact,wallContact,slowZone,WATCH_AFTER,CAUTION_TIME} from './vegas-24-incidents.js';

export const clamp = (x,a,b) => Math.max(a,Math.min(x,b));
export const wrap = (x,length) => ((x%length)+length)%length;
export const mix = (a,b,t) => a+(b-a)*t;
export function smooth(a,b,t) {
  const u=clamp((t-a)/(b-a),0,1);
  return u*u*(3-2*u);
}
export const STEP=1/60, HOUR=60, END=24*HOUR, LAPS=5, SERVICE=8;
export const MPH=1/.44704, TOP=200/MPH, STINT=180;
export const teams=[
  ['Team Thunder','#ec1525'], ['Night Comets','#1365fb'], ['Desert Sparks','#ff9e12'],
  ['Turbo Tides','#00b79d'], ['Moon Bolts','#9b55ff'], ['Hot Peppers','#f23388'],
];
export const paints=[...teams.map(t=>t[1]),'#fbf9ea','#24293a'];

export function driverName(value) {
  return String(value??'').replace(/[^a-z0-9]/gi,'').slice(0,12).toUpperCase();
}
export const driverLabel=c=>c.human?driverName(c.name)||'WESTON':teams[c.team][0];
export function entry(data={}) {
  const team=clamp(data.team|0,0,teams.length-1);
  return {team, color:paints.includes(data.color)?data.color:teams[team][1],
    number:clamp(data.number|0,1,99), name:driverName(data.name)||'WESTON', gt:!!data.gt};
}
export function grid(players, endurance=false, level=1, street=false, seed=Math.random()*4294967296>>>0) {
  const cars=[], used=new Set();
  for(let id=0;id<12;id++){
    const human=id<players.length;
    const slot=[6,7,0,1,2,3,4,5,8,9,10,11][id];
    const team=(id+1)%6;
    const kit=entry(human?players[id]:{team,gt:id%2,number:13+id*7});
    if(!human)kit.name=teams[team][0];
    if(street){kit.rocket=true;kit.gt=false;}
    while(used.has(kit.number)) kit.number=kit.number%99+1;
    used.add(kit.number);
    const lane=slot%2?2:-2;
    cars.push({...kit,id,human,dist:-4-8*Math.floor(slot/2)-slot%2*2,lane,
      v:0,side:0,heading:0,dnf:0,lap:0,lapStart:0,best:0,finish:0,pass:0,target:lane,draft:0,hit:0,
      fuel:1,tires:1,stint:0,box:false,pit:'',service:0,swaps:0,mate:false,
      stops:0,change:false,takeOver:false,autoPit:false});
  }
  const race={cars,street,endurance:endurance&&!street,laps:street&&endurance?70:LAPS,
    level,elapsed:0,done:false,seed};
  plan(race);
  return race;
}
export function order(race) {
  return [...race.cars].sort((a,b)=>Number(!!a.dnf)-Number(!!b.dnf)|| (a.finish&&b.finish?a.finish-b.finish:
    a.finish?-1:b.finish?1:b.dist-a.dist));
}
export function clock(seconds) {
  return [Math.floor(seconds/60),Math.floor(seconds%60)].map(v=>String(v).padStart(2,'0')).join(':');
}
export function telemetry(race,car) {
  const board=order(race), p=board.indexOf(car);
  return {board,position:p+1,lap:race.endurance?car.lap+1:Math.min(race.laps,car.lap+1),
    mph:Math.round(car.v*MPH),time:clock(race.elapsed),hours:race.elapsed/HOUR,
    stint:clock(car.stint), gap:p?(board[p-1].dist-car.dist)/Math.max(1,car.v):0};
}
export function boxDue(r,c) {
  if(r.street)return r.laps===70&&!c.stops&&c.lap>=34+(c.human?0:c.id%5-2);
  return r.endurance && c.stint>=STINT && END-r.elapsed>30;
}
export function requestBox(r,c) {
  if(!c.pit&&!c.autoPit&&!c.finish&&!c.dnf&&!(r.street&&c.stops))c.box=boxDue(r,c)||!c.box;
}
// A single command hands the approach to the AI. The physical exchange
// happens in the stall. A return request brings the teammate in next lap.
export function selectDriver(r,c,playerNext) {
  if(!r.endurance||!c.human||c.dnf||c.finish)return;
  c.takeOver=playerNext;
  const playerDriving=!c.mate;
  c.autoPit=playerNext!==playerDriving;
  if(c.pit==='in'||c.pit==='service')return;
  c.box=c.autoPit||boxDue(r,c);
}

function traffic(c,cars,length) {
  let gap=65, lead=null, pursuer=null, left=true, right=true, draft=0;
  for(const o of cars){
    if(c===o||o.finish||o.pit||o.dnf) continue;
    const ahead=wrap(o.dist-c.dist+length/2,length)-length/2;
    if(ahead < -9 || ahead>65) continue;
    const delta=o.lane-c.lane;
    if(ahead<-5&&Math.abs(delta)<3&&o.v>c.v)pursuer=o;
    if(ahead<15) {
      if(delta<-.4 && delta>-5) left=false;
      if(delta>.4 && delta<5) right=false;
    }
    if(ahead>0 && Math.abs(delta)<2.15 && ahead<gap) { gap=ahead; lead=o; }
    if(ahead>4 && ahead<45) draft=Math.max(draft,(1-ahead/45)*clamp(1-Math.abs(delta)/2.6,0,1));
  }
  c.draft=draft;
  return {gap,lead,pursuer,left,right};
}

function acceleration(c) {
  return c.rocket?51*(1-.54*c.v/TOP):(c.gt?15.5:14.6)*(1-.65*c.v/TOP);
}
function wall(r,c,track) {
  if(c.lane>track.low&&c.lane<track.high)return;
  c.lane=clamp(c.lane,track.low,track.high);
  const player=c.human&&!c.mate&&!c.autoPit;
  if(player&&c.v>=25/MPH)wallContact(r,c,track);
  else if(c.v>0){
    // Nudge a scrape off the edge so it can't keep draining speed or
    // trigger another hit while the driver is steering away.
    c.lane-=Math.sign(c.lane)*.08;
    if(!c.hit){c.hit=.24;c.v*=player?.97:.92;}
  }
  c.side=c.heading=0;
}

function drive(r,c,input,track,dt) {
  const ai=!c.human||c.mate||c.autoPit;
  const {gap,lead,pursuer,left,right}=traffic(c,r.cars,track.length);
  const bend=track.bend(c.dist), line=track.line(c.dist);
  const grip=.64+.36*c.tires;
  const skill=ai?[.94,r.street?.998:.985,1.025][r.level]+.014*Math.sin(c.id*17+c.lap*.9):1;
  // Cars gain speed in clean banking, lose it in the marbles or on worn tires.
  let top=TOP - bend*((c.gt?7:10)+Math.abs(c.lane-line)*.74+(1-grip)*21);
  top=top*mix(Math.max(.985,skill),skill,bend)*(.91+.09*grip)+c.draft*6.2;
  if(r.street) {
    const pace=track.at(c.dist).speed;
    top=pace*(pace===TOP?Math.max(.985,skill):skill)*(.986+.014*c.tires)+c.draft*4;
    if(bend)top-=Math.abs(c.lane-line)*.42;
  }
  // Reserve power saves the last part of a tank. A tow also saves fuel.
  if(r.endurance) top*=mix(.75,1,smooth(.02,.18,c.fuel));
  if(c.fuel<=0) top=22;
  let steer=input?.steer||0;
  if(ai) {
    c.pass=Math.max(0,c.pass-dt);
    if(!c.pass) {
      const look=r.street?21:45;
      const preferred=track.line(c.dist+look)+2.1*Math.sin(c.id*8+c.lap);
      c.target=preferred;
      // Cover the inside once before a corner, never swerve alongside.
      if(r.street&&pursuer&&!lead&&track.at(c.dist).turn&&r.level) {
        c.target=track.at(c.dist).turn*3.8;
        c.pass=.42;
      }
      if(lead && gap<13+clamp(c.v-lead.v,0,14) && c.v>lead.v-1.2) {
        const low=left && lead.lane>track.low+3.1, high=right && lead.lane<track.high-3.1;
        if(low||high) {
          c.target=lead.lane+((low&&(!high||preferred<lead.lane||c.id%3===1))?-3.45:3.45);
          c.pass=1.25;
        }
      }
    }
    steer=clamp((c.target-c.lane)*.5,-1,1);
    if((steer<0&&!left)||(steer>0&&!right)) steer=0;
    if(lead&&gap<7.6) top=Math.min(top,Math.max(0,lead.v+(gap-6)*3));
  }
  if(slowZone(r,c,track.length))top=Math.min(top,36);
  const want=(ai||input?.gas)?Math.min(top,TOP):0;
  const brake=!ai&&input?.brake;
  const acc=acceleration(c)*skill*(1+.12*c.draft);
  const decel=want?(r.street||r.yellow?61:12):r.street?13:5;
  c.v=Math.max(0,c.v+(brake?-(r.street?69:24)*dt:clamp(want-c.v,-dt*decel,dt*acc)));
  if(r.street) {
    // Integrate heading relative to the road. Without wheel input the car
    // runs wide. Correct steering blends in a small amount of turn assist.
    const yaw=track.at(c.dist).k*c.v*track.progress(c.dist,c.lane);
    if(ai) {
      c.heading=mix(c.heading,steer*.155,dt*9);
    } else {
      const matching=steer*yaw<0;
      const help=clamp(steer*c.lane/6,0,1);
      const lock=matching?Math.abs(yaw)*[1.04,1,.97][r.level]+.24-.35*help:.85-.32*help;
      const rate=yaw+steer*lock*(.93+.07*grip)*clamp(c.v/18,0,1);
      c.heading=clamp(c.heading+dt*(rate-c.heading*[6.4,5.6,5][r.level]),-.46,.46);
    }
    c.side=Math.sin(c.heading)*c.v;
    if(r.laps===70)c.tires=Math.max(0,c.tires-c.v*dt/track.length/47);
  } else {
    // The banked oval retains tangent assist and its original racing groove.
    const drift=ai?0:bend*c.v*c.v*.000059/grip - Math.max(0,c.lane-4)*.61*clamp(c.v/30,0,1);
    c.side=mix(c.side,steer*8*grip*clamp(c.v/14,0,1)+drift,dt*6);
  }
  c.lane+=c.side*dt;
  wall(r,c,track);
  if(r.endurance) {
    c.fuel=Math.max(0,c.fuel-dt*(.32+.68*c.v/80)*(1-.17*c.draft)/216);
    c.tires=Math.max(0,c.tires-dt*(.48+bend*.66+Math.abs(c.side)*.07)*c.v/80/246);
  }
  return c.v*Math.cos(c.heading)*dt*track.progress(c.dist,c.lane);
}

function pitStep(c,track,dt) {
  const p=track.pit, x=c.dist-c.pitLine, box=p.box(c.id);
  if(c.pit==='service') {
    c.service+=dt;
    if(c.service>=SERVICE) {
      c.stops++;
      c.fuel=c.tires=1;
      if(c.change) {
        c.swaps++;
        c.stint=0;
        c.mate=c.human&&!c.mate&&!c.takeOver;
      }
      c.pit='exit';
      c.autoPit=c.takeOver=c.change=false;
    }
    return 0;
  }
  c.side=c.heading=0;
  const approach=c.pit==='in';
  // Normal race power all the way to the braking point for this stall.
  const braking=c.rocket?52:32;
  const stopSpeed=Math.sqrt(2*braking*Math.max(0,box-x));
  c.v=Math.min(TOP,c.v+dt*acceleration(c),approach?stopSpeed:Infinity);
  const lane=mix(p.lane,p.stall,smooth(26,4,Math.abs(x-box)));
  c.lane=mix(c.pitFrom,lane,smooth(c.entryAt,p.start,x));
  if(approach&&x+c.v*dt>=box-.05) {
    c.pit='service'; c.service=c.v=0; c.lane=p.stall;
    return box-x;
  }
  if(!approach && x>p.end) {
    c.lane=mix(p.lane,track.low+1,smooth(p.end,p.leave,x));
    if(x>=p.leave) c.pit='';
  }
  return c.v*dt;
}

function contacts(r,track) {
  const cars=r.cars;
  for(let i=0;i<cars.length;i++) {
    const a=cars[i];
    if(a.pit||a.finish||a.dnf) continue;
    for(let j=i+1;j<cars.length;j++){
      const b=cars[j];
      if(b.pit||b.finish||b.dnf||a.dnf) continue;
      const dz=wrap(b.dist-a.dist+track.length/2,track.length)-track.length/2;
      const dx=b.lane-a.lane;
      if(Math.abs(dz)>=4.85||Math.abs(dx)>=2.12) continue;
      if(a.human!==b.human) {
        const player=a.human?a:b,ai=a.human?b:a,dir=a.human?1:-1;
        if(!player.mate&&!player.autoPit&&playerContact(r,player,ai,track,dx*dir,dz*dir))continue;
      }
      const front=dz>0?b:a, back=front===a?b:a;
      const closing=Math.max(0,back.v-front.v);
      const sideHit=Math.max(0,(a.side-b.side)*Math.sign(dx));
      impactRisk(r,back,track,Math.max(closing/31,sideHit/25));
      if(back.dnf)continue;
      if(Math.abs(dz)>3.6 && Math.abs(dx)<1.6) {
        back.dist-=4.85-Math.abs(dz);
        if(back.v>front.v) {
          front.v+=Math.min(1,(back.v-front.v)*.2);
          back.v=front.v*.99;
        }
      } else {
        const split=(2.13-Math.abs(dx))*.5*Math.sign(dx||1);
        a.lane-=split;b.lane+=split;
        wall(r,a,track);wall(r,b,track);
        a.side*=.4; b.side*=.4;
      }
      a.hit=b.hit=.15;
    }
  }
}

export function step(r,inputs,track,dt=STEP) {
  if(r.done) return;
  r.elapsed+=dt;
  const progress=r.endurance?r.elapsed/END:r.cars.reduce((d,c)=>Math.max(d,c.dist),0)/(track.length*r.laps);
  eventsStep(r,track,progress,inputs,dt);
  const p=track.pit;
  for(const c of r.cars) {
    if(c.finish) continue;
    if(c.dnf){crashStep(r,c);continue;}
    c.hit=Math.max(0,c.hit-dt);
    c.stint+=dt;
    if(boxDue(r,c) && !c.pit) c.box=true;
    if(c.box && !c.pit) {
      const line=(Math.floor(c.dist/track.length)+1)*track.length;
      if(c.dist-line>=p.enter && c.dist-line<p.enter+8) {
        c.box=false; c.pit='in'; c.pitLine=line; c.entryAt=c.dist-line; c.pitFrom=c.lane;
        c.change=r.endurance;
      }
    }
    c.dist+=c.pit?pitStep(c,track,dt):drive(r,c,inputs[c.id],track,dt);
  }
  contacts(r,track);
  if(r.yellow)for(const car of r.cars){
    // Reserve a shoulder for the waving driver. Taper the lane gradually
    // on approach, including when the incident straddles the finish line.
    if(!car.dnf||r.elapsed>=car.crash.hit+CAUTION_TIME)continue;
    const wall=car.crash.wall,side=Math.sign(wall);
    for(const c of r.cars){
      if(c.dnf||c.pit||c.finish)continue;
      const gap=Math.abs(wrap(car.dist-c.dist+track.length/2,track.length)-track.length/2);
      const limit=Math.abs(wall)-4.7*smooth(68,10,gap);
      if(c.lane*side>limit){
        c.lane=limit*side;c.side=c.heading=0;
      }
    }
  }
  for(const c of r.cars) {
    if(c.finish||c.dnf) continue;
    if(c.dist>=track.length*(c.lap+1)) {
      const at=r.elapsed-(c.dist-track.length*(c.lap+1))/Math.max(1,c.v);
      const time=at-c.lapStart;
      c.best=c.best?Math.min(c.best,time):time;
      c.lapStart=at;
      c.lap++;
      if(!r.endurance&&c.lap===r.laps) c.finish=at;
    }
  }
  if(r.endurance){
    r.done=r.elapsed>=END-1e-8;
  } else {
    const drivers=r.cars.filter(c=>c.human&&!c.dnf);
    r.done=drivers.length?drivers.every(c=>c.finish):r.cars.every(c=>c.dnf||c.finish);
  }
  // Let the driver climb out and wave even on a last-corner retirement.
  if(r.done&&r.yellow&&r.elapsed<r.cars[r.yellow.id].crash.hit+WATCH_AFTER)r.done=false;
  if(r.done&&r.endurance)r.elapsed=END;
}
