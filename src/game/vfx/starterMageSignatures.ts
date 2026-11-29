import type Phaser from 'phaser';
import type {CombatEvent,CombatSnapshot,VisualSettings} from '../../shared/types';
import {releaseSocket} from '../animation/weaponGeometry';

type Ink=Phaser.GameObjects.Graphics;
type Point={x:number;y:number};
type Sign='fire'|'fire-hit'|'needle'|'frost-hit'|'fence-mark'|'fence-break'|'thunder'|'arc';
type Mark={sign:Sign;from:Point;to?:Point;time:number;dir:number;seed:number};
const life:Record<Sign,number>={fire:.50,'fire-hit':.32,needle:.48,'frost-hit':.30,'fence-mark':.28,'fence-break':.34,thunder:.50,arc:.31};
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
    const q=(x:number,y:number)=>warp(p,x*d,y);
    const a0=q(-4,n*6),a1=q(dx*.33,dy*.53+7),tip=q(dx,dy-(i===0?8:0)),
      shoulder=q(dx*.55,dy*.31-20),heel=q(dx*.20,dy*.18-6);
    facet(g,[a0,a1,q(dx*.63,dy*.88+11),tip,shoulder,heel],
      i===0?0xa4472b:0xc05425,a*(i===1?.44:.35),0xf7a54f,a*.72,1.55);
    line(g,[q(1,n*5),q(dx*.30,dy*.36+1),q(dx*.61,dy-3),tip],i===1?2.40:1.35,0xffd08a,a*.88);
    if(rich)line(g,[q(dx*.24,dy-5),q(dx*.57,dy-13),q(dx*.81,dy-10)],1.05,0xff963e,a*.70);
  }
  if(impact||rich)for(let i=0;i<(impact?5:3);i++){
    const h=(i-2)*.32,b=warp(p,d*(14+i*9)*surge,-11+(i-2)*19*surge-10*u);
    line(g,[b,warp(b, d*(5+2*u),-4+h*5)],1.45,0xf8b35b,a*.76);
  }
}

function ice(g:Ink,m:Mark,u:number,a:number){
  const p=m.from,d=m.dir,land=m.sign!=='needle',shatter=m.sign==='frost-hit'||m.sign==='fence-break';
  const scale=(shatter?.53+.82*u:.57+.43*cap(u/.27))*(land?1:1.30),dash=(shatter?54:45)*scale;
  const roots=land?[-2,-1,0,1,2]:[-1,0,1];
  // Faceted glass with separate planes, angular joints and one long cold
  // edge. Geometry, not colour, separates this from fire and lightning.
  for(const i of roots){
    const root=warp(p,d*(i*13+(land?0:11))*scale,i*6*scale+(land?3:0));
    const h=(dash-Math.abs(i)*7*scale),lean=(i===0?10:i*7)*scale*d;
    const peak=warp(root,lean,-h),baseA=warp(root,-7*scale,1),baseB=warp(root,8*scale,3);
    const keel=warp(peak,-lean*.58,h*.55);
    facet(g,[baseA,peak,baseB,warp(root,2,5)],0x78bfd8,a*.29,0xb9e9f6,a*.88,1.55);
    facet(g,[warp(root,0,3),peak,keel],0xc1e8f0,a*.36,0x84c6e3,a*.64,1);
    line(g,[baseA,keel,baseB],1.10,0x9ecfe8,a*.60);
  }
  if(!land)line(g,[warp(p,-8*d,4),warp(p,d*20,2),warp(p,d*(55+u*12),-7)],2.2,0xd5f5fc,a*.86);
  else if(shatter)for(let i=0;i<5;i++){
    const t=(i+.27)*TAU/5,dx=Math.cos(t),dy=Math.sin(t),p1=warp(p,dx*(10+35*u),dy*(7+20*u)-12);
    line(g,[p1,warp(p1,dx*8+dy*3,dy*6-dx*2)],1.9,0x9bd8f7,a*.85);
  }
}

function thunder(g:Ink,m:Mark,u:number,a:number,rich:boolean){
  const p=m.from,r=36+16*cap(u/.30),phase=.26+u*.72;
  // The open cage and its squared fork prongs read as a local storm even
  // when the real spell found no target. No decorative bolt leaves the cage.
  const node=(d:number,i:number)=>{const t=phase+i*Math.PI/3;
    return warp(p,r*d*Math.cos(t),r*d*.74*Math.sin(t));};
  for(let i=0;i<6;i++){
    const v=node(1,i),v2=node(1,(i+1)%6),q=mix(v,v2,.48);
    line(g,[v,q,warp(q,(q.x-p.x)*.16,(q.y-p.y)*.16),v2],2.15,0x9875dd,a*.78);
    line(g,[node(.64,i),v,node(1.22,i)],1.38,0xd8c5ff,a*.90);
    if(rich&&i%2===0)line(g,[node(1.21,i),node(1.40,(i+1)%6),node(1.24,(i+2)%6)],1.35,0xb795ee,a*.69);
  }
  const bolt=[warp(p,-9,5),warp(p,4,-12),warp(p,2,-1),warp(p,9,-3),warp(p,-1,13),warp(p,0,3)];
  facet(g,bolt,0xc5a4f1,a*.57,0xe1ccfa,a*.89,1.55);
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
}

export class StarterMageSignatures {
  private marks:Mark[]=[];
  private push(sign:Sign,from:Point,e:CombatEvent,to?:Point){
    if(this.marks.length>=24)this.marks.shift();
    this.marks.push({sign,from,to,dir:e.dir??1,time:e.time,seed:e.id});
  }
  consume(events:readonly CombatEvent[]):void{
    for(const e of events){
      const k=skill(e.moveId);
      if(!k||e.actorId!=='player'||!Number.isFinite(e.x)||!Number.isFinite(e.y))continue;
      const x=e.x!,y=e.y!,z=e.z??0,point={x,y:y-z};
      if(e.type==='action'&&e.phase==='strike'){
        const socket=releaseSocket(e.moveId!);
        this.push(k,warp(point,socket.x*(e.dir??1),-socket.z),e);
      }else if(e.type==='projectile'&&e.phase==='arc'&&k==='thunder'&&e.targetId&&
        Number.isFinite(e.targetX)&&Number.isFinite(e.targetY)&&Number.isFinite(e.data?.targetZ)){
        this.push('arc',point,e,{x:e.targetX!,y:e.targetY!-Number(e.data?.targetZ)});
      }else if(e.type==='zone'&&e.kind==='ice-fence'&&k==='needle'){
        if(e.phase==='mark'){
          // The real wall has its own world renderer. This is its distinct
          // brief rising crystal accent, not a substitute or second fence.
          let release:Mark|undefined;
          for(let i=this.marks.length-1;i>=0;i--){
            const m=this.marks[i];
            if(m.sign==='needle'&&m.time===e.time){release=m;break;}
          }
          if(release){release.sign='fence-mark';release.from=point;}
          else this.push('fence-mark',point,e);
        }else if(e.phase==='shatter'&&e.targetId)this.push('fence-break',point,e);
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
      else ice(g,m,u,a);
    }
  }
  clear():void{this.marks.length=0;}
}
