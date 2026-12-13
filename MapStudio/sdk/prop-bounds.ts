import type {Node} from './model.js'
import type {Item} from './library.js'
import type {Obstacle} from './compiler.js'
import {deg,horizontal,rotate} from './geometry.js'

/** Local measured bounds to the SDK's upright oriented obstacle, in metres.
 * A static prop defaults to variant zero. Its height overrides the library
 * height before the node scale. Procedural trunks and old uploads without
 * bounds retain their existing radius in the calling placement policy. */
export function propBox(n:Node,item:Item):Obstacle|undefined{
  const b=n.body
  if(b.kind!=='prop'||!item.bounds?.length)return
  const box=item.bounds[(b.variant??0)%item.bounds.length]
  const h=b.height??item.height
  const [sx,sy,sz]=n.scale,[pitch,yaw,roll]=n.rotation
  const x=box.width*h*sx/2,z=box.depth*h*sz/2
  const top=h*sy,bottom=box.low*top
  const [px,py,pz]=n.position
  if(!pitch&&!roll)return {id:n.id,center:horizontal(n.position),yaw,half:[x,z],
    low:py+bottom,high:py+top,round:false}

  // YXZ Euler, applied right to left. Rotate the box centre about the
  // support pivot, and project its half-extents using absolute axis weights.
  // Keeping the final yaw avoids inflating a long object on a diagonal.
  const y=(top-bottom)/2,cy=(top+bottom)/2
  const cr=Math.cos(roll*deg),sr=Math.sin(roll*deg)
  const cp=Math.cos(pitch*deg),sp=Math.sin(pitch*deg)
  const [dx,dz]=rotate([-sr*cy,sp*cr*cy],yaw)
  const halfX=Math.abs(cr)*x+Math.abs(sr)*y
  const rolledY=Math.abs(sr)*x+Math.abs(cr)*y
  const halfY=Math.abs(cp)*rolledY+Math.abs(sp)*z
  const halfZ=Math.abs(sp)*rolledY+Math.abs(cp)*z
  const middle=py+cp*cr*cy
  return {id:n.id,center:[px+dx,pz+dz],yaw,half:[halfX,halfZ],
    low:middle-halfY,high:middle+halfY,round:false}
}
