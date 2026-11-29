"""Bake 24x24 alpha coverage. Use the same canvas path as runtime for authored art."""
import argparse
import base64
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
from threading import Thread

root=Path(__file__).resolve().parents[1]
animation=root/'src/game/animation'
columns,rows=24,24
target=animation/'visibility-data.json'
prop_keys={'prop:cage','prop:lead-seal-desk','prop:lead-seal-desk-open','npc:wanderer'}

class LocalHandler(SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path=='/__visibility_bake__':
            scriptless=b'<!doctype html><html><head><meta charset=utf-8></head><body></body></html>'
            self.send_response(200)
            self.send_header('Content-Type','text/html; charset=utf-8')
            self.send_header('Content-Length',str(len(scriptless)))
            self.end_headers()
            self.wfile.write(scriptless)
            return
        super().do_GET()

    def log_message(self,*args):
        pass

def actor_masks(entries,chromium):
    from playwright.sync_api import sync_playwright
    server=ThreadingHTTPServer(('127.0.0.1',0),partial(LocalHandler,directory=str(root)))
    thread=Thread(target=server.serve_forever,daemon=True)
    thread.start()
    try:
        with sync_playwright() as runtime:
            browser=runtime.chromium.launch(executable_path=chromium,args=['--no-sandbox'])
            page=browser.new_page()
            page.goto('http://%s:%s/__visibility_bake__'%server.server_address,wait_until='domcontentloaded')
            tables=page.evaluate("""async ({entries,cols,rows})=>{
              const canvas=document.createElement('canvas');
              canvas.width=cols;canvas.height=rows;
              const ctx=canvas.getContext('2d',{willReadFrequently:true});
              ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
              const result={};
              for(const e of entries){
                const img=new Image();img.src=e.path;await img.decode();
                const w=e.frameWidth??e.width,h=e.frameHeight??e.height,
                  count=e.frames??1,stride=img.width/w;
                if(!Number.isInteger(stride)||img.height/h*stride<count)throw new Error(e.key+': frame layout');
                const frameBytes=cols*rows/8, bits=new Uint8Array(frameBytes*count);
                for(let f=0;f<count;f++){
                    ctx.clearRect(0,0,cols,rows);
                    ctx.drawImage(img,f%stride*w,Math.floor(f/stride)*h,w,h,0,0,cols,rows);
                    const data=ctx.getImageData(0,0,cols,rows).data;
                    for(let i=0;i<cols*rows;i++)if(data[i*4+3]>99)bits[f*frameBytes+(i>>3)]|=1<<(i&7);
                }
                result[e.key]=btoa(String.fromCharCode(...bits));
              }
              return result;
            }""",{'entries':entries,'cols':columns,'rows':rows})
            browser.close()
            return tables
    finally:
        server.shutdown();server.server_close();thread.join()

def rebuild_legacy():
    # Match the historical offline BOX renderer for legacy motion strips.
    from PIL import Image
    import numpy as np
    sheets={}
    for source,prefix in [('hero-data','hero'),('motion-data','motion')]:
        data=json.loads((animation/(source+'.json')).read_text())
        for name,sheet in data.items():
            if prefix=='motion' and name=='mage':
                continue
            raw=Image.open(root/'assets/motion'/(name+'.webp')).getchannel('A')
            w,h=sheet['layout'][:2]
            stride=raw.width//w
            table=bytearray()
            for f in range(len(sheet['grips'])):
                x,y=f%stride*w,f//stride*h
                tile=raw.crop((x,y,x+w,y+h)).resize((columns,rows),Image.Resampling.BOX)
                table.extend(np.packbits(np.asarray(tile)>99,axis=1,bitorder='little').tobytes())
            sheets[prefix+':'+name]=base64.b64encode(table).decode('ascii')
    return sheets

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--chromium',help='Chromium executable; defaults to Playwright Chromium')
    p.add_argument('--verify',action='store_true',help='Re-bake and compare without writing')
    p.add_argument('--refresh-legacy',action='store_true',help='Also regenerate legacy masks with their original BOX renderer')
    args=p.parse_args()
    old=json.loads(target.read_text())
    assert old['columns']==columns and old['rows']==rows
    # Keep legacy hero and motion masks byte-identical. This changes only the
    # assets which were previously computed from canvas during combat.
    legacy=rebuild_legacy() if args.refresh_legacy else {k:v for k,v in old['sheets'].items() if k.startswith(('hero:','motion:'))}
    manifest=json.loads((root/'assets/manifest-v2.json').read_text())
    entries=[e for e in manifest['files'] if e['consumer']=='phaser' and (e['key'].startswith('actor:') or e['key'] in prop_keys)]
    baked=actor_masks(entries,args.chromium)
    for e in entries:
        assert len(base64.b64decode(baked[e['key']]))==columns*rows//8*e.get('frames',1),e['key']
    new={'columns':columns,'rows':rows,'sheets':{**legacy,**baked},'bakedFrom':{e['key']:e['sha256'] for e in entries}}
    if args.verify:
        if new != old:raise SystemExit('visibility-data.json no longer matches the rendered sprite alpha')
    else:
        target.write_text(json.dumps(new,separators=(',',':'))+'\n')
    mode='rebuilt' if args.refresh_legacy else 'untouched'
    print(f'{len(legacy)} legacy masks {mode}; {len(entries)} checked authored entries ({sum(e.get("frames",1) for e in entries)} frames).')

if __name__=='__main__':main()
