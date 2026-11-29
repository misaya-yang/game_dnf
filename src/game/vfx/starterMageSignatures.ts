import type Phaser from 'phaser';
import type {CombatEvent,CombatSnapshot,VisualSettings} from '../../shared/types';
import {releaseSocket} from '../animation/weaponGeometry';

type Ink=Phaser.GameObjects.Graphics;
type Point={x:number;y:number};
type Sign='fire'|'fire-hit'|'needle'|'frost-hit'|'fence-break'|'thunder'|'arc'|'wire-cut';
type Mark={sign:Sign;from:Point;to?:Point;contact?:Point;time:number;dir:number;seed:number;slope?:number};
const life:Record<Sign,number>={fire:.50,'fire-hit':.32,needle:.18,'frost-hit':.30,'fence-break':.34,thunder:.30,arc:.31,'wire-cut':.17};
const TAU=Math.PI*2,cap=(v:number)=>Math.max(0,Math.min(1,v));
const warp=(p:Point,dx:number,dy:number):Point=>({x:p.x+dx,y:p.y+dy});
const mix=(a:Point,b:Point,u:number):Point=>({x:a.x+(b.x-a.x)*u,y:a.y+(b.y-a.y)*u});
function line(g:Ink,pts:Point[],size:number,color:number,alpha:number){
  if(pts.length<2||alpha<=0)return;
  const first=pts[0];g.lineStyle(size,color,alpha).beginPath().moveTo(first.x,first.y);
  for(let i=1;i<pts.length;i++)g.lineTo(pts[i].x,pts[i].y);
  g.strokePath();
}
function facet(g:Ink,pts:Point[],fill:number,opacity:number,edge:number,edgeOpacity:number,width=1.25){
  if(opacity<=0)return;
  const first=pts[0];g.fillStyle(fill,opacity).lineStyle(width,edge,edgeOpacity).beginPath().moveTo(first.x,first.y);
  for(let i=1;i<pts.length;i++)g.lineTo(pts[i].x,pts[i].y);
  g.closePath().fillPath().strokePath();
}
const skill=(id:string|undefined)=>id==='cinder_bolt'?'fire':id==='rime_bolt'?'needle':id==='spark_chain'?'thunder':undefined;

function flame(g:Ink,m:Mark,u:number,a:number,rich:boolean){
  const p=m.from,d=m.dir,impact=m.sign==='fire-hit',surge=.58+.42*cap(u/.23),rise=6*u;
  // Curling wide lips, taper and the satiny red back make an actual flame
  // silhouette; its short flash rooted at the cast is not a collision guide.
  const spread=impact?1.05:1.60;
  for(let i=0;i<3;i++){
    const n=i-1,dx=(70-Math.abs(n)*14)*surge*spread,dy=n*(25+6*u)-rise;
    // Aim the visual launch along the initial world-space velocity as
    // projected through the same y-z plane as the flying coal. Keep the
    // stroke width local; it is not the path of a second projectile.
    const q=(x:number,y:number)=>warp(p,x*d,y+x*(m.slope??0));
    const a0=q(-4,n*6),a1=q(dx*.33,dy*.53+7),tip=q(dx,dy-(i===0?8:0)),
      shoulder=q(dx*.55,dy*.31-20),heel=q(dx*.20,dy*.18-6);
    facet(g,[a0,a1,q(dx*.63,dy*.88+11),tip,shoulder,heel],
      i===0?0xa4472b:0xc05425,a*(i===1?.44:.35),0xf7a54f,a*.72,1.55);
    line(g,[q(1,n*5),q(dx*.30,dy*.36+1),q(dx*.61,dy-3),tip],i===1?2.40:1.35,0xffd08a,a*.88);
    if(rich)line(g,[q(dx*.24,dy-5),q(dx*.57,dy-13),q(dx*.81,dy-10)],1.05,0xff963e,a*.70);
  }
  if(impact||rich)for(let i=0;i<(impact?5:3);i++){
    const h=(i-2)*.32,x=(14+i*9)*surge,b=warp(p,d*x,-11+(i-2)*19*surge-10*u+x*(m.slope??0));
    line(g,[b,warp(b, d*(5+2*u),-4+h*5)],1.45,0xf8b35b,a*.76);
  }
}

function ice(g:Ink,m:Mark,u:number,a:number){
  const p=m.from,d=m.dir;
  if(m.sign==='needle'){
    // The real released bolt owns the long silhouette. Two small facets
    // separate around the actual muzzle; they don't build a midair fence.
    const q=(x:number,y:number)=>warp(p,x*d,y),open=3+5*u;
    facet(g,[q(-7,-1),q(-2,-open),q(7,-open-4),q(3,-2)],0x7fafca,a*.33,0xc1e7f5,a*.84,1.15);
    facet(g,[q(-4,2),q(6,open),q(-2,open+4)],0x78bfd8,a*.28,0x9acfe9,a*.70,1.10);
    line(g,[q(-4,0),q(1,1),q(8,-1)],1.45,0xd4f2fb,a*.83);
    return;
  }
  const scale=.53+.82*u,dash=54*scale;
  // Faceted glass with separate planes, angular joints and one long cold
  // edge. Geometry, not colour, separates this from fire and lightning.
  for(const i of [-2,-1,0,1,2]){
    const root=warp(p,d*i*13*scale,i*6*scale+3);
    const h=(dash-Math.abs(i)*7*scale),lean=(i===0?10:i*7)*scale*d;
    const peak=warp(root,lean,-h),baseA=warp(root,-7*scale,1),baseB=warp(root,8*scale,3);
    const keel=warp(peak,-lean*.58,h*.55);
    facet(g,[baseA,peak,baseB,warp(root,2,5)],0x78bfd8,a*.29,0xb9e9f6,a*.88,1.55);
    facet(g,[warp(root,0,3),peak,keel],0xc1e8f0,a*.36,0x84c6e3,a*.64,1);
    line(g,[baseA,keel,baseB],1.10,0x9ecfe8,a*.60);
  }
  for(let i=0;i<5;i++){
    const t=(i+.27)*TAU/5,dx=Math.cos(t),dy=Math.sin(t),p1=warp(p,dx*(10+35*u),dy*(7+20*u)-12);
    line(g,[p1,warp(p1,dx*8+dy*3,dy*6-dx*2)],1.9,0x9bd8f7,a*.85);
  }
}

function thunder(g:Ink,m:Mark,u:number,a:number,rich:boolean){
  // An asymmetric, open fork springs out of the casting hand. It is a
  // local release accent even when the spell cannot find a conductor.
  const stretch=.80+.29*Math.sin(Math.PI*cap(u/.75)),lean=3*Math.sin(u*3.5),d=m.dir;
  const q=(x:number,y:number)=>warp(m.from,d*(x*stretch+lean*y/24),y*stretch);
  const trunk=[q(-12,9),q(-4,2),m.from,q(9,-9),q(12,-4),q(21,-14)];
  const top=[trunk[3],q(5,-18),q(17,-21),q(14,-27),q(24,-38)];
  const right=[trunk[4],q(26,-6),q(30,-11),q(42,-8)];
  const down=[trunk[2],q(12,5),q(8,12),q(23,17)];
  line(g,trunk,4.2,0x695391,a*.54);
  line(g,trunk,1.75,0xe3d0ff,a*.93);
  line(g,top,1.70,0xd0b2ff,a*.89);
  line(g,right,1.45,0xc6a4f8,a*.84);
  line(g,down,1.25,0xb68beb,a*.78);
  if(rich){
    line(g,[top[2],q(25,-19),q(29,-24)],1.20,0xa381d6,a*.65);
    line(g,[right[2],q(32,-20),q(38,-22)],1.10,0xa381d6,a*.58);
  }
}

function arc(g:Ink,m:Mark,u:number,a:number,rich:boolean){
  const p=m.from,end=m.to;if(!end)return;
  const dx=end.x-p.x,dy=end.y-p.y,len=Math.hypot(dx,dy);if(len<2)return;
  const side={x:-dy/len,y:dx/len},n=Math.max(4,Math.min(12,Math.ceil(len/24)));
  const points=Array.from({length:n+1},(_,i)=>{const t=i/n,q=mix(p,end,t);
    const k=(i===0||i===n)?0:Math.sin((i+1)*31.71+(m.seed%41)*.87+Math.floor(u*5)*1.6)*(4+Math.min(7,len/55));
    return warp(q,side.x*k,side.y*k);
  });
  // Pins stay on the received conductor's actual endpoints. Effects off
  // retains the angular trace while only removing its broad outer glow.
  if(rich)line(g,points,7.9,0x6f58bd,a*.38);
  line(g,points,3.85,0xb798f4,a*.76);line(g,points,1.50,0xe4ccff,a*.90);
  for(let i=1;i<n;i+=2){
    const q=points[i],t=i%4===1?1:-1,fork=mix(q,points[i+1],.66);
    line(g,[q,warp(fork,side.x*8*t,side.y*8*t),warp(fork,side.x*17*t,side.y*17*t)],1.28,0xa982e8,a*.69);
  }
  // Two small asymmetrical teeth bite into the actual landed point. A
  // selected, blocked or skipped conductor gets the wire, never this bite.
  if(m.contact&&u<.58){
    const z=m.contact,k=cap(u/.58),f=a*(1-k)**.75;
    const at=(along:number,across:number)=>warp(z,along*dx/len+across*side.x,along*dy/len+across*side.y);
    line(g,[at(-8-2*k,-8-4*k),at(-3,-2),z,at(5,1),at(7,6+4*k)],1.65,0xeed7ff,f*.87);
    line(g,[at(-8-3*k,8+5*k),at(-4,2),z,at(6,-3),at(9,-7-3*k)],1.40,0xcdb0fa,f*.79);
  }
}

// The small contact stays at the removed arrow's actual world point.
// No lightning swipe, outgoing projectile or duplicate enemy impact.
function cutWire(g:Ink,m:Mark,u:number,a:number){
  const p=m.from,r=5+u*7,f=a*(1-u);
  for(const d of [-1,1]){
    line(g,[p,warp(p,5*d,-3*d),warp(p,(4+r)*d,(-4-r*.62)*d)],1.65,0xf1d2ff,f);
    line(g,[p,warp(p,-3*d,-2*d),warp(p,(-4-r*.63)*d,(-3-r*.89)*d)],1.30,0xffb16f,f*.89);
  }
  facet(g,[warp(p,-2,0),warp(p,0,-2),warp(p,2,0),warp(p,0,2)],0xffe8bc,f*.72,0xf4d6ff,f*.94,.8);
}
export class StarterMageSignatures {
  private marks:Mark[]=[];
  private push(sign:Sign,from:Point,e:CombatEvent,to?:Point,contact?:Point,slope?:number){
    if(this.marks.length>=24)this.marks.shift();
    this.marks.push({sign,from,to,contact,dir:e.dir??1,time:e.time,seed:e.id,slope});
  }
  consume(events:readonly CombatEvent[]):void{
    for(const e of events){
      const k=skill(e.moveId);
      if(!k||e.actorId!=='player'||!Number.isFinite(e.x)||!Number.isFinite(e.y))continue;
      const x=e.x!,y=e.y!,z=e.z??0,point={x,y:y-z};
      if(k==='fire'&&e.type==='projectile'&&e.phase==='release'){
        const slope=Number(e.data?.projectedSlope);
        this.push('fire',point,e,undefined,undefined,Number.isFinite(slope)?Math.max(-.46,Math.min(.46,slope*.58)):0);
      }else if(k==='thunder'&&e.type==='action'&&e.phase==='strike'){
        const socket=releaseSocket(e.moveId!);
        this.push(k,warp(point,socket.x*(e.dir??1),-socket.z),e);
      }else if(e.type==='projectile'&&e.phase==='release'&&k==='needle'){
        this.push('needle',point,e);
      }else if(k==='thunder'&&e.type==='action'&&e.phase==='intercept'&&e.kind==='frost-relay-arrow'&&
        Number.isFinite(e.z)&&Number.isInteger(e.data?.arrow)&&Number(e.data?.arrow)>0&&e.targetId){
        this.push('wire-cut',point,e);
      }else if(e.type==='projectile'&&e.phase==='arc'&&k==='thunder'&&e.targetId&&
        Number.isFinite(e.targetX)&&Number.isFinite(e.targetY)&&Number.isFinite(e.data?.targetZ)){
        const hit=events.find(h=>h.type==='hit'&&h.actorId===e.actorId&&h.moveId===e.moveId&&
          h.targetId===e.targetId&&h.time===e.time&&(h.amount??0)>0&&!h.data?.secondary&&!h.data?.blocked);
        const contact=hit&&Number.isFinite(hit.x)&&Number.isFinite(hit.y)&&Number.isFinite(hit.z??0)
          ?{x:hit.x!,y:hit.y!-(hit.z??0)}:undefined;
        this.push('arc',point,e,{x:e.targetX!,y:e.targetY!-Number(e.data?.targetZ)},contact);
      }else if(e.type==='zone'&&e.kind==='ice-fence'&&k==='needle'&&e.phase==='shatter'&&e.targetId){
        // Only the actual field renderer raises the wall and exposes its arm
        // delay. The separate ink pass starts here, on a real crossing.
        this.push('fence-break',point,e);
      }else if(e.type==='hit'&&e.targetId&&(e.amount??0)>0&&!e.data?.secondary&&!e.data?.blocked){
        if(k==='fire')this.push('fire-hit',point,e);
        else if(k==='needle'&&!events.some(v=>v.type==='zone'&&v.kind==='ice-fence'&&v.phase==='shatter'&&v.targetId===e.targetId&&v.time===e.time))
          this.push('frost-hit',point,e);
      }
    }
  }
  draw(g:Ink,frame:Pick<CombatSnapshot,'time'>,settings:Pick<VisualSettings,'effects'|'reducedFlash'>):void{
    for(let i=this.marks.length-1;i>=0;i--){
      const m=this.marks[i],dt=frame.time-m.time,span=life[m.sign];if(dt<0)continue;
      if(dt>=span){this.marks.splice(i,1);continue;}
      const u=dt/span,importance=settings.effects?1:.70,a=(.94-.94*u*u)*(settings.reducedFlash?.79:1)*importance;
      if(m.sign==='fire'||m.sign==='fire-hit')flame(g,m,u,a,settings.effects);
      else if(m.sign==='thunder')thunder(g,m,u,a,settings.effects);
      else if(m.sign==='arc')arc(g,m,u,a,settings.effects);
      else if(m.sign==='wire-cut')cutWire(g,m,u,a);
      else ice(g,m,u,a);
    }
  }
  clear():void{this.marks.length=0;}
}
