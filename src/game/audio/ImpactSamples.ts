import banks from './impact-samples.json';

type Group=keyof typeof banks;
const cache=new WeakMap<AudioContext,Map<Group,AudioBuffer[]>>();
function load(ctx:AudioContext){
  const known=cache.get(ctx);
  if(known)return known;
  const samples=new Map<Group,AudioBuffer[]>();
  cache.set(ctx,samples);
  if(typeof ctx.decodeAudioData!=='function'||typeof document==='undefined')return samples;
  for(const group of Object.keys(banks) as Group[]){
    void Promise.all(banks[group].map(async path=>{
      const result=await fetch(new URL('assets/audio/sfx/'+path,document.baseURI));
      if(!result.ok)throw new Error(`音采样 ${result.status}`);
      return ctx.decodeAudioData(await result.arrayBuffer());
    })).then(clips=>samples.set(group,clips)).catch(()=>{});
  }
  return samples;
}

export class ImpactSamples{
  private readonly samples:Map<Group,AudioBuffer[]>;
  private active=new Map<Group,Set<AudioBufferSourceNode>>();
  constructor(private ctx:AudioContext,private bus:GainNode){
    this.samples=load(ctx);
  }
  has(group:Group){return (this.samples.get(group)?.length??0)===3;}
  play(group:Group,volume:number,pan:number){
    const clips=this.samples.get(group);
    if(!clips?.length)return false;
    let active=this.active.get(group);
    if(!active){active=new Set();this.active.set(group,active);}
    if(active.size>=4)return true;
    const node=this.ctx.createBufferSource(),gain=this.ctx.createGain();
    const stereo=typeof this.ctx.createStereoPanner==='function'?this.ctx.createStereoPanner():undefined;
    node.buffer=clips[Math.floor(Math.random()*clips.length)];
    node.playbackRate.value=.95+.10*Math.random();
    gain.gain.value=volume;
    node.connect(gain);
    if(stereo){gain.connect(stereo);stereo.pan.value=pan;stereo.connect(this.bus);}
    else gain.connect(this.bus);
    active.add(node);
    node.onended=()=>{active.delete(node);node.disconnect();gain.disconnect();stereo?.disconnect();};
    node.start();
    return true;
  }
  strike(material:string,heavy:boolean,pan:number,level:number){
    const group:Group=material==='bone'||material==='wood'||material==='metal'||material==='spirit'?material:'flesh';
    if(!this.has(group)||!this.has('body')||heavy&&!this.has('weight'))return false;
    this.play('body',.50*level,pan);this.play(group,.42*level,pan);
    if(heavy)this.play('weight',.43*level,pan);
    return true;
  }
  destroy(){
    for(const list of this.active.values())for(const node of list){try{node.stop();}catch{}node.disconnect();}
    this.active.clear();
  }
}
