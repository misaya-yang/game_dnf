"""Exercise the native Phaser preview in Chromium. pip install playwright before use."""
from argparse import ArgumentParser
from pathlib import Path
from urllib.request import urlopen
from PIL import Image, ImageChops
from io import BytesIO
import base64
import json
import os
import socket
import subprocess
import time
from playwright.sync_api import sync_playwright

root=Path(__file__).resolve().parents[1]
ap=ArgumentParser()
ap.add_argument('--chromium',default=os.environ.get('CHROME_BIN'),help='Chrome/Chromium/headless-shell executable')
ap.add_argument('--url',help='Existing Vite development URL, otherwise start a local Vite server')
ap.add_argument('--output',type=Path,help='Write screenshots and a JSON report here')
args=ap.parse_args()
if args.output:args.output.mkdir(exist_ok=True,parents=True)
server=None
base=args.url
if not base:
    with socket.socket() as sock:
        sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
    base=f'http://127.0.0.1:{port}'
    server=subprocess.Popen(['node',str(root/'node_modules/vite/bin/vite.js'),'--host','127.0.0.1','--port',str(port),'--strictPort'],cwd=root,stdout=subprocess.DEVNULL)
try:
    for attempt in range(150):
        try:
            with urlopen(base+'/animation-preview.html',timeout=.5):break
        except OSError:time.sleep(.12)
    with sync_playwright() as play:
        browser=play.chromium.launch(executable_path=args.chromium,args=['--no-sandbox','--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required'])
        page=browser.new_page(viewport={'width':1150,'height':790})
        errors=[];failed=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.on('response',lambda r:failed.append((r.status,r.url)) if r.status>=400 else None)
        page.goto(base+'/animation-preview.html')
        page.wait_for_function('window.ashenMotionPreview && document.body.dataset.renderer',timeout=120000)
        page.click('#play');page.check('#anchors')
        poses=[('swordsman','run'),('swordsman','attack_01'),('swordsman','attack_06'),('swordsman','heavy'),
               ('swordsman','air_02'),('swordsman','plunge'),('swordsman','down'),('swordsman','getup'),('swordsman','skill_rush'),('swordsman','skill_awaken'),
               ('mage','run'),('mage','land'),('mage','down'),('mage','getup'),('mage','beam'),('mage','iceburst'),('mage','meteor'),
               ('rootwarden','attack'),('rootwarden','slam'),('rootwarden','charge'),('rootwarden','nova'),
               ('melee','attack'),('ranged','attack'),('shield','attack'),('charger','walk'),
               ('toll_sawyer','cast'),('rootnode','down'),('bellsaint','cast')]
        found=[]
        for actor,clip in poses:
            page.select_option('#actor',actor)
            page.select_option('#clip',clip)
            page.wait_for_function('document.body.dataset.sheet && ashenMotionPreview.body.visible')
            count=int(page.locator('#scrub').get_attribute('max'))+1
            indices=[]
            for frame in range(count):
                page.locator('#scrub').evaluate('(el,i)=>{el.value=i;el.dispatchEvent(new Event("input"))}',frame)
                page.evaluate('()=>new Promise(r=>requestAnimationFrame(r))')
                indices.append(page.evaluate('Number(ashenMotionPreview.body.frame.name)'))
                if args.output and (count<=6 or frame in (0,count//3,2*count//3,count-1)):
                    page.locator('#stage canvas').screenshot(path=args.output/f'{actor}-{clip}-{frame}.jpg',type='jpeg',quality=86)
            assert len(set(indices))==count, f'{actor}/{clip} has an unreachable or repeated frame'
            found.append({'actor':actor,'clip':clip,'length':count,'sampled':indices})
        result=page.evaluate("""async()=>{
            const sc=window.ashenMotionPreview;
            const [{CombatEffects},{Soundscape},{ActorView,actorGeometry},{actorBase},{groundChain,airChain,forms},
                   {bladeSample,bladeKeys,swordMoveClips,releaseSocket},{mageMoveClips}]
                =await Promise.all(['vfx/CombatEffects','audio/Soundscape','animation/ActorView','combat/model','combat/motions',
                    'animation/weaponGeometry','animation/mageRig'].map(s=>import('/src/game/'+s+'.ts')));
            await sc.selectRigs(['swordsman','mage','frostking']);
            const options={effects:true,reducedFlash:false,reducedShake:false,muted:false};
            sc.body.visible=sc.guide.visible=false;
            const originalChildren=sc.children.length;
            const p=actorBase('test-hero',230,350),e=actorBase('test-foe',700,355);
            Object.assign(p,{team:'player',classId:'swordsman',visualId:'swordsman',pose:'attack',dir:1,hp:100,maxHp:100});
            Object.assign(e,{team:'enemy',boss:true,dir:-1,visualId:'frostking',pose:'windup',target:{x:340,y:350},
                action:{id:'test-tell',kind:'beam',phase:'startup',elapsed:.5,startup:.9,active:.28,recovery:.62}});
            const hero=new ActorView(sc,p),foe=new ActorView(sc,e),fx=new CombatEffects(sc,options),sound=new Soundscape(sc);
            const actualPixels=new Map(),turns=new Map(),misses=[];
            let maxTipError=0,maxGripInkDistance=0,maxTipInkDistance=0,checks=0,pixelChecks=0,maxEmitError=0;
            // Invert the real sprite's Phaser flip, position, frame rectangle and scale, then read the PNG pixels.
            // This independent observation detects a wrong atlas, frame, origin, mirror or baked elevation.
            function inkDistance(sprite,world){
                const fr=sprite.frame,key=sprite.texture.key+'/'+fr.name;
                let rgba=actualPixels.get(key);
                if(!rgba){
                  const c=document.createElement('canvas');c.width=fr.cutWidth;c.height=fr.cutHeight;
                  const ctx=c.getContext('2d',{willReadFrequently:true});
                  ctx.drawImage(fr.source.image,fr.cutX,fr.cutY,fr.cutWidth,fr.cutHeight,0,0,fr.cutWidth,fr.cutHeight);
                  rgba=ctx.getImageData(0,0,c.width,c.height).data;actualPixels.set(key,rgba);
                }
                const x=sprite.flipX?fr.realWidth-sprite.displayOriginX-(world.x-sprite.x)/sprite.scaleX:
                      sprite.displayOriginX+(world.x-sprite.x)/sprite.scaleX;
                const y=sprite.displayOriginY+(world.y-sprite.y)/sprite.scaleY;
                let distance=99;
                for(let iy=Math.max(0,Math.floor(y-11));iy<=Math.min(fr.cutHeight-1,Math.ceil(y+11));iy++)
                  for(let ix=Math.max(0,Math.floor(x-11));ix<=Math.min(fr.cutWidth-1,Math.ceil(x+11));ix++)
                    if(rgba[(iy*fr.cutWidth+ix)*4+3]>=40)distance=Math.min(distance,Math.hypot(ix+.5-x,iy+.5-y));
                return distance;
            }
            function inspect(){
                const g=actorGeometry(sc,p.uid),grip=inkDistance(hero.sprite,g.hand),tip=inkDistance(hero.sprite,g.tip);
                maxGripInkDistance=Math.max(maxGripInkDistance,grip);maxTipInkDistance=Math.max(maxTipInkDistance,tip);pixelChecks++;
                if(grip>3||tip>4)misses.push({key:g.texture,frame:g.frame,grip,tip});
                if(!hero.sprite.texture.key.startsWith(p.classId==='mage'?'actor:mage:':'actor:hero_sword:'))throw Error('角色身体来源错误');
                if(sc.children.getByName('weapon:'+p.uid))throw Error('画中武器与外挂武器重复');
                return g;
            }
            const phases=['startup','active','recovery'];
            const handMoves=new Set([...groundChain,...airChain,...Object.values(forms)].map(m=>m.id).concat(['riposte','moon_thrust','sky_break','cinder_slash','ashen_step']));
            for(const id of Object.keys(swordMoveClips)){
              for(const face of [-1,1]){
                p.dir=face;p.z=/^air_|crosswind|plunge|grave_dive|sword_comet/.test(id)?84:0;
                for(const phase of phases){
                  const fractions=phase==='active'&&handMoves.has(id)?[...new Set([0,.13,.44,.72,.96,...bladeKeys(id).filter(x=>x<1).map(x=>x+.000001)])]:[0,.37,.82,.99];
                  for(const t of fractions){
                    const shift=phase==='startup'?0:phase==='active'?.12:.31,duration=phase==='startup'?.12:phase==='active'?.19:.22;
                    p.pose=id==='sword_charge'?'charge':'attack';p.charge=t;
                    p.action={id,dir:face,kind:'attack',name:id,phase,elapsed:shift+t*duration,duration:.53,startup:.12,active:.19,recovery:.22,hit:false,progress:0};
                    hero.sync(p,1/60);const g=inspect();
                    if(phase==='active'&&handMoves.has(id)){
                      const actualFraction=(p.action.elapsed-p.action.startup)/p.action.active;
                      const b=bladeSample(id,actualFraction);
                      maxTipError=Math.max(maxTipError,Math.hypot(g.tip.x-p.x-face*b.tipX,g.tip.y-p.y+p.z+b.tipZ));
                      (turns.get(id)||turns.set(id,new Set()).get(id)).add(g.texture+'/'+g.frame);checks++;
                    }
                  }
                }
              }
            }
            p.classId='mage';p.visualId='mage';p.z=0;p.pose='cast';
            for(const id of Object.keys(mageMoveClips))for(const face of [-1,1]){
              p.dir=face;p.action={id,dir:face,kind:'cast',phase:'active',elapsed:.16,startup:.16,active:.13,recovery:.22};
              hero.sync(p,1/60);const g=inspect();
              if(id!=='mage_charge'){
                const expected=releaseSocket(id);
                maxEmitError=Math.max(maxEmitError,Math.hypot(g.emit.x-p.x-face*expected.x,g.emit.y-p.y+expected.z));
              }
            }
            Object.assign(p,{dir:1,action:{id:'mage_prism',dir:1,kind:'cast',phase:'active',elapsed:.16,startup:.16,active:.36,recovery:.25}});
            hero.sync(p,1/60);
            const area=(id,kind,team,x,y,r,w,d,extra={})=>({id,kind,team,owner:team==='player'?p.uid:e.uid,x,y,radius:r,width:w,depth:d,element:'arcane',dir:team==='player'?1:-1,life:.6,duration:1,delay:team==='player'?0:.20,active:team==='player',progress:.34,color:'#deb483',...extra});
            const frame={time:.4,player:p,enemies:[e],zones:[area(1,'beam','player',235,350,0,510,24,{originZ:91,targetX:705,targetY:350}),
                area(2,'ritual-line','enemy',855,355,200,450,26,{targetX:435,targetY:318}),area(3,'ritual-safe','enemy',590,399,53,108,19,{safe:true}),
                area(4,'field','player',420,370,84,170,38,{element:'sword'})],projectiles:[]};
            fx.sync(frame,1/60);
            const events=[{id:1,type:'hit',time:.44,x:689,y:355,z:72,element:'lightning',heavy:true,data:{targetVisual:'frostking'}},
              {id:2,type:'action',time:.44,x:485,y:365,z:0,phase:'formation'}];
            fx.consume(events);sound.consume(events,options);sound.setRegion('frostpeak',true);sound.update(.4);
            frame.time+=1/60;fx.sync(frame,1/60);window.motionCheck={sc,fx,sound,frame,hero,foe,options,originalChildren};
            return {backend:document.body.dataset.renderer,shader:fx.beam.type,emitter:fx.emit.type,audio:sc.sound.context.state,
                audioOutputs:sound.bus.numberOfOutputs,heroClip:hero.currentClip,bossClip:foe.currentClip,tipChecks:checks,maxTipError,pixelChecks,maxGripInkDistance,maxTipInkDistance,maxEmitError,
                inkMisses:misses.slice(0,60),activePoses:Object.fromEntries([...turns].map(([k,v])=>[k,v.size])),
                props:['cage','desk','banner','wheel'].filter(id=>sc.textures.exists('prop:'+id))};
        }""")
        page.evaluate('()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
        stage=page.locator('#stage canvas')
        beam_on=stage.screenshot()
        if args.output:(args.output/'beam-warning.png').write_bytes(beam_on)
        page.evaluate('()=>window.motionCheck.fx.beam.setVisible(false)')
        page.evaluate('()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
        beam_off=stage.screenshot()
        difference=ImageChops.difference(Image.open(BytesIO(beam_on)).convert('RGB'),Image.open(BytesIO(beam_off)).convert('RGB'))
        result['beamChangedPixels']=sum(difference.convert('L').histogram()[9:])
        assert result['beamChangedPixels']>100,'Shader produced no visible pixel change'
        if args.output:(args.output/'beam-off.png').write_bytes(beam_off)
        if args.output:
            sample=page.evaluate("""async()=>{
              const {sc,sound,options}=window.motionCheck,ctx=sc.sound.context;
              if(!window.MediaRecorder||!MediaRecorder.isTypeSupported('audio/webm;codecs=opus'))return {supported:false};
              const sink=ctx.createMediaStreamDestination(),analyser=ctx.createAnalyser();
              sound.bus.connect(sink);sound.bus.connect(analyser);analyser.fftSize=512;
              const bins=new Float32Array(512);let peak=0;
              const timer=setInterval(()=>{analyser.getFloatTimeDomainData(bins);for(const x of bins)peak=Math.max(peak,Math.abs(x));},12);
              const rec=new MediaRecorder(sink.stream,{mimeType:'audio/webm;codecs=opus'}),parts=[];
              rec.ondataavailable=e=>parts.push(e.data);
              const complete=new Promise(r=>rec.onstop=r);rec.start();
              const wait=t=>new Promise(r=>setTimeout(r,t));
              const list=[['hit','sword','shield'],['hit','sword','rootwarden'],['hit','sword','charger'],
                 ['projectile','fire',''],['projectile','frost',''],['parry','sword','']];
              for(const [i,[type,element,visual]] of list.entries()){
                sound.consume([{type,element,id:i+10,time:5+i,phase:type==='projectile'?'release':undefined,
                    data:{targetVisual:visual},heavy:i===1}],options);await wait(230);
              }
              await wait(290);rec.stop();await complete;clearInterval(timer);
              sound.bus.disconnect(sink);sound.bus.disconnect(analyser);sink.stream.getTracks().forEach(t=>t.stop());
              const blob=new Blob(parts,{type:'audio/webm'});
              const reader=new FileReader(),data=await new Promise(resolve=>{reader.onload=()=>resolve(reader.result);reader.readAsDataURL(blob);});
              return {supported:true,measuredPeak:peak,data,bytes:blob.size};
            }""")
            if sample['supported']:
                (args.output/'material-sounds.webm').write_bytes(base64.b64decode(sample.pop('data').split(',')[1]))
                assert sample['measuredPeak']>.001 and sample['bytes']>500
            result['audioClip']=sample
        result['cleanup']=page.evaluate("""()=>{
            const {sc,fx,sound,frame,hero,foe,options}=window.motionCheck,gl=sc.game.renderer;
            const quad=fx.quad,buffer=quad.vertexBufferLayout.buffer,vaos=Object.values(quad.programManager.programs).map(p=>p.vao);
            const before=sc.children.length;
            for(let i=0;i<90;i++){frame.time+=1/60;fx.sync({...frame,zones:[]},1/60);}
            fx.configure({...options,effects:false,reducedFlash:true,reducedShake:true});fx.sync(frame,0);
            const warning=fx.warning.commandBuffer.length;
            fx.destroy();hero.destroy();foe.destroy();sound.destroy();
            return {before,after:sc.children.length,original:window.motionCheck.originalChildren,warningWithoutFriendlyEffects:warning,freedVertex:!gl.glBufferWrappers.includes(buffer),
                freedVAOs:vaos.length>0&&vaos.every(v=>!gl.glVAOWrappers.includes(v))};}""")
        result['overlapAndFoeArt']=page.evaluate("""async()=>{
          const sc=window.ashenMotionPreview;
          const [{ActorView,actorGeometry},{actorBase},{foeReleaseSocket}]=await Promise.all([
            import('/src/game/animation/ActorView.ts'),import('/src/game/combat/model.ts'),import('/src/game/animation/foeRig.ts')]);
          await sc.selectRigs(['swordsman','shield','rootwarden','ranged']);sc.body.visible=false;sc.guide.clear();
          const p=Object.assign(actorBase('occlusion-player',420,350),{team:'player',classId:'swordsman',pose:'idle'});
          const e=Object.assign(actorBase('occlusion-shield',420,353),{definitionId:'rootguard',visualId:'shield',dir:-1});
          const hero=new ActorView(sc,p),foe=new ActorView(sc,e);
          function alpha(x,y){
            Object.assign(e,{x,y});for(let i=0;i<26;i++)foe.sync(e,1/60,p);return foe.sprite.alpha;
          }
          const overlap=alpha(420,353),behind=alpha(420,345),clearCorner=alpha(535,356);
          Object.assign(e,{visualId:'rootwarden',definitionId:'rootwarden',boss:true,pose:'windup',hitFlash:.17,
            action:{id:'rootwarden-0',name:'断木横扫',kind:'melee',phase:'startup',elapsed:.69,startup:1.05,active:.15,recovery:.83,dir:-1}});
          foe.sync(e,1/60,p);const armoredTell=foe.sprite.texture.key;
          const bossOverlap=alpha(420,353),bossBehind=alpha(420,345);
          Object.assign(e,{definitionId:'cinderbow',visualId:'ranged',boss:false,hitFlash:0,pose:'attack',
            action:{id:'cinderbow-0',name:'瞄射',kind:'bolt',phase:'active',elapsed:.95,startup:.95,active:.15,recovery:.72,dir:-1}});
          foe.sync(e,1/60,p);
          const g=actorGeometry(sc,e.uid),muzzle=foeReleaseSocket(e);
          const muzzleError=Math.hypot(g.emit.x-(e.x-muzzle.x),g.emit.y-(e.y-e.z-muzzle.z));
          const bowTexture=foe.sprite.texture.key;
          hero.destroy();foe.destroy();
          await sc.selectRigs(['swordsman']);
          return {overlap,behind,clearCorner,bossOverlap,bossBehind,armoredTell,bowTexture,muzzleError,
            released:['shield','rootwarden','ranged'].every(r=>!sc.textures.getTextureKeys().some(k=>k.startsWith('actor:'+r+':'))),
            releasedAnimations:!sc.anims.exists('actor:ranged:attack/attack')};
        }""")
        check=result['overlapAndFoeArt']
        assert .46<=check['overlap']<=.48 and check['behind']>.99 and check['clearCorner']>.99, check
        assert .30<=check['bossOverlap']<=.34 and check['bossBehind']>.99, check
        assert check['armoredTell']=='actor:rootwarden:attack' and check['bowTexture']=='actor:ranged:attack',check
        assert check['muzzleError']<.001 and check['released'] and check['releasedAnimations'],check
        result['terminalAndRecovery']=page.evaluate("""async()=>{
          const sc=window.ashenMotionPreview;
          const [{ActorView},{actorBase}]=await Promise.all([import('/src/game/animation/ActorView.ts'),import('/src/game/combat/model.ts')]);
          await sc.selectRigs(['swordsman','mage','rootwarden']);
          const output={};
          for(const job of ['swordsman','mage']){
            const p=Object.assign(actorBase('recover-'+job,430,350),{team:'player',classId:job,visualId:job,dead:false,pose:'rise'});
            const view=new ActorView(sc,p),rise=[];
            for(let step=0;step<8;step++){
              p.poseTime=step/60;p.statuses.stand=.13-p.poseTime;view.sync(p,1/60);rise.push(Number(view.sprite.frame.name));
            }
            Object.assign(p,{dead:true,pose:'dead',poseTime:0,action:null});
            const fall=[];for(let tick=0;tick<=43;tick++){view.sync(p,0,p,tick/60);fall.push(Number(view.sprite.frame.name));}
            const id=job==='swordsman'?'ground_1':'mage_spark',s={id,dir:1,name:id,kind:'light',phase:'active',elapsed:.08,startup:.07,active:.08,recovery:.16,duration:.31,hit:true,progress:.08/.31};
            Object.assign(p,{dead:false,pose:'attack',poseTime:.08,action:s});
            view.sync(p,0,p,.10);const recovery=view.sprite.texture.key;
            view.sync(p,0,p,.50);const settled=view.sprite.texture.key,unmutated=s.elapsed===.08&&p.poseTime===.08&&p.action===s;
            output[job]={rise,fall,recovery,settled,unmutated};view.destroy();
          }
          const e=Object.assign(actorBase('ended-chief',450,360),{definitionId:'rootwarden',visualId:'rootwarden',boss:true,dead:true,pose:'dead',poseTime:0});
          const view=new ActorView(sc,e),fall=[];for(let tick=0;tick<=43;tick++){view.sync(e,0,undefined,tick/60);fall.push(Number(view.sprite.frame.name));}
          const key=view.sprite.texture.key;view.destroy();return {...output,boss:{fall,key}};
        }""")
        for job,artist in [('swordsman','hero_sword'),('mage','mage')]:
            row=result['terminalAndRecovery'][job]
            expected=set(range(4 if job=='swordsman' else 3))
            assert set(row['rise'])==expected and set(row['fall'])==expected and row['settled']==f'actor:{artist}:idle' and row['unmutated'],row
        assert result['terminalAndRecovery']['boss']['key']=='actor:rootwarden:down' and len(set(result['terminalAndRecovery']['boss']['fall']))>=3
        result['allDeliveredSheets']=page.evaluate("""async()=>{
          const sc=window.ashenMotionPreview,{rigSheets}=await import('/src/game/animation/rigSheets.ts');
          const canvas=document.createElement('canvas');canvas.width=17;canvas.height=17;
          const ctx=canvas.getContext('2d',{willReadFrequently:true}),report={};
          function ink(frame,point){
            const x=Math.round(point[0])-8,y=Math.round(point[1])-8;
            ctx.clearRect(0,0,17,17);
            ctx.drawImage(frame.source.image,frame.cutX+x,frame.cutY+y,17,17,0,0,17,17);
            const rgba=ctx.getImageData(0,0,17,17).data;
            let d=99;
            for(let i=0;i<289;i++)if(rgba[i*4+3]>=40)d=Math.min(d,Math.hypot(x+i%17+.5-point[0],y+Math.floor(i/17)+.5-point[1]));
            return d;
          }
          for(const [role,actions] of Object.entries(rigSheets)){
            await sc.selectRigs([role]);let frames=0,grip=0,tip=0;const misses=[];
            for(const [id,data] of Object.entries(actions)){
              if(!sc.textures.exists(data.key))throw Error('Missing PNG '+data.key);
              const texture=sc.textures.get(data.key);
              for(const [i,f] of data.frames.entries()){
                const frame=texture.get(i);if(Number(frame.name)!==i)throw Error('Missing frame '+data.key+'/'+i);
                frames++;const gd=ink(frame,f.hand),td=ink(frame,f.tip);grip=Math.max(grip,gd);tip=Math.max(tip,td);
                if(gd>4||td>4)misses.push({id,i,grip:gd,tip:td});
              }
            }
            report[role]={sheets:Object.keys(actions).length,frames,maxGripSourcePixels:grip,maxTipSourcePixels:tip,misses};
          }
          return report;
        }""")
        assert len(result['allDeliveredSheets'])==9 and not any(r['misses'] for r in result['allDeliveredSheets'].values()),result['allDeliveredSheets']
        result.update(captures=found,errors=errors,failedRequests=failed)
        assert result['backend']=='WebGL' and result['shader']=='Shader' and result['audio']=='running'
        assert result['tipChecks']>=96 and result['maxTipError']<.001 and result['maxEmitError']<.001
        assert min(result['activePoses'].values())>=2, result['activePoses']
        assert result['pixelChecks']>600 and not result['inkMisses'], result['inkMisses']
        assert result['cleanup']['freedVertex'] and result['cleanup']['freedVAOs'] and result['cleanup']['after']==result['cleanup']['original']
        assert result['cleanup']['warningWithoutFriendlyEffects']>0 and len(result['props'])==4
        assert not errors and not failed,(errors,failed)
        print(json.dumps(result,ensure_ascii=False,indent=2))
        if args.output:(args.output/'preview-check.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n')
        browser.close()
finally:
    if server:
        server.terminate();server.wait(timeout=10)
