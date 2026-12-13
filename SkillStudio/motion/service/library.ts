// Exact, deliberately small lookup. Extra directions, gestures and timing phrases
// should be passed to a motion provider rather than silently lost in a library hit.
const library:[string,string,RegExp][]=[
  ['mage','Spellcast_Shoot',/^(施法|释放|快速施法|cast|spellcast)$/i],
  ['mage','Spellcast_Long',/^(蓄力|聚力|聚气|蓄力施法|gather|charge)$/i],
  ['mage','Spellcast_Raise',/^(举手施法|抬手施法|raise and cast)$/i],
  ['mage','Jump_Full_Short',/^(跳跃|起跳|跳起|原地跳|小跳|jump)$/i],
  ['mage','1H_Melee_Attack_Slice_Horizontal',/^(横扫|横挥|sweep)$/i],
  ['mage','Hit_B',/^(受击|后仰|hit|recoil)$/i],
  ['ranger','Throw',/^(投掷|抛掷|throw)$/i],
  ['ranger','Leap',/^(跃起|腾空|飞跃|leap)$/i],
  ['ranger','Walk_Loop',/^(走路|走动|行走|walk)$/i],
  ['ranger','Jog_Fwd_Loop',/^(慢跑|小跑|jog)$/i],
  ['ranger','Idle_Loop',/^(待机|站立|idle)$/i],
  ['mage','Running_A',/^(跑步|奔跑|run)$/i],
]
export function findClip(text:string) {
  const key=text.trim().replace(/[。！!]+$/,'')
  return library.find(([,name,pattern])=>pattern.test(key)||name===key)
}

type Accessor={bufferView:number;count:number;type:'SCALAR'|'VEC3'|'VEC4';componentType:number;byteOffset?:number;min?:number[];max?:number[]}
type BufferView={byteOffset?:number;byteLength:number}
type Animation={name:string;samplers:{input:number;output:number}[]}
type LibraryFile={
  asset:object;scene:number;scenes:object[];nodes:Record<string,unknown>[];animations:Animation[]
  accessors:Accessor[];bufferViews:BufferView[]
}
/** Only used on trusted, uncompressed GLBs bundled in public/actors. */
export function extractClip(glb:ArrayBuffer, name:string, duration?:number) {
  const jsonSize=new DataView(glb).getUint32(12,true)
  const doc:LibraryFile=JSON.parse(new TextDecoder().decode(new Uint8Array(glb,20,jsonSize)))
  const animation=doc.animations.find(a=>a.name===name)
  if(!animation)throw Error('当前版本动作库缺少 '+name+'。')
  const total=Math.max(...animation.samplers.map(s=>doc.accessors[s.input].max![0]))
  const length=duration??total
  const accessors:Accessor[]=[],bufferViews:BufferView[]=[]
  const remap=new Map<number,number>()
  const chunks:Uint8Array[]=[]
  let size=0
  function copy(index:number,times:boolean) {
    if(remap.has(index))return remap.get(index)!
    const a=doc.accessors[index]
    const v=doc.bufferViews[a.bufferView]
    // A single buffer view can contain every take. Copy this dense track only.
    const components={SCALAR:1,VEC3:3,VEC4:4}[a.type]
    if(a.componentType!==5126||!components||'byteStride' in v)throw Error('内置动作库的采样格式已经改变。')
    const start=28+jsonSize+(v.byteOffset??0)+(a.byteOffset??0)
    const bytes=new Uint8Array(glb.slice(start,start+4*components*a.count))
    if(times&&length!==total){
      const points=new Float32Array(bytes.buffer)
      for(let i=0;i<points.length;i++)points[i]*=length/total
      a.min=[points[0]]
      a.max=[points[points.length-1]]
    }
    const id=accessors.length
    remap.set(index,id)
    accessors.push({...a,bufferView:id,byteOffset:0})
    bufferViews.push({...v,byteLength:bytes.length,byteOffset:size})
    chunks.push(bytes)
    size+=Math.ceil(bytes.length/4)*4
    return id
  }
  for(const s of animation.samplers){
    s.input=copy(s.input,true)
    s.output=copy(s.output,false)
  }
  const {asset,scene,scenes,nodes}=doc
  for(const n of nodes){delete n.mesh;delete n.skin}
  const header=new TextEncoder().encode(JSON.stringify({
    asset,scene,scenes,nodes,animations:[animation],accessors,bufferViews,buffers:[{byteLength:size}]
  }))
  const padded=Math.ceil(header.length/4)*4
  const out=new Uint8Array(28+padded+size)
  const view=new DataView(out.buffer)
  out.set(new Uint8Array(glb,0,20))
  view.setUint32(8,out.length,true)
  view.setUint32(12,padded,true)
  out.fill(32,20,20+padded)
  out.set(header,20)
  view.setUint32(20+padded,size,true)
  view.setUint32(24+padded,0x004e4942,true)
  chunks.forEach((chunk,i)=>out.set(chunk,28+padded+bufferViews[i].byteOffset!))
  return {data:out.buffer,duration:length}
}
