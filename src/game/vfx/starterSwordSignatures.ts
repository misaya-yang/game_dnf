import type Phaser from 'phaser';
import type {CombatEvent,ProjectileViewState} from '../../shared/types';

type G=Phaser.GameObjects.Graphics;
type Pt={x:number;y:number};
export type StarterSwordHand=Readonly<Pt&{tipX:number;tipY:number}>;
const pi=Math.PI;
const unit=(x:number)=>Math.min(1,Math.max(0,x));
const ease=(x:number)=>1-(1-unit(x))**3;
const pt=(x:number,y:number):Pt=>({x,y});
const path=(g:G,points:readonly Pt[],close=false)=>{
  g.beginPath().moveTo(points[0].x,points[0].y);
  for(let i=1;i<points.length;i++)g.lineTo(points[i].x,points[i].y);
  if(close)g.closePath();
};
function ink(g:G,points:readonly Pt[],w:number,col:number,a:number):void{
  if(a<=0||points.length<2)return;
  g.lineStyle(w,col,unit(a));path(g,points);g.strokePath();
}
function color(g:G,points:readonly Pt[],col:number,a:number):void{
  if(a<=0||points.length<3)return;
  g.fillStyle(col,unit(a));path(g,points,true);g.fillPath();
}
const samples=(n:number,fn:(u:number)=>Pt)=>Array.from({length:n+1},(_,i)=>fn(i/n));
function strip(g:G,left:readonly Pt[],right:readonly Pt[],col:number,a:number){
  color(g,[...left,...[...right].reverse()],col,a);
}
function diamond(g:G,x:number,y:number,w:number,h:number,slant:number,col:number,a:number){
  color(g,[pt(x-w,y+slant),pt(x,y-h),pt(x+w,y-slant),pt(x,y+h)],col,a);
}
function seed(i:number){const q=Math.sin(i*71.131+1.21)*24151.519;return q-Math.floor(q);}
function base(e:CombatEvent,h?:StarterSwordHand){
  const x=e.x!,y=e.y!-(e.z??0),d=e.dir??1;
  const has=!!h&&[h.x,h.y,h.tipX,h.tipY].every(Number.isFinite)&&Math.hypot(h.tipX-h.x,h.tipY-h.y)>2;
  return {x,y,d,hx:has?h!.x:x+d*19,hy:has?h!.y:y-66,
    angle:has?Math.atan2(h!.tipY-h!.y,(h!.tipX-h!.x)*d):-.43};
}

/** A generic cooldown or hit isn't proof of any of these cast accents. */
export function starterSwordSignatureLife(e:CombatEvent):number{
  if(e.actorId!=='player'||e.x===undefined||e.y===undefined||!Number.isFinite(e.x)||!Number.isFinite(e.y)||!Number.isFinite(e.z??0))return 0;
  if(e.moveId==='reed_wave')return e.type==='projectile'&&e.phase==='release'?.25:0;
  if(e.type!=='action')return 0;
  if(e.moveId==='cinder_slash')return e.phase==='strike'?.36:0;
  if(e.moveId==='sky_break')return e.phase==='strike'?.45:e.phase==='chase'?.22:0;
  if(e.moveId==='ashen_step')return e.phase==='strike'?.35:e.phase==='volley'?.23:0;
  return 0;
}

/** Cinder Slash: a hot-edged broad crescent, not an enlargement of the normal
 * hand trail. Turn follows the printed blade and the actual release side. */
function cinder(air:G,floor:G,e:CombatEvent,u:number,a:number,h?:StarterSwordHand){
  const {x,y,d,hx,hy,angle}=base(e,h);
  // Several sparks are attached to the steel; the longer silhouette is the
  // cast itself, never copied to whatever target happens to be nearby.
  const hx0=hx+d*(5+21*ease(u)),hy0=hy-4*u;
  const yaw=.26*Math.max(-1.08,Math.min(.84,angle));
  const spin=(v:number)=>-1.44+2.39*v+yaw+.28*ease(u);
  const scale=.91+.23*ease(u),span=Math.sin(pi*unit(u+.17));
  const edge=(v:number,j:number)=>{const t=spin(v),s= Math.sin(pi*v)**.72,k=(116+22*s+j*s)*scale;return pt(hx0+d*Math.cos(t)*k,hy0+Math.sin(t)*k*.73);};
  // The broad, layered backwash is still part of the crescent, but sits
  // under the actors. Keep the narrow hot cutting edge and the actual
  // blade-tip connection in front rather than painting over a foe's prep.
  strip(floor,samples(20,v=>edge(v,17)),samples(20,v=>edge(v,-31)),0x451831,a*.64);
  strip(floor,samples(20,v=>edge(v,7)),samples(20,v=>edge(v,-24)),0xdb4920,a*.85);
  strip(floor,samples(20,v=>edge(v,2)),samples(20,v=>edge(v,-12)),0xefa638,a*.95);
  ink(air,samples(17,v=>edge(.06+v*.88,4)),2.8,0xffeed0,a);
  ink(air,samples(14,v=>edge(.12+v*.64,-15)),1.55,0xff6232,a*.96);
  ink(air,samples(14,v=>edge(.22+v*.55,23)),1.75,0xdc6e42,a*.80);
  // Keep the violent outer edge attached to the actual weapon: the spine
  // fans from the painted tip toward the nearest part of the cast crescent.
  if(h&&Number.isFinite(h.tipX)&&Number.isFinite(h.tipY)){
    const tip=pt(h.tipX,h.tipY),arc=samples(16,v=>edge(.08+v*.82,-9));
    const to=arc.reduce((best,x)=>Math.hypot(x.x-tip.x,x.y-tip.y)<Math.hypot(best.x-tip.x,best.y-tip.y)?x:best);
    const bend=samples(11,v=>pt(tip.x+(to.x-tip.x)*v+d*12*Math.sin(pi*v),tip.y+(to.y-tip.y)*v-10*Math.sin(pi*v)));
    ink(air,bend,7.5,0x8b2f20,a*.52);
    ink(air,bend,2.1,0xffae66,a*.72);
  }
  const center=pt(x+d*(33+26*u),y-2);
  ink(floor,[pt(center.x-d*42,center.y+8),pt(center.x+d*31,center.y),pt(center.x+d*91,center.y-4)],2.4,0xa74a34,a*.65);
  for(let j=0;j<10;j++){
    const f=.13+.73*seed(e.id+j*7),z=edge(f,18+29*u),g=seed(e.id+j*7+30);
    const dx=d*(9+21*g)*(u+.1),dy=(g-.62)*29*u-7;
    diamond(air,z.x+dx,z.y+dy,2+4*g,1.2+2*g,2.8*d, j%3?0xffa852:0xffebc6,a*(.62+.27*span));
  }
}

/** Sky Break: a forged vertical two-pronged sweep and an open ground cut.
 * The empty version still burns up the blade, but never invents a victim,
 * a ground impact, or an airborne player. The actual self-launch is separate. */
function sky(air:G,floor:G,e:CombatEvent,u:number,a:number,h?:StarterSwordHand){
  const p=base(e,h),{x,y,d,hx,hy}=p;
  if(e.phase==='chase'){
    const rise=ease(u),lo=pt(x+d*18,y-26),hi=pt(hx+d*(19+11*rise),hy-49-22*rise);
    const curve=(s:number,q:number)=>pt(lo.x+(hi.x-lo.x)*s+d*Math.sin(s*pi)*q,lo.y+(hi.y-lo.y)*s);
    strip(air,samples(12,s=>curve(s,18)),samples(12,s=>curve(s,-6)),0x217978,a*.65);
    ink(air,samples(12,s=>curve(s,14)),2.6,0xbaffee,a*.96);
    ink(air,[pt(x-17,y-7),pt(x+6*d,y-22),pt(x+20*d,y-10)],2,0xf6fff7,a*.85);
    return;
  }
  const reach=160+24*ease(u),melt=9+21*ease(u),shx=hx+d*4,shy=Math.min(y-45,Math.max(y-128,hy));
  // An open fork intentionally differs from a closed enemy danger ring.
  const curve=(v:number,k:number,side:number)=>{
    const a1=(v-.12)*(v-.12);
    return pt(shx+d*(side*(11+21*Math.sin(pi*v))+54*v-49*a1+k*Math.sin(pi*v)),shy+74-reach*v);
  };
  for(const side of [-1,1]){
    const outer=samples(19,v=>curve(v,melt,side));
    const inner=samples(19,v=>curve(v,-melt*.42,side));
    const edge=samples(17,v=>curve(v,3,side));
    strip(air,outer,inner,0x163c59,a*.72);
    strip(air,edge,inner,side>0?0x2aa7a2:0x4782b6,a*.82);
    strip(air,samples(16,v=>curve(v,4.8,side)),samples(16,v=>curve(v,-3.6,side)),0x80ecd2,a*.68);
    ink(air,edge,2.7,0xe8fff2,a*.94);
  }
  // Feather rising sparks, bounded to the drawn strand. Their presence is
  // a statement of release, not an implied target launch.
  for(let j=0;j<10;j++){
    const s=.25+.67*seed(e.id+4*j),w=curve(s,25+u*22,j%2?1:-1),v=seed(e.id+4*j+1);
    diamond(air,w.x,w.y-18*u,1.6+v*2,3+v*5,d*2, j%3?0x98ead7:0xdcfff0,a*.76);
  }
  if((e.z??0)<=1){
    const v=16+26*ease(u),x0=x+d*24;
    ink(floor,[pt(x0-d*(40+v),y+3),pt(x0-d*9,y-7),pt(x0+d*(29+v),y+4)],3.1,0x195754,a*.90);
    ink(floor,[pt(x0-d*(35+v),y+3),pt(x0-d*9,y-7),pt(x0+d*(25+v),y+3)],1.5,0x9bead7,a*.83);
  }
}

/** Ashen Step: silver-violet speed cuts that stay on their actual release or
 * volley location. A flight is never extended by drawing a second body. */
function rush(air:G,floor:G,e:CombatEvent,u:number,a:number,h?:StarterSwordHand){
  const {x,y,d,hx,hy}=base(e,h),v=ease(u);
  const beat=e.phase==='volley'?Math.floor(Number(e.data?.beat??1)):0;
  const mid=hy-12+14*beat,front=hx+d*(104+27*v),rear=hx-d*(75+34*v);
  if(beat){
    const x0=hx+d*(14+17*v),y0=mid-25,flip=beat===2?-1:1;
    const pts=[pt(x0-d*70,y0+flip*34),pt(x0+d*12,y0+flip*2),pt(x0+d*100,y0-flip*31)];
    const outer=[pts[0],pt(x0+d*15,y0-14+flip*2),pts[2],pt(x0+d*5,y0+8+flip*2)];
    color(air,outer,beat===3?0x96c8eb:0x8d72cf,a*.55);
    ink(air,pts,6,0x2f254f,a*.79);
    ink(air,pts,2.25,0xece8ff,a*.98);
    return;
  }
  const plate=[pt(rear,y-30),pt(hx+d*6,y-81),pt(front,y-80),pt(hx+d*57,y-50),pt(rear,y-27)];
  color(air,plate,0x30213f,a*.61);
  for(let j=0;j<4;j++){
    const q=6+j*13,w=(j-1)*9,lead=hx+d*(108-j*14+25*v);
    const pts=[pt(rear+d*q,mid+q),pt(hx+d*(37-w),mid+q*.27),pt(lead,mid-24+j*12)];
    ink(air,pts,Math.max(2.1,7-j),j===0?0xa883d2:0x66598d,a*.80);
    ink(air,pts,Math.max(1,2.4-j*.41),j===0?0xffe9f8:0xccc5fa,a*.91);
    diamond(air,lead+d*(6+2*j),mid-24+j*12,j%2?6:10,1.5,1.1*d,0xd9caff,a*.8);
  }
  if((e.z??0)<=1)ink(floor,[pt(x-d*(72+35*v),y+5),pt(x+d*46,y-1),pt(x+d*(95+28*v),y-7)],2.1,0xb995c9,a*.67);
}

/** F's muzzle kick is a symmetric pale wave fork along the released yaw.
 * Subsequent flight is drawn only by the live projectile (ordinary or
 * manual depth aim); this burst does not leave an independent moving shot. */
function wave(air:G,_floor:G,e:CombatEvent,u:number,a:number){
  const {x,y,d}=base(e),yaw=Number.isFinite(e.targetY)&&Number.isFinite(e.targetX)
    ? Math.max(-.43,Math.min(.43,((e.targetY??e.y!)-e.y!)/Math.max(35,Math.abs((e.targetX??e.x!)-e.x!)))):0;
  const v=ease(u),w=e.data?.manualLane===true?54:68;
  const along=(dx:number,dy:number)=>pt(x+d*dx,y+dy+yaw*dx);
  for(const sign of [-1,1]){
    const top=samples(14,q=>along(12+128*q+12*v, sign*(7+w*Math.sin(pi*q*.86))*v*.32+sign*11*q));
    const edge=samples(14,q=>along(8+127*q+12*v, sign*(4+w*Math.sin(pi*q*.86))*v*.25+sign*8*q));
    strip(air,top,edge,0x358e95,a*.78);ink(air,top,1.9,0xd6fcf5,a*.92);
  }
  diamond(air,x+d*(5+14*v),y+11*yaw,17+10*v,4+3*v,2*d,0xb6fff2,a*.7);
}

/** Optional F body: caller supplies the actual associated live projectile
 * and a measured display tangent if available. No orphan wave on impact. */
export function drawLiveStarterWave(air:G,shot:ProjectileViewState,reducedFlash:boolean,tangent?:Pt):void{
  if(shot.team!=='player'||shot.kind!=='wave'||shot.life<=0||shot.returning)return;
  const dir=shot.dir,cx=shot.x,cy=shot.y-shot.z,a=reducedFlash?.72:.90;
  const y=tangent?Math.max(-.6,Math.min(.6,tangent.y/Math.max(1,Math.abs(tangent.x)))):shot.vy/Math.max(1,Math.abs(shot.vx));
  const width=shot.manualLane?36:51;
  const at=(s:number,k:number)=>{
    const bow=(Math.sin(s*pi)-.55)*width+(s-.5)*8;
    return pt(cx+dir*(bow+k),cy+(s-.5)*width*1.54+y*bow);
  };
  const o=samples(20,s=>at(s,19*Math.sin(s*pi))),i=samples(20,s=>at(s,-7*Math.sin(s*pi)));
  strip(air,o,i,0x2c727d,a*.42);
  strip(air,samples(20,s=>at(s,9*Math.sin(s*pi))),i,0x82e4da,a*.65);
  ink(air,samples(20,s=>at(s,9*Math.sin(s*pi))),2.1,0xeafff4,a);
}

/** Only the confirmed relay heats the painted steel before release. No
 * floor preview, empty-cast feedback or second world-space damage arc. */
export function drawCinderPrimer(g:G,h:StarterSwordHand,age:number,reduced:boolean):void{
  if(![h.x,h.y,h.tipX,h.tipY,age].every(Number.isFinite)||age<0||age>.23)return;
  const length=Math.hypot(h.tipX-h.x,h.tipY-h.y);
  if(length<7)return;
  const a=(.57+.35*ease(age/.096))*(reduced?.77:1),limit=Math.min(48,length*.72);
  const s=pt(h.tipX+(h.x-h.tipX)*limit/length,h.tipY+(h.y-h.tipY)*limit/length);
  ink(g,[s,pt(h.tipX,h.tipY)],4.2,0x79332a,a*.60);
  ink(g,[s,pt(h.tipX,h.tipY)],1.75,0xffc77d,a);
}

/** A follow-through with its bright length lower in front, not a second
 * upstroke or a bigger version of the unlinked crescent. Its width and
 * screen FX remain local even when the actual enemy knocked away. */
function linkedCinder(air:G,floor:G,e:CombatEvent,u:number,a:number,h?:StarterSwordHand):void{
  const {x,y,d,hx,hy}=base(e,h),v=ease(u),root=pt(hx+d*8,hy-11);
  const curve=(u0:number,flank:number)=>{
    const p=unit(u0),b=Math.sin(pi*p);
    return pt(root.x+d*(17+105*p+13*v),root.y+7+58*p-39*p*p+10*v*p+flank*b);
  };
  strip(floor,samples(14,q=>curve(q,13)),samples(14,q=>curve(q,-23)),0x63272f,a*.68);
  strip(floor,samples(14,q=>curve(q,6)),samples(14,q=>curve(q,-13)),0xd06130,a*.79);
  ink(air,samples(12,q=>curve(q,0)),2.6,0xffe9ba,a);
  ink(air,samples(11,q=>curve(q,-10)),1.45,0xff9861,a*.84);
  ink(air,samples(9,q=>curve(.12+q*.72,8)),1.1,0xf6ab6f,a*.76);
  if(h&&[h.tipX,h.tipY].every(Number.isFinite)){
    const end=curve(.22,0),start=pt(h.tipX,h.tipY);
    if(Math.hypot(start.x-end.x,start.y-end.y)<92)
      ink(air,samples(8,q=>pt(start.x+(end.x-start.x)*q,
        start.y+(end.y-start.y)*q+6*Math.sin(q*pi))),1.65,0xffc880,a*.92);
  }
  if((e.z??0)<=1)
    ink(floor,[pt(x-d*13,y+6),pt(x+d*24,y+4),pt(x+d*(52+14*v),y-2)],1.9,0xb25237,a*.72);
  for(let i=0;i<5;i++){
    const p=curve(.31+.14*i,i%2?12:-18);
    diamond(air,p.x,p.y,2.1+i*.42,1.5+i*.15,d*.85,0xf59553,a*.71);
  }
}

/** The caller owns clock, scene layer, lifetime, settings and real receipts. */
export function drawStarterSwordSignature(inkLayer:G,groundLayer:G,e:CombatEvent,ageSeconds:number,reducedFlash:boolean,hand?:StarterSwordHand,
  earnedRelay=false):void{
  const life=starterSwordSignatureLife(e);
  if(life===0||!Number.isFinite(ageSeconds)||ageSeconds<-.00001||ageSeconds>=life)return;
  const u=unit(ageSeconds/life),alpha=(1-u)**.69*(reducedFlash?.70:.92);
  if(e.moveId==='cinder_slash'){
    if(earnedRelay)linkedCinder(inkLayer,groundLayer,e,u,alpha,hand);
    else cinder(inkLayer,groundLayer,e,u,alpha,hand);
  }
  else if(e.moveId==='sky_break')sky(inkLayer,groundLayer,e,u,alpha,hand);
  else if(e.moveId==='ashen_step')rush(inkLayer,groundLayer,e,u,alpha,hand);
  else if(e.moveId==='reed_wave')wave(inkLayer,groundLayer,e,u,alpha);
}
