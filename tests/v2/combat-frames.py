"""从演武原始 WebM 提取连续帧或制作两版实录对照片。

python tests/v2/combat-frames.py /tmp/ashen-training
python tests/v2/combat-frames.py design/playtest/v21 --comparison
"""
import argparse
import json
import hashlib
import math
import tempfile
from fractions import Fraction
import subprocess
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont


def decode(video, width, height, filter_chain=''):
    filters = (filter_chain + ',' if filter_chain else '') + f'scale={width}:{height}'
    command = ['ffmpeg', '-v', 'error', '-threads', '1', '-i', str(video), '-vf', filters,
               '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1']
    raw = subprocess.check_output(command)
    return np.frombuffer(raw, dtype=np.uint8).reshape(-1, height, width, 3)


def labels(size):
    for name in ['/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc','/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf']:
        if Path(name).exists():
            return ImageFont.truetype(name, size)
    return ImageFont.load_default()


def measure_trace(trace):
    info = json.loads(trace.read_text())
    job = info['job']
    movie = trace.parent / (job + '-training.webm')
    fr = subprocess.check_output(['ffprobe', '-v', 'error', '-select_streams', 'v:0',
                                  '-show_entries', 'stream=avg_frame_rate', '-of', 'csv=p=0', str(movie)], text=True)
    numerator, denominator = map(int, fr.strip().split('/'))
    rate = numerator / denominator
    hud = decode(movie, 506, 56, 'crop=506:56:458:604')
    framecount=len(hud)
    segments = []
    for slot,skill in enumerate(info['skills']):
        # A click is visible when that slot's colored artwork darkens. Measure its own pixel columns, independently of the scene.
        cx=38+slot*74
        region=hud[:,5:49,cx-23:cx+23:2].astype(np.int16)
        color=(region.max(axis=3)-region.min(axis=3)).mean(axis=(1,2))
        opportunities=range(max(6,int((skill['keyWall']-1.5)*rate)),min(framecount-5,int((skill['keyWall']+1.7)*rate)))
        onset=max(opportunities,key=lambda j:float(color[j-6:j].mean()-color[j:j+5].mean()))
        baseline = color[onset-6:onset].mean()
        cooling = color[onset:onset+5].mean()
        restored = next((n for n in range(onset + 7, framecount - 2)
                         if min(color[n:n+3]) > cooling + .78 * (baseline - cooling)), framecount)
        brackets=skill['browserTimingIntervalsMs'];cd,hit=brackets['cooldown'],brackets['hit']
        delta=(sum(hit)-sum(cd))/2000
        hit_frame=onset+round(delta*rate)
        uncertainty=1000/rate+(hit[1]-hit[0]+cd[1]-cd[0])/2
        impact=next(e for e in skill['events'] if e['type']=='hit' and e.get('actorId')=='player')
        p=skill['before']['player'];scroll=max(0,min(240,p['x']-490))
        px=p['x']-scroll;tx=impact['targetX']-scroll
        w=max(450,min(960,abs(tx-px)+245));h=w*9/16
        x=max(0,min(1280-w,(px+tx)/2-w/2));y=max(0,min(720-h,(p['y']+impact['targetY'])/2-66-h/2))
        segments.append({'skill':skill['skill'],'first':max(0,hit_frame-2),'last':min(framecount-1,hit_frame+3),
                         'firstBrightHudFrame':restored,'onset':onset,'onsetPts':onset/rate,'crop1280':[round(x),round(y),round(w),round(h)],
                         'estimatedContactFrame':hit_frame,'clockUncertaintyMs':round(uncertainty,1),
                         'startSim':round(skill['start'],3),'hitSim':round(skill['firstHit'],3),'damage':skill['damage']})
    return info, movie, rate, framecount, segments


def render_contacts(trace):
    info, movie, rate, _, segments = measure_trace(trace)
    job = info['job']
    intervals=[(s['onset']-1,s['onset']+4) for s in segments]+[(s['first'],s['last']) for s in segments]
    ranges = '+'.join(f'between(n,{first},{last})' for first,last in intervals)
    selected = decode(movie,640,360,"select='"+ranges+"'")
    indices = sorted(set(i for first,last in intervals for i in range(first,last+1)))
    assert len(selected)==len(indices)
    frame_by_id = dict(zip(indices,selected))
    for panel in ('onset','contact'):
        sheet = Image.new('RGB',(6*320, len(segments)*218+42),'#142220')
        draw = ImageDraw.Draw(sheet)
        phase='技能格开始计时' if panel=='onset' else '按技能格及浏览器首伤观测定位'
        draw.text((8,4),('剑士' if job=='swordsman' else '法师')+' · '+phase+'　每行六个连续原始视频帧的局部　'+str(int(rate))+'帧／秒',font=labels(20),fill='#e7ddbe')
        for row,s in enumerate(segments):
            y=42+row*218
            name=next(e['text'] for e in info['skills'][row]['events'] if e.get('phase')=='start' and e.get('text'))
            first,last=(s['onset']-1,s['onset']+4) if panel=='onset' else (s['first'],s['last'])
            title=f"{name} · 第 {first}–{last} 帧　起势／首中 {s['startSim']:.3f}／{s['hitSim']:.3f} 秒　累计扣血 {s['damage']}"
            draw.text((8,y+4),title,font=labels(15),fill='#eadfc7')
            cx,cy,w,h=s['crop1280'];box=(round(cx/2),round(cy/2),round((cx+w)/2),round((cy+h)/2))
            for n,idx in enumerate(range(first,last+1)):
                frame=Image.fromarray(frame_by_id[idx]).crop(box).resize((320,180),Image.Resampling.LANCZOS)
                sheet.paste(frame,(n*320,y+30))
        suffix='-onset-frames.webp' if panel=='onset' else '-continuous-frames.webp'
        sheet.save(trace.parent / (job+suffix),quality=90)
    (trace.parent / 'frames.json').write_text(json.dumps({'source':movie.name,'fps':rate,'segments':segments},ensure_ascii=False,indent=2))
    print(job, len(segments), 'skills;', len(selected),'decoded consecutive frames')


# Pre-roll and tail limits are in source-video frames (25 fps). Both panels share the same
# focal scale and playback rate. Short casts use repeated original frames, never interpolation.
# (pre-roll, desired frames after onset, playback rate, minimum field width in source pixels)
CUTS = {
    'reed_wave':       (12, 85, Fraction(1),    750),
    'returning_wave':  (12, 88, Fraction(1),    820),
    'ashen_step':      (14, 38, Fraction(2, 5), 655),
    'swallow_blades':  (13, 40, Fraction(2, 5), 650),
    'star_cage':       (12, 97, Fraction(1),    800),
    'oath_wake':       (12, 98, Fraction(1),    960),
    'hearth_pillar':   (12, 85, Fraction(1),    680),
    'ice_spire':       (12, 88, Fraction(1),    720),
    'spark_chain':     (14, 38, Fraction(2, 5), 750),
    'winter_well':     (12, 97, Fraction(1),    800),
    'meridian':        (10, 36, Fraction(2, 5),1080),
    'falling_sun':     (12, 98, Fraction(1),    930),
}
FRAME_SIZE = (1600, 720)
PANEL_SIZE = (760, 450)
PANEL_X = (32, 808)
PANEL_TOP = 174
JOB_NAMES = {'swordsman': '剑士', 'mage': '法师'}
FONT_ROOT = Path('/usr/share/fonts/opentype/noto')


def face(size, *, serif=False, bold=False):
    family = 'Serif' if serif else 'Sans'
    weight = 'Bold' if bold else 'Regular'
    path = FONT_ROOT / f'Noto{family}CJK-{weight}.ttc'
    if path.is_file():
        return ImageFont.truetype(str(path), size, index=2)
    return labels(size)


def text_at(draw, xy, value, font, fill, anchor='lt'):
    draw.text(xy, value, font=font, fill=fill, anchor=anchor)


def new_layout(width, height):
    page = Image.new('RGB', (width, height), '#151b1a')
    draw = ImageDraw.Draw(page)
    draw.rectangle((0, 0, width, 5), fill='#ba9b65')
    return page, draw


def movie_layout(clip, number):
    width, height = FRAME_SIZE
    page, draw = new_layout(width, height)
    warm, cool, bright, dim = '#e0bd86', '#9fc9c2', '#f3ead6', '#bcc6bc'
    text_at(draw, (32, 25), '烬誓 · 无王之环', face(21, serif=True, bold=True), warm)
    text_at(draw, (1568, 27), f'演武场  ·  {number:02} / 12', face(18), dim, 'rt')
    draw.line((32, 57, 1568, 57), fill='#48524a')
    text_at(draw, (32, 70), clip['name'], face(46, serif=True, bold=True), bright)
    text_at(draw, (1568, 83), f"{JOB_NAMES[clip['job']]}　/　{clip['key']} 键", face(25), bright, 'rt')
    for x, color, version, title in zip(PANEL_X, (warm, cool), ('2.0', '2.1'), ('更新前', '更新后')):
        draw.rectangle((x, 135, x+4, 161), fill=color)
        text_at(draw, (x+14, 132), version, face(27, bold=True), color)
        text_at(draw, (x+73, 137), title, face(18), dim)
        draw.line((x, PANEL_TOP-1, x+PANEL_SIZE[0]-1, PANEL_TOP-1), fill='#69756a')
    draw.line((32, 644, 1568, 644), fill='#48524a')
    text_at(draw, (32, 662), '同招对齐', face(20, bold=True), bright)
    text_at(draw, (142, 665), '以技能格首次变暗为准', face(18), dim)
    speed = '原速' if clip['rate'] == 1 else f'{float(clip["rate"]):g}× 慢放'
    text_at(draw, (800, 663), speed, face(20, bold=True), cool, 'mt')
    text_at(draw, (1568, 665), '旧版未录音，对照片静音', face(18), dim, 'rt')
    return page


def file_sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def probe(path):
    command = ['ffprobe','-v','error','-show_entries',
               'stream=index,codec_type,codec_name,width,height,avg_frame_rate:format=duration',
               '-of','json',str(path)]
    return json.loads(subprocess.check_output(command))


def load_sources(folder):
    sources, lookup = {}, {}
    for side in ('before', 'after'):
        for job in JOB_NAMES:
            for pickup in (False, True):
                prefix = folder / 'comparison-sources' if pickup else folder
                trace = prefix / side / job / 'trace.json'
                info, movie, rate, count, measures = measure_trace(trace)
                assert info['scene'] == 'Training' and info['job'] == job and rate == 25
                assert info['errors'] == [] and info['badResponses'] == [] and info['diag']['info']['webgl']
                assert len(measures) == (2 if pickup else 6)
                key = f'{side}/{job}' + ('/uninterrupted-QE' if pickup else '/six-slots')
                meta = probe(movie)
                assert sum(stream['codec_type'] == 'audio' for stream in meta['streams']) == 0
                sources[key] = {'video': movie.relative_to(folder).as_posix(), 'videoSha256': file_sha(movie),
                                'trace': trace.relative_to(folder).as_posix(), 'traceSha256': file_sha(trace),
                                'scene': info['scene'], 'dataSet': info['dataSet'], 'browser': info['browser'],
                                'renderer': info['diag']['info'], 'videoInfo': meta, 'frameCount': count,
                                'capture': 'Q、E 单独连续实录，起手后等待至少3.2秒游戏时间' if pickup else '六招正式浏览器实录'}
                if pickup:
                    sources[key].update(manifestSha256=info['manifestSha256'],buildSha256=info['buildSha256'])
                for s, metric in zip(info['skills'], measures):
                    if pickup == (s['key'] in ('KeyQ','KeyE')):
                        lookup[side,job,s['skill']] = (key, s, metric, count)
    return sources, lookup


def framing(skill):
    player = skill['before']['player']
    hits = [event for event in skill['events'] if event['type']=='hit' and event.get('actorId')=='player']
    scroll = max(0, min(240, player['x']-490))
    x = [player['x']-scroll] + [h['targetX']-scroll for h in hits]
    y = [player['y']] + [h['targetY'] for h in hits]
    return min(x),max(x),(min(y)+max(y))/2


def centered_crop(center_x,center_y,width,height):
    return [max(0,min(1280-width,round(center_x-width/2))),
            max(0,min(720-height,round(center_y-height/2))),width,height]


def plan_clips(lookup):
    result=[]
    for skill,(pre,desired,rate,minimum_width) in CUTS.items():
        job='swordsman' if len(result)<6 else 'mage'
        pairs=[lookup[side,job,skill] for side in ('before','after')]
        fields=[framing(s) for _,s,_,_ in pairs]
        width=min(1216,2*math.ceil(max(minimum_width,max(end-start for start,end,_ in fields)+180)/2))
        height=2*round(width*PANEL_SIZE[1]/PANEL_SIZE[0]/2)
        # Stop both images two source frames before the earliest observed return to a bright slot,
        # so the last shot never borrows the next cast's reset or positioning.
        tail=min(desired,min(m['firstBrightHudFrame']-m['onset']-2 for _,_,m,_ in pairs))
        assert tail>=25
        s=pairs[0][1]
        name=next(e['text'] for e in s['events'] if e.get('phase')=='start' and e.get('text'))
        clip={'job':job,'skill':skill,'name':name,'key':s['key'][3:],'rate':rate,'pre':pre,'frames':pre+tail+1,'sides':[]}
        for (source,s,m,count),(left,right,ground_y) in zip(pairs,fields):
            ypos=ground_y-(115 if skill in ('falling_sun','oath_wake') else 82)
            crop=centered_crop((left+right)/2,ypos,width,height)
            # The bottom action bar starts near y=580. In the wide three-target beam shot,
            # retain the whole bar. Keep it outside all closer shots, including angled lanes.
            crop[1] = min(crop[1], 578 - height) if height <= 578 else 720 - height
            start,end=m['onset']-pre,m['onset']+tail+1
            assert 0<=start<=m['estimatedContactFrame']<end<=count
            clip['sides'].append({'source':source,'framesInclusive':[start,end-1],
                                  'ptsSecondsHalfOpen':[round(start/25,3),round(end/25,3)],
                                  'crop1280xywh':crop,'cooldownOnsetFrame':m['onset'],
                                  'estimatedFirstContactFrame':m['estimatedContactFrame'],
                                  'contactUncertaintyMs':m['clockUncertaintyMs'],
                                  'firstBrightHudFrameOrEnd':m['firstBrightHudFrame'],
                                  'skillKeyWallSeconds':round(s['keyWall'],4),
                                  'simulationSeconds':{'start':round(s['start'],4),'firstHit':round(s['firstHit'],4),'lastHit':round(s['lastHit'],4)},
                                  'castDamageInFullTrace':s['damage']})
        result.append(clip)
    return result


def window_frames(movie,start,count,crop,size):
    x,y,w,h=crop
    target_w,target_h=size
    vf=f'trim=start_frame={start}:end_frame={start+count},crop={w}:{h}:{x}:{y},scale={target_w}:{target_h}:flags=lanczos'
    command=['ffmpeg','-v','error','-threads','1','-i',str(movie),'-vf',vf,'-fps_mode','passthrough',
             '-frames:v',str(count),'-f','rawvideo','-pix_fmt','rgb24','pipe:1']
    raw=subprocess.check_output(command)
    frames=np.frombuffer(raw,dtype=np.uint8).reshape(-1,target_h,target_w,3)
    assert len(frames)==count,(movie,start,count,len(frames))
    return frames


def encode_comparison(folder,sources,clips,temp):
    width,height=FRAME_SIZE
    raw_file=temp/'comparison-video.mp4'
    cmd=['ffmpeg','-y','-v','error','-f','rawvideo','-pixel_format','rgb24','-video_size',f'{width}x{height}',
         '-framerate','25','-i','pipe:0','-an','-c:v','libx264','-threads','4','-preset','veryfast','-crf','18',
         '-vf','scale=out_color_matrix=bt709:out_range=tv,format=yuv420p','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709',str(raw_file)]
    total=0
    with subprocess.Popen(cmd,stdin=subprocess.PIPE) as encoder:
        for number,clip in enumerate(clips,1):
            page=np.ascontiguousarray(np.array(movie_layout(clip,number)))
            n=clip['frames']; rate=clip['rate']
            sides=[window_frames(folder/sources[s['source']]['video'],s['framesInclusive'][0],n,s['crop1280xywh'],PANEL_SIZE)
                   for s in clip['sides']]
            first=total
            for i in range(n):
                for x,side in zip(PANEL_X,sides):
                    page[PANEL_TOP:PANEL_TOP+PANEL_SIZE[1],x:x+PANEL_SIZE[0]]=side[i]
                repetitions=math.ceil((i+1)/rate)-math.ceil(i/rate)
                for _ in range(repetitions):
                    encoder.stdin.write(memoryview(page))
                total+=repetitions
            clip['outputFramesInclusive']=[first,total-1]
            clip['outputSecondsHalfOpen']=[round(first/25,3),round(total/25,3)]
            clip['alignedCooldownOutputFrame']=first+math.ceil(clip['pre']/rate)
            for side in clip['sides']:
                side['estimatedFirstContactOutputFrame']=first+math.ceil((side['estimatedFirstContactFrame']-side['framesInclusive'][0])/rate)
            print(f"{number:02} {clip['name']}  {first/25:.2f}–{total/25:.2f}s",flush=True)
        encoder.stdin.close()
        if encoder.wait():
            raise RuntimeError('H.264 encoding failed')
    metadata=[';FFMETADATA1','title=烬誓 · 无王之环｜十二招实录对照','comment=两版实录以技能格首帧变暗对齐。旧版未录音，对照片全片静音。']
    for c in clips:
        start,end=c['outputFramesInclusive']
        metadata.extend(['[CHAPTER]','TIMEBASE=1/25',f'START={start}',f'END={end+1}',f'title={JOB_NAMES[c["job"]]} · {c["name"]}'])
    chapters=temp/'chapters.ffmetadata';chapters.write_text('\n'.join(metadata)+'\n')
    output=folder/'comparison.mp4'
    subprocess.run(['ffmpeg','-y','-v','error','-i',str(raw_file),'-f','ffmetadata','-i',str(chapters),'-map','0:v:0',
                    '-map_metadata','1','-map_chapters','1','-c','copy','-an','-movflags','+faststart',str(output)],check=True)
    return total


def make_poster(folder,sources,clips):
    width,height=1600,1000
    page,draw=new_layout(width,height)
    warm,cool,bright,dim='#e0bd86','#9fc9c2','#f3ead6','#bbc4ba'
    text_at(draw,(32,27),'烬誓 · 无王之环',face(23,serif=True,bold=True),warm)
    text_at(draw,(1568,30),'演武场　/　剑士与法师',face(20),dim,'rt')
    draw.line((32,64,1568,64),fill='#49524a')
    text_at(draw,(32,79),'十二招实录对照',face(54,serif=True,bold=True),bright)
    for x,color,version,label in zip(PANEL_X,(warm,cool),('2.0','2.1'),('更新前','更新后')):
        draw.rectangle((x,164,x+4,196),fill=color)
        text_at(draw,(x+14,160),version,face(31,bold=True),color)
        text_at(draw,(x+86,168),label,face(21),dim)
    # Tight crops of two genuine recorded casts. Each column keeps its own observed source frame.
    poster_shots=[]
    for spell,offsets,top,bar in [('swallow_blades',(8,6),215,548),('spark_chain',(2,4),600,933)]:
        clip=next(c for c in clips if c['skill']==spell)
        rects=[]
        for side in clip['sides']:
            record=json.loads((folder/sources[side['source']]['trace']).read_text())
            s=next(item for item in record['skills'] if item['skill']==spell)
            player=s['before']['player']; scroll=max(0,min(240,player['x']-490))
            hits=[e for e in s['events'] if e['type']=='hit' and e.get('actorId')=='player']
            centres=[player['x']-scroll]+[h['targetX']-scroll for h in hits[:2]]
            ground=(player['y']+hits[0]['targetY'])/2
            rects.append((min(centres),max(centres),ground))
        cw=2*math.ceil(max(445 if spell=='swallow_blades' else 530,max(b-a for a,b,_ in rects)+138)/2)
        ch=2*round(cw*320/760/2)
        items=[]
        for index,(x,side,(a,b,ground),offset) in enumerate(zip(PANEL_X,clip['sides'],rects,offsets)):
            frame=side['cooldownOnsetFrame']+offset
            crop=centered_crop((a+b)/2,ground-67,cw,ch)
            pixels=window_frames(folder/sources[side['source']]['video'],frame,1,crop,(760,320))[0]
            page.paste(Image.fromarray(pixels),(x,top))
            draw.line((x,top-1,x+759,top-1),fill='#6a786b')
            items.append({'panel':'2.0' if index==0 else '2.1','source':side['source'],'frame':frame,
                          'seconds':round(frame/25,3),'crop1280xywh':crop})
        text_at(draw,(32,bar),JOB_NAMES[clip['job']],face(21,bold=True),cool)
        text_at(draw,(111,bar-1),clip['name'],face(24,serif=True,bold=True),bright)
        text_at(draw,(1568,bar+4),f"{clip['key']} 键",face(18),dim,'rt')
        poster_shots.append({'skill':spell,'shots':items})
    path=folder/'comparison-poster.webp'
    page.save(path,quality=92,method=6)
    return {'path':path.name,'sha256':file_sha(path),'size':[width,height],'selection':poster_shots}


def verify_video(folder,sources,clips,total):
    video=folder/'comparison.mp4'
    command=['ffprobe','-v','error','-show_entries',
             'stream=codec_type,codec_name,width,height,avg_frame_rate,nb_frames:format=duration:chapter=start_time,end_time:chapter_tags=title',
             '-of','json',str(video)]
    meta=json.loads(subprocess.check_output(command))
    streams=meta['streams'];v=next(s for s in streams if s['codec_type']=='video')
    assert sum(s['codec_type']=='video' for s in streams)==1 and all(s['codec_type']!='audio' for s in streams)
    assert [v['width'],v['height']]==list(FRAME_SIZE) and v['codec_name']=='h264' and v['avg_frame_rate']=='25/1'
    assert int(v['nb_frames'])==total and abs(float(meta['format']['duration'])-total/25)<1e-6
    assert len(meta['chapters'])==len(clips)==12
    checks=[]
    # Compare the actual packed MP4 against separately decoded source crops, averaging 4×4 pixels
    # so H.264 chroma subsampling does not dominate the copy check.
    for c,chapter in zip(clips,meta['chapters']):
        assert [float(chapter[k]) for k in ('start_time','end_time')]==c['outputSecondsHalfOpen']
        assert chapter['tags']['title']==f"{JOB_NAMES[c['job']]} · {c['name']}"
        frame=c['alignedCooldownOutputFrame']
        output=window_frames(video,frame,1,[0,0,*FRAME_SIZE],FRAME_SIZE)[0]
        errors=[]
        for x,s in zip(PANEL_X,c['sides']):
            original=window_frames(folder/sources[s['source']]['video'],s['cooldownOnsetFrame'],1,s['crop1280xywh'],PANEL_SIZE)[0]
            left=Image.fromarray(original).resize((190,112),Image.Resampling.BOX)
            right=Image.fromarray(output[PANEL_TOP:PANEL_TOP+PANEL_SIZE[1],x:x+PANEL_SIZE[0]]).resize((190,112),Image.Resampling.BOX)
            mae=float(np.abs(np.asarray(left).astype(np.int16)-np.asarray(right).astype(np.int16)).mean())
            assert mae<4.5,(c['skill'],s['source'],mae)
            errors.append(round(mae,3))
        checks.append({'skill':c['skill'],'outputFrame':frame,'meanRgbError8bitAfter4xReduction':errors})
    return {'videoTracks':1,'audioTracks':0,'chapterCount':len(meta['chapters']),'frameCount':total,
            'verifiedReference':'每章技能格首暗对应的两块输出画面与各自原片独立裁切后核对。误差为缩小四倍后的RGB平均绝对差。',
            'checks':checks}


def publish_index(folder,sources,clips,total,poster,qa):
    separate_audio=[]
    for job in JOB_NAMES:
        trace=json.loads((folder/'after'/job/'trace.json').read_text())
        for n,capture in enumerate(trace['diag'].get('audioCapture',[])):
            path=folder/'after'/job/f'{job}-audio-{n}.webm'
            separate_audio.append({'job':job,'belongsToSource':f'after/{job}/six-slots',
                                   'audio':path.relative_to(folder).as_posix(),'sha256':file_sha(path),
                                   'capture':capture,'mediaInfo':probe(path)})
    assert len(separate_audio)==2
    chapters=[]
    for n,c in enumerate(clips,1):
        rate=c['rate']
        chapters.append({'chapter':n,'job':c['job'],'skill':c['skill'],'displayName':c['name'],'key':c['key'],
                         'outputFramesInclusive':c['outputFramesInclusive'],'outputSecondsHalfOpen':c['outputSecondsHalfOpen'],
                         'alignedCooldownOutputFrame':c['alignedCooldownOutputFrame'],'sourceFramesPerOutputFrame':str(rate),
                         'before':c['sides'][0],'after':c['sides'][1]})
    path=folder/'comparison.mp4'
    report={'version':'2.0 vs 2.1','video':path.name,'videoSha256':file_sha(path),'renderSize':list(FRAME_SIZE),
            'fps':25,'durationSeconds':round(total/25,3),'sourceTimebase':'源视频/成片帧号从0起，区间含两端。时间区间以结束帧的下一帧为右端。',
            'alignment':'两版独立进入公开演武场，施放同一职业同一快捷键。按技能图标首次变暗的源视频帧对齐。首伤由浏览器冷却与命中时间窗估算，误差见每侧记录。',
            'editing':'每章两侧同步播放各自的一个连续片段，采用相同的源像素缩放。框选位置按实际玩家与命中目标调整。原速段一帧对一帧，0.4倍段按原顺序每帧连续保留两到三帧，无插帧。结束点早于两侧可见快捷栏重新亮起，或源视频结尾。',
            'pickups':'六招原片在E施放期间同步验收了背包暂停，部分Q在余效尚在时重置演武。两版的Q和E取自额外的同职业公开演武连续录制。2.0使用保存的旧构建与初始资源清单，2.1使用生产构建，其余八招取自原六招实录。',
            'audio':'2.0原片未采集音轨，对照片全片静音。2.1两条实际WebAudio录音属于各职业的六招原始场次。Q、E补录来自另外的游戏场次。',
            'panelOrder':['2.0 更新前','2.1 更新后'],'panelBoundsXYWH':[[x,PANEL_TOP,*PANEL_SIZE] for x in PANEL_X],
            'sourcePathsRelativeTo':'design/playtest/v21','sources':sources,'separateAfterAudio':separate_audio,
            'chapters':chapters,'poster':poster,'validation':qa}
    (folder/'comparison-index.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
    return report


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output',type=Path,help='六招证据目录，或 --comparison 所需的 before/after 所在目录。')
    parser.add_argument('--comparison',action='store_true',help='用两版演武实录生成十二招双栏影片、海报及逐帧索引。')
    args=parser.parse_args()
    if args.comparison:
        folder=args.output.resolve()
        sources,lookup=load_sources(folder)
        clips=plan_clips(lookup)
        with tempfile.TemporaryDirectory(prefix='ashen-comparison-') as directory:
            total=encode_comparison(folder,sources,clips,Path(directory))
        poster=make_poster(folder,sources,clips)
        qa=verify_video(folder,sources,clips,total)
        publish_index(folder,sources,clips,total,poster,qa)
    else:
        for trace in sorted(args.output.glob('*/trace.json')):
            render_contacts(trace)


if __name__=='__main__':
    main()
