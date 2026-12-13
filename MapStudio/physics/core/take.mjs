// Portable, sampled work file. No absolute asset paths or executable expressions.
// The host can bind a read-only scene with cached meshes via config.scene.
import {phases,createTimeline} from './index.mjs'
import {releaseSystem} from './release.mjs'

export function createTake(source,factories){
  const {format,fps,frames,bodies=[],systems={},interval,dynamicIds}=structuredClone(source)
  if(format!=='cine/take@1'||!Array.isArray(frames)||!frames.length)throw Error('Invalid or empty take')
  if(!Number.isFinite(fps)||fps<=0)throw Error('Invalid fps')
  if(interval!==undefined&&(!Number.isSafeInteger(interval)||interval<1))throw Error('Invalid interval')
  if(dynamicIds!==undefined&&!Array.isArray(dynamicIds))throw Error('Invalid dynamic IDs')
  const release=systems.rigid?.releaseBody
  const authored=systems.rigid?.firstFree
  if(authored!==undefined&&(!release||!Number.isSafeInteger(authored)||authored<1||authored>=frames.length||systems.grasp))
    throw Error('指定松手帧时需要独立的完整持物轨，且不能同时自动判定抓握')
  if(release&&!systems.grasp&&authored===undefined)throw Error('松手接管需要握持系统')
  const instances=instantiate(systems,factories)
  return createTimeline({fps,length:frames.length,interval,dynamicIds:release?[...dynamicIds??[],release]:dynamicIds,systems:instances,
    sample:tick=>{
      const frame=frames[tick]
      if(!frame)throw Error('Missing source frame '+tick)
      return {bodies,...frame}
    }})
}

// 后端逐个分配资源。遇到无效配置时按相反顺序释放已经创建的实例
export function instantiate(systems,factories){
  const instances={}
  for(const key of Object.keys(systems)){
    if(!phases.includes(key)||typeof factories[key]!=='function')throw Error('No backend for '+key)
  }
  try{
    for(const key of phases)if(Object.hasOwn(systems,key)){
      instances[key]=key==='rigid'&&systems[key]?.releaseBody?
        releaseSystem(systems[key],factories[key]):factories[key](systems[key])
      if(!['step','snapshot','restore'].every(k=>typeof instances[key]?.[k]==='function'))
        throw Error('Incomplete system '+key)
    }
  }catch(error){
    for(const s of Object.values(instances).reverse())s?.dispose?.()
    throw error
  }
  return instances
}

// The editor owns only source data. Runtime state belongs to a single preview
// and is never exported as the editable project. Approval consumes an opaque ID.
export function createSession(source,{validate=()=>{},capacity=30}={}){
  if(!Number.isSafeInteger(capacity)||capacity<1)throw Error('Invalid history capacity')
  let head=structuredClone(source),revision=0,pending=null
  validate(structuredClone(head))
  const undo=[],redo=[]
  function stage(value,mode,base){
    if(base!==revision)throw Error('Stale edit')
    const project=structuredClone(value)
    validate(structuredClone(project))
    const id=crypto.randomUUID()
    pending={id,project,mode}
    return {id,base,mode,project:structuredClone(project)}
  }
  function requirePending(id){
    if(!pending||pending.id!==id)throw Error('Expired preview')
    return pending
  }
  return {
    get revision(){return revision},
    get canUndo(){return undo.length>0},
    get canRedo(){return redo.length>0},
    get project(){return structuredClone(head)},
    get preview(){return structuredClone(pending)},
    propose(project,base=revision){return stage(project,'edit',base)},
    undo(){
      if(!undo.length)throw Error('Nothing to undo')
      return stage(undo.at(-1),'undo',revision)
    },
    redo(){
      if(!redo.length)throw Error('Nothing to redo')
      return stage(redo.at(-1),'redo',revision)
    },
    discard(id){requirePending(id);pending=null},
    approve(id){
      const {mode,project}=requirePending(id)
      if(mode==='undo'){
        undo.pop()
        redo.push(head)
      }else{
        if(mode==='redo')redo.pop()
        else redo.length=0
        undo.push(head)
        if(undo.length>capacity)undo.shift()
      }
      head=project
      revision++
      pending=null
      return structuredClone(head)
    }
  }
}
