"""Capture input-matched M0 combat frames from two actual Chromium builds."""
import argparse
import functools
import io
import json
import re
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--chromium', required=True)
parser.add_argument('--before', required=True, type=Path)
parser.add_argument('--after', required=True, type=Path)
parser.add_argument('--output', required=True, type=Path)
parser.add_argument('--dev-url')
parser.add_argument('--close-x',type=float,default=354)
parser.add_argument('--lanes',choices=['both','near','far'],default='both')
parser.add_argument('--moves',default='ground_1,ground_2,ground_3,ground_4,ground_5,ground_6')
parser.add_argument('--verify-samples',action='store_true')
args = parser.parse_args()
args.output.mkdir(parents=True, exist_ok=True)

class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, build, **kwargs):
        self.build = build
        super().__init__(*args, directory=build, **kwargs)

    def translate_path(self, path):
        name = Path(super().translate_path(path))
        relative = name.relative_to(self.build)
        return str(ROOT / relative) if relative.parts[:1] == ('assets',) else str(name)

    def log_message(self, *_):
        pass

def boot(page, url):
    page.goto(url, wait_until='networkidle')
    page.locator('#newGame').click()
    page.locator('[data-class="swordsman"]').click()
    page.locator('#beginJourney').click()
    page.wait_for_function("window.__ASHEN__?.snapshot().scene==='Town'")
    page.keyboard.press('Escape')
    page.get_by_role('button', name='前往独立演武场').click()
    page.wait_for_function("window.__ASHEN__?.snapshot().scene==='Training'")
    page.keyboard.press('Escape')
    page.get_by_role('button', name='装配连段练习').click()
    page.wait_for_function("window.__ASHEN__?.snapshot().combat?.enemies?.[0]?.uid==='drill-center'")
    page.wait_for_function("!window.__ASHEN__.snapshot().paused")

observe = """() => {const d=window.__ASHEN__,s=d.snapshot().combat;return {
  t:s.time, stop:s.hitstop, x:s.player.x, y:s.player.y, action:s.player.action?.id,
  foes:s.enemies.map(e=>({id:e.uid,x:e.x,hp:e.hp})),
  hits:d.events().filter(e=>e.actorId==='player'&&e.type==='hit').map(e=>[e.id,e.time,e.moveId,e.targetId])
};}"""

def instrument_samples(page):
    page.add_init_script("""(() => {
      const decoded = new WeakSet(); window.__sampleProof={loaded:0,played:[]};
      const decode=AudioContext.prototype.decodeAudioData, start=AudioBufferSourceNode.prototype.start;
      AudioContext.prototype.decodeAudioData=function(...args){
        const result=decode.apply(this,args);
        result.then(buffer=>{decoded.add(buffer); window.__sampleProof.loaded++;}).catch(()=>{});
        return result;
      };
      AudioBufferSourceNode.prototype.start=function(...args){
        if(decoded.has(this.buffer)) window.__sampleProof.played.push(this.playbackRate.value);
        return start.apply(this,args);
      };
    })()""")

def capture(page, url, close):
    page.clock.install()
    boot(page, url)
    if args.verify_samples and page.evaluate('typeof window.__sampleProof !== "undefined"'):
        page.keyboard.press('Space')
        page.wait_for_function('window.__sampleProof.loaded>=24',timeout=12000)
    page.clock.pause_at(page.evaluate('Date.now()') + 200)
    page.keyboard.press('KeyT')
    page.clock.run_for(180)
    if close:
        page.keyboard.down('KeyD')
        page.clock.run_for(500)
        for _ in range(60):
            if page.evaluate(observe)['x']>=args.close_x:
                break
            page.clock.run_for(8)
        page.keyboard.up('KeyD')
        page.clock.run_for(50)
    start = page.evaluate(observe)
    page.keyboard.down('KeyJ')
    trace, frames, seen = [], {}, set()
    for tick in range(210):
        page.clock.run_for(17)
        row = page.evaluate(observe)
        trace.append(row)
        for hit,time,move,target in row['hits']:
            if hit in seen:continue
            seen.add(hit)
            if re.fullmatch(r'ground_[1-6]',move or '') and target=='drill-center':
                frames.setdefault((move,target),[])
        active=[images for images in frames.values() if len(images)<5]
        if active:
            shot=Image.open(io.BytesIO(page.screenshot())).convert('RGB')
            for images in active:images.append((tick,row,shot))
    page.keyboard.up('KeyJ')
    return start, trace, frames

def serve(build):
    server = ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Handler,build=build.resolve()))
    threading.Thread(target=server.serve_forever,daemon=True).start()
    return server

def build_id(build):
    return re.search(r'app/game-([\w-]+)\.js',(build/'index.html').read_text())[1]

def dev_test(browser, url):
    page=browser.new_page(viewport={'width':1280,'height':720},accept_downloads=True)
    try:
        boot(page,url)
        page.keyboard.press('F10')
        editor=page.get_by_role('complementary',name='打击感调参')
        assert editor.is_visible()
        editor.get_by_label('停顿（帧）').fill('7')
        with page.expect_download() as pending:
            editor.get_by_role('button',name='导出 JSON').click()
        settings=json.loads(Path(pending.value.path()).read_text())
        assert settings['levels']['light']['stopFrames']==7 and len(settings['levels'])==11
        assert settings['rules']['repeatStopFrames']==2
        page.keyboard.press('F10')
        assert not editor.is_visible()
        page.keyboard.down('KeyD')
        page.wait_for_function("window.__ASHEN__.snapshot().combat.player.x>=353")
        page.keyboard.up('KeyD')
        page.keyboard.press('KeyJ')
        page.wait_for_function("window.__ASHEN__.events().some(e=>e.type==='hit'&&e.moveId==='ground_1')")
        hit=page.evaluate(observe)
        assert hit['stop']>4/60,hit
        return hit
    finally:
        page.close()

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=args.chromium,headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    runs=[]
    try:
        for idx,build in enumerate([args.before,args.after]):
            server=serve(build)
            try:
                results={}
                lanes=[(k,k=='near') for k in ('near','far') if args.lanes in ('both',k)]
                for lane,close in lanes:
                    page=browser.new_page(viewport={'width':1280,'height':720})
                    failures=[]
                    if args.verify_samples and idx==1:
                        instrument_samples(page)
                    page.on('pageerror',lambda e:failures.append(str(e)))
                    try:
                        results[lane]=capture(page,f'http://127.0.0.1:{server.server_port}/',close)
                        assert not failures, failures
                        if args.verify_samples and idx==1:
                            proof=page.evaluate('window.__sampleProof')
                            assert len(proof['played'])>=3 and all(.949<=p<=1.051 for p in proof['played']),proof
                            (args.output/f'actual-samples-{lane}.json').write_text(json.dumps(proof))
                    finally:
                        page.close()
                runs.append(results)
            finally:
                server.shutdown()
        builds=[build_id(args.before),build_id(args.after)]
        for lane,_ in lanes:
            starts=[r[lane][0] for r in runs]
            assert abs(starts[0]['x']-starts[1]['x'])<.001 and starts[0]['y']==starts[1]['y']==445,starts
        pairs={}
        wanted=args.moves.split(',')
        for move in wanted:
            for lane,_ in lanes:
                key=(move,'drill-center')
                rows=[r[lane][2].get(key,[]) for r in runs]
                if not all(rows):continue
                width,height=320,180
                sheet=Image.new('RGB',(width*5,(height+22)*2),'#111820')
                draw=ImageDraw.Draw(sheet)
                for row,frames in enumerate(rows):
                    y=row*(height+22)
                    for i,(tick,state,frame) in enumerate(frames):
                        x=i*width
                        sheet.paste(frame.resize((width,height)),(x,y))
                        draw.text((x+4,y+height+3),f'{builds[row]} | {tick} | {state["stop"]*60:.1f} stop fr',fill='white')
                file=f'{move}-{builds[0]}-to-{builds[1]}.webp'
                sheet.save(args.output/file,quality=85)
                pairs[move]={'file':file,'route':lane,'target':key[1],'rows':[
                  [[tick,round(state['stop']*60,3)] for tick,state,_ in frames] for frames in rows]}
                break
        info={'builds':builds,'starts':[{lane:r[lane][0] for lane in r} for r in runs],
          'trace':[{lane:r[lane][1] for lane in r} for r in runs],'pairs':pairs}
        (args.output/'traces.json').write_text(json.dumps(info,ensure_ascii=False,indent=2))
        if args.dev_url:
            info['dev']=dev_test(browser,args.dev_url)
            (args.output/'traces.json').write_text(json.dumps(info,ensure_ascii=False,indent=2))
        print(json.dumps({'builds':builds,'starts':info['starts'],'pairs':pairs},ensure_ascii=False))
        assert all(move in pairs for move in wanted),list(pairs)
    finally:
        browser.close()
