import {sampleScene,rigidInputs,makeLayer} from '../../scene/index.mjs'
import {check,index,positive,prepareActors,vec} from './tracks.mjs'
import {supportOf,fieldOf,validField} from './surfaces.mjs'

// Only the sampling data travels with the take. Meshes stay in the host,
// addressable through the original geometry hashes and the scene revision.
function portable(scene){
  const {format,coordinates,revision,fps,duration,markers,events,interactions}=scene
  const bodies=scene.bodies.map(({id,kind,position,rotation,scale,track,geometry,collision,
    material,mass,anchors,proxies,surfaces})=>({id,kind,position,rotation,scale,track,
    geometry,collision,material,mass,anchors,proxies,surfaces}))
  return {format,coordinates,revision,fps,duration,markers,events,interactions,bodies}
}

function addGrabs(grabs,frames,proxies,dynamicIds,warn){
  for(const {actor,joint,body,start,end} of grabs){
    const p=proxies.find(p=>p.actor===actor&&p.joint===joint&&!p.end)
    if(!p||!dynamicIds.includes(body)){
      warn('unbound-grab',body,'抓放缺少动态物体或对应关节的球形代理 '+actor+' '+joint)
      continue
    }
    check(Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&start>=0&&end>start&&end<frames.length,
      body+' 抓放帧必须在镜头内，松手帧要晚于抓取帧')
    frames[start].events.push({type:'rigid.grab',body,proxy:p.id})
    frames[end].events.unshift({type:'rigid.release',body,proxy:p.id})
  }
}

export function bindTake({scene,tracks=[],bindings=[],surfaces=[],grabs=[],layer,auto=true,
  floor=scene?.bodies?.length?null:0,fps=scene?.fps??tracks[0]?.fps??24,
  length=tracks[0]?.samples?.length??scene?.duration??1}={}){
  const diagnostics=[]
  const warn=(code,id,message)=>diagnostics.push({code,id,message})
  check(positive(fps)&&Number.isSafeInteger(length)&&length>0,'帧率或镜头长度无效')
  check(floor===null||Number.isFinite(floor),'地面高度需为米数或 null')
  check(!scene||scene.format==='cine/scene@1'&&scene.coordinates==='RH_Y_UP_METRES_XYZW','需要右手系、Y 向上、以米为单位的编译场景')
  check(!scene||scene.fps===fps&&(scene.duration==null||length<=scene.duration),'场景帧率或时长不匹配')
  check(scene||!layer,'需要先传入场景才能使用编辑层')
  const actors=index(tracks,'演员'),specs=index(bindings,'物件绑定'),sources=index(scene?.bodies??[],'场景物体')
  const regions=index(surfaces,'环境区域')
  if(!actors.size)warn('no-actors',null,'没有演员采样轨，只预演场景')
  if(!sources.size)warn('no-bodies',null,'空场景没有可碰撞物件，可先检查动作或添加环境区域')
  if(floor==null&&actors.size)warn('no-floor',null,'未指定水平地面，保留原片脚部动作')
  for(const c of scene?.cast??[])if(!actors.has(c.id))warn('no-track',c.id,'工程中的演员没有动作采样轨')
  for(const i of scene?.interactions??[])warn('authored-interaction',i.id,'保留工程的交互标记，未将其转换为抓放指令')

  const frames=Array.from({length},()=>({actors:[],events:[]}))
  const take={format:'cine/take@1',fps,frames,systems:{},dynamicIds:[],bodies:[]}
  const bodies=[],supports=[],bodyProbes=[]
  if(scene){
    layer??=makeLayer(scene)
    check(layer.base===scene.revision,'编辑层与场景版本不符')
    let base
    try{base=sampleScene(scene,0,layer)}catch(cause){throw new Error('无法采样场景，请检查编辑层和几何姿态',{cause})}
    const live=take.bodies,edits=index(layer.edits,'编辑层')
    for(const [id,binding] of specs){
      const s=sources.get(id)
      if(!s){warn('missing-body',id,'未找到绑定的场景物件');continue}
      if(binding.mass!=null){
        check(positive(binding.mass),id+' 质量必须是正数，单位为千克')
        edits.set(id,{...edits.get(id),id,mass:binding.mass})
      }
      check(binding.mode==null||['dynamic','static'].includes(binding.mode),id+' 只能明确指定 dynamic 或 static')
      if(binding.position==null&&binding.rotation==null)continue
      if(s.source?.locked||s.track?.keys.length||s.track?.bake){
        warn('pose-protected',id,'物体已锁定或已有导演轨道，保留原始走位')
        continue
      }
      const before=base.bodies.find(b=>b.id===id)
      const position=binding.position??before.position,rotation=binding.rotation??before.rotation
      check(vec(position)&&vec(rotation,4)&&Math.abs(Math.hypot(...rotation)-1)<1e-4,id+' 的位置或四元数无效')
      live.push({id,position,rotation})
    }
    layer=makeLayer(scene,[...edits.values()])
    const seed=sampleScene(scene,0,layer,live)
    const inputs=rigidInputs(seed),byId=index(inputs.bodies,'刚体')
    for(const {id} of inputs.skipped)warn('missing-shape',id,'缺少可用的盒形或球形碰撞代理，保留场景几何')
    take.systems.scene={scene:portable(scene),layer,liveIds:live.map(b=>b.id)}
    for(const b of seed.bodies){
      const id=b.id,s=sources.get(id),spec=specs.get(id)??{},rb=byId.get(id)
      const animated=!!(s.track?.keys.length||s.track?.bake)
      let mode=animated?'kinematic':'static'
      const mass=spec.mass??b.mass
      if(spec.mode==='dynamic'){
        if(s.source?.locked||animated)warn('protected',id,'已锁定或已有导演轨道，跳过动态接管')
        else if(!rb)warn('no-rigid',id,'动态物件缺少碰撞代理或关闭了碰撞')
        else if(!positive(mass))warn('missing-mass',id,'动态物体需要正质量，暂按静态处理')
        else {mode='dynamic';take.dynamicIds.push(id)}
      }else if(animated&&spec.mode==='static')warn('protected',id,'保留导演轨道，忽略固定请求')
      if(rb){
        const changing=animated&&[...s.track.keys,s.track.base,{scale:s.track.bake?.scale??b.scale}]
          .some(k=>k.scale.some((n,i)=>Math.abs(n-b.scale[i])>1e-6))
        if(changing)warn('changing-scale',id,'轨道缩放随时间改变，保留几何并跳过固定尺寸刚体')
        else bodies.push({...rb,mode,mass})
        if(mode==='dynamic'){
          if(rb.shapes.length===1){
            const part=rb.shapes[0]
            bodyProbes.push({id:JSON.stringify(['body',id]),body:id,offset:part.offset,
              radius:part.radius??Math.min(...part.size)/2,mass,load:9.81*mass})
          }else warn('compound-probe',id,'多碰撞体需要另配分摊质量的环境探针')
        }
      }
      const support=supportOf(b,s,spec,auto,mode,warn)
      if(support){
        check(support.id===id||!sources.has(support.id),'支撑面与场景物件编号冲突 '+support.id)
        supports.push(support)
      }
      if(!regions.has(id)){
        const region=fieldOf(b,s,spec,auto,scene.meshes?.[b.geometry],mode,warn)
        if(region)regions.set(id,region)
      }
    }
  }else for(const {id} of bindings)warn('missing-body',id,'空工程没有对应的绑定物件')

  const prepared=prepareActors({tracks,fps,frames,floor,surfaces:supports,warn})
  if(actors.size)take.systems.actors={tracks:prepared.tracks,floor,surfaces:supports}
  index([...sources.values(),...prepared.proxies],'物件与关节代理')
  if(bodies.length||prepared.proxies.length)take.systems.rigid={hz:144,bodies,proxies:prepared.proxies}
  const fields=[...regions.values()].filter(f=>validField(f,warn))
  if(fields.length){
    const probes=[...prepared.probes,...bodyProbes]
    if(!probes.length)warn('no-probes',null,'没有可驱动环境的关节或动态物件')
    if(fields.some(f=>f.kind==='soil')&&!probes.some(p=>p.load>0))
      warn('no-load',null,'土壤需要正载荷，请给演员指定 footLoad 或接入动态物体')
    take.systems.environment={surfaces:fields,probes}
  }
  addGrabs(grabs,frames,prepared.proxies,take.dynamicIds,warn)
  // Detach all nested arrays from the read-only host and omit undefined keys.
  return {take:JSON.parse(JSON.stringify(take)),diagnostics}
}
