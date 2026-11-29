"""Assemble the original knight from jointed painted body parts and bake both playable rigs."""
from pathlib import Path
from concurrent.futures import ProcessPoolExecutor
import math
import ast
import re
import json
import numpy as np
from PIL import Image,ImageDraw
import bake_motion as skin

ROOT=skin.ROOT
OUT=skin.OUT
OUT.mkdir(exist_ok=True)
# Coordinates in the original 512px painting. Both boots, both shins, both arms, cloth
# and head/torso are physically separate surfaces. No weapon is baked into a player.
CUTS={
 'cloak': [(0,143),(160,146),(213,140),(235,149),(231,171),(206,176),(187,199),(155,231),(0,251)],
 'skirt': [(0,246),(173,240),(213,237),(246,249),(265,259),(305,276),(290,290),(264,316),(246,344),(236,321),(213,355),(197,351),(164,383),(169,347),(128,355),(100,354),(111,335),(81,350),(87,326),(58,340),(80,316),(0,341)],
 'backThigh':[(174,271),(214,273),(218,297),(164,337),(137,363),(113,380),(92,365),(100,344),(130,314)],
 'backShin':[(99,350),(138,349),(143,366),(104,391),(46,423),(33,430),(15,425),(18,407),(68,376)],
 'backBoot':[(14,403),(41,405),(48,416),(40,424),(44,432),(58,443),(58,454),(0,454),(0,428)],
 'thigh':[(231,265),(263,265),(299,275),(329,290),(345,304),(354,326),(342,347),(314,346),(300,326),(270,320),(241,308)],
 'shin':[(324,302),(343,304),(348,319),(350,345),(351,376),(360,400),(372,413),(368,427),(338,431),(333,406),(324,379),(309,351),(305,326)],
 'boot':[(336,405),(360,405),(374,417),(385,430),(407,435),(415,445),(410,454),(334,454),(330,428)],
 'body':[(186,173),(211,148),(225,140),(224,119),(262,110),(302,109),(303,153),(277,167),(267,179),(263,195),(252,207),(236,219),(234,243),(245,265),(229,277),(194,268),(163,261),(164,244),(185,213)],
 'upper':[(245,173),(276,170),(297,177),(312,184),(313,202),(289,212),(248,214),(239,202)],
 'fore':[(290,179),(308,175),(342,182),(363,188),(365,205),(354,213),(330,210),(302,204),(291,194)],
 'plate':[(221,172),(240,159),(260,165),(273,175),(264,196),(248,208),(224,215),(214,195)],
 'hand':[(340,183),(353,182),(364,189),(365,203),(357,212),(343,209),(339,197)]
}
# hip shift, hip height, chest, upper arm, forearm, blade, leading foot, trailing foot, cloth lag.
READY=np.array([0,-72,-4,66,-23,48,16,-7,-20,-7,0],float)
def pose(x,y,body,upper,fore,blade,fx,fy,bx,by,cloth):
 return np.array([x,y,body,upper,fore,blade,fx,fy,bx,by,cloth],float)
def keyset(wind,hit,finish):
 return [(0,READY),(.32,wind),(.55,hit),(.72,finish),(1,READY)]
ACTIONS={
 'light1':keyset(pose(-6,-69,-17,-78,-113,-149,15,-8,-25,-7,11),pose(7,-66,9,-17,20,11,33,-8,-26,-7,-11),pose(10,-64,17,15,49,63,36,-7,-18,-9,-19)),
 'light2':keyset(pose(-3,-62,16,64,64,74,22,-7,-21,-8,10),pose(4,-71,-6,-25,-29,-37,29,-8,-29,-7,-8),pose(2,-80,-19,-70,-89,-121,26,-8,-23,-12,-16)),
 'thrust':keyset(pose(-12,-64,-20,114,-42,-2,18,-13,-27,-7,14),pose(11,-64,20,1,-10,-3,38,-7,-30,-7,-13),pose(16,-61,24,-8,-5,-5,44,-7,-27,-10,-22)),
 'rise':keyset(pose(-6,-52,23,78,70,81,22,-7,-23,-8,13),pose(6,-71,-2,-30,-60,-63,30,-8,-25,-9,-13),pose(4,-79,-17,-73,-101,-126,22,-10,-13,-19,-21)),
 'wheel':keyset(pose(-5,-66,-24,-131,-148,-171,9,-9,-28,-8,19),pose(6,-69,16,-12,6,-4,27,-8,-35,-7,-20),pose(-1,-61,8,53,63,128,34,-10,-9,-12,-29)),
 'heavy':keyset(pose(-10,-81,-25,-79,-123,-165,13,-12,-26,-7,19),pose(11,-62,19,4,37,41,36,-7,-33,-7,-18),pose(15,-50,26,41,62,86,40,-8,-23,-10,-28)),
 'aircut':keyset(pose(-8,-76,-18,-91,-108,-146,29,-41,-31,-28,18),pose(8,-68,14,2,19,27,26,-32,-40,-35,-18),pose(11,-62,22,31,66,88,23,-24,-39,-39,-24)),
 'plunge':keyset(pose(-4,-81,-18,-99,-124,-142,23,-43,-22,-35,15),pose(6,-52,19,42,59,80,28,-10,-21,-14,-20),pose(8,-45,27,48,75,98,31,-8,-24,-7,-28)),
 'pivot':keyset(pose(-11,-59,-18,112,141,153,9,-7,-34,-12,22),pose(8,-68,13,-21,-34,-28,22,-12,-31,-7,-19),pose(4,-70,-7,-54,-63,-87,27,-7,-15,-12,-26)),
 'wave':keyset(pose(-10,-63,-21,109,135,156,18,-10,-26,-7,17),pose(10,-69,16,-20,1,3,35,-7,-29,-7,-14),pose(8,-70,12,-21,-17,-31,33,-7,-23,-10,-22)),
 'return':keyset(pose(1,-69,12,43,72,88,15,-8,-24,-7,12),pose(-6,-70,-10,13,-81,-100,25,-7,-30,-7,-14),pose(-10,-61,-18,58,-64,-64,21,-9,-30,-7,-21)),
 'rush':keyset(pose(-9,-49,-12,89,-21,-5,14,-14,-34,-7,18),pose(13,-61,28,-13,-10,-4,40,-8,-42,-13,-20),pose(18,-66,23,-18,-15,-10,43,-8,-28,-20,-25)),
 'blades':keyset(pose(-3,-67,-14,67,-77,-74,14,-8,-20,-8,8),pose(4,-76,-15,-54,-89,-109,23,-7,-22,-8,-12),pose(7,-70,10,-23,-16,-25,29,-8,-25,-7,-15)),
 'field':keyset(pose(-7,-77,-12,-34,-99,-94,16,-8,-20,-7,13),pose(1,-58,11,55,76,92,27,-7,-28,-7,-10),pose(2,-55,15,58,82,93,29,-7,-23,-7,-14)),
 'awakening':keyset(pose(-8,-71,-17,58,-93,-105,19,-7,-28,-7,18),pose(2,-82,-10,-72,-106,-119,25,-9,-20,-10,-13),pose(13,-55,23,23,53,62,39,-7,-27,-8,-29)),
}
# The same contact curves drive combat, the striking wrist and the sword tip. Load
# the numeric bind curves at bake time, so the pose asset cannot silently drift.
TRACE={name: np.asarray(ast.literal_eval(rows),float) for name,rows in re.findall(
    r'^\s*(\w+):(\[\[.*?\]\])', (ROOT/'src/game/combat/collision.ts').read_text(),re.M)}
BLADE_SHAPES={'light1':('cut',113),'light2':('back',130),'thrust':('thrust',147),
              'rise':('rise',122),'wheel':('wheel',148),'heavy':('heavy',152),'pivot':('back',139),
              'aircut':('cut',125),'airback':('back',140),'plunge':('fall',142)}
ACTIONS['airback']=keyset(pose(1,-63,14,57,77,91,29,-33,-25,-41,15),
    pose(-4,-78,-11,-31,-64,-76,31,-29,-28,-46,-7),pose(-7,-80,-23,-95,-101,-119,18,-39,-34,-28,-24))
def combat_arm(clip,u,shoulder,elbow,hand,blade):
  shape,reach=BLADE_SHAPES[clip]
  t=np.clip((u-.32)/.43,0,1)*3;i=min(2,int(t))
  row=TRACE[shape][i]*(1-(t-i))+TRACE[shape][i+1]*(t-i)
  to=np.array([row[0],-row[1]])*139/148;d=to-shoulder
  far=max(.0001,np.linalg.norm(d));unit=d/far
  # Elbow has two possible arcs; select the branch nearest the authored shoulder load.
  dist=np.clip(far,4,43.6);axis=(21**2-23**2+dist**2)/(2*dist)
  side=math.sqrt(max(0,21**2-axis**2))*np.array([-unit[1],unit[0]])
  joint=shoulder+unit*axis;near=joint+side if np.linalg.norm(joint+side-elbow)<np.linalg.norm(joint-side-elbow) else joint-side
  wrist=shoulder+unit*dist
  aim=math.degrees(math.atan2(-row[3]*139/148-wrist[1],row[2]*reach*139/148-wrist[0]))
  f=skin.smooth(np.clip((u-.22)/.10,0,1))*skin.smooth(np.clip((.92-u)/.17,0,1))
  arc=(aim-blade+180)%360-180
  return elbow+(near-elbow)*f,hand+(wrist-hand)*f,blade+f*arc
def anim_keys(name,u):
 if name in ACTIONS:
  keys=ACTIONS[name]
  for (t0,a),(t1,b) in zip(keys,keys[1:]):
   if u<=t1+.001:return a+(b-a)*skin.smooth((u-t0)/(t1-t0))
 s=math.sin(u*2*math.pi);c=math.cos(u*2*math.pi);bell=math.sin(math.pi*u)
 if name=='run':
  return pose(2,-68-3*math.cos(4*math.pi*u),8+2*c,66+29*s,-24-23*s,29+21*s,4+31*s,-7-16*max(0,c),-5-30*s,-7-16*max(0,-c),-11+9*s)
 if name=='idle':return READY+pose(0,-1.5*s,-1.7*s,4*s,-3*s,-2*c,0,0,0,0,4*s)
 if name=='guard': target=pose(-7,-63,-15,33,-81,-86,22,-7,-26,-7,11)
 elif name=='charge':target=ACTIONS['heavy'][1][1]
 elif name=='turn':target=pose(-8,-61,-19,92,-13,86,2,-15,-28,-7,23)
 elif name=='jump':target=pose(1,-62,12,-23,-44,-52,24,-30,-23,-23,-19)
 elif name=='air':return pose(1,-78+3*s,-9+4*s,-65,-94,-129,24,-43-3*s,-28,-33+4*s,11*s-10)
 elif name=='land':target=pose(6,-46,25,43,61,72,30,-7,-24,-7,-22)
 elif name=='hurt':target=pose(-12,-67,-26,93,26,80,10,-9,-25,-7,24)
 elif name in ('down','getup'):target=pose(-11,-26,-46,101,138,161,31,-7,-18,-7,30)
 elif name=='dodge':target=pose(5,-36,36,105,-41,-8,28,-11,-34,-14,-30)
 elif name=='drink':target=pose(-4,-69,-12,41,-111,-122,17,-7,-21,-7,8)
 else:return READY
 f=skin.smooth(u) if name in ('down','charge','guard','jump') else 1-skin.smooth(u) if name=='getup' else bell
 return READY+(target-READY)*f

def rotate(xy,ang):
 t=math.radians(ang);c,s=math.cos(t),math.sin(t)
 return np.array((c*xy[0]-s*xy[1],s*xy[0]+c*xy[1]))
def endpoint(pt,angle,length):return pt+rotate((length,0),angle)
def bake_knight():
 raw=Image.open(ROOT/'assets/hero-attack.png').convert('RGBA')
 parts={}
 for tag,contour in CUTS.items():
  mask=Image.new('L',raw.size);ImageDraw.Draw(mask).polygon(contour,fill=255)
  layer=Image.new('RGBA',raw.size);layer.paste(raw,(0,0),mask);crop=layer.getbbox();parts[tag]=(layer.crop(crop),np.array(crop[:2]))
 sw,sh,ax,ay=187,198,92,171
 def make_frame(name,u):
  values=anim_keys(name,u);x,y,tilt,ua,fa,blade,fx,fy,bx,by,cloth=values
  hip=np.array([x,y]);shoulder=hip+rotate((9,-28),tilt)
  elbow=endpoint(shoulder,ua,21);hand=endpoint(elbow,fa,23)
  if name in BLADE_SHAPES:
   elbow,hand,blade=combat_arm(name,u,shoulder,elbow,hand,blade)
   fa=math.degrees(math.atan2(*(hand-elbow)[::-1]))
  frame=Image.new('RGBA',(sw,sh));anchor=np.array([ax,ay])
  def part(tag,source,dest,ang=0,scale=.39):
   source=np.array(source);dest=np.array(dest)+anchor
   src,offset=parts[tag];t=math.radians(ang);cs,ss=math.cos(t),math.sin(t)
   sx,sy=scale if isinstance(scale,tuple) else (scale,scale)
   mat=np.array([[cs*sx,-ss*sy],[ss*sx,cs*sy]]);inv=np.linalg.inv(mat)
   origin=source-offset-inv@dest
   m=(inv[0,0],inv[0,1],origin[0],inv[1,0],inv[1,1],origin[1])
   frame.alpha_composite(src.transform((sw,sh),Image.Transform.AFFINE,m,Image.Resampling.BILINEAR))
  def limb(tag,a,b,start,end):
   v=np.array(b)-np.array(a);d=end-start;ang=math.degrees(math.atan2(d[1],d[0])-math.atan2(v[1],v[0]))
   part(tag,a,start,ang,np.clip(np.linalg.norm(d)/np.linalg.norm(v),.30,.47))
  def leg(front,foot):
   a,k,f=([(244,276),(332,318),(349,416)] if front else [(182,284),(119,358),(28,419)])
   h=hip+(np.array(a)-[222,255])*.39
   v=foot-h; l1=np.linalg.norm(np.array(k)-a)*.39;l2=np.linalg.norm(np.array(f)-k)*.39
   dist=np.clip(np.linalg.norm(v),1,l1+l2-.005);b=math.acos(np.clip((l1*l1+dist*dist-l2*l2)/(2*l1*dist),-1,1))
   knee=endpoint(h,math.degrees(math.atan2(v[1],v[0])-b),l1)
   limb('thigh' if front else 'backThigh',a,k,h,knee);limb('shin' if front else 'backShin',k,f,knee,foot)
   part('boot' if front else 'backBoot',f,foot,(-9 if front else 10)*min(1,max(0,(-foot[1]-7)/16)))
  leg(False,np.array([bx,by]));leg(True,np.array([fx,fy]))
  part('skirt',(222,254),hip,tilt*.18+cloth*.34)
  part('cloak',(216,173),hip+rotate((-4,-31),tilt),cloth*.86+tilt*.18)
  off=hip+rotate((-4,-26),tilt);two=name in ('heavy','rise','charge','field','awakening','guard','plunge')
  target=endpoint(hand,blade,-7) if two else hip+rotate((-15-8*math.sin(math.pi*u),-4),tilt)
  offelbow=(off+target)*.5+np.array([-8,7]);limb('upper',(250,190),(298,192),off,offelbow);limb('fore',(298,192),(352,198),offelbow,target)
  part('body',(222,254),hip,tilt)
  limb('upper',(250,190),(298,192),shoulder,elbow);limb('fore',(298,192),(352,198),elbow,hand)
  part('hand',(352,198),hand,fa);part('plate',(246,183),shoulder,tilt*.44)
  return frame,[round(hand[0],1),round(hand[1],1),round(blade,1)]
 groups={'knight-stance':['idle','run','turn','jump','air','land','guard','charge','hurt','down','getup','dodge','drink'],
         'knight-blade':['light1','light2','thrust','rise','wheel','heavy','pivot','aircut','airback','plunge'],
         'knight-arts':['wave','return','rush','blades','field','awakening']}
 result={}
 for name,names in groups.items():
  clips={};frames=[];grips=[]
  for clip in names:
   n=12 if clip in ('run','air','idle') else 11
   clips[clip]=[len(frames),n]
   for j in range(n):
    frame,hand=make_frame(clip,j/(n if clip in ('run','air','idle') else n-1))
    frames.append(frame);grips.append(hand)
  atlas=Image.new('RGBA',(sw*10,sh*math.ceil(len(frames)/10)))
  for fi,fr in enumerate(frames):atlas.paste(fr,(fi%10*sw,fi//10*sh))
  atlas.save(OUT/(name+'.webp'),quality=83,method=4)
  result[name]={'layout':[sw,sh,ax,ay,139],'clips':clips,'grips':grips}
 return result
MAGE={
 'mage-rest':('mage-sprite.webp',[(63,10),(56,20),(58,46),(64,23),(83,26),(91,16),(94,14),(47,26),(45,35),(75,36),(72,67),(77,88),(86,97),(50,71),(48,88),(50,97),(4,79)],
              ['idle','turn','guard','hurt','down','getup','drink','dodge']),
 'mage-stride':('mage-run-a.webp',[(78,12),(72,20),(67,48),(77,25),(83,34),(95,27),(97,26),(56,29),(49,35),(46,44),(80,64),(68,92),(78,98),(59,69),(24,69),(22,77),(8,72)],['run','land']),
 'mage-airborne':('mage-air.webp',[(75,12),(68,23),(48,48),(68,26),(81,40),(95,55),(99,58),(50,27),(35,33),(37,31),(67,49),(53,75),(38,91),(47,61),(35,68),(24,81),(6,78)],['jump','air','fallstar']),
 'mage-hand':('mage-cast.webp',skin.ACTORS['mage'][1],['firebolt','frost','chain','pillar','bolt']),
 'mage-oracle':('mage-channel.webp',[(48,17),(49,25),(60,46),(58,26),(74,19),(83,5),(86,2),(51,31),(65,41),(88,44),(78,71),(83,89),(94,97),(49,73),(44,89),(51,97),(4,85)],['field','meteor','nova','ward']),
 'mage-focus':('mage-wind.webp',[(76,15),(66,25),(56,54),(69,29),(83,41),(86,39),(88,34),(52,31),(54,44),(76,42),(81,62),(87,86),(97,94),(34,70),(22,88),(21,98),(3,76)],['charge','beam','iceburst']),
}
def mage_pose(clip,u):
 if clip=='run':return skin.state('sorcerer','walk',u)
 if clip=='idle':return skin.state('sorcerer','idle',u)
 if clip in ('down','getup'):return skin.state('sorcerer','down',u if clip=='down' else 1-u)
 if clip=='hurt':return skin.state('sorcerer','hurt',u)
 p=skin.state('sorcerer','idle',0)
 t=math.sin(math.pi*u);w=math.sin(2*math.pi*u)
 if clip in ('turn','dodge','guard','drink','land','air','jump'):
  if clip=='guard':t=skin.smooth(u)
  shape={'turn':[-8,-5,12,14,15,-12,4],'dodge':[16,31,-29,26,-11,19,6],
    'guard':[-8,-24,-17,24,0,7,3],'drink':[-6,-14,-22,16,-3,4,1],
    'land':[9,16,14,21,-13,23,5],'air':[-7,-10,-9,9,-7,12,-1],'jump':[-6,19,15,16,-8,18,-1]}[clip]
  angle,upper,fore,off,thigh,shin,dip=shape
  p.update(body=angle*t,skull=-angle*t*.45,upper=upper*t,fore=fore*t,offupper=off*t,offfore=-off*t*.54,
    thigh=thigh*t,shin=shin*t,backthigh=-thigh*t,backshin=-shin*t*.64,y=dip*t,fabric=-angle*t*1.12)
  if clip=='air':p.update(upper=10*w,thigh=-9*w,backthigh=12*w,fabric=-9+6*w)
  return p
 # Gestures use different source silhouettes and separate shoulder, wrist and heel tracks.
 load=skin.smooth(min(1,u/.34));fire=skin.smooth((u-.34)/.23);relax=1-skin.smooth((u-.70)/.30)
 if clip=='charge':fire=0;relax=1
 profiles={'firebolt':[-29,19,10,9], 'bolt':[-22,14,8,6], 'frost':[21,-19,14,-4],
   'chain':[-18,26,-19,8], 'pillar':[-32,4,26,-9], 'field':[10,-25,24,7], 'meteor':[-15,36,-21,13],
   'nova':[18,-27,29,18], 'ward':[14,-12,35,-8], 'charge':[26,-18,31,-9], 'beam':[-32,18,16,15],
   'iceburst':[12,-29,20,-5], 'fallstar':[13,30,-22,13]}
 wind,release,off,lean=profiles[clip]
 ang=((1-fire)*wind*load+fire*release)*relax
 p.update(body=((-5*load)*(1-fire)+lean*fire)*relax,skull=(-lean*.47*fire+3*load*(1-fire))*relax,
   upper=ang,fore=ang*.55,offupper=off*(load-1.55*fire)*relax,offfore=-off*(load-1.3*fire)*relax,
   thigh=-lean*.42*fire*relax,shin=lean*.64*fire*relax,backthigh=lean*.41*fire*relax,
   backshin=-lean*.5*fire*relax,fabric=(8*load-lean*1.4*fire)*relax,x=(-1.5*load+lean*.34*fire)*relax,
   y=(2.5*load-(4 if clip=='meteor' else 1)*fire)*relax)
 return p

def running_mage(source,w,h,padx,top):
 # The source robe originally hides the far ankle. Rebuild both legs from cropped
 # painted thigh, shin and boot, with a planted foot and an independent swing leg.
 def at(p):return np.asarray([padx+w*p[0]/100,top+h*p[1]/100])
 outlines=[
  [(66,52),(72,50),(78,50),(82,55),(85,62),(84,68),(79,72),(73,70),(71,67),(73,64),(70,60),(66,57)],
  [(75,66),(82,65),(82,70),(79,76),(74,84),(71,91),(70,95),(64,95),(62,92),(65,82),(69,75),(71,70)],
  [(63,89),(70,89),(71,93),(75,95),(80,96),(82,99),(66,100),(64,98),(62,94)],
  [(20,70),(25,67),(48,62),(54,60),(64,60),(66,63),(63,69),(60,72),(50,72),(46,70),(31,70),(25,75),(22,79),(20,80)]]
 def mask(outline):
  m=Image.new('L',source.size);ImageDraw.Draw(m).polygon([tuple(at(v)) for v in outline],fill=255);return m
 bare=source.copy();layers=[]
 for i,outline in enumerate(outlines):
  m=mask(outline);bare.paste((0,0,0,0),(0,0,source.width,source.height),m)
  if i<3:
   paint=Image.new('RGBA',source.size);paint.paste(source,(0,0),m)
   shadow=paint.copy();shadow=Image.merge('RGBA',tuple(c.point(lambda v:int(v*.68)) for c in paint.split()[:3])+(paint.getchannel('A'),))
   layers.append((paint,shadow))
 a,knee,ankle,toe=map(at,[(70,52),(80,66),(67,92),(77,98)])
 def place(canvas,layer,src0,src1,dst0,dst1):
  src=src1-src0;dst=dst1-dst0
  angle=math.atan2(dst[1],dst[0])-math.atan2(src[1],src[0]);factor=np.linalg.norm(dst)/np.linalg.norm(src)
  cs,ss=math.cos(angle)/factor,math.sin(angle)/factor;inv=np.array([[cs,ss],[-ss,cs]])
  offset=src0-inv@dst0
  canvas.alpha_composite(layer.transform(source.size,Image.Transform.AFFINE,(cs,ss,offset[0],-ss,cs,offset[1]),Image.Resampling.BILINEAR))
 def draw(u,p):
  canvas=Image.new('RGBA',source.size)
  for far in [1,0]:
   phase=(u+far*.5)%1;f=phase*2 if phase<.5 else (phase-.5)*2
   travel=23-51*f if phase<.5 else -28+51*skin.smooth(f)
   rise=0 if phase<.5 else 25*math.sin(f*math.pi)
   hip=at((65 if far else 68,48))+[p['x']*h/100,p['y']*h/100]
   heel=np.array([at((65,0))[0]+travel,top+h-8-rise])
   v=heel-hip;distance=np.linalg.norm(v);unit=v/max(distance,1);l1,l2=35,43
   d=np.clip(distance,abs(l1-l2)+.01,l1+l2-.01)
   base=(l1*l1-l2*l2+d*d)/(2*d)
   middle=hip+unit*base+np.array([unit[1],-unit[0]])*math.sqrt(max(0,l1*l1-base*base))
   footangle=(.28+.42*f) if phase<.5 else .68-.97*math.sin(f*math.pi)
   end=heel+np.array([math.cos(footangle),math.sin(footangle)])*15
   for i,(q1,q2,t1,t2) in enumerate([(a,knee,hip,middle),(knee,ankle,middle,heel),(ankle,toe,heel,end)]):
    place(canvas,layers[i][far],q1,q2,t1,t2)
  return canvas
 return bare,draw

def mage_group(name):
 src,coords,names=MAGE[name];clips={};frames=[]
 for key in names:
  n=12 if key in ('run','idle','air') else 11
  clips[key]=[len(frames),n]
  frames.extend((key,j/(n if key in ('run','idle','air') else n-1)) for j in range(n))
 job={'style':'sorcerer','coords':coords,'source':src,'frames':frames,'pose':mage_pose}
 if name=='mage-stride':job['gait']=running_mage
 k,layout,grips,_,_=skin.bake(name,job)
 return k,{'layout':layout,'clips':clips,'grips':grips}

def weapons():
 # The blade axis is horizontal to the right. Its real hilt sits 15px into the texture.
 v=Image.new('RGBA',(138*3,27*3));d=ImageDraw.Draw(v)
 def polygon(pts,color):d.polygon([(int(x*3),int(y*3)) for x,y in pts],fill=color)
 polygon([(15,10),(29,9),(125,11),(137,13),(125,16),(28,17),(15,14)],'#463e39')
 polygon([(17,11),(29,10),(123,12),(135,13),(28,14)],'#f5e1b0')
 polygon([(18,14),(29,13),(136,13),(124,15),(29,16)],'#847c70')
 polygon([(1,12),(16,11),(18,14),(14,16),(1,16)],'#665044')
 polygon([(13,11),(10,3),(13,2),(18,9),(26,11),(18,15),(15,24),(11,24),(13,15)],'#a88e63')
 for x in (3,6,9):d.line((x*3,12*3,(x+1)*3,16*3),fill='#bb916b',width=2)
 v.resize((138,27),Image.Resampling.LANCZOS).save(OUT/'steel.webp',lossless=True)
 v=Image.new('RGBA',(28*3,130*3));d=ImageDraw.Draw(v)
 def polygon2(pts,color):d.polygon([(int(x*3),int(y*3)) for x,y in pts],fill=color)
 polygon2([(11,127),(12,38),(8,27),(13,16),(17,26),(15,38),(14,124)],'#5b4a3d')
 polygon2([(13,126),(13,38),(14,28),(16,27),(15,43),(14,125)],'#c3ae79')
 d.ellipse((3*3,6*3,24*3,32*3),outline='#c6ad78',width=4);d.arc((5*3,2*3,22*3,34*3),40,285,fill='#ebe6b6',width=3)
 polygon2([(14,6),(18,16),(14,24),(10,17)],'#92d9e4')
 v.resize((28,130),Image.Resampling.LANCZOS).save(OUT/'staff.webp',lossless=True)
if __name__=='__main__':
 weapons()
 with ProcessPoolExecutor(max_workers=3) as pool:
  knight=pool.submit(bake_knight)
  futures=[pool.submit(mage_group,k) for k in MAGE]
  meta=knight.result()
  for f in futures:
   k,v=f.result();meta[k]=v
 (ROOT/'src/game/animation/hero-data.json').write_text(json.dumps(meta,separators=(',',':'))+'\n')
 for k,v in meta.items():print(k,len(v['grips']),flush=True)
