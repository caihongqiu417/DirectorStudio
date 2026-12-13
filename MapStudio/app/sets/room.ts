import {horizontal,landing,landingHeight,localXZ,opening,wallDepth,worldXZ,walker,v3,
  type Compiled,type Contact,type Node,type View,type XZ} from '../../sdk/index.js'

/** Start just inside the opening, looking into the room. The camera is a
 * temporary inspection view. It creates neither a bookmark nor a spawn. */
export function insideView(n:Node,aspect:number):View{
  const b=n.body
  if(b.kind!=='building'||b.entry==='closed')throw Error('请先选一栋能进门的房子。')
  const [,sy,sz]=n.scale
  const z=b.depth/2-wallDepth/2-walker.radius/sz
  if(z<=0)throw Error('屋里太窄，请从门外查看。')
  const floor=n.position[1]+sy*landing
  const eye=Math.min(1.67,opening(b).clearance*sy*.86)
  return {eye:v3(worldXZ(n,[0,z]),floor+eye),target:v3(worldXZ(n,[0,-z*.22]),floor+eye*.3),aspect,fov:66}
}
export function isInside(n:Node,p:XZ){
  if(n.body.kind!=='building'||n.body.entry==='closed')return false
  const [x,z]=localXZ(n,p)
  return 2*Math.abs(x)<n.body.width-wallDepth&&2*Math.abs(z)<n.body.depth-wallDepth
}
export function flatFloor(site:Compiled,hit:Contact){
  if(!hit.id||!hit.normal||hit.normal[1]<.999)return false
  const n=site.byId.get(hit.id),p=horizontal(hit.point)
  if(!n||n.body.kind!=='building'||!isInside(n,p))return false
  const level=landingHeight(n,n.body,p)
  // World metres. Allow 2 mm for triangle and float depth rounding only.
  if(level===undefined||Math.abs(level-hit.point[1])>.002)return false
  return Math.abs(level-site.ground.floor(p,site.ground.height(p),walker.step))<=.002
}
