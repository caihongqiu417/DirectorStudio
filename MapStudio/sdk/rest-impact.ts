import {Ground} from './land.js'
import {supportOrder} from './rest.js'
import {checkGroup} from './arrange.js'
import type {Node,World} from './model.js'
import type {Item} from './library.js'

export function validateSupports(world:World,library:ReadonlyMap<string,Item>) {
  if(!world.nodes.some(n=>n.rest))return
  const {index,order}=supportOrder(world.nodes)
  const groups=new Map<string,Node[]>()
  for(const child of order){
    const parent=child.rest!
    const group=groups.get(parent)??[]
    group.push(child)
    groups.set(parent,group)
  }
  for(const [id,group] of groups)checkGroup(index.get(id)!,group,library)
}

const impacts=new WeakMap<World,{from:World,affected:readonly string[]}>()
/** Indirect effects share one calculation between the approval UI and the
 * lock check. Changing a road or terrain can move an entire stack. */
export function restImpact(from:World,to:World):readonly string[] {
  const cached=impacts.get(to)
  if(cached?.from===from)return cached.affected
  const affected:string[]=[]
  if(from.nodes.some(n=>n.rest)&&to.nodes.some(n=>n.rest)){
    const prior=new Map(from.nodes.filter(n=>n.rest).map(n=>[n.id,n]))
    const a=new Ground(from),b=new Ground(to)
    for(const n of to.nodes){
      const previous=n.rest&&prior.get(n.id)
      if(!previous)continue
      const x=a.supported(previous),y=b.supported(n)
      if(x.visible!==y.visible||x.position.some((v,i)=>Math.abs(v-y.position[i])>1e-8)||
        x.rotation.some((v,i)=>Math.abs(v-y.rotation[i])>1e-8))affected.push(n.id)
    }
  }
  Object.freeze(affected)
  if(Object.isFrozen(from)&&Object.isFrozen(to))impacts.set(to,{from,affected})
  return affected
}
