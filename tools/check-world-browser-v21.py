#!/usr/bin/env python3
"""Read earned journey saves through the production title and inspect the actual WebGL scenes."""
import argparse
import base64
import gzip
import hashlib
import io
import json
import os
import re
import subprocess
import sys
import tempfile
import threading
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

from PIL import Image, ImageChops, ImageStat
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from start import GameRequestHandler

WORLD = json.loads((ROOT / 'src/data/world-content.json').read_text())
COMBAT = json.loads((ROOT / 'src/data/combat-content.json').read_text())
NATIVE = dict(ashbone='melee', thornhound='charger', cinderbow='ranged', rootguard='shield',
              rootwarden='rootwarden', toll_sawyer='toll_sawyer', ritual_anchor='rootnode')
ROOM_PAINTINGS = {'d_belltower_chief': 'bell-vault', 'd_belltower_vestry': 'bell-vestry'}
# The kiln is still the ashwood source. Its exact distinct projection is
# expected only in the kiln, rather than accepting a wider fit in every room.
ROOM_PROJECTIONS = {'d_rootcourt_kiln': ('kiln-verge', 'ashwood', 90, 282)}
KEY = 'ashen_oath_v2'


def room_background(dungeon, room):
    scene = room.get('sceneId')
    if scene in ROOM_PROJECTIONS:
        return ROOM_PROJECTIONS[scene][0]
    return ROOM_PAINTINGS.get(scene, dungeon['region'])

CAPTURE = '(同一法师新档|swordsman 走四房首通)'
SCENE_READY = """name => {
  const api=window.__ASHEN__,s=api?.snapshot();
  return s?.scene===name && s.screen==='play' && !s.paused &&
    api.art().some(a=>a.uid==='player'&&a.sprite?.visible);
}"""
OBSERVE = """() => {
  const api=window.__ASHEN__,s=api.snapshot(),t=api.textures(),c=s.campaign;
  return {scene:s.scene,job:c.classId,town:c.town,level:c.level,dungeon:c.run?.dungeon,room:c.run?.room,
    time:s.combat?.time,player:{x:s.combat.player.x,y:s.combat.player.y,hp:s.combat.player.hp},
    actors:api.art().map(a=>{
      const e=[s.combat.player,...s.combat.enemies].find(x=>x.uid===a.uid);
      return {uid:a.uid,id:e.definitionId,visible:!!a.sprite?.visible,texture:a.sprite?.texture,
        frame:a.sprite?.frame,foot:[a.geometry.footX,a.geometry.footY],
        sprite:[a.sprite?.x,a.sprite?.y],clip:a.geometry.clip};
    }), resident:t.images.filter(i=>i.key.startsWith('actor:')||i.key.startsWith('motion:')).map(i=>i.key),
    renderer:api.renderer()};
}"""
FRAME = '() => new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'


def digest(data):
    return hashlib.sha256(data).hexdigest()


def texture_group(key):
    bits = key.split(':')
    return ':'.join(bits[:2])


def export_saves(folder):
    command = ['npm', 'exec', '--', 'vitest', 'run', 'tests/v2/journey-input.test.ts', '-t', CAPTURE, '--reporter=dot']
    result = subprocess.run(command, cwd=ROOT, env={**os.environ, 'ASHEN_WORLD_RENDER_SAVES': str(folder)},
                            text=True, capture_output=True, check=True)
    return {'command': command, 'environment': 'ASHEN_WORLD_RENDER_SAVES=<临时空目录>', 'exitCode': result.returncode,
            'output': '\n'.join(line.strip() for line in result.stdout.splitlines() if 'passed' in line or 'skipped' in line)}


def archive_saves(folder, destination):
    # Keep serialized values as strings. Parsing and re-serializing a save here
    # would make its recorded SHA different from the Campaign storage write.
    values = {file.name: file.read_text() for file in sorted(folder.glob('*.json'))}
    encoded = json.dumps(values, ensure_ascii=False, separators=(',', ':')).encode()
    payload = gzip.compress(encoded, compresslevel=9, mtime=0)
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_bytes(payload)
    return {'file': str(destination), 'sha256': digest(payload), 'saveCount': len(values)}


def read_fixtures(source, folder):
    if source.is_dir():
        return source.resolve(), {'source': '预先从同一领域旅途导出的原始存档目录'}
    payload = source.read_bytes()
    values = json.loads(gzip.decompress(payload))
    for name, raw in values.items():
        if Path(name).name != name or not name.endswith('.json') or not isinstance(raw, str):
            raise ValueError('Invalid save archive entry '+repr(name))
        (folder/name).write_text(raw)
    return folder, {'source': '预先从同一领域旅途导出的原始存档归档',
                    'archive': {'file': str(source), 'sha256': digest(payload), 'saveCount': len(values)}}


def production_hashes():
    files = [ROOT/'build/index.html', *(ROOT/'build/app').glob('*.js'), *(ROOT/'build/app').glob('*.css')]
    return {str(path.relative_to(ROOT)): digest(path.read_bytes()) for path in sorted(files)}


# A wide patch of the sky is free of floor tiles, actor silhouettes and the combat HUD.
PATCH = (392, 168, 865, 239)
PATCH_SIZE = (36, 8)


def image_patch(image, dx=0, dy=0):
    left, top, right, bottom = PATCH
    return image.crop((left+dx, top+dy, right+dx, bottom+dy)).resize(PATCH_SIZE, Image.Resampling.BILINEAR)


def references():
    result = {}
    for key in ['sanctuary', *WORLD['regions'], 'greyharbor', 'moonquay', 'frostwatch']:
        city = key in ('greyharbor','moonquay','frostwatch')
        path = ROOT/'assets'/('world/town-'+key+'-stage.webp' if city else 'bg-'+key+'-hd.webp')
        with Image.open(path) as image:
            sky = image.convert('RGB').resize((1402,720) if city else (1410,755), Image.Resampling.BILINEAR)
        result[key] = [image_patch(sky, dx, 0 if city else 218) for dx in range(0,131,8)]
    for dungeon in WORLD['dungeons'].values():
        for room in dungeon['rooms']:
            key = ROOM_PAINTINGS.get(room.get('sceneId'))
            if not key:
                continue
            width = max(1280, room.get('width', 1280))
            with Image.open(ROOT/'assets'/'world'/(key+'-stage.webp')) as image:
                sky = image.convert('RGB').resize((width,720), Image.Resampling.BILINEAR)
            end = width-1280
            result[key] = [image_patch(sky, dx, 0) for dx in sorted(set([*range(0,end+1,4),end]))]
    for key, region, x, y in ROOM_PROJECTIONS.values():
        with Image.open(ROOT/'assets'/f'bg-{region}-hd.webp') as image:
            sky = image.convert('RGB').resize((1410,755), Image.Resampling.BILINEAR)
        tinted = ImageChops.multiply(sky, Image.new('RGB', sky.size, (0xd7, 0xdc, 0xe1)))
        result[key] = [image_patch(tinted, x, y)]
    return result


def identify_background(page, references):
    # Sample the composited canvas immediately after Phaser's rAF. DOM overlays are
    # outside this canvas. The canvas comes from the production scene itself.
    data = page.evaluate("""() => new Promise(resolve=>requestAnimationFrame(()=>{
      const raw=document.querySelector('#phaser-game canvas'), sample=document.createElement('canvas');
      sample.width=1280;sample.height=720;
      const ctx=sample.getContext('2d');ctx.drawImage(raw,0,0,1280,720);
      const rgb=ctx.getImageData(392,168,473,71);const patch=document.createElement('canvas');
      patch.width=rgb.width;patch.height=rgb.height;patch.getContext('2d').putImageData(rgb,0,0);
      resolve(patch.toDataURL().split(',')[1]);
    }))""")
    with Image.open(io.BytesIO(base64.b64decode(data))) as frame:
        real=frame.convert('RGB').resize(PATCH_SIZE, Image.Resampling.BILINEAR)
    if max(ImageStat.Stat(real).stddev)<2:
        # Some drivers invalidate the offscreen WebGL copy after presenting.
        # A locators' compositor screenshot observes the screen in that case.
        with Image.open(io.BytesIO(page.locator('#phaser-game canvas').screenshot(timeout=15000))) as image:
            real=image_patch(image.convert('RGB').resize((1280,720), Image.Resampling.BILINEAR))
    error={key:min(sum(ImageStat.Stat(ImageChops.difference(real,candidate)).mean)/3 for candidate in samples)
           for key,samples in references.items()}
    order = sorted(error, key=error.get)
    # Allow animated foreground particles, but reject a generic near-match or a blurred image.
    assert error[order[0]] < 15 and error[order[1]] - error[order[0]] > 5, (order[:2], error)
    return {'closestSource':order[0],'meanAbsoluteRGBError':round(error[order[0]],2),'runnerUp':order[1],
            'runnerUpError':round(error[order[1]],2),'observedPatchSHA256':digest(real.tobytes())}


def restore_original(context, origin, raw):
    record = {'name': KEY, 'value': raw}
    context.set_storage_state({'cookies': [], 'origins': [{'origin': origin, 'localStorage': [record]}]})


def expected_texture_group(actor, job):
    if actor['uid'] == 'player':
        return 'actor:' + ('hero_sword' if job == 'swordsman' else 'mage')
    identifier = actor['id']
    if identifier in NATIVE:
        return 'actor:' + NATIVE[identifier]
    definition = COMBAT['bosses'].get(identifier) or COMBAT['enemies'][identifier]
    return 'motion:' + (identifier if definition.get('boss') else definition['kind'])


def read_case(page, path, skies, active, case_errors):
    raw = path.read_text()
    saved = json.loads(raw)
    name, job, run = path.stem, saved['classId'], saved['run']
    active['name'] = name
    restore_original(page.context, active['origin'], raw)
    page.locator('#continueGame').click(timeout=20000)
    scene_name = 'Town' if saved['route'] == 'town' else 'Dungeon'
    page.wait_for_function(SCENE_READY, arg=scene_name, timeout=40000)
    page.evaluate(FRAME)
    sampled = page.evaluate(OBSERVE)
    assert sampled['job'] == job and sampled['level'] == saved['level'], (name, sampled)
    actual_foes = [actor['id'] for actor in sampled['actors'] if actor['uid'] != 'player']
    expected_background = saved['town']
    if run:
        dungeon = WORLD['dungeons'][run['dungeon']]
        room = next(r for r in dungeon['rooms'] if r['key'] == run['room'])
        assert (sampled['dungeon'], sampled['room']) == (dungeon['id'], room['key']), (name, sampled)
        slain = run['slain'].get(room['key'], [])
        wanted = [foe['type'] for idx, foe in enumerate(room['foes']) if f"{room['key']}/mob{idx}" not in slain]
        if room.get('chief') and room['key'] + '/chief' not in slain:
            wanted.append(dungeon.get('boss') or dungeon['elite'])
        assert sorted(actual_foes) == sorted(wanted), (name, actual_foes, wanted)
        expected_background = room_background(dungeon, room)
    else:
        assert sampled['town'] == saved['town'] and not actual_foes, (name, sampled)
    for actor in sampled['actors']:
        expected_group = expected_texture_group(actor, job)
        assert actor['visible'] and actor['texture'] in sampled['resident'], (name, actor)
        assert texture_group(actor['texture']) == expected_group, (name, actor, expected_group)
        assert all(abs(x-y) < .05 for x, y in zip(actor['foot'], actor['sprite'])), (name, actor)
    background = identify_background(page, skies)
    assert background['closestSource'] == expected_background, (name, expected_background, background)
    assert sampled['renderer']['webgl'], (name, sampled['renderer'])
    case = {
        'checkpoint': name, 'originalSaveSHA256': digest(raw.encode()), 'scene': sampled['scene'],
        'class': job, 'level': saved['level'], 'dungeon': run['dungeon'] if run else None,
        'room': run['room'] if run else None, 'town': saved['town'], 'background': background,
        'actors': [{k: actor[k] for k in ('id', 'texture', 'frame', 'visible')} for actor in sampled['actors']],
        'residentGroups': sorted(set(map(texture_group, sampled['resident']))),
        'residentActorSheets': len(sampled['resident']), 'errors': list(case_errors.get(name, [])),
    }
    return case, sampled['renderer']


def back_to_title(page):
    page.keyboard.press('Escape')
    page.get_by_role('button', name='保存并返回标题').click(timeout=10000)
    page.wait_for_function("window.__ASHEN__.snapshot().scene === 'Title'")


def real_door(page, filename, skies, active, case_errors):
    item, _ = read_case(page, filename, skies, active, case_errors)
    dungeon = WORLD['dungeons'][item['dungeon']]
    room = next(r for r in dungeon['rooms'] if r['key'] == item['room'])
    if len(room['exits']) != 1:
        raise ValueError('Choose a single-exit room for this physical transfer: '+filename.name)
    target = room['exits'][0]
    before = set(item['residentGroups'])
    # The captured save contains earned kills. Walk to the single real right gate.
    page.keyboard.down('KeyD')
    try:
        page.wait_for_function("id => window.__ASHEN__.snapshot().campaign?.run?.room === id", arg=target, timeout=28000)
    finally:
        page.keyboard.up('KeyD')
    page.wait_for_function(SCENE_READY, arg='Dungeon')
    page.evaluate(FRAME)
    after = page.evaluate(OBSERVE)
    background = identify_background(page, skies)
    assert background['closestSource'] == room_background(dungeon, next(r for r in dungeon['rooms'] if r['key'] == target)) and after['room'] == target, (filename, after, background)
    assert len(after['actors']) > 1, (filename, after)
    groups = set(map(texture_group, after['resident']))
    assert all(a['visible'] and a['texture'] in after['resident'] for a in after['actors']), (filename, after)
    return {
        'from': filename.stem, 'to': target, 'input': '键盘D走入已清场房间的真实门体',
        'freshActors': [a['texture'] for a in after['actors']], 'loadedGroups': sorted(groups - before),
        'releasedGroups': sorted(before - groups), 'background': background, 'originalSaveSHA256': item['originalSaveSHA256'],
    }


def walk_to(page, target):
    for axis, forward, backward in [('x', 'KeyD', 'KeyA'), ('y', 'KeyS', 'KeyW')]:
        at = page.evaluate("axis => window.__ASHEN__.snapshot().combat.player[axis]", axis)
        if abs(target[axis] - at) < 9:
            continue
        direction = 1 if target[axis] > at else -1
        key = forward if direction > 0 else backward
        page.keyboard.down(key)
        try:
            page.wait_for_function("""([axis, target, sign]) =>
              sign * (window.__ASHEN__.snapshot().combat.player[axis] - target) >= -8
            """, arg=[axis, target[axis], direction], timeout=25000)
        finally:
            page.keyboard.up(key)


def retreat_and_change_class(page, filename, skies, active, issues):
    boss, _ = read_case(page, filename, skies, active, issues)
    saved = json.loads(filename.read_text())
    destination = saved['run']['origin']
    dungeon = WORLD['dungeons'][boss['dungeon']]
    active['name'] = '撤离、导师换职业并重新踏入 '+dungeon['id']
    page.keyboard.press('Escape')
    page.get_by_role('button', name=re.compile('结束远征')).click()
    page.locator('#returnTown').click()
    page.wait_for_function(SCENE_READY, arg='Town')
    page.evaluate(FRAME)
    town = page.evaluate(OBSERVE)
    city = identify_background(page, skies)
    assert city['closestSource'] == destination, (city, destination)
    residents = set(map(texture_group, town['resident']))
    assert residents == {'actor:mage'} and len(town['actors']) == 1, town
    evicted = set(boss['residentGroups']) - residents
    assert evicted, (boss['residentGroups'], residents)
    assert town['job'] == boss['class'] and town['level'] == saved['level'], town

    walk_to(page, WORLD['towns'][destination]['peoplePositions']['mentor'])
    page.wait_for_function("window.__ASHEN__.snapshot().interaction?.id === 'mentor'", timeout=10000)
    page.keyboard.press('KeyG')
    page.get_by_role('button', name='切换职业', exact=True).click()
    page.get_by_role('button', name='接过这份传承', exact=True).click()
    page.wait_for_function("""() => window.__ASHEN__.snapshot().campaign.classId === 'swordsman'
       && window.__ASHEN__.art().some(a => a.uid === 'player' && a.sprite?.texture.startsWith('actor:hero_sword:'))""")
    page.wait_for_function(SCENE_READY, arg='Town')
    changed = page.evaluate(OBSERVE)
    assert set(map(texture_group, changed['resident'])) == {'actor:hero_sword'}, changed
    page.get_by_role('button', name=re.compile('舆图')).click()
    page.locator('[data-dungeon="'+dungeon['id']+'"]').click()
    page.locator('#enterDungeon').click()
    page.wait_for_function(SCENE_READY, arg='Dungeon')
    page.evaluate(FRAME)
    entry = page.evaluate(OBSERVE)
    sky = identify_background(page, skies)
    entry_groups = sorted(set(map(texture_group, entry['resident'])))
    assert entry['job'] == 'swordsman' and entry['dungeon'] == dungeon['id'], entry
    assert entry['room'] == dungeon['rooms'][0]['key'] and sky['closestSource'] == room_background(dungeon, dungeon['rooms'][0]), (entry, sky)
    assert entry['actors'][0]['texture'].startswith('actor:hero_sword:') and len(entry['actors']) > 1, entry
    assert all(a['visible'] and a['texture'] in entry['resident'] for a in entry['actors']), entry
    progression = page.evaluate('window.__ASHEN__.snapshot().campaign')
    retained = ['level', 'xp', 'runes', 'books', 'quests', 'defeated', 'clears', 'inventory', 'kills']
    assert all(progression[k] == saved[k] for k in retained), (saved, progression)
    return {'from': filename.stem, 'originalSaveSHA256': boss['originalSaveSHA256'], 'town': destination,
            'inputs': ['Esc 暂停', '结束远征', '回到所属城镇', 'WASD靠近导师', 'G 交谈',
                       '切换职业 → 接过剑士传承', '舆图 → 选择原副本 → 踏入'],
            'unloadedOnReturn': sorted(evicted), 'townBackground': city, 'residentAfterReturn': sorted(residents),
            'classAtMentor': changed['actors'][0]['texture'], 'reentered': entry['dungeon']+'/'+entry['room'],
            'entryActors': [a['texture'] for a in entry['actors']], 'entryGroups': entry_groups,
            'entryBackground': sky, 'retainedProgressFields': retained}


def selected_checkpoints(folder, dungeon_id):
    dungeons = [d for d in WORLD['dungeons'].values() if not dungeon_id or d['id'] == dungeon_id]
    if not dungeons:
        raise ValueError('Unknown dungeon '+str(dungeon_id))
    towns = dict.fromkeys(d['town'] for d in dungeons)
    cases = []
    for job in ('swordsman', 'mage'):
        for town in towns:
            path = folder / f'{job}.town.{town}.json'
            if path.exists():
                cases.append(path)
        for dungeon in dungeons:
            for room in dungeon['rooms']:
                path = folder / f"{job}.{dungeon['id']}.{room['key']}.entry.json"
                if path.exists():
                    cases.append(path)
                elif job == 'mage':
                    raise ValueError('World controller did not earn '+path.name)
    return cases


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--chromium', required=True)
    parser.add_argument('--output', required=True, type=Path)
    parser.add_argument('--fixtures', type=Path, help='Reuse an original .json.gz archive or its exported directory.')
    parser.add_argument('--export-fixtures', type=Path, help='Keep compressed original Campaign storage writes.')
    parser.add_argument('--dungeon', help='Recheck one dungeon and its origin town.')
    args = parser.parse_args()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='ashen-earned-') as temp:
        folder = Path(temp)
        if args.fixtures:
            folder, provenance = read_fixtures(args.fixtures, folder)
        else:
            provenance = export_saves(folder)
        if args.export_fixtures:
            provenance['archive'] = archive_saves(folder, args.export_fixtures)
        cases = selected_checkpoints(folder, args.dungeon)
        command = ['python', 'tools/check-world-browser-v21.py', '--chromium', args.chromium, '--output', str(args.output)]
        for option, value in [('--dungeon', args.dungeon), ('--fixtures', args.fixtures), ('--export-fixtures', args.export_fixtures)]:
            if value:
                command.extend([option, str(value)])
        sources = ['tools/check-world-browser-v21.py', 'tests/v2/journey-input.test.ts']
        report = {
            'version': '2.1', 'command': command, 'fixtureSource': provenance,
            'method': '从生产标题继续合法存档，逐个核对实际WebGL场景、身体贴图、帧和背景像素。每个样本通过暂停菜单回到标题。',
            'fixtureLimits': '连续从标准Lv1新档获得地图、进度与首领记录的证据来自领域输入测试。浏览器逐个恢复原始存档，并通过键盘、导师和舆图完成单独列出的场景切换。',
            'sourceSHA256': {name: digest((ROOT / name).read_bytes()) for name in sources},
            'buildSHA256': production_hashes(), 'cases': [], 'doorTransfers': [], 'errors': [], 'finished': False,
        }

        def save():
            args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2) + chr(10))

        skies = references()
        server = ThreadingHTTPServer(('127.0.0.1', 0), partial(GameRequestHandler, directory=ROOT))
        threading.Thread(target=server.serve_forever, daemon=True).start()
        origin = f'http://127.0.0.1:{server.server_port}'
        active = {'name': '标题', 'origin': origin}
        issues = {}

        def record_error(message):
            report['errors'].append({'case': active['name'], 'message': message})
            issues.setdefault(active['name'], []).append(message)

        try:
            with sync_playwright() as pw:
                flags = ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-angle=swiftshader']
                browser = pw.chromium.launch(executable_path=args.chromium, args=flags)
                report['browser'] = browser.version
                context = browser.new_context(viewport={'width': 960, 'height': 540}, service_workers='block')
                page = context.new_page()
                page.on('pageerror', lambda err: record_error('pageerror '+str(err)))
                page.on('console', lambda msg: record_error('console '+msg.text) if msg.type == 'error' else None)
                page.on('response', lambda resp: record_error(str(resp.status)+' '+urlsplit(resp.url).path) if resp.status >= 400 else None)
                page.on('requestfailed', lambda req: record_error('request '+str(req.failure)+' '+urlsplit(req.url).path))
                # Seed the first title's enabled Continue button before the game loads.
                restore_original(context, origin, cases[0].read_text())
                page.goto(origin, wait_until='domcontentloaded')
                for case in cases:
                    observed, renderer = read_case(page, case, skies, active, issues)
                    report['cases'].append(observed)
                    report['renderer'] = renderer
                    back_to_title(page)
                    if len(report['cases']) % 10 == 0:
                        save()
                        print('已读回', len(report['cases']), '个场景', flush=True)
                for checkpoint in ['swordsman.rootcourt.path.clear', 'mage.bonepass.camp.clear']:
                    file = folder / (checkpoint + '.json')
                    if file.exists() and (not args.dungeon or args.dungeon == checkpoint.split('.')[1]):
                        report['doorTransfers'].append(real_door(page, file, skies, active, issues))
                        back_to_title(page)
                if not args.dungeon or args.dungeon == 'hollowthrone':
                    boss = folder / 'mage.hollowthrone.chief.entry.json'
                    report['retreatAndClassSwitch'] = retreat_and_change_class(page, boss, skies, active, issues)
                    back_to_title(page)
                context.close()
                browser.close()
            if report['errors']:
                raise RuntimeError(str(report['errors'][:5]))
            report['finished'] = True
        except Exception as exc:
            report['failure'] = active['name'] + ' ' + repr(exc)
            raise
        finally:
            report['uniqueRooms'] = len({(c['dungeon'], c['room']) for c in report['cases'] if c['dungeon']})
            report['uniqueTowns'] = sorted({c['town'] for c in report['cases'] if c['scene'] == 'Town'})
            report['observedRegions'] = sorted({WORLD['dungeons'][c['dungeon']]['region'] for c in report['cases'] if c['scene'] == 'Dungeon'})
            report['observedPaintings'] = sorted({c['background']['closestSource'] for c in report['cases'] if c['scene'] == 'Dungeon'})
            save()
            server.shutdown()
            server.server_close()


if __name__ == '__main__':
    main()
