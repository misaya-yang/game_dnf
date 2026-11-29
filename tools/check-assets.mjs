import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const file = name => readFileSync(resolve(root, name));
const json = name => JSON.parse(file(name));
const sha = raw => createHash('sha256').update(raw).digest('hex');
const manifestName = 'assets/manifest-v2.json';
const foeMeta = 'src/game/animation/motion-data.json';
const trimRoot = 'assets/sprites_v2/hero_sword/trim-v1/';
const trimIndex = trimRoot+'index.json';

function dimensions(buffer, fileName) {
  if (buffer.subarray(0,4).toString('hex') === '89504e47') {
    return [buffer.readUInt32BE(16), buffer.readUInt32BE(20)];
  }
  if (buffer.toString('ascii',8,12) === 'WEBP') {
    for (let pos=12; pos+8<buffer.length;) {
      const kind=buffer.toString('ascii',pos,pos+4), length=buffer.readUInt32LE(pos+4), at=pos+8;
      if(kind==='VP8X')return [buffer.readUIntLE(at+4,3)+1,buffer.readUIntLE(at+7,3)+1];
      if(kind==='VP8L'){
        const bits=buffer.readUInt32LE(at+1);
        return [(bits&16383)+1,((bits>>>14)&16383)+1];
      }
      if(kind==='VP8 ')return [buffer.readUInt16LE(at+6)&16383,buffer.readUInt16LE(at+8)&16383];
      pos=at+length+(length%2);
    }
  }
  throw new Error('无法读取 PNG/WebP 尺寸 '+fileName);
}

function inspectAtlas(entry, data, slots) {
  const [w,h,ax,ay,height]=data.layout;
  assert(w>0&&h>0&&ax>=0&&ax<=w&&ay>=0&&ay<=h&&height>0,entry.key+' 脚点无效');
  assert.equal(entry.width%w,0,entry.key+' 图集列有裁切');
  assert.equal(entry.height%h,0,entry.key+' 图集行有裁切');
  assert(entry.width/w*entry.height/h>=slots,entry.key+' 图集容量不足');
  assert(entry.width<=4096&&entry.height<=4096,entry.key+' 超出4096纹理边界');
  assert.equal(data.grips.length,slots,entry.key+' 每帧需要握点');
  const length=entry.key.startsWith('hero:knight')?3:4;
  assert(data.grips.every(g=>g.length===length&&g.every(Number.isFinite)),entry.key+' 握点或剑角无效');
  if(data.tips){
    assert.equal(data.tips.length,slots,entry.key+' 剑尖轨迹缺帧');
    assert(data.tips.every(g=>g.length===2&&g.every(Number.isFinite)),entry.key+' 剑尖坐标无效');
  }
  entry.frameWidth=w;entry.frameHeight=h;entry.frames=slots;
}

function inventory(){
  const spriteRoot='assets/sprites_v2';
  const supplements=readdirSync(resolve(root,spriteRoot),{withFileTypes:true}).filter(d=>d.isDirectory())
    .map(d=>spriteRoot+'/'+d.name+'/supplement-v21.json').filter(p=>existsSync(resolve(root,p))).sort();
  const swordSource=spriteRoot+'/hero_sword/manifest.json';
  const sourceFiles=[foeMeta,'src/game/animation/sword-sockets.json',swordSource,...supplements];
  if(existsSync(resolve(root,trimIndex)))sourceFiles.push(trimIndex);
  const manifest={version:2,release:'2.1',animationSources:sourceFiles.map(path=>({path,sha256:sha(file(path))})),files:[]};
  const ids=new Set(),paths=new Set();
  const add=(consumer,key,path,kind='image')=>{
    assert(!ids.has(key)&&!paths.has(path),'重复资源 '+key);
    ids.add(key);paths.add(path);
    const raw=file(path);assert(raw.length>0,key+' 资源为空');
    const entry={key,path,consumer,kind,bytes:raw.length,sha256:sha(raw)};
    if(kind!=='font'&&kind!=='audio'){[entry.width,entry.height]=dimensions(raw,path);}
    manifest.files.push(entry);return entry;
  };
  const scalar=(key,path)=>add('phaser',key,'assets/'+path);
  const regions=['sanctuary','ashwood','bellcrypt','drowned','frostpeak','sunforge','throne'];
  const world=json('src/data/world-content.json'),catalog=json('src/data/combat-content.json');
  scalar('bg:title','title-hd.webp');
  scalar('bg:bell-vault','world/bell-vault-stage.webp');
  scalar('bg:bell-vestry','world/bell-vestry-stage.webp');
  for(const region of regions){
    scalar('bg:'+region,'bg-'+region+'-hd.webp');
    scalar('floor:'+region,'world/floor-'+region+'.webp');
  }
  for(const town of Object.keys(world.towns).filter(k=>k!=='sanctuary')){
    const painting=scalar('bg:'+town,'world/town-'+town+'-stage.webp');
    assert.deepEqual([painting.width,painting.height],[1536,790],town+' 城镇投影尺寸错误');
  }
  for(const id of ['grave','root','column','waterside','grace','fence'])scalar('prop:'+id,'prop-'+id+'.png');
  for(const id of ['cage','desk','banner','wheel'])scalar('prop:'+id,'world/prop-'+id+'.webp');
  const sealDesk=scalar('prop:lead-seal-desk','world/lead-seal-desk.webp');
  const openDesk=scalar('prop:lead-seal-desk-open','world/lead-seal-desk-open.webp');
  assert.deepEqual([openDesk.width,openDesk.height],[sealDesk.width,sealDesk.height],'铅封工作台开闭尺寸必须一致');
  for(const id of ['charcoal-kiln','charcoal-camp'])scalar('prop:'+id,'world/'+id+'.webp');
  for(const id of ['keeper','smith','mentor','merchant','wanderer','knight'])scalar('npc:'+id,'npcbody-'+id+'.png');
  // New hero sheets include their painted weapons. Loading the obsolete weapon
  // textures makes an accidental second weapon possible and wastes residency.
  const characters=new Map();
  const sword=json(swordSource);
  characters.set('hero_sword',{frameWidth:sword.frameWidth,frameHeight:sword.frameHeight,actions:{...sword.actions}});
  for(const path of supplements){
    const data=json(path),previous=characters.get(data.id);
    assert(data.id&&data.actions,'角色资源表不完整 '+path);
    characters.set(data.id,{...previous,...data,actions:{...previous?.actions,...data.actions}});
  }
  for(const role of ['hero_sword','mage','melee','charger','ranged','shield','rootwarden','rootnode','toll_sawyer'])
    assert(characters.has(role),'2.1正式角色资源缺失 '+role);
  assert(characters.get('hero_sword').actions.attack_06,'第六段女剑士原画尚未交付');
  for(const [id,data] of characters){
    for(const [action,sheet] of Object.entries(data.actions)){
      const path=sheet.file||spriteRoot+'/'+sheet.sheet;
      const entry=add('phaser','actor:'+id+':'+action,path,'spritesheet');
      const w=data.frameWidth||512,h=data.frameHeight||512,n=sheet.frameCount;
      // An explicitly authored transition pose may borrow the active frames of
      // an existing action. Full motion sheets still need multiple real frames.
      const singleStartup=sheet.poseOnly===true&&n===1&&sheet.loop===false&&sheet.frames?.[0]?.phase==='startup';
      assert(Number.isInteger(n)&&(sheet.poseOnly===true?singleStartup:n>=2),'角色动作帧数无效 '+id+'/'+action);
      assert.equal(entry.width%w,0,'角色图集列不完整 '+path);
      assert.equal(entry.height%h,0,'角色图集行不完整 '+path);
      assert(entry.width/w*entry.height/h>=n,'角色图集容量不足 '+path);
      assert(entry.width<=4096&&entry.height<=4096,'角色图集超过纹理边界 '+path);
      assert.equal(sheet.frames.length,n,'角色逐帧元数据不完整 '+path);
      if(sheet.file)for(const [i,frame] of sheet.frames.entries()){
        for(const socket of ['hand','tip','foot'])assert(Array.isArray(frame[socket])&&frame[socket].length===2&&frame[socket].every(Number.isFinite),'挂点缺失 '+path+'/'+i+'/'+socket);
      }
      Object.assign(entry,{frameWidth:w,frameHeight:h,frames:n,character:id,action});
    }
  }
  if(sourceFiles.includes(trimIndex)){
    const t=json(trimIndex),originals=manifest.files.filter(f=>f.key.startsWith('actor:hero_sword:'));
    const expected=new Set(originals.flatMap(s=>Array.from({length:s.frames},(_,i)=>s.key+'/'+i)));
    const actual=new Set();
    assert.equal(t.version,1,'剑士裁边索引版本');
    assert.equal(t.logicalSheetCount,originals.length,'剑士原图集数量');
    assert.equal(t.logicalFrameCount,expected.size,'剑士逻辑帧数量');
    assert.deepEqual(t.sourceCanvas,{width:512,height:512},'剑士原画布改变');
    assert.deepEqual(t.sourceLogicalSheetSHA256,Object.fromEntries(originals.map(f=>[f.key,f.sha256])),'裁边资源不是当前原画');
    for(const [i,p] of t.pages.entries()){
      assert.equal(p.key,'actor:hero_sword_atlas:trim-v1-'+i);
      assert.equal(p.image,trimRoot+'sword-cells-'+i+'.png');
      const entry=add('packed-runtime',p.key,p.image,'image');
      assert.deepEqual([entry.width,entry.height,entry.sha256,entry.bytes],[p.width,p.height,p.sha256,p.pngBytes],p.key+' 尺寸或哈希漂移');
      assert(p.width<=4096&&p.height<=4096);
      const placed=[];
      for(const [k,v] of Object.entries(p.atlas.frames)){
        assert(!actual.has(k)&&expected.has(k),k+' 重复或非原定义逻辑动作');
        actual.add(k);
        const {x,y,w,h}=v.frame,s=v.spriteSourceSize;
        assert(v.trimmed===true&&v.rotated===false);
        assert.deepEqual(v.sourceSize,{w:512,h:512});
        assert([x,y,w,h,s.x,s.y].every(Number.isInteger)&&x>=1&&y>=1&&w>0&&h>0&&x+w<p.width&&y+h<p.height);
        assert(s.x>=0&&s.y>=0&&s.w===w&&s.h===h&&s.x+w<=512&&s.y+h<=512);
        assert(!placed.some(a=>x<a.x+a.w&&a.x<x+w&&y<a.y+a.h&&a.y<y+h),k+' 内容矩形重叠');
        placed.push(v.frame);
      }
    }
    assert.equal(t.maxTextureDimension,Math.max(...t.pages.flatMap(p=>[p.width,p.height])));
    assert.deepEqual([...actual].sort(),[...expected].sort(),'四页未覆盖原全部动作');
  }
  const newRoot='assets/sprites_v3/packed';
  const packed=existsSync(resolve(root,newRoot))?readdirSync(resolve(root,newRoot),{withFileTypes:true})
    .filter(f=>f.isDirectory()).flatMap(f=>readdirSync(resolve(root,newRoot,f.name))
      .filter(name=>name.endsWith('.json')).map(name=>newRoot+'/'+f.name+'/'+name)).sort():[];
  for(const path of packed){
    const meta=json(path),n=meta.frames.length,{frameWidth:w,frameHeight:h,pivot}=meta;
    assert(['hero_sword','rootwarden'].includes(meta.role)&&path===newRoot+'/'+meta.role+'/'+meta.action+'.json');
    assert(meta.image===meta.action+'.webp'&&n>=2&&w>0&&h>0&&meta.bodyHeight>0,'v3 actor meta '+path);
    const entry=add('phaser','actor:v3_'+meta.role+':'+meta.action,newRoot+'/'+meta.role+'/'+meta.image,'spritesheet');
    const [cols,rows]=meta.grid;
    assert(n<=cols*rows&&entry.width===w*cols&&entry.height===h*rows&&entry.width<=4096&&entry.height<=4096,'v3 atlas dimensions '+path);
    for(const [i,f] of meta.frames.entries()){
      assert(['startup','active','recovery'].includes(f.phase)&&Number.isInteger(f.ms)&&f.ms>=1&&f.ms<=600,'v3 frame timing '+path+'/'+i);
      for(const socket of ['foot','hand','tip','emit']){
        const pt=f[socket];assert(pt?.length===2&&pt.every(Number.isFinite)&&pt[0]>=0&&pt[0]<w&&pt[1]>=0&&pt[1]<h,
          'v3 painted socket '+path+'/'+i+'/'+socket);
      }
      assert(Math.hypot(pivot[0]-f.foot[0],pivot[1]-f.foot[1])<=2,'v3 anchor '+path+'/'+i);
    }
    for(const [beat,tr] of Object.entries(meta.tracks??{}))for(const [phase,frames] of Object.entries(tr))
      assert(beat&&['startup','active','recovery'].includes(phase)&&frames.length&&frames.every(i=>Number.isInteger(i)&&i>=0&&i<n),
        'v3 beat track '+path+'/'+beat+'/'+phase);
    Object.assign(entry,{frameWidth:w,frameHeight:h,frames:n,character:meta.role,action:meta.action});
    manifest.animationSources.push({path,sha256:sha(file(path))});
  }
  for(const [name,data] of Object.entries(json(foeMeta))){
    if(name==='mage')continue;
    const entry=add('phaser','motion:'+name,'assets/motion/'+name+'.webp','spritesheet');
    inspectAtlas(entry,data,49);
  }
  const spell=add('phaser','spell:ink','assets/spells/materials.webp','spritesheet');
  assert.equal(spell.width,1024);assert.equal(spell.height,1024);
  Object.assign(spell,{frameWidth:256,frameHeight:256,frames:16});
  for(const d of Object.values(world.dungeons)){
    assert(ids.has('bg:'+d.region),'副本背景未注册 '+d.id);
    for(const room of d.rooms)for(const object of room.objects||[])assert(ids.has('prop:'+object.prop),'互动对象未注册 '+d.id+'/'+object.prop);
  }
  for(const key of Object.keys(catalog.classes))add('ui','select:'+key,key==='swordsman'?'assets/sprites_v2/hero_sword/ui/select.webp':'assets/characters/'+key+'-select.webp');
  for(const id of Object.keys(catalog.skills))add('ui','skill:'+id,'assets/skills/'+id+'.webp');
  add('ui','flask','assets/icon-flask.webp');
  add('ui','font:ashen','assets/ashen-serif.woff','font');
  const impacts=json('src/game/audio/impact-samples.json');
  for(const [group,clips] of Object.entries(impacts)){
    assert.equal(clips.length,3,group+' 需要三种实际采样');
    for(const [n,clip] of clips.entries()){
      const path='assets/audio/sfx/'+clip;
      assert.equal(file(path).toString('ascii',0,4),'OggS');
      add('webaudio','sfx:'+group+':'+n,path,'audio');
    }
  }
  manifest.files.sort((a,b)=>a.key<b.key?-1:a.key>b.key?1:0);
  return manifest;
}
try {
  const built=inventory();
  if(process.argv.includes('--write')){
    writeFileSync(resolve(root,manifestName),JSON.stringify(built,null,2)+'\n');
  } else {
    const saved=json(manifestName);
    for(const f of built.files){
      const stored=saved.files.find(s=>s.key===f.key);
      assert.deepEqual(stored,f,'清单与实际文件不匹配 '+f.path);
    }
    assert.deepEqual(saved,built,'资源清单条目或动画锚点已变更');
    const masks=json('src/game/animation/visibility-data.json');
    const foreground=new Set(['prop:cage','prop:lead-seal-desk','prop:lead-seal-desk-open','npc:wanderer']);
    const authored=built.files.filter(f=>f.consumer==='phaser'&&(f.key.startsWith('actor:')||foreground.has(f.key)));
    assert.deepEqual([masks.columns,masks.rows],[24,24],'实战遮挡采样尺寸漂移');
    assert.deepEqual(Object.keys(masks.bakedFrom??{}).sort(),authored.map(f=>f.key).sort(),'实战遮挡预烘索引过期；请运行 tools/bake_visibility.py');
    for(const f of authored){
      assert.equal(masks.bakedFrom[f.key],f.sha256,'实战遮挡预烘未与原图同步 '+f.key);
      assert.equal(Buffer.from(masks.sheets[f.key]??'','base64').length,72*(f.frames??1),'实战遮挡预烘帧数不匹配 '+f.key);
    }
  }
  const shots=built.files.filter(f=>f.kind==='spritesheet');
  console.log('已校验 '+built.files.length+' 个实际资源，'+shots.length+' 张图集，'+shots.reduce((n,f)=>n+f.frames,0)+' 个载入帧。');
} catch(error){console.error(error.message);process.exitCode=1;}
