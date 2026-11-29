"""Record six public training-slot inputs per job against the production Phaser game.

python tests/v2/combat-browser.py --chromium /path/to/chrome --output /tmp/ashen-training
Requires an existing production build, restored assets, Python Playwright and its FFmpeg.
The fixture never writes a campaign, a diagnostic object or a combat field directly.
"""
import argparse
import base64
import functools
import hashlib
import json
import math
import threading
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--chromium', required=True)
parser.add_argument('--output', required=True, type=Path)
parser.add_argument('--build', type=Path, default=ROOT / 'build')
parser.add_argument('--job', choices=['swordsman', 'mage', 'both'], default='both')
parser.add_argument('--capture-audio', action='store_true', help='Record the actual WebAudio output alongside the browser video.')
parser.add_argument('--comparison-pickups', action='store_true',
                    help='Record uninterrupted Q/E casts and their recovery in a fresh public training session.')
parser.add_argument('--asset-manifest', type=Path,
                    help='Serve this exact archived assets/manifest-v2.json with the selected build.')
args = parser.parse_args()
args.output.mkdir(parents=True, exist_ok=True)

# Observation only: duplicate the already connected master audio signal to a
# browser recorder. No combat state, clocks, input or gain settings are changed.
AUDIO_CAPTURE = """(() => {
 const connect=AudioNode.prototype.connect, captures=new Map();
 AudioNode.prototype.connect=function(destination,...rest){
   const result=connect.call(this,destination,...rest);
   if(destination===this.context.destination){
     let capture=captures.get(this.context);
     if(!capture){
       const output=this.context.createMediaStreamDestination(),parts=[];
       const recorder=new MediaRecorder(output.stream,{mimeType:'audio/webm;codecs=opus'});
       capture={output,parts,recorder,start:performance.now(),nodes:new WeakSet()};
       recorder.ondataavailable=e=>{if(e.data.size)parts.push(e.data);};
       recorder.start(250);captures.set(this.context,capture);
     }
     if(!capture.nodes.has(this)){connect.call(this,capture.output);capture.nodes.add(this);}
   }
   return result;
 };
 window.__captureAudio=async()=>{
   const output=[];
   for(const [context,c] of captures){
     await new Promise(resolve=>{c.recorder.onstop=resolve;c.recorder.stop();});
     const blob=new Blob(c.parts,{type:'audio/webm'});
     const data=await new Promise(resolve=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.readAsDataURL(blob);});
     output.push({startMs:c.start,stopMs:performance.now(),sampleRate:context.sampleRate,data});
   }
   return output;
 };
})();"""


class Handler(SimpleHTTPRequestHandler):
    def translate_path(self, path):
        name = super().translate_path(path)
        try:
            relative = Path(name).relative_to(args.build.resolve())
        except ValueError:
            return name
        if args.asset_manifest and relative == Path('assets/manifest-v2.json'):
            return str(args.asset_manifest.resolve())
        return str(ROOT / relative) if relative.parts and relative.parts[0] == 'assets' else name

    def log_message(self, *_):
        pass


server = ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Handler, directory=str(args.build.resolve())))
threading.Thread(target=server.serve_forever, daemon=True).start()
read = """() => {const v=window.__ASHEN__.snapshot(),s=v.combat,p=s?.player;
return {scene:v.scene,paused:v.paused,panels:v.panels,training:v.training,job:v.campaign?.classId,
  slot:v.campaign?.books[v.campaign?.classId]?.equipped,time:s?.time,player:p?{x:p.x,y:p.y,hp:p.hp,
  dir:p.dir,pose:p.pose,stagger:p.stagger,action:p.action?.id,cooldowns:p.cooldowns,mana:p.mana,stamina:p.stamina}:null,
  enemies:s?.enemies.map(e=>({id:e.uid,x:e.x,y:e.y,hp:e.hp,dead:e.dead,action:e.action})),shots:s?.projectiles,zones:s?.zones};}"""


def change_keys(page, held, want):
    for key in held - want:
        page.keyboard.up(key)
    for key in want - held:
        page.keyboard.down(key)
    return want


def align(page, reach):
    held = set()
    try:
        for _ in range(80):
            s = page.evaluate(read)
            p = s['player']
            targets = [e for e in s['enemies'] if not e['dead']]
            e = min(targets, key=lambda v: abs(v['x'] - p['x']) + 1.4 * abs(v['y'] - p['y']))
            dx, dy = e['x'] - p['x'], e['y'] - p['y']
            side = 1 if dx >= 0 else -1
            if abs(dx) <= reach and abs(dy) < 17 and side == p['dir']:
                return
            want = set()
            if abs(dx) > reach or side != p['dir']:
                want.add('KeyD' if side == 1 else 'KeyA')
            if abs(dy) >= 17:
                want.add('KeyS' if dy > 0 else 'KeyW')
            held = change_keys(page, held, want)
            page.wait_for_timeout(65)
        raise RuntimeError('Cannot align using movement keys')
    finally:
        change_keys(page, held, set())


def gather(page, reach, pair_distance):
    """Draw two practice enemies together by walking toward their midpoint; use only visible positions."""
    held = set()
    try:
        for _ in range(160):
            s = page.evaluate(read)
            p = s['player']
            enemies = [v for v in s['enemies'] if not v['dead']]
            distance = lambda a, b: ((a['x']-b['x'])**2 + ((a['y']-b['y'])*1.65)**2)**.5
            first, second = min(((a, b) for i, a in enumerate(enemies) for b in enemies[i+1:]),
                                key=lambda pair: distance(*pair))
            left, right = sorted([first, second], key=lambda v: v['x'])
            front = [e for e in (left, right) if distance(e, p) < reach and abs(e['y']-p['y']) < 39]
            threat = any(e['action'] and e['action']['phase']=='startup' and distance(e,p)<210 and
                         e['action']['startup']-e['action']['elapsed']<.34 for e in enemies)
            if front and distance(left, right) < pair_distance and not p.get('action') and p['stagger']<=0 and not threat:
                return
            x_goal, y_goal = right['x']-95, (left['y']+right['y'])/2
            want = set()
            if abs(x_goal-p['x']) > 10:
                want.add('KeyD' if x_goal > p['x'] else 'KeyA')
            elif not front and right['x'] > p['x']:
                want.add('KeyD')
            if abs(y_goal-p['y']) > 10:
                want.add('KeyS' if y_goal > p['y'] else 'KeyW')
            held = change_keys(page, held, want)
            page.wait_for_timeout(65)
        raise RuntimeError('The practice pack did not cluster using ordinary walking')
    finally:
        change_keys(page, held, set())


def make_casting_space(page):
    state=page.evaluate(read)
    p=state['player']
    near=sorted([e for e in state['enemies'] if not e['dead']],key=lambda e:abs(e['x']-p['x'])+abs(e['y']-p['y']))
    if abs(near[0]['x']-p['x'])>=115:
        return
    midpoint=(near[0]['x']+near[1]['x'])/2
    away='KeyA' if p['x']<=midpoint else 'KeyD'
    page.keyboard.down(away)
    page.keyboard.press('KeyK',delay=24)
    page.wait_for_timeout(265)
    page.keyboard.up(away)
    page.wait_for_function("!window.__ASHEN__.snapshot().combat.player.action",timeout=1800)


def lane_distance(a, b):
    return math.hypot(a['x'] - b['x'], (a['y'] - b['y']) * 1.65)


def chain_setup(page):
    """Walk until the first visible target past the casting hand has a reachable second target."""
    spell = json.loads((ROOT / 'src/data/combat-content.json').read_text())['skills']['spark_chain']
    sheet = json.loads((ROOT / 'assets/sprites_v2/mage/supplement-v21.json').read_text())
    release = next(f for f in sheet['actions']['chain']['frames'] if f['phase'] == 'active')
    scale = page.evaluate("window.__ASHEN__.art().find(a=>a.uid==='player').geometry.scale")
    hand_x = (release['emit'][0] - sheet['pivot'][0] - release['motionOffset'][0]) * scale
    spacing = spell['radius'] - 40  # Keep room for both enemies to walk between release and the next pulse.
    evidence = {'range': spell['range'], 'hopRadius': spell['radius'], 'spacingTarget': spacing, 'releaseOffsetX': hand_x}
    gather(page, 365, spacing)
    evidence['afterGather'] = page.evaluate(read)
    make_casting_space(page)
    evidence['afterStepBack'] = page.evaluate(read)

    def target_plan(p, enemies, face):
        origin = {'x': p['x'] + face * hand_x, 'y': p['y']}
        front = [e for e in enemies if (e['x'] - p['x']) * face >= -14 and lane_distance(origin, e) <= spell['range']]
        if not front:
            return None
        first = min(front, key=lambda e: lane_distance(e, origin))
        others = [e for e in enemies if e['id'] != first['id']]
        if not others:
            return None
        second = min(others, key=lambda e: lane_distance(e, first))
        return {'face': face, 'first': first['id'], 'second': second['id'], 'firstDistance': lane_distance(origin, first),
                'hopDistance': lane_distance(first, second)}

    def viable_plans(p, enemies):
        plans = (target_plan(p, enemies, face) for face in (p['dir'], -p['dir']))
        return [v for v in plans if v and v['firstDistance'] <= spell['range'] - 35 and v['hopDistance'] <= spacing]

    held = set()
    try:
        for step in range(180):
            state = page.evaluate(read)
            p = state['player']
            enemies = [e for e in state['enemies'] if not e['dead']]
            plans = viable_plans(p, enemies)
            imminent = any(e['action'] and e['action']['phase']=='startup' and lane_distance(e, p)<195 and
                           e['action']['startup']-e['action']['elapsed']<.34 for e in enemies)
            if plans and not p.get('action') and p['stagger'] <= 0 and not imminent:
                plan = min(plans, key=lambda v: v['firstDistance'])
                evidence.update(readjustmentSamples=step, beforeCast=state, plan=plan)
                return plan['face'], evidence
            pair = min(((a, b) for i, a in enumerate(enemies) for b in enemies[i+1:]), key=lambda ab: lane_distance(*ab))
            left, right = sorted(pair, key=lambda e: e['x'])
            lane = (left['y'] + right['y']) / 2
            positions = [{'x': left['x']-145, 'y': lane, 'dir': 1}, {'x': right['x']+145, 'y': lane, 'dir': -1}]
            goal = min(positions, key=lambda q: (not bool(viable_plans(q, enemies)), lane_distance(q, p)))
            want = set()
            if abs(goal['x']-p['x'])>9:
                want.add('KeyD' if goal['x']>p['x'] else 'KeyA')
            if abs(goal['y']-p['y'])>8:
                want.add('KeyS' if goal['y']>p['y'] else 'KeyW')
            held = change_keys(page, held, want)
            page.wait_for_timeout(60)
        raise RuntimeError('No reachable first lightning target with a nearby live neighbor after stepping back')
    finally:
        change_keys(page, held, set())


def session(browser, job):
    out = args.output / job
    out.mkdir(parents=True, exist_ok=True)
    ctx = browser.new_context(viewport={'width': 1280, 'height': 720},
                              record_video_dir=out, record_video_size={'width': 1280, 'height': 720})
    if args.capture_audio:
        ctx.add_init_script(AUDIO_CAPTURE)
    page = ctx.new_page()
    errors, bad, skills = [], [], []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('response', lambda r: bad.append([r.status, r.url]) if r.status >= 400 else None)
    start_wall = time.monotonic()
    page.goto('http://127.0.0.1:' + str(server.server_port), wait_until='networkidle')
    page.locator('#newGame').click()
    page.locator('[data-class="' + job + '"]').click()
    page.locator('#beginJourney').click()
    page.wait_for_function("window.__ASHEN__?.snapshot().scene==='Town'")
    page.keyboard.press('Escape')
    page.get_by_role('button', name='前往独立演武场').click()
    page.wait_for_function("window.__ASHEN__?.snapshot().scene==='Training'")
    s = page.evaluate(read)
    assert s['training'] and s['job'] == job
    desired = {
        'swordsman': ['reed_wave', 'returning_wave', 'ashen_step', 'swallow_blades', 'star_cage', 'oath_wake'],
        'mage': ['hearth_pillar', 'ice_spire', 'spark_chain', 'winter_well', 'meridian', 'falling_sun']
    }[job]
    assert s['slot'] == desired, s['slot']
    keys = ['KeyQ', 'KeyE', 'KeyR', 'KeyF', 'KeyC', 'KeyV']
    ranges = [260, 280, 135, 270, 225, 285] if job == 'swordsman' else [235, 215, 230, 215, 340, 230]
    pause_passed = False
    for i, (spell, key, reach) in enumerate(zip(desired, keys, ranges)):
        if args.comparison_pickups and i >= 2:
            break
        if i:
            page.keyboard.press('KeyT')
            page.wait_for_function("window.__ASHEN__.snapshot().combat?.time<.5")
        chain_face = None
        setup = None
        if spell == 'spark_chain':
            chain_face, setup = chain_setup(page)
        elif spell in ('winter_well', 'star_cage'):
            gather(page, reach, 109)
            make_casting_space(page)
        else:
            align(page, reach)
        before = page.evaluate(read)
        # Private observer handle. It only reads the committed combat log and the rendered cooldown label.
        # Reading both at animation-frame boundaries links the independent simulation and video clocks.
        observer=page.evaluate_handle("""({spell,slot})=>{
          const recorded={last:performance.now(),start:null,hit:null,cooldown:null,stopped:false,chainSamples:[],pulses:0};
          function tick(){
            if(recorded.stopped)return;
            const now=performance.now(),bracket=[recorded.last,now],events=window.__ASHEN__.events();
            if(!recorded.start&&events.some(e=>e.moveId===spell&&e.type==='action'&&e.phase==='start'))recorded.start=bracket;
            if(!recorded.hit&&events.some(e=>e.moveId===spell&&e.type==='hit'&&e.actorId==='player'))recorded.hit=bracket;
            if(!recorded.cooldown&&document.querySelectorAll('.hot-slot')[slot]?.querySelector('.cooldown'))recorded.cooldown=bracket;
            if(spell==='spark_chain'){
              const pulses=events.filter(e=>e.moveId===spell&&e.type==='zone'&&e.phase==='pulse').length;
              if(pulses>recorded.pulses){
                const {time,player,enemies}=window.__ASHEN__.snapshot().combat;
                recorded.chainSamples.push({time,pulses,player:{x:player.x,y:player.y},
                  enemies:enemies.map(e=>({id:e.uid,x:e.x,y:e.y,hp:e.hp,dead:e.dead}))});
                recorded.pulses=pulses;
              }
            }
            recorded.last=now;
            if(!(recorded.start&&recorded.hit&&recorded.cooldown)||(spell==='spark_chain'&&recorded.pulses<3))requestAnimationFrame(tick);
          }
          requestAnimationFrame(tick);return recorded;
        }""",{'spell':spell,'slot':i})
        target = min((e for e in before['enemies'] if not e['dead']),
                     key=lambda e: abs(e['x']-before['player']['x'])+abs(e['y']-before['player']['y'])*1.65)
        face = chain_face if chain_face is not None else (1 if target['x']>=before['player']['x'] else -1)
        facing = 'KeyD' if face == 1 else 'KeyA'
        page.keyboard.down(facing)
        page.keyboard.press(key, delay=20)
        page.keyboard.up(facing)
        wall = time.monotonic() - start_wall
        page.wait_for_function("""spell => window.__ASHEN__.events().some(e=>e.moveId===spell && e.phase==='start')""", arg=spell, timeout=4500)
        page.wait_for_timeout(95)
        if i == 1 and not args.comparison_pickups:
            page.keyboard.press('KeyB')
            page.wait_for_function("window.__ASHEN__.snapshot().paused")
            frozen = page.evaluate("window.__ASHEN__.snapshot().combat")
            page.keyboard.press('Tab')
            page.wait_for_timeout(420)
            pause_passed = (page.evaluate("window.__ASHEN__.snapshot().combat") == frozen and
                            page.evaluate("window.__ASHEN__.snapshot().panels.at(-1)?.kind") == 'inventory')
            page.keyboard.press('Escape')
        try:
            page.wait_for_function("""spell => window.__ASHEN__.events().some(e=>e.moveId===spell && e.type==='hit' && e.actorId==='player')""",
                                   arg=spell, timeout=9000)
        except Exception:
            (out / (spell + '-failed.json')).write_text(json.dumps({'before':before,'after':page.evaluate(read),
                'events':page.evaluate('window.__ASHEN__.events().slice(-75)')},ensure_ascii=False,indent=2))
            raise
        if args.comparison_pickups:
            page.wait_for_function("""spell => {
              const first = window.__ASHEN__.events().find(e => e.moveId === spell && e.type === 'action' && e.phase === 'start');
              return first && window.__ASHEN__.snapshot().combat.time - first.time >= 3.2;
            }""", arg=spell, timeout=20000)
        else:
            page.wait_for_timeout(3250 if spell in ['star_cage', 'winter_well', 'oath_wake', 'falling_sun'] else 890)
        chain_samples = observer.evaluate('o=>o.chainSamples') if setup else []
        brackets=observer.evaluate('o=>{o.stopped=true;return {start:o.start,hit:o.hit,cooldown:o.cooldown};}')
        observer.dispose()
        assert all(brackets.values()), (spell,brackets)
        after = page.evaluate(read)
        events = page.evaluate("spell=>window.__ASHEN__.events().filter(e=>e.moveId===spell)", spell)
        first = next(e for e in events if e.get('phase') == 'start' and e['type'] == 'action')
        actual = [e for e in events if e['type'] == 'hit' and e.get('actorId') == 'player']
        delta = {a['id']: round(a['hp'] - b['hp'], 2) for a, b in zip(before['enemies'], after['enemies'])}
        amount = sum(e['amount'] for e in actual)
        assert actual and amount > 0 and sum(delta.values()) > 0, (spell, delta)
        if setup:
            arcs = [e for e in events if e.get('phase') == 'arc' and e['type'] == 'projectile']
            lengths = [lane_distance(e, {'x':e['targetX'], 'y':e['targetY']}) for e in arcs]
            setup.update(pulseSamples=chain_samples, arcLengths=lengths)
            if len({e['targetId'] for e in actual}) < 2 or len(arcs) < 2 or any(d > setup['hopRadius']+.001 for d in lengths[1:]):
                (out / 'spark_chain-failed.json').write_text(json.dumps({'setup':setup,'before':before,'after':after,'events':events}, ensure_ascii=False, indent=2))
                raise AssertionError((spell, delta, lengths))
        skills.append({'skill': spell, 'key': key, 'keyWall': wall, 'browserTimingIntervalsMs':brackets,'start': first['time'], 'firstHit': actual[0]['time'],
                       'lastHit': actual[-1]['time'], 'direction': first['dir'], 'damage': amount, 'hpDelta': delta,
                       'cooldownRemaining': after['player']['cooldowns'].get(spell), 'before': before, 'after': after, 'events': events})
        if setup:
            skills[-1]['chainSetup'] = setup
        print(job, spell, round(first['time'], 3), round(actual[0]['time'], 3), amount, delta, flush=True)
    diag = page.evaluate("() => ({info:window.__ASHEN__.engine?.()??window.__ASHEN__.renderer?.(),perf:window.__ASHEN__.performance(),textures:window.__ASHEN__.textures?.(),audio:window.__ASHEN__.audio?.(),keys:Object.keys(window.__ASHEN__)})")
    if args.capture_audio:
        captures=page.evaluate('window.__captureAudio()')
        for n,capture in enumerate(captures):
            raw=base64.b64decode(capture.pop('data').split(',',1)[1])
            (out / f'{job}-audio-{n}.webm').write_bytes(raw)
        diag['audioCapture']=captures
    report = {'job': job, 'scene': 'Training', 'browser': browser.version, 'dataSet': 'public training, isolated from campaign',
              'pauseAndDialogTab': pause_passed, 'errors': errors, 'badResponses': bad, 'diag': diag, 'skills': skills}
    if args.comparison_pickups:
        manifest = args.asset_manifest or ROOT / 'assets/manifest-v2.json'
        report.update(pauseAndDialogTab=None, captureKind='uninterrupted Q/E pickups for the comparison',
                      manifestSha256=hashlib.sha256(manifest.read_bytes()).hexdigest(),
                      buildSha256={str(path.relative_to(args.build)): hashlib.sha256(path.read_bytes()).hexdigest()
                                   for path in sorted(args.build.rglob('*')) if path.is_file() and 'assets' not in path.relative_to(args.build).parts})
    (out / 'trace.json').write_text(json.dumps(report, ensure_ascii=False, indent=2))
    recording = page.video
    ctx.close()
    recording.save_as(out / (job + '-training.webm'))
    recording.delete()
    assert (args.comparison_pickups or pause_passed) and not errors and not bad, report


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=args.chromium, headless=True, args=['--no-sandbox', '--disable-dev-shm-usage'])
    try:
        for job in (['swordsman', 'mage'] if args.job == 'both' else [args.job]):
            session(browser, job)
    finally:
        browser.close()
        server.shutdown()
