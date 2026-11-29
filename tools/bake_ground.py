"""Project each original ground painting into a seamless, depth-graded stage surface."""
from pathlib import Path
import argparse
import numpy as np
from PIL import Image
from scipy.interpolate import PchipInterpolator
from scipy.ndimage import map_coordinates, gaussian_filter1d

root=Path(__file__).resolve().parents[1]/'assets'
# Source rows were measured on each 1536 × 1024 city painting. The rear
# paving must be visible by the player's upper foot limit (screen y=332).
# Moonquay's foreground parapet begins beyond the lower foot limit (y=566).
town_rows = {
    'moonquay': (152, 495, 648, 674, 816, 878, 935),
    'greyharbor': (146, 478, 645, 677, 893, 964, 1023),
    'frostwatch': (180, 555, 709, 738, 909, 972, 1023),
}
screen_rows = (0, 220, 304, 332, 566, 652, 720)


def bake_towns():
    # Backdrop displays these images at 1402 × 720 with a horizontal camera
    # pan. A monotone cubic map preserves irregular foundations, reflections
    # and paving joints across the full width without cutting a horizon seam.
    for town, rows in town_rows.items():
        source = Image.open(root / 'world' / f'town-{town}.webp').convert('RGB')
        assert source.size == (1536, 1024)
        height = 790
        y = np.linspace(0, 720, height)
        source_y = PchipInterpolator(screen_rows, rows)(y)
        assert np.all(np.diff(source_y) > 0)
        # Resample each vertical RGB column in one pass. X stays in the
        # painting's native coordinates at every depth and cannot drift.
        top = np.floor(source_y).astype(int)
        bottom = np.minimum(top + 1, source.height - 1)
        weight = (source_y - top)[:, None, None]
        rgb = np.asarray(source)
        pixels = np.rint(rgb[top] * (1 - weight) + rgb[bottom] * weight).astype('uint8')
        target = root / 'world' / f'town-{town}-stage.webp'
        Image.fromarray(pixels).save(target, quality=88, method=5)
        print(target.name, target.stat().st_size, flush=True)


parser = argparse.ArgumentParser()
parser.add_argument('--towns-only', action='store_true', help='只重投影三张城市原画')
options = parser.parse_args()
bake_towns()
if options.towns_only:
    raise SystemExit(0)

regions={'sanctuary':'stone','ashwood':'ash','bellcrypt':'stone','drowned':'water','frostpeak':'snow','sunforge':'ash','throne':'stone'}
width,height=2048,512
xx,yy=np.meshgrid(np.arange(width),np.arange(height))
depth=np.clip(yy/447,0,1)
edge=32+13*np.sin(xx*.009)+6*np.sin(xx*.027+.73)+5*np.cos(xx*.057)
def smooth(a):
 a=np.clip(a,0,1)
 return a*a*(3-2*a)
for index,(region,material) in enumerate(regions.items()):
 tex=Image.open(root/f'ground-{material}.webp').convert('RGB')
 bg=np.asarray(Image.open(root/f'bg-{region}-hd.webp').convert('RGB'),float)
 ground=np.asarray(tex,float);th,tw=ground.shape[:2]
 # A distant cobble occupies a fraction of its near-screen size. Converging
 # horizontal and depth coordinates are baked once, outside the render loop.
 perspective=1/(.19+depth*.69)
 u=(xx-width*.50)*perspective+tw*.47+15*np.sin(yy*.014+index)
 v=(th*.75/(.22+depth*.57)+index*30)+8*np.sin(xx*.004)
 projected=np.stack([map_coordinates(ground[:,:,k],(v,u),order=1,mode='grid-wrap') for k in range(3)],axis=2)
 # Match reflected colour and distance luminance to the road in its host painting.
 strip=np.mean(bg[int(.74*len(bg)):int(.85*len(bg))],axis=0)
 strip=gaussian_filter1d(strip,35,axis=0,mode='reflect')
 strip=np.tile(strip,(2,1));ix=np.linspace(0,len(strip)-1,width).astype(int)
 ambient=strip[ix][None,:,:]
 base=ground.mean((0,1));distance=.22+.23*(1-depth[:,:,None])
 projected=projected*(1-distance)+projected*np.clip((ambient+9)/(base+9),.50,1.23)*distance
 projected=projected*(.73+.20*depth[:,:,None])+ambient*.065
 # Continuous alpha reveals the authored steps, waterline and stone irregularities.
 alpha=smooth((yy-edge)/125)
 rgba=np.dstack((np.clip(projected,0,255),alpha*255)).astype('uint8')
 seam=128;weight=smooth(np.linspace(0,1,seam))[None,:,None]
 rgba[:,-seam:]=(rgba[:,-seam:]*(1-weight)+rgba[:,:seam]*weight).astype('uint8')
 target=root/'world'/f'floor-{region}.webp'
 Image.fromarray(rgba,'RGBA').save(target,quality=78,method=4)
 print(target.name,target.stat().st_size,flush=True)
