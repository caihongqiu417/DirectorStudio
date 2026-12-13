import type {Compiled} from '../compiler.js'
import {makeId,type Asset,type Node,type World,type XYZ,type XZ} from '../model.js'
import type {Op} from '../session.js'
import {horizontal,rotate,v3} from '../geometry.js'
import {newGroup,readCard} from './card.js'
import {groundLevel,plan,requireThat,type Plan} from './site.js'

export type GroundMode='rigid'|'surface'
type Copy={base:World,card:World,keys:Map<string,string>,group:string}
const copies=new WeakMap<Plan,Copy>()
const same=(a:unknown,b:unknown)=>a===b||JSON.stringify(a)===JSON.stringify(b)

// Moving a preview keeps its new identities. Do not trust caller-edited IDs,
// or bind an old set of identities to different pieces or another project.
function identity(base:World,card:World,previous?:Plan):Copy{
  if(previous){
    const copy=copies.get(previous)
    requireThat(copy&&same(copy.base,base)&&same(copy.card,card),'工程或小景已变化，请重新试放。')
    return copy
  }
  return {base,card,keys:new Map(card.nodes.map(n=>[n.id,makeId('piece')])),
    group:card.nodes.length===1?'':newGroup(card.title)}
}

// IDs are local to a project. Never replace a host model. Resolve a clash
// deterministically, reusing an earlier transfer only if all metadata match.
function dependencies(site:Compiled,card:World,verified:ReadonlySet<string>,ops:Op[],notes:string[]){
  const models=new Map(site.world.assets.map(a=>[a.id,a]))
  const reserved=new Set(card.assets.map(a=>a.id)),keys=new Map<string,string>()
  for(const asset of card.assets){
    requireThat(verified.has(asset.hash),'缺少已核验的模型文件「'+asset.name+'」。')
    const existing=models.get(asset.id)
    let resolved:Asset=asset
    if(existing&&!same(existing,asset)){
      const prefix='model_'+asset.hash
      let suffix=0
      for(;;){
        const id=prefix+(suffix?'_'+suffix:'')
        suffix++
        if(reserved.has(id))continue
        const match=models.get(id)
        if(match&&!same(match,{...asset,id}))continue
        resolved=match??{...asset,id}
        break
      }
      notes.push('已为「'+asset.name+'」另分编号，原有模型不变')
    }
    if(!models.has(resolved.id)){
      ops.push({op:'asset',asset:resolved})
      models.set(resolved.id,resolved)
      notes.push('带入模型「'+asset.name+'」')
    }
    reserved.add(resolved.id)
    keys.set(asset.id,resolved.id)
  }
  return keys
}

/** Caller supplies only hashes of bytes already verified locally. Missing
 * dependencies never resolve by display name, guessed geometry or network.
 * A rigid copy preserves relative heights. Optional surface mode individually
 * seats each root, leaving supported items in the parent's unscaled frame. */
export function placeCard(site:Compiled,input:unknown,at:XZ,yaw=0,verified:ReadonlySet<string>=new Set(),
    previous?:Plan,mode:GroundMode='rigid'){
  return prepare(site,input,yaw,verified,previous,mode).build(at)
}

/** One validation and one set of new identities for all candidate offsets.
 * Only the requested position is evaluated by the regular place command. */
export function prepare(site:Compiled,input:unknown,yaw:number,verified:ReadonlySet<string>,
    previous:Plan|undefined,mode:GroundMode){
  const card=readCard(input)
  requireThat(Number.isFinite(yaw),'落点和角度必须是数字。')
  requireThat(mode==='surface'||mode==='rigid','请选择小景怎样落地。')
  const deps:Op[]=[],details:string[]=[]
  const assets=dependencies(site,card,verified,deps,details)
  const copy=identity(site.world,card,previous),{keys,group}=copy
  const anchors=card.nodes.filter(n=>!n.rest).map(n=>({n,delta:rotate(horizontal(n.position),yaw)}))
  if(mode==='surface')requireThat(anchors.every(a=>a.n.snap==='surface'),'有悬挂的物件，请保留整组高度。')
  function build(at:XZ,check?:(placed:Node)=>void){
    requireThat(at.length===2&&at.every(Number.isFinite),'落点和角度必须是数字。')
    const ops=deps.slice(),notes=details.slice()
    const roots=anchors.map(({n,delta:[u,v]})=>{
      const p:XZ=[at[0]+u,at[1]+v]
      return {n,p,...groundLevel(site,p)}
    })
    const offsets=roots.filter(r=>r.n.snap==='surface').map(r=>r.floor-r.n.position[1])
    const offset=Math.max(...offsets),gap=offset-Math.min(...offsets)
    if(mode==='surface'){
      notes.push(roots.length+' 个底座各自落地，台面上的物品跟随底座')
    }else{
      const other=offsets.length===roots.length?'换更平的位置，或试试「各自落地」。':'请换更平的位置。'
      requireThat(gap<=.04+1e-8,'地面高差会让一侧悬空 '+(gap*100).toFixed(1)+' 厘米。'+other)
      notes.push('落脚点最大离地 '+(gap*100).toFixed(1)+' 厘米')
    }
    const poses=new Map(roots.map(({n,p,ground,floor})=>{
      const y=mode==='surface'?floor:offset+n.position[1]
      const rotation:XYZ=[n.rotation[0],n.rotation[1]+yaw,n.rotation[2]]
      check?.({...n,rotation,position:v3(p,y)})
      return [n.id,{rotation,position:v3(p,y-(n.snap==='surface'?ground:0))}]
    }))
    for(const n of card.nodes){
      const transform=n.rest?{rest:keys.get(n.rest)!}:poses.get(n.id)!
      const body=n.body.kind==='prop'?{...n.body,asset:assets.get(n.body.asset)??n.body.asset}:n.body
      ops.push({op:'insert',node:{...n,...transform,body,id:keys.get(n.id)!,group}})
    }
    const result=plan(site,ops,[...keys.values()],'放下「'+card.title+'」 · 转 '+yaw+'°',notes)
    copies.set(result,copy)
    return result
  }
  return {card,build}
}
