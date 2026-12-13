import type { Node, XZ } from './model.js'
import { horizontal, v3, dist2 } from './geometry.js'
import { overlaps, type Compiled } from './compiler.js'

// Metres. A picked triangle on a curved deck interpolates between stations.
// Deliberately tighter than placement clearance to preserve authored lifts.
const contact=.002

/** Only upright objects with a base at the local origin have an unambiguous
 * point of support. A freehand extrusion can have its origin outside its base. */
function upright(n:Node){
  return n.snap==='surface'&&!n.anchor&&!n.rotation[0]&&!n.rotation[2]&&
    (n.body.kind==='prop'||(n.body.kind==='shape'&&!['arch','extrusion'].includes(n.body.shape)))
}

function otherSupport(site:Compiled,id:string,p:XZ,low:number,high:number){
  if(site.obstacles.some(o=>o.id!==id&&o.high>=low-contact&&o.low<high&&overlaps(o,p,0)))return true
  // Decorative assets without a walk collider can also hold a smaller prop.
  for(const obj of site.objects){
    const b=obj.body
    if(obj.id===id||b.kind!=='prop'||b.solid||obj.position[1]>=high)continue
    const item=site.library.get(b.asset)!
    const h=b.height??item.height
    if(obj.position[1]+h*obj.scale[1]<low-contact)continue
    const r=item.radius*h/item.height*Math.max(obj.scale[0],obj.scale[2])
    if(dist2(p,horizontal(obj.position))<=r*r)return true
  }
  return false
}

/** Resolve a horizontal edit BEFORE proposing it. A surface-relative offset
 * picked from a road should not follow the object into mid-air off the road.
 * Set explicitY even when the user typed the same Y, or requested dy=0.
 * Returns the original draft by identity unless it actually descends. */
export function relocate(site:Compiled,before:Node,draft:Node,explicitY=false):Node {
  const lift=before.position[1]
  if(explicitY||before.id!==draft.id||lift<=contact||lift!==draft.position[1]||
    !upright(before)||!upright(draft))return draft
  const from=horizontal(before.position),to=horizontal(draft.position)
  if(dist2(from,to)<1e-12)return draft
  const g=site.ground,base=g.height(from)+lift
  let leftDeck=false
  for(const road of g.decks){
    const support=g.deckAt(road,from)
    if(!support||Math.abs(support.y-base)>contact)continue
    if(g.deckAt(road,to))return draft
    leftDeck=true
  }
  if(!leftDeck||otherSupport(site,before.id,from,base,base))return draft
  const y=g.height(to)
  // Consider only supports below the unadjusted position, never jump up to
  // an overhead bridge. Keep ambiguous furniture contacts for manual review.
  const floor=g.floor(to,y+lift,contact)
  if(y+lift-floor<=contact||otherSupport(site,before.id,to,floor,y+lift))return draft
  return {...draft,position:v3(to,floor-y)}
}
