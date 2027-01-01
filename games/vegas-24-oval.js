import { smooth, wrap, clamp } from './vegas-24-kit.js';

export const R=165, HALF=245, ARC=Math.PI*R;
const halfLap=2*HALF+ARC;
export const oval={
  length:halfLap*2, low:-10, high:10,
  pit:{enter:-307,start:-175,end:152,leave:237,lane:-18,stall:-24,
    box:id=>-78+id*13,limit:20},
  bend(s) {
    const t=wrap(s,halfLap)-HALF;
    return smooth(-70,55,t)*smooth(ARC+65,ARC-45,t);
  },
  line(s) {
    const t=wrap(s,halfLap)-HALF;
    return 1.2-7*smooth(-10,205,t)*smooth(ARC+25,ARC-155,t);
  },
  progress(s,lane) { return R/(R+this.bend(s)*lane); },
};
// Angle measured to the left of -Z. Lane offsets increase up the banking.
export function pose(s,lane=0) {
  const t=wrap(s+HALF,oval.length), opposite=t>=halfLap, u=t%halfLap;
  const turn=clamp((u-2*HALF)/R,0,Math.PI);
  const sign=opposite?-1:1;
  const x=sign*(R+lane)*Math.cos(turn);
  const z=sign*(u<=2*HALF?HALF-u:-HALF-(R+lane)*Math.sin(turn));
  const slope=.035+oval.bend(s)*.315;
  return {x,z,y:Math.max(0,lane+11.5)*slope,yaw:turn+(opposite?Math.PI:0),
    bank:lane<-11.5?0:Math.atan(slope)};
}
