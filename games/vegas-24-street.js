// Round each intersection with an exact circular arc. Distance, steering,
// the road mesh and the map all use the same centreline in metres.
import {clamp,smooth,wrap,TOP} from './vegas-24-kit.js';

export const south=393;
const blocks=[
  [0,-375,83],[-265,-375,66],[-265,-194,50],[-390,-194,54],
  [-390,45,65],[-302,133,49],[-390,221,56],[-390,south,72],[0,south,85]
];
const parts=[], corners=[];
let x=0,z=0,yaw=0,length=0;
function add(distance,k) {
  const part={x,z,yaw,start:length,end:length+distance,k};
  parts.push(part);
  if(k) corners.push(part);
  length=part.end;
  const end=sample(part,length);
  x=end.x;z=end.z;yaw=end.yaw;
}
function sample(p,s,lane=0) {
  const d=s-p.start,a=p.yaw+d*p.k;
  const dx=p.k?(Math.cos(a)-Math.cos(p.yaw))/p.k:-d*Math.sin(a);
  const dz=p.k?(Math.sin(p.yaw)-Math.sin(a))/p.k:-d*Math.cos(a);
  return {x:p.x+dx+lane*Math.cos(a),z:p.z+dz-lane*Math.sin(a),yaw:a,y:0,bank:0};
}
for(const [i,[cx,cz,radius]] of blocks.entries()){
  const [nx,nz]=blocks[(i+1)%blocks.length];
  const delta=Math.atan2(cx-nx,cz-nz)-yaw;
  const angle=Math.atan2(Math.sin(delta),Math.cos(delta));
  add(Math.hypot(cx-x,cz-z)-radius*Math.tan(Math.abs(angle)/2),0);
  add(radius*Math.abs(angle),Math.sign(angle)/radius);
}
add(z,0);
function segment(s) {
  let i=0;
  while(i<parts.length-1&&s>=parts[i].end)i++;
  return parts[i];
}
export function streetPose(s,lane=0) {
  const u=wrap(s,length);
  return sample(segment(u),u,lane);
}

// Precompute the braking envelope backwards from each apex. The lateral
// target crosses from the outside kerb to the apex and unwinds on exit.
const profile=Array.from({length:Math.ceil(length)},(_,i)=>{
  const s=i*length/Math.ceil(length);
  let speed=TOP,line=0,turn=0;
  for(const {start,end,k} of corners){
    const before=start-s,after=s-end,mid=(start+end)/2;
    const limit=Math.sqrt(108/Math.abs(k));
    if(after<=0) speed=Math.min(speed,Math.sqrt(limit*limit+2*46*Math.max(0,before)));
    if(before<85&&after<65){
      const apex=smooth(start-24,mid,s)*smooth(end+24,mid,s);
      line+=Math.sign(k)*(2.9*smooth(85,12,before)*smooth(65,10,after)-7*apex);
    }
    if(!turn&&before<80&&after<-5)turn=-Math.sign(k);
  }
  return {speed,line:clamp(line,-5,5),turn,k:segment(s).k};
});
function at(s){return profile[Math.floor(wrap(s,length)/length*profile.length)];}

export const street={
  length,low:-8.4,high:8.4,pit:{enter:-271,start:-128,end:106,leave:204,
    lane:-15,stall:-21,box:id=>-72+id*12},
  corners,at,line:s=>at(s).line,bend:s=>Math.abs(at(s).k)*49,
  progress:(s,lane)=>1/(1+at(s).k*lane)
};
