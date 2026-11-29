import {expect,it} from 'vitest';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {Campaign} from '../../src/domain/Campaign';
import {content} from '../../src/data/content';
import {CombatSystem} from '../../src/game/combat/CombatSystem';
import {InputController} from '../../src/game/combat/bindings';
import {SAVE_KEY} from '../../src/save/storage';
const q='lantern_book';
const profiles=[
 ['sword','swordsman','ee2b989789ac4480b3013b95545ae438bd29a81cf5e157dfd377d151364348eb'],
 ['mage','mage','843ca6971d2cb56c363e2f563edf43c091fb923987e8484052af0f66ff7cf3da']
] as const;
function combat(c:Campaign,dest:string|null){
 const s=new CombatSystem({player:c.getLoadout(),enemies:c.spawns(),width:c.currentRoom()!.width??1280,spawn:{x:176,y:445},difficulty:'standard',seed:c.state.runCounter+17});
 if(c.checkpoint())s.restore(c.checkpoint()!);
 const io=new InputController(new EventTarget() as Window);
 const p=s.player;let kills=0,escort=0,steps=0;
 try{
  for(;steps<6000&&!s.player.dead&&c.state.route==='dungeon';steps++){
   const e=s.enemies.filter(x=>!x.dead).sort((a,b)=>
    Math.hypot(a.x-p.x,(a.y-p.y)*1.6)-Math.hypot(b.x-p.x,(b.y-p.y)*1.6))[0];
   if(!e&&c.roomClear())break;
   const next=c.currentRoom()!.escort,lead=c.state.run!.escortX??next?.start??0;
   const dx=e?e.x-p.x:lead+58-p.x,dy=e?e.y-p.y:(next?.y??445)-p.y,d=Math.abs(dx);
   const speed=e?d>(c.state.classId==='mage'?135:61):d>18;
   io.setKey('KeyD',dx>0&&speed);io.setKey('KeyA',dx<0&&speed);
   io.setKey('KeyS',dy>14);io.setKey('KeyW',dy< -14);io.setKey('KeyJ',!!e);
   const tap=(k:string)=>{io.setKey(k,true);io.setKey(k,false);};
   if(e&&Math.abs(dy)<45&&d<330&&steps%37===0)tap(['KeyQ','KeyE','KeyR','KeyF'][Math.floor(steps/37)%4]);
   if(e&&p.hp/ p.maxHp<.60&&p.flasks&&steps%27===0)tap('KeyH');
   s.update(1/60,io.sample());
   if(next)c.advanceEscort(1/60,p.x,p.y,s.enemies.some(e=>!e.dead&&Math.abs(e.x-p.x)<380));
   for(const event of s.drainEvents())if(event.type==='kill'&&event.targetId){
    const dead=s.enemies.find(x=>x.uid===event.targetId)!;expect(c.recordKill(event.targetId,dead.definitionId)).toBe(true);
    kills++;if(c.state.route==='dungeon')s.applyLoadout(c.getLoadout());
   }
  }
  expect(p.dead).toBe(false);
  expect(c.roomClear()).toBe(true);
  escort=c.state.run?.escortX??0;
   if(dest!==null){
   io.setKey('KeyJ',false);
   const x=s.width-103,y=449,dist=()=>Math.hypot(p.x-x,(p.y-y)*1.32);
   for(let f=0;f<260&&dist()>37;f++){
    io.setKey('KeyD',p.x<x-7);io.setKey('KeyA',p.x>x+7);
    io.setKey('KeyS',p.y<y-7);io.setKey('KeyW',p.y>y+7);
    s.update(1/60,io.sample());s.drainEvents();
   }
   expect(dist()).toBeLessThan(43);expect(c.enterRoom(dest,s.checkpoint())).toBe(true);
  }
  return {kills,escort,steps};
 }finally{io.dispose();s.dispose();}
}

it.each(profiles)('%s：真实末班灯船的未交付、已交和护符战备首尾一致',(file,hero,hash)=>{
 const source=readFileSync(new URL('./fixtures/native-first-moonquay-'+file+'-natural.raw.json',import.meta.url),'utf8');
 expect(createHash('sha256').update(source).digest('hex')).toBe(hash);
 let disk=source;const storage={getItem:(id:string)=>id===SAVE_KEY?disk:null,setItem:(id:string,value:string)=>{if(id===SAVE_KEY)disk=value;}};
 const c=Campaign.load(storage)!;
 expect([c.state.classId,c.state.route,c.state.town,c.missionStatus('q2'),c.missionStatus('q3'),c.missionStatus(q)]).toEqual([hero,'town','moonquay','complete','available','available']);
 expect(c.state.flags.merchantFriend).toBeUndefined();
 expect(c.acceptQuest(q,'pilot')).toBe(true);expect(c.enterDungeon('lastferry')).toBe(true);
 const a=combat(c,'tow');
 expect(c.doorOpen('chief')).toBe(false);
 const b=combat(c,'chief');
 expect(b.escort).toBe(954);expect(c.state.run?.events.escorted).toBe(true);
 const z=combat(c,null);
 expect([a.kills,b.kills,z.kills]).toEqual([2,2,2]);
 expect(c.missionStatus(q)).toBe('ready');expect(c.state.result?.reason).toBe('victory');
 const ready=c.questText(q);expect(c.state.inventory.salt_scarf).toBeUndefined();
 expect(c.price('ember_vial')).toBe(140);expect(c.returnTown()).toBe(true);
 const shard=c.state.inventory.forge_shard??0,oldChar=c.state.equipment.charm;
 expect(c.reportQuest(q,'pilot')).toBe(true);const complete=c.questText(q);
 expect(c.price('ember_vial')).toBe(126);expect(c.state.inventory.salt_scarf).toBe(1);expect(c.state.inventory.forge_shard).toBe(shard+1);
 expect(c.state.equipment.charm).toBe(oldChar);expect(c.state.flags.tideFerryHome).toBeUndefined();expect(c.missionStatus('q3')).toBe('available');
 const exact=disk;expect(c.reportQuest(q,'pilot')).toBe(false);expect(disk).toBe(exact);
 const cold=Campaign.load(storage)!;expect(cold.questText(q)).toBe(complete);
 const prior=cold.getLoadout().stats;expect(cold.equipItem('salt_scarf')).toBe(true);
 expect(cold.getLoadout().stats.maxHp-prior.maxHp).toBe(48);expect(cold.getLoadout().stats.maxStamina-prior.maxStamina).toBe(10);
 expect(cold.switchClass(hero==='mage'?'swordsman':'mage')).toBe(true);expect(cold.state.equipment.charm).toBe('salt_scarf');expect(cold.price('ember_vial')).toBe(126);
 const cash=cold.state.runes;expect(cold.buy('ember_vial')).toBe(true);expect(cold.state.runes).toBe(cash-126);
 const out=process.env.ASHEN_FERRY_PROOF;if(out)writeFileSync(out+'/'+file+'.json',JSON.stringify({source:hash,hero,a,b,z,ready,complete,discount:[140,126],hp:48,stamina:10})+'\n');
 if(process.env.ASHEN_FERRY_PARENT==='1'){
  expect(ready).toBe(complete);expect(complete).toContain('阿兰');expect(complete).not.toContain('九折');return;
 }
 expect(ready).toContain('阿满');expect(ready).toContain('找织沫');expect(ready).not.toMatch(/九折|已入行囊|阿兰/);
 expect(complete).toMatch(/织沫.*阿满/);expect(complete).toContain(content.items.salt_scarf.name);
 expect(complete).toContain('余铁碎片');expect(complete).toContain('九折');
});
