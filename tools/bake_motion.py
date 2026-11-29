"""Bake original painted actors with a joint-weighted 2-D skin. Only needed for art production.

Run from any directory with Python, NumPy, SciPy and Pillow installed.
The offline game only reads the resulting WebP atlases and their grip metadata.
"""
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import json
import math
import os
import sys

import numpy as np
from PIL import Image, ImageDraw
from scipy.interpolate import LinearNDInterpolator
from scipy.ndimage import distance_transform_edt, label

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / 'assets'
OUT = ASSETS / 'motion'
# Head, neck, hips, lead shoulder/elbow/grip/weapon tip, off shoulder/elbow/grip,
# lead knee/ankle/toe, rear knee/ankle/toe, cloak hem. Coordinates use the original painting.
ACTORS = {
    'melee': ('duelist', [(45,14),(39,25),(29,48),(39,26),(44,39),(59,41),(98,35),(28,26),(15,39),(5,55),(47,64),(51,89),(62,96),(18,66),(6,90),(3,94),(26,77)]),
    'ranged': ('bow', [(50,30),(43,37),(30,55),(44,37),(58,38),(84,38),(67,5),(31,36),(13,34),(46,36),(55,55),(48,79),(61,83),(20,69),(13,76),(12,82),(4,74)]),
    'shield': ('guard', [(56,25),(47,33),(42,54),(38,30),(19,39),(13,57),(9,76),(54,33),(65,41),(78,44),(63,67),(67,87),(74,97),(26,73),(19,88),(12,94),(41,85)]),
    'caster': ('lantern', [(46,11),(43,19),(39,47),(48,22),(61,19),(78,13),(84,10),(34,22),(24,29),(20,17),(49,64),(45,79),(43,87),(32,68),(30,88),(32,97),(8,77)]),
    'charger': ('beast', [(85,48),(68,34),(37,30),(48,34),(52,58),(55,67),(64,86),(68,38),(72,62),(80,86),(27,52),(30,75),(35,84),(12,54),(2,73),(3,88),(31,72)]),
    'flier': ('wing', [(78,46),(67,48),(60,48),(65,44),(41,24),(11,5),(4,2),(69,43),(78,22),(91,10),(41,52),(23,65),(5,78),(49,58),(39,74),(28,93),(64,67)]),
    'rootwarden': ('cleaver', [(58,21),(53,32),(35,56),(35,32),(34,52),(42,64),(92,84),(54,34),(55,52),(64,64),(55,74),(56,88),(65,93),(24,71),(20,86),(4,95),(2,78)]),
    'bellsaint': ('censer', [(54,20),(50,31),(49,54),(47,32),(47,44),(74,44),(80,75),(45,33),(35,45),(40,61),(60,74),(62,91),(69,95),(44,76),(41,92),(36,97),(5,82)]),
    'tidalwidow': ('scythe', [(61,20),(59,29),(54,49),(56,30),(57,43),(61,50),(85,22),(60,33),(68,41),(67,43),(61,69),(65,90),(72,95),(46,69),(35,87),(28,97),(4,82)]),
    'frostking': ('greatsword', [(55,15),(49,25),(48,54),(46,27),(39,46),(45,58),(96,89),(51,28),(58,42),(63,55),(61,72),(59,86),(68,94),(40,73),(40,91),(46,98),(4,79)]),
    'sunbeast': ('claw', [(66,22),(58,29),(48,56),(43,30),(33,45),(32,59),(36,68),(63,34),(65,47),(77,53),(67,66),(69,81),(78,89),(36,72),(34,89),(29,97),(7,80)]),
    'ringless': ('rapier', [(62,14),(57,25),(54,48),(59,29),(61,43),(71,56),(96,87),(47,27),(46,39),(49,52),(65,66),(64,84),(73,90),(45,70),(42,87),(45,97),(5,82)]),
    'mage': ('sorcerer', [(62,11),(58,22),(57,49),(62,24),(77,23),(92,22),(98,17),(47,28),(38,38),(50,42),(80,54),(88,85),(97,93),(31,65),(18,87),(18,96),(5,78)]),
}
NAMES = ('head','neck','hip','shoulder','elbow','hand','tip','offshoulder','offelbow','offhand',
         'knee','ankle','toe','backknee','backankle','backtoe','hem')
# Bone, parent, bind endpoints and influence along the skin. The helmet and both feet
# remain rigid. Cloth and the independently parented off hand can lag behind a turn.
BONES = [
    ('body', None, 'hip','neck',1.24),('skull','body','neck','head',1.50),
    ('upper','body','shoulder','elbow',.94),('fore','upper','elbow','hand',.88),('weapon','fore','hand','tip',1.06),
    ('offupper','body','offshoulder','offelbow',.91),('offfore','offupper','offelbow','offhand',.88),
    ('thigh',None,'hip','knee',.92),('shin','thigh','knee','ankle',1),('boot','shin','ankle','toe',1),
    ('backthigh',None,'hip','backknee',.97),('backshin','backthigh','backknee','backankle',.98),
    ('backboot','backshin','backankle','backtoe',1),('fabric','body','hip','hem',1.36),
]
# Relative joint rotations at full anticipation, contact and follow-through. Blades, the
# bow, censer and wings pivot around entirely different parts of their original outline.
STYLE = {
  'duelist':    [(-9,-33,-20,12,8),(11,16,14,-9,-18),(15,31,19,-13,-24)],
  'bow':        [(-9,-5,-3,3,20),(5,3,2,-2,-32),(7,4,2,-3,-20)],
  'guard':      [(-12,21,20,8,-8),(12,-25,-27,-7,16),(17,-36,-25,-6,20)],
  'lantern':    [(-4,-20,-13,-5,17),(9,13,17,8,-19),(12,18,19,7,-11)],
  'beast':      [(-11,17,-15,0,12),(13,-25,21,0,-14),(15,-33,28,0,-20)],
  'wing':       [(-6,18,10,2,-23),(7,-29,-15,-5,29),(12,-34,-9,-7,26)],
  'cleaver':    [(-13,-36,-22,-20,13),(13,8,10,-7,-14),(19,20,13,1,-20)],
  'censer':     [(-7,-14,-17,-38,7),(7,14,14,23,-9),(10,22,18,34,-13)],
  'scythe':     [(-9,-35,-17,-23,9),(13,20,10,19,-8),(17,28,16,26,-12)],
  'greatsword':[(-10,-27,-22,-12,13),(12,16,10,7,-16),(19,21,16,13,-19)],
  'claw':       [(-12,34,23,9,-28),(13,-26,-20,-9,22),(17,-39,-21,-12,24)],
  'rapier':     [(-8,12,26,-24,16),(13,-32,-25,-13,-18),(16,-32,-27,-21,-26)],
  'sorcerer':   [(-7,-18,-22,-8,9),(10,9,8,3,-26),(13,15,14,5,-30)],
}
# Rigid props get a true separate layer. Bending the sword, shield, censer or bow
# through a two-dimensional body mesh would rubberise its blade and pull the legs with it.
PROPS = {
 'melee': [('weapon',[(55,38),(59,38),(58,29),(61,29),(62,37),(100,32),(100,38),(62,44),(62,51),(59,51),(58,44),(55,44)])],
 'ranged': [('weapon',[(62,0),(73,0),(90,27),(90,32),(100,32),(100,36),(88,38),(87,55),(76,71),(68,69),(73,57),(80,43),(80,36),(62,35),(64,33),(79,32),(76,23)])],
 'shield': [('offfore',[(64,3),(100,0),(100,80),(86,100),(77,94),(69,62),(64,49)])],
 'rootwarden': [('weapon',[(38,59),(42,57),(51,61),(54,61),(61,69),(68,63),(73,74),(75,64),(80,70),(81,76),(89,72),(92,78),(100,79),(96,86),(88,99),(81,90),(70,86),(55,78),(46,73),(39,71)])],
 'bellsaint': [('weapon',[(73,42),(78,43),(81,54),(99,50),(100,79),(89,87),(83,95),(73,91),(67,80),(70,65),(74,47)])],
 'tidalwidow': [('weapon',[(58,51),(64,46),(72,37),(81,28),(81,24),(76,20),(67,13),(72,11),(89,11),(100,23),(100,61),(91,62),(88,56),(93,45),(88,35),(84,30),(66,49),(61,54)])],
 'frostking': [('weapon',[(40,53),(44,52),(49,51),(49,47),(53,47),(55,53),(61,56),(70,62),(77,60),(80,69),(87,68),(100,87),(99,92),(84,85),(80,92),(77,80),(70,77),(70,84),(66,74),(51,66),(47,70),(46,62),(42,68),(41,64),(45,58)])],
 'ringless': [('weapon',[(70,54),(72,55),(79,48),(79,51),(76,58),(100,91),(100,96),(73,64),(68,67),(68,63),(71,60)])],
}
# Restore cloth and the front leg occluded by the original greatswords. The wider
# erase outline also clears isolated highlights outside the metal extraction polygon.
OCCLUSIONS = {
 'rootwarden': ([(37,56),(50,58),(72,59),(100,59),(100,100),(76,99),(47,83),(35,68)],
               [(37,56),(58,57),(63,64),(59,72),(56,82),(63,89),(68,92),(50,92),(48,78),(43,69),(35,70)]),
 'frostking': ([(39,50),(51,46),(63,52),(100,59),(100,100),(73,94),(48,76),(38,69)],
               [(40,50),(59,46),(64,57),(67,64),(61,74),(60,84),(67,89),(71,94),(56,94),(52,83),(51,72),(46,65),(40,74),(36,73)]),
 'ranged': ([(63,0),(100,0),(100,75),(63,75),(64,46),(79,40),(81,34),(72,31),(62,25)],
            [(60,34),(82,33),(84,36),(80,39),(59,42)]),
}
COLS = 8
# 4 quiet, 8 walking, 2 attacks × 13, 6 recoil, 5 knockdown. Every cut shares a foot plane.
COUNT = 49

def smooth(x):
    x = max(0., min(1., x))
    return x*x*(3-2*x)

def state(style, clip, u):
    pose = {name: 0. for name, *_ in BONES}
    pose.update(x=0., y=0.)
    if clip == 'idle':
        s = math.sin(u*2*math.pi)
        pose.update(body=1.5*s, skull=-.8*s, upper=2.8*s, offfore=-2*s, fabric=3*s, y=.28*s)
        if style=='wing': pose.update(upper=14*s,offupper=-13*s, thigh=-10*s,backthigh=8*s)
        return pose
    if clip == 'walk':
        s = math.sin(u*2*math.pi); c = math.cos(u*2*math.pi)
        lift=max(0,s); back=max(0,-s)
        pose.update(thigh=17*s,backthigh=-17*s,shin=-10*s+12*lift,backshin=10*s+12*back,
          boot=-10*s-7*lift,backboot=10*s-7*back,body=3+2*c,skull=-2-c,upper=-9*s,fore=5+4*s,
          offupper=9*s,offfore=-4*s,fabric=6*s-4,y=-1.25*abs(c))
        if style in ('lantern','censer','scythe'): pose.update(thigh=7*s,backthigh=-7*s, upper=-5*s, fabric=7*s, y=-2.2*abs(c))
        if style=='wing': pose.update(upper=26*s,fore=8*s,offupper=-24*s,offfore=-9*s,thigh=-18*s,backthigh=13*s,y=2*c)
        if style=='beast': pose.update(upper=-16*s,fore=21*s,offupper=18*s,offfore=-16*s,skull=-5*c)
        return pose
    if clip in ('strike','cast'):
        wind,hit,follow=STYLE[style]
        if clip=='cast':
            wind=(-5,-21,-9,-7,21);hit=(7,-34,-15,-8,-24);follow=(11,-36,-12,-9,-14)
            if style in ('beast','claw','wing'): wind=(-13,19,12,0,-17);hit=(12,-25,-13,-8,28);follow=(8,-14,-9,-3,20)
            if style=='censer':wind=(-5,-12,-6,-24,15);hit=(6,-26,-11,-40,-20);follow=(8,-33,-12,-28,-12)
        def target(a, power):
            b,arm,fore,weapon,off=a
            p=pose.copy(); p.update(body=b,skull=-b*.35,upper=arm,fore=fore,weapon=weapon,offupper=off,
                offfore=-off*.42,thigh=-b*.51,shin=b*.79,boot=-b*.34,backthigh=b*.44,backshin=-b*.38,
                backboot=-b*.34,fabric=-b*.94,x=b*.22,y=power)
            if style=='sorcerer': p.update(fabric=-b*1.31,skull=-b*.42,offfore=-off*.76)
            if style=='wing': p.update(upper=arm*.64,fore=fore*.54,offupper=off*.64,offfore=-off*.27,thigh=-arm*.45,backthigh=off*.43,skull=-b*.23,fabric=-b*.2)
            return p
        keys=[(0.,pose),(.42,target(wind,2.2)),(.57,target(hit,-.7)),(.72,target(follow,1.4)),(1.,pose)]
    elif clip=='hurt':
        hurt=pose.copy();hurt.update(body=-13,skull=-18,upper=-20,fore=14,offupper=15,offfore=18,
            fabric=13,thigh=7,shin=-12,backthigh=-8,backshin=9,x=-3.8,y=1.8)
        keys=[(0.,pose),(.24,hurt),(.49,hurt),(1.,pose)]
    else:
        fall=pose.copy();fall.update(body=26,skull=-22,upper=24,fore=-30,offupper=-16,offfore=26,
            fabric=-26,thigh=-24,shin=39,boot=-19,backthigh=20,backshin=-35,backboot=12,y=9)
        keys=[(0.,pose),(1.,fall)]
    for (t0,a),(t1,b) in zip(keys,keys[1:]):
        if u<=t1+.0001:
            f=smooth((u-t0)/(t1-t0))
            return {k:a[k]+(b[k]-a[k])*f for k in a}
    return keys[-1][1]

def make_transform(angle, pivot):
    t=math.radians(angle); c,s=math.cos(t),math.sin(t)
    x,y=pivot
    return np.array([[c,-s,x-c*x+s*y],[s,c,y-s*x-c*y],[0,0,1.]])

def bake(name, custom=None):
    style,coords=(custom["style"],custom["coords"]) if custom else ACTORS[name]
    is_boss=name not in ('melee','ranged','shield','caster','charger','flier','mage')
    src=(ASSETS/'characters'/'mage-cast.webp' if name=='mage' else ASSETS/(('boss-' if is_boss else 'enemy-')+name+'.png'))
    if custom: src=ASSETS/'characters'/custom['source']
    raw=Image.open(src).convert('RGBA')
    # Some old atlas cells have a detached sliver from the neighbouring cell. Preserve
    # loose hair and cloth around the body; remove small disconnected edge fragments.
    pixels=np.asarray(raw).copy()
    labels,count=label(pixels[:,:,3]>24)
    if count>1:
        areas=np.bincount(labels.ravel()); areas[0]=0; main=np.argmax(areas)
        ys,xs=np.where(labels==main); xmin,xmax=xs.min()-4,xs.max()+4; ymin,ymax=ys.min()-4,ys.max()+4
        yy,xx=np.ogrid[:raw.height,:raw.width]
        stray=((xx<xmin)|(xx>xmax)|(yy<ymin)|(yy>ymax)) & (labels!=main)
        pixels[stray,3]=0
    h=213 if is_boss else 152 if name=='mage' else 134
    if custom:h=148
    w=round(raw.width*h/raw.height)
    img=Image.fromarray(pixels).resize((w,h),Image.Resampling.LANCZOS)
    pad_x=math.ceil(w*.27);top=math.ceil(h*.23);bot=math.ceil(h*.17)
    sw=w+2*pad_x;sh=h+top+bot;anchor=(pad_x+w/2,top+h)
    bg=Image.new('RGBA',(sw,sh));bg.paste(img,(pad_x,top))
    gait=custom['gait'](bg,w,h,pad_x,top) if custom and 'gait' in custom else None
    props=[]
    for owner,outline in PROPS.get(name,[]):
        mask=Image.new('L',(sw,sh))
        ImageDraw.Draw(mask).polygon([(round(pad_x+x*w/100),round(top+y*h/100)) for x,y in outline],fill=255)
        selected=np.asarray(mask)>0
        body=np.asarray(bg).copy()
        part=body.copy();part[~selected,3]=0
        props.append((owner,Image.fromarray(part)))
        def polygon(points):
            m=Image.new('L',(sw,sh))
            ImageDraw.Draw(m).polygon([(round(pad_x+x*w/100),round(top+y*h/100)) for x,y in points],fill=255)
            return np.asarray(m)>0
        erased=selected
        if name in OCCLUSIONS: erased=polygon(OCCLUSIONS[name][0])
        body[erased,3]=0
        occupied=body[:,:,3]>40
        gap,nearest=distance_transform_edt(~occupied,return_indices=True)
        fill=erased & (polygon(OCCLUSIONS[name][1]) if name in OCCLUSIONS else gap<h*.020)
        body[fill,:]=body[nearest[0][fill],nearest[1][fill],:]
        bg=Image.fromarray(body)
    knots={n:np.array([x/100*w+pad_x,y/100*h+top]) for n,(x,y) in zip(NAMES,coords)}
    # Broad influences are evaluated once in bind space. Thin weapon tips and hands get
    # their own rigid support points, so their movement follows the wrist through a swing.
    n_x,n_y=27,29
    gx,gy=np.meshgrid(np.linspace(-sw*.3,sw*1.3,n_x),np.linspace(-sh*.3,sh*1.3,n_y))
    groups=[np.stack((gx.ravel(),gy.ravel()),axis=-1)]
    offsets=np.array([[0.,0.],[2.8,0.],[-2.8,0.],[0.,2.8],[0.,-2.8]])*h/140
    groups.extend(knots[n]+offsets for n in NAMES)
    bind=np.unique(np.round(np.concatenate(groups),3),axis=0)
    distance=[]
    for bone,parent,start,end,width in BONES:
        a,b=knots[start],knots[end];v=b-a
        k=np.clip(((bind-a)@v)/max(np.dot(v,v),1),0,1)
        d=np.linalg.norm(bind-a-k[:,None]*v,axis=1)
        distance.append(d/width)
    weights=(np.array(distance).T**2+(h*.035)**2)**-2.3
    if props:
        weights[:,4]=0
    weights/=weights.sum(axis=1,keepdims=True)
    bbox=np.array([[x,y] for y in np.arange(0,sh+12,12) for x in np.arange(0,sw+12,12)], dtype=float)
    nx=len(np.arange(0,sw+12,12)); ny=len(bbox)//nx
    grips=[]
    frames=[(kind,i/n) for kind,n in [('idle',4),('walk',8)] for i in range(n)]
    frames += [(kind,i/(n-1)) for kind,n in [('strike',13),('cast',13),('hurt',6),('down',5)] for i in range(n)]
    if custom:frames=custom['frames']
    atlas=Image.new('RGBA',(sw*COLS,sh*math.ceil(len(frames)/COLS)))
    tips=[]
    for fi,(clip,u) in enumerate(frames):
        pose=custom['pose'](clip,u) if custom else state(style,clip,u)
        root=np.array([[1,0,pose['x']*h/100],[0,1,pose['y']*h/100],[0,0,1.]])
        mats={};result=np.zeros(bind.shape)
        for index,(bone,parent,start,end,width) in enumerate(BONES):
            m=(mats[parent] if parent else root) @ make_transform(pose[bone],knots[start])
            mats[bone]=m;result+=(bind@m[:2,:2].T+m[:2,2])*weights[:,index,None]
        inv=LinearNDInterpolator(result,bind)(bbox)
        inv=np.where(np.isnan(inv),bbox,inv)
        lattice=inv.reshape((ny,nx,2))
        mesh=[]
        for iy in range(ny-1):
            for ix in range(nx-1):
                box=(ix*12,iy*12,(ix+1)*12,(iy+1)*12)
                corners=(lattice[iy,ix],lattice[iy+1,ix],lattice[iy+1,ix+1],lattice[iy,ix+1])
                mesh.append((box,tuple(np.array(corners).flat)))
        source=gait[0] if gait and clip=='run' else bg
        frame=source.transform((sw,sh),Image.Transform.MESH,mesh,Image.Resampling.BILINEAR)
        if gait and clip=='run':
            leg_frame=gait[1](u,pose)
            leg_frame.alpha_composite(frame);frame=leg_frame
        for owner,prop in props:
            matrix=np.linalg.inv(mats[owner])[:2].ravel()
            fixed=prop.transform((sw,sh),Image.Transform.AFFINE,tuple(matrix),Image.Resampling.BILINEAR)
            frame.alpha_composite(fixed)
        atlas.paste(frame,(fi%COLS*sw,fi//COLS*sh))
        tip=mats['weapon']@np.r_[knots['tip'],1.]
        tips.append([round(tip[0]-anchor[0]),round(tip[1]-anchor[1])])
        handles=[]
        for n,bone in [('hand','fore'),('offhand','offfore')]:
            pt=mats[bone]@np.r_[knots[n],1.]
            handles.extend([round(pt[0]-anchor[0],1),round(pt[1]-anchor[1],1)])
        grips.append(handles)
    out=OUT/(name+'.webp')
    atlas.save(out,format='WEBP',quality=78,method=4)
    return name,[sw,sh,round(anchor[0],1),anchor[1],h],grips,tips,out.stat().st_size

if __name__=='__main__':
    names=sys.argv[1:] or list(ACTORS)
    OUT.mkdir(exist_ok=True)
    with ProcessPoolExecutor(max_workers=min(3,len(names))) as pool:
        output=list(pool.map(bake,names))
    for name,layout,grips,tips,size in output:
        print(name,layout,size, flush=True)
    if len(names)==len(ACTORS):
        path=ROOT/'src'/'game'/'animation'/'motion-data.json'
        path.parent.mkdir(parents=True,exist_ok=True)
        value={name:{'layout':layout,'grips':grips,'tips':tips} for name,layout,grips,tips,_ in output}
        path.write_text(json.dumps(value,separators=(',',':'))+'\n')
