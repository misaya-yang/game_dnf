#!/usr/bin/env python3
"""Pack approved RGBA poses into Phaser atlases with aligned real foot/socket anchors."""
import argparse
import json
import math
from pathlib import Path
from statistics import median
from PIL import Image

ROLES={
    'hero_sword':{*(f'ground_{i}' for i in range(1,7)),*(f'air_{i}' for i in range(1,4)),
                  'sword_charge','sword_heavy','sword_lunge','hurt_high','hurt_low','knockdown'},
    'rootwarden':{'chop_triple','root_lunge','spike_eruption','armor_charge','root_flail','thorn_crown',
                  'hungry_roots','grab','hurt','break','phase_roar'},
}
PHASES={'startup','active','recovery'}
ALPHA=128

def load_frames(path:Path):
    with Image.open(path) as image:
        if 'A' not in image.getbands():
            raise ValueError(f'{path}: missing alpha channel')
        src=image.convert('RGBA')
    with path.with_suffix('.json').open() as f:meta=json.load(f)
    cols,rows=meta.get('grid',[4,2]);poses=meta['frames']
    if min(cols,rows)<1 or src.width%cols or src.height%rows or len(poses)!=cols*rows:
        raise ValueError(f'{path}: need an exact grid and one phase/socket entry per cell')
    w,h=src.width//cols,src.height//rows
    decoded=[]
    for i,pose in enumerate(poses):
        col,row=i%cols,i//cols
        frame=src.crop((col*w,row*h,(col+1)*w,(row+1)*h))
        alpha=frame.getchannel('A').point(lambda a:255 if a>=ALPHA else 0)
        bounds=alpha.getbbox()
        if not bounds or bounds[3]-bounds[1]<math.ceil(h*.60) or bounds==(0,0,w,h):
            raise ValueError(f'{path}: cell {i+1} fails alpha/body height')
        l,t,r,b=bounds
        if l<2 or t<2 or r>w-2 or b>h-2:
            raise ValueError(f'{path}: cell {i+1} touches a cell edge')
        pixels=alpha.load()
        foot=pose.get('foot') or [round(median(x for x in range(l,r) if pixels[x,b-1])),b-1]
        def valid(point):
            return len(point)==2 and all(isinstance(a,int) for a in point) and 0<=point[0]<w and 0<=point[1]<h
        if not all(valid(p) for p in [foot,pose['hand'],pose['tip'],pose.get('emit',pose['tip'])]):
            raise ValueError(f'{path}: cell {i+1} lacks a valid foot/painted socket')
        if pose.get('phase') not in PHASES or not 1<=pose.get('ms',0)<=600:
            raise ValueError(f'{path}: cell {i+1} lacks the authored phase or duration')
        # Alpha bounds alone would trim anti-aliasing on the edge.
        l,t,r,b=frame.getchannel('A').getbbox()
        decoded.append((frame.crop((l,t,r,b)),[foot[0]-l,foot[1]-t],pose,l,t))
    for part,track in meta.get('tracks',{}).items():
        if not part or not track or any(k not in PHASES or not ids or
            any(not isinstance(i,int) or not 0<=i<len(poses) for i in ids) for k,ids in track.items()):
            raise ValueError(f'{path}: invalid track {part}')
    nominal=meta.get('nominalBodyHeight')
    if nominal is not None and (not isinstance(nominal,int) or not 40<=nominal<=2048):
        raise ValueError(f'{path}: invalid standing reference height')
    return decoded,meta.get('tracks'),nominal

def pack(path:Path,out:Path):
    frames,tracks,nominal=load_frames(path)
    x=max(f[1][0] for f in frames)+3;y=max(f[1][1] for f in frames)+3
    w=x+max(f[0].width-f[1][0] for f in frames)+3
    h=y+max(f[0].height-f[1][1] for f in frames)+3
    cols=min(4,len(frames))
    rows=math.ceil(len(frames)/cols)
    if w*cols>4096 or h*rows>4096:
        raise ValueError(f'{path}: strip exceeds engine texture limits')
    strip=Image.new('RGBA',(w*cols,h*rows));keys=[]
    for i,(tile,(fx,fy),pose,l,t) in enumerate(frames):
        ox,oy=x-fx,y-fy
        strip.paste(tile,((i%cols)*w+ox,(i//cols)*h+oy))
        shifted=lambda p:[p[0]-l+ox,p[1]-t+oy]
        keys.append({**pose,'foot':[x,y],'hand':shifted(pose['hand']),'tip':shifted(pose['tip']),
            'emit':shifted(pose.get('emit',pose['tip']))})
    out.mkdir(parents=True,exist_ok=True)
    name=path.stem+'.webp'
    strip.save(out/name,lossless=True)
    meta={'image':name,'role':path.parent.name,'action':path.stem,'frameWidth':w,'frameHeight':h,
          'frames':keys,'grid':[cols,rows],'pivot':[x,y],'bodyHeight':nominal or max(f[1][1] for f in frames)}
    if tracks:meta['tracks']=tracks
    (out/(path.stem+'.json')).write_text(json.dumps(meta,indent=2)+'\n',encoding='utf-8')

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--raw',type=Path,default=Path('assets/sprites_v3/raw'))
    p.add_argument('--out',type=Path,default=Path('assets/sprites_v3/packed'))
    o=p.parse_args()
    accepted=0;missing=[]
    for role,actions in ROLES.items():
        for action in sorted(actions):
            path=o.raw/role/(action+'.png')
            if not path.is_file():missing.append(role+'/'+action);continue
            pack(path,o.out/role);accepted+=1
    print(json.dumps({'packed':accepted,'missing':missing},ensure_ascii=False))
if __name__=='__main__':main()
