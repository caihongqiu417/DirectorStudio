import type {Compiled,PlacedNode} from './compiler.js'
import type {Node} from './model.js'

type Population={id:string,added:number,removed:number,moved:number}
export type DerivedChanges={moved:string[],scatter:Population[],notes:string[]}

function moved(a:PlacedNode,b:PlacedNode){
  // Metres, degrees and scale factors. Ignore solver noise and whole turns.
  for(let i=0;i<3;i++){
    const angle=Math.abs((a.rotation[i]-b.rotation[i])%360)
    if(Math.abs(a.position[i]-b.position[i])>1e-5||Math.min(angle,360-angle)>1e-5||
      Math.abs(a.scale[i]-b.scale[i])>1e-8)return true
  }
  return false
}

function sameSample(a:PlacedNode,b:PlacedNode|undefined):b is PlacedNode{
  // A replacement in the same cell counts as one removal and one addition.
  return !!b&&a.sourceId===b.sourceId&&a.sample===b.sample&&
    a.body.kind==='prop'&&b.body.kind==='prop'&&a.body.asset===b.body.asset&&
    (a.body.variant??0)===(b.body.variant??0)
}

const name=(n:Node)=>'「'+(n.name.length>24?n.name.slice(0,23)+'…':n.name)+'」'
function protect(n:Node){
  if(n.locked)throw Error('这会改变已锁定的'+name(n)+'。请换个位置，或先单独解锁。')
}

/** Compare two compiled snapshots of the same project, before approval.
 * By default inspect authored nodes whose data is untouched. Supplying ids
 * selects original node ids instead, even if their authored data changed.
 * moved also includes visibility changes via a support. Road surface profiles
 * have no single object pose and remain the responsibility of roadImpact. */
export function checkDerivedChanges(before:Compiled,after:Compiled,ids?:ReadonlySet<string>):DerivedChanges{
  if(before.world.id!==after.world.id)throw Error('请对照同一个工程的原版和预览。')
  const result:DerivedChanges={moved:[],scatter:[],notes:[]}
  if(before===after)return result
  const next=ids?undefined:new Map(after.world.nodes.map(n=>[n.id,n]))
  const groups=new Map<string,{node:Node,delta:Population}>()
  let firstMoved:Node|undefined
  for(const n of before.world.nodes){
    if(ids){
      if(!ids.has(n.id))continue
    }else{
      const target=next!.get(n.id)
      if(!target||n!==target&&JSON.stringify(n)!==JSON.stringify(target))continue
    }
    if(n.body.kind==='scatter'){
      groups.set(n.id,{node:n,delta:{id:n.id,added:0,removed:0,moved:0}})
      continue
    }
    const a=before.byId.get(n.id),b=after.byId.get(n.id)
    const was=!!a&&a.sample===undefined,now=!!b&&b.sample===undefined
    if(was!==now||was&&now&&moved(a,b)){
      protect(n)
      result.moved.push(n.id)
      firstMoved??=n
    }
  }
  if(firstMoved)result.notes.push(name(firstMoved)+(result.moved.length>1?'等 '+result.moved.length+' 件物品':'')+'的位置、朝向或显示状态会改变')
  if(!groups.size)return result
  // Two linear scans over compiled instances. Counts alone miss a plant
  // disappearing at one end of the stroke and a new one growing at the other.
  for(const a of before.objects){
    if(a.sample===undefined)continue
    const group=groups.get(a.sourceId)
    if(!group)continue
    const b=after.byId.get(a.id)
    if(!sameSample(a,b))group.delta.removed++
    else if(moved(a,b))group.delta.moved++
  }
  for(const b of after.objects){
    if(b.sample===undefined)continue
    const group=groups.get(b.sourceId)
    if(group&&!sameSample(b,before.byId.get(b.id)))group.delta.added++
  }
  let added=0,removed=0,shifted=0,firstGroup:Node|undefined
  for(const {node,delta} of groups.values()){
    if(!delta.added&&!delta.removed&&!delta.moved)continue
    protect(node)
    result.scatter.push(delta)
    firstGroup??=node
    added+=delta.added;removed+=delta.removed;shifted+=delta.moved
  }
  if(firstGroup){
    const details=[removed&&'减少 '+removed+' 件',added&&'新增 '+added+' 件',shifted&&'移动 '+shifted+' 件']
    result.notes.push(name(firstGroup)+(result.scatter.length>1?'等 '+result.scatter.length+' 处散布':'')+details.filter(Boolean).join('，'))
  }
  return result
}
