import * as T from 'three';
import {group,box,bar,panel,ink,bake} from './vegas-24-models.js';
import {order,driverLabel} from './vegas-24-kit.js';
import {oval,R} from './vegas-24-oval.js';
import {street} from './vegas-24-street.js';

// Distances to P1 stay meaningful during braking and pit stops. Once both
// cars have crossed the finish line we can show the exact time difference.
function gap(leader,car,length) {
  if(car.dnf)return 'OUT';
  if(car===leader)return 'LEADER';
  if(car.finish)return '+'+(car.finish-leader.finish).toFixed(1)+'s';
  const behind=leader.dist-car.dist,laps=Math.floor(behind/length);
  return laps?'+'+laps+(laps===1?' LAP':' LAPS'):'+'+Math.round(behind)+' m';
}

function paint(canvas,r,id) {
  const ctx=canvas.getContext('2d'),board=order(r);
  const gold='#ffda32',ice='#68f6ff',dark='#071329';
  ctx.fillStyle=dark;ctx.fillRect(0,0,768,896);
  ctx.textBaseline='middle';
  function label(str,x,y,size,color,width,align='left') {
    ctx.textAlign=align;ctx.fillStyle=color;
    ctx.font='900 '+size+'px Arial';
    ctx.fillText(str,x,y,width);
  }
  ctx.shadowColor='#00bfff';ctx.shadowBlur=14;
  label('VEGAS 24',20,38,52,ice,365);
  ctx.shadowBlur=0;
  label('LIVE  /  LAP '+(Math.min(board[0].lap+1,r.endurance?Infinity:r.laps)),746,38,38,'white',345,'right');
  for(const [s,x] of [['POS',20],['CAR',122],['DRIVER / TEAM',237],['GAP',682]])label(s,x,91,25,ice,320);
  for(const [i,car] of board.entries()) {
    const mine=car.id===id,y=116+i*64;
    ctx.fillStyle=mine?gold:i%2?'#112340':'#1c3355';
    ctx.fillRect(8,y,752,61);
    ctx.fillStyle=car.color;ctx.fillRect(106,y+6,10,49);
    const fg=mine?dark:'#fff';
    label('P'+(i+1),20,y+33,42,mine?dark:ice,80);
    label('#'+car.number,126,y+33,42,fg,102);
    label(driverLabel(car).toUpperCase(),237,y+33,42,fg,339);
    label(gap(board[0],car,r.street?street.length:oval.length),746,y+33,35,fg,162,'right');
  }
}

// One live canvas feeds both the trackside LED panel and its tap-to-read
// copy in the HUD. Never rebuild the mesh or upload a texture every frame.
export function timingTower(parent,night,canvas) {
  const g=group(parent,night?-21:R-15.6,0,night?-104:9);
  g.rotation.y=.28;
  const frame=ink(0x0c152c),steel=ink(0x546683),edge=ink(0x3eefff),gold=ink(0xffce26);
  const steelwork=group(g);
  for(const s of [-1,1]){
    const x=night?s*10.15:s>0?3.65:-12.3;
    box(steelwork,frame,x,16.8,-1.3,1.55,33.6,2.3);
    box(steelwork,edge,x,3,-.11,.29,6,.15);
    box(steelwork,steel,x,3.3,-1.3,2,1.1,2.75);
    box(steelwork,edge,s*11.44,19.7,.02,.24,27.35,.19);
    for(let j=0;j<4;j++)box(steelwork,gold,s*(10.9-j*.86),34.08,0,.48,1.04,.4).rotation.z=-.38;
    bar(steelwork,steel,[x,2,-1.25],[x*.55,6.5,-1.25],.32);
  }
  box(steelwork,frame,0,19.7,-.86,23.7,27.9,1.55);
  for(const y of [6.13,33.27])box(steelwork,edge,0,y,.02,23,.24,.19);
  if(night) {
    // Steps along the fountain plaza, off the racing surface.
    for(let i=0;i<3;i++)box(steelwork,steel,0,.27+i*.51,-1.2,24-i,.55,8-i);
  }
  bake(steelwork);
  steelwork.traverse(o=>{o.castShadow=o.receiveShadow=false;});
  const map=new T.CanvasTexture(canvas);
  map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
  panel(g,ink(0xffffff,map),0,19.7,.04,22.8,26.6);
  let last=-Infinity,lastGridPosition;
  return (r,id)=>{
    // The pre-race roll to the grid runs before the race clock starts.
    const gridPosition=r.elapsed===0?Math.round(r.cars[id].dist/6):null;
    if(gridPosition===lastGridPosition&&r.elapsed>=last&&r.elapsed-last<.2)return;
    paint(canvas,r,id);
    map.needsUpdate=true;
    last=r.elapsed;
    lastGridPosition=gridPosition;
  };
}
