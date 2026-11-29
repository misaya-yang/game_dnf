#!/usr/bin/env python3
"""Rebuild the four non-rotated, lossless sword transport PNGs from authored sheets.
Dry-run is the default. Deliberately refuses a changed silhouette outside the
reviewed crop. Author a new pack layout before deploying such an art change.
"""
import argparse
from contextlib import ExitStack
import hashlib,json,os,tempfile
from pathlib import Path
from PIL import Image,ImageChops

SUB=Path('assets/sprites_v2/hero_sword/trim-v1')
KEY='actor:hero_sword:'
PAGE='actor:hero_sword_atlas:trim-v1-'
sha=lambda f:hashlib.sha256(f.read_bytes()).hexdigest()
def read(root):
 m=json.loads((root/'assets/manifest-v2.json').read_text())
 t=json.loads((root/SUB/'index.json').read_text())
 old={e['key']:e for e in m['files'] if e['consumer']=='phaser' and e['key'].startswith(KEY)}
 assert len(old)==t['logicalSheetCount']==34
 assert t['version']==1 and t['type']=='lossless-trim' and t['sourceCanvas']=={'width':512,'height':512}
 assert len(t['pages'])==4 and t['margin']==2 and t['gutter']==1
 return t,old
def overlap(a,b):
 return a[0]<b[2] and b[0]<a[2] and a[1]<b[3] and b[1]<a[3]
def rebuild(root,dst):
 t,old=read(root);all_names={k+'/'+str(i) for k,o in old.items() for i in range(o['frames'])}
 assert len(all_names)==t['logicalFrameCount']==137
 t['sourceLogicalSheetSHA256']={k:sha(root/o['path']) for k,o in old.items()}
 readback={}
 for k,p in enumerate(t['pages']):
  name='sword-cells-'+str(k)+'.png'
  assert p['key']==PAGE+str(k) and p['image']==(SUB/name).as_posix()
  m,n=p['width'],p['height'];assert 0<m<=4096 and 0<n<=4096
  cells=p['atlas']['frames'];used=[];expected_parts={}
  layer=Image.new('RGBA',(m,n))
  with ExitStack() as st:
   cache={}
   for key,r in sorted(cells.items()):
    assert key in all_names,key
    all_names.remove(key)
    parent,j=key.rsplit('/',1);a=old[parent];cols=a['width']//512;i=int(j)
    source=a['path']
    if source not in cache:
     im=st.enter_context(Image.open(root/source))
     assert im.mode=='RGBA' and not im.info and list(im.size)==[a['width'],a['height']],source
     cache[source]=im
    im=cache[source];l=512*(i%cols);u=512*(i//cols)
    square=im.crop((l,u,l+512,u+512))
    assert r['trimmed'] and not r['rotated'] and r['sourceSize']=={'w':512,'h':512},key
    v=r['frame'];s=r['spriteSourceSize'];x,y,w,h=(v[k] for k in ('x','y','w','h'));sx,sy=s['x'],s['y']
    assert (s['w'],s['h'])==(w,h) and x>=1 and y>=1 and x+w<m and y+h<n
    assert sx>=0 and sy>=0 and sx+w<=512 and sy+h<=512
    b=(x-1,y-1,x+w+1,y+h+1);assert not any(overlap(b,past) for past in used),key;used.append(b)
    source_alpha=square.getchannel('A');valid=source_alpha.getbbox();assert valid,key
    assert valid[0]>=sx+2 and valid[1]>=sy+2 and valid[2]<=sx+w-2 and valid[3]<=sy+h-2,(
      key,'Changed silhouette exceeds the original provable crop; create a new reviewed layout.',valid,[sx,sy,w,h])
    pixels=square.crop((sx,sy,sx+w,sy+h))
    layer.paste(pixels,(x,y));expected_parts[key]=(x,y,w,h,pixels.tobytes(),sum(source_alpha.histogram()[1:]))
  f=dst/name;layer.save(f,optimize=False,compress_level=6)
  with Image.open(f) as im:
   assert im.mode=='RGBA' and im.size==(m,n) and not im.info
   for key,(x,y,w,h,b,visible) in expected_parts.items():
    got=im.crop((x,y,x+w,y+h));assert got.tobytes()==b and sum(got.getchannel('A').histogram()[1:])==visible,key
  p['sha256']=sha(f);p['pngBytes']=f.stat().st_size
  readback[name]=sum(x[-1] for x in expected_parts.values())
 assert not all_names
 out=dst/'index.json';out.write_text(json.dumps(t,ensure_ascii=False,separators=(',',':'))+'\n')
 return {'logicalFrames':137,'alphaPositiveRGBAReverified':sum(readback.values()),'indexSHA256':sha(out),
    'pngSHA256':{(Path(r['image']).name):r['sha256'] for r in t['pages']}}
def main():
 ap=argparse.ArgumentParser(description=__doc__)
 ap.add_argument('--root',type=Path,default=Path(__file__).resolve().parents[1])
 ap.add_argument('--write',action='store_true',help='replace only four packed pages/index; run check-assets.mjs --write next')
 a=ap.parse_args();r=a.root.resolve();out=r/SUB
 with tempfile.TemporaryDirectory(prefix='.sword-rebuild-',dir=out.parent) as tm:
  temp=Path(tm);summary=rebuild(r,temp)
  dif=[q.name for q in sorted(temp.iterdir()) if sha(q)!=sha(out/q.name)]
  if a.write:
   # No change is written until every output passed the full RGBA audit.
   for q in sorted(temp.iterdir()):os.replace(q,out/q.name)
  summary.update(differentBytesFromSealed=dif,write=a.write)
 print(json.dumps(summary,ensure_ascii=False))
 return int(bool(dif) and not a.write)
if __name__=='__main__':raise SystemExit(main())
