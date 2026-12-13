import type {Node,XYZ} from './model.js'
import type {Item} from './library.js'
import {rotate} from './geometry.js'

type Catalogue=ReadonlyMap<string,Item>
type Frame=Pick<Node,'position'|'rotation'>
/** All rectangles are local to the selected variant, per metre of height. */
export function supportSurfaces(parent:Node|undefined,library:Catalogue) {
  const b=parent?.body
  if(b?.kind!=='prop')return []
  const tops=library.get(b.asset)?.tops
  return tops?.length?tops[(b.variant??0)%tops.length]:[]
}

/** A child's translation is stored in metres of the original support model.
 * The parent can be re-sized without stretching what is placed on top. */
export function supportScale(parent:Node,library:Catalogue):XYZ {
  const b=parent.body
  if(b.kind!=='prop')throw Error('只有独立模型可以承托物品。')
  const original=library.get(b.asset)?.height
  if(!original)throw Error('缺少「'+parent.name+'」的素材。')
  const ratio=(b.height??original)/original
  return parent.scale.map(v=>v*ratio) as XYZ
}

export function restPose(parent:Node,child:Node,library:Catalogue):Frame {
  const [sx,sy,sz]=supportScale(parent,library)
  const [u,v,w]=child.position
  const [x,z]=rotate([sx*u,sz*w],parent.rotation[1])
  return {position:[parent.position[0]+x,parent.position[1]+sy*v,parent.position[2]+z],
    rotation:[child.rotation[0],parent.rotation[1]+child.rotation[1],child.rotation[2]]}
}

/** Also converts a world-space mouse drag to local motion, without translation. */
export function toSupport(parent:Node,point:XYZ,library:Catalogue,delta=false):XYZ {
  const [x,y,z]=delta?point:point.map((v,i)=>v-parent.position[i])
  const [sx,sy,sz]=supportScale(parent,library)
  const [u,w]=rotate([x,z],-parent.rotation[1])
  return [u/sx,y/sy,w/sz]
}

/** Index independent of declaration order. An explicit walk rather than
 * recursion also rejects cycles in deeply nested imports without stack overflow. */
export function supportOrder(nodes:readonly Node[]){
  const index=new Map(nodes.map(n=>[n.id,n]))
  const order:Node[]=[],done=new Set<string>()
  for(const n of nodes){
    if(!n.rest||done.has(n.id))continue
    const seen=new Set<string>(),stack:Node[]=[]
    let at=n
    while(at.rest&&!done.has(at.id)){
      if(seen.has(at.id))throw Error('「'+at.name+'」不能直接或间接放在自己上面。')
      const parent=index.get(at.rest)
      if(!parent)throw Error('「'+at.name+'」失去支撑，请先移走它或一并移除。')
      if(parent.body.kind!=='prop'||at.body.kind!=='prop'||at.anchor||at.snap!=='absolute')
        throw Error('「'+at.name+'」只能放在独立模型上，不能同时贴地或沿路摆放。')
      if(parent.rotation[0]||parent.rotation[2]||at.rotation[0]||at.rotation[2])
        throw Error('叠放的物件需要保持直立。可以转向，不能倾斜。')
      stack.push(at);seen.add(at.id);at=parent
    }
    while(stack.length){
      const child=stack.pop()!
      order.push(child);done.add(child.id)
    }
  }
  return {index,order}
}

/** Resolve attached items once per immutable scene. Visibility is inherited,
 * so a hidden surface never leaves the props on it hanging in the air. */
export function supportFrames(nodes:readonly Node[],library:Catalogue,root:(n:Node)=>Frame){
  const frames=new Map<string,Node>()
  const {index,order}=supportOrder(nodes)
  for(const n of order){
    const key=n.rest!,base=index.get(key)!
    const parent=frames.get(key)??{...base,...root(base)}
    frames.set(n.id,{...n,...restPose(parent,n,library),visible:n.visible&&parent.visible})
  }
  return frames
}
