import {
  buildNavigation, deg, dist, doorPoint, entrySlabs, epsilon, horizontal, propBox, rotate,
  walker, wallDepth, worldXZ, type Compiled, type NavigationInput, type Obstacle, type XZ,
} from '../index.js'

// All clearances are in metres. A proposal is responsible for new or worsened
// faults, even if their cause is indirect (e.g. a child following a road).
type Problems=Map<string,{amount:number,message:string}>
function issue(out:Problems,key:string,amount:number,message:string){
  if(amount>(out.get(key)?.amount??0)+epsilon)out.set(key,{amount,message})
}

// Half extents projected onto the axes of a frame rotated by yaw degrees.
function project(o:Obstacle,yaw:number):XZ{
  if(o.round)return [o.half[0],o.half[0]]
  const angle=(o.yaw-yaw)*deg,c=Math.abs(Math.cos(angle)),s=Math.abs(Math.sin(angle))
  return [o.half[0]*c+o.half[1]*s,o.half[0]*s+o.half[1]*c]
}
function depth(a:Obstacle,b:Obstacle):number{
  if(a.round&&b.round)return a.half[0]+b.half[0]-dist(a.center,b.center)
  if(a.round)return depth(b,a)
  function gap(u:Obstacle,v:Obstacle):XZ{
    const [x,z]=rotate([v.center[0]-u.center[0],v.center[1]-u.center[1]],-u.yaw)
    return [Math.abs(x)-u.half[0],Math.abs(z)-u.half[1]]
  }
  const [x,z]=gap(a,b)
  if(b.round){
    const signed=Math.hypot(Math.max(0,x),Math.max(0,z))+Math.min(0,Math.max(x,z))
    return b.half[0]-signed
  }
  // Separating axes of both oriented boxes. Touching faces are permitted.
  const [u,v]=gap(b,a),ab=project(b,a.yaw),ba=project(a,b.yaw)
  return Math.min(ab[0]-x,ab[1]-z,ba[0]-u,ba[1]-v)
}

function geometry(site:Compiled,out:Problems){
  const half=site.world.terrain.span/2
  const volumes=site.obstacles.slice()
  function edge(id:string,name:string,reach:number){
    issue(out,'edge:'+id,reach-half,'「'+name+'」伸出了地图，请往里挪或缩小。')
  }
  for(const n of site.world.nodes){
    if(!n.visible||n.rest&&!site.byId.has(n.id))continue
    const b=n.body,at=site.byId.get(n.id)??n
    function point([x,z]:XZ,pad=0){
      edge(n.id,n.name,Math.max(Math.abs(x),Math.abs(z))+pad)
    }
    if(b.kind==='path'){
      const road=site.ground.roads.get(n.id)!
      // Use the actual clipped road and kerb vertices. Padding the endpoint
      // by half the width along its tangent would invent a round end cap.
      if(b.use==='road')edge(n.id,n.name,half-site.ground.streetMargin(road))
      else for(const p of road.curve.points)point(p,road.width/2)
    }else if(b.kind==='prop'&&!b.solid){
      // Hand-placed decoration still occupies space in the editor. Keep this
      // proxy out of navigation and allow instanced ground cover to mingle.
      const item=site.library.get(b.asset)!,h=b.height??item.height
      const radius=item.radius*h/item.height*Math.max(at.scale[0],at.scale[2])
      volumes.push(propBox(at,item)??{id:n.id,center:horizontal(at.position),yaw:at.rotation[1],
        low:at.position[1],high:at.position[1]+h*at.scale[1],round:true,half:[radius,radius]})
    }else if('area' in b&&b.area){
      for(const p of b.area)point(worldXZ(at,p))
    }else if(b.kind==='building'){
      for(const slab of entrySlabs(b))for(const x of [-1,1])for(const z of [-1,1])
        point(worldXZ(at,[x*slab.width/2,slab.z+z*slab.depth/2]))
    }else point(horizontal(at.position))
  }
  const sorted=volumes.map(o=>{
    const [x,z]=project(o,0),[cx,cz]=o.center
    const node=site.byId.get(o.id)!
    edge(node.id,node.name,Math.max(Math.abs(cx)+x,Math.abs(cz)+z))
    return {o,node,left:cx-x,right:cx+x,top:cz-z,bottom:cz+z}
  }).sort((a,b)=>a.left-b.left)
  for(const [i,a] of sorted.entries())for(let j=i+1;j<sorted.length&&sorted[j].left<a.right;j++){
    const b=sorted[j]
    if(a.bottom<=b.top||a.top>=b.bottom||a.node.id===b.node.id)continue
    // Supported items may legitimately sit below their parent's bounding top.
    // Session validates the actual support plane before this check.
    if(a.node.rest===b.node.id||b.node.rest===a.node.id)continue
    const vertical=Math.min(a.o.high-b.o.low,b.o.high-a.o.low)
    if(vertical<=epsilon)continue
    const overlap=Math.min(vertical,depth(a.o,b.o))
    if(overlap>epsilon)issue(out,'pair:'+[a.node.id,b.node.id].sort().join(':'),overlap,
      '「'+a.node.name+'」和「'+b.node.name+'」的占地重叠了，请挪开一点。')
  }
}

// Probe across the threshold rather than testing a line to the room centre.
// Furniture farther inside should not count as a blocked door.
function doors(site:Compiled,out:Problems){
  const markers:NonNullable<NavigationInput['markers']>=[],links:NonNullable<NavigationInput['links']>=[]
  const names=new Map<string,{key:string,name:string}>()
  for(const n of site.objects){
    const b=n.body
    if(b.kind!=='building'||b.entry==='closed')continue
    for(const side of ['front','back'] as const){
      if(side==='back'&&b.entry!=='through')continue
      const id='d'+links.length,from=id+'a',to=id+'b'
      const inset=wallDepth/2+walker.radius/n.scale[2]
      const z=(side==='front'?1:-1)*(b.depth/2-inset)
      markers.push({id:from,at:doorPoint(n,side)},{id:to,at:worldXZ(n,[0,z])})
      links.push({id,from,to,twoWay:true})
      names.set(id,{key:n.id+':'+side,name:'「'+n.name+'」的'+(side==='front'?'前门':'后门')})
    }
  }
  if(!links.length)return 0
  const graph=buildNavigation(site,{worldId:site.world.id,markers,links},{mode:'links'})
  let passed=0
  for(const {id,from,to} of links){
    const {key,name}=names.get(id)!
    for(const [a,b] of [[from,to],[to,from]]){
      if(graph.costs(a,[b])[0]!==null)passed++
      else issue(out,'door:'+key+':'+a.at(-1),1,name+'走不通了，请给门口留出空间。')
    }
  }
  return passed
}

function roads(site:Compiled,out:Problems){
  const markers=site.ground.decks.flatMap(({node},i)=>[0,1].map(t=>({id:'r'+i+'_'+t,path:node.id,t})))
  const graph=buildNavigation(site,{worldId:site.world.id,markers})
  // A bypass must not conceal a blocked centreline. Failed turns with no
  // source can simply be grade-separated crossings, checked by reachability.
  for(const r of graph.rejections){
    if(!r.source)continue
    const key=['road',r.source,r.reason,r.blocker].join(':')
    const name=site.byId.get(r.source)!.name
    const cause=r.blocker&&r.blocker!==r.source&&site.byId.get(r.blocker)?.name
    const hint=cause?'，请检查「'+cause+'」':r.reason==='narrow'?'，请加宽路面':r.reason==='water'?'，有一段在水下':''
    issue(out,key,(out.get(key)?.amount??0)+1,'「'+name+'」中心线走不通'+hint+'。')
  }
  return {graph,markers}
}

function compareRoads(before:ReturnType<typeof roads>,after:ReturnType<typeof roads>){
  // Match endpoints by persistent path ID and parameter, never array order.
  const old=new Map(before.markers.map(m=>[m.path+':'+m.t,m.id]))
  const endpoints=after.markers.map(m=>({...m,prior:old.get(m.path+':'+m.t)}))
  const retained=endpoints.filter(m=>m.prior)
  const previous=retained.map(m=>m.prior!),current=retained.map(m=>m.id)
  let passed=0
  for(const [i,start] of endpoints.entries()){
    const g=after.graph
    if(g.costs(start.id,[endpoints[i^1].id])[0]!==null)passed++
    if(!start.prior)continue
    const prior=before.graph.costs(start.prior,previous),next=g.costs(start.id,current)
    if(prior.some((cost,k)=>cost!==null&&next[k]===null))
      throw Error('原来连通的路口断开了，请让路段相接并留出通道。')
  }
  return passed
}

// Without authored roads probe a 5 × 5 grid, with full pedestrian collision
// sampling along every edge. A single blocked grid line can be bypassed.
function openGround(site:Compiled){
  const spacing=(site.world.terrain.span/2-2*walker.radius)/2
  const markers:NonNullable<NavigationInput['markers']>=[]
  const sides=[0,1].flatMap(axis=>[-1,1].map(sign=>[-2,-1,0,1,2].map(offset=>{
    const id='p'+markers.length,edge=2*sign*spacing,v=offset*spacing
    markers.push({id,at:axis?[v,edge]:[edge,v]})
    return id
  })))
  const graph=buildNavigation(site,{worldId:site.world.id,markers},{mode:'square',spacing})
  return sides.map((starts,i)=>starts.some(id=>graph.costs(id,sides[i^1]).some(c=>c!==null)))
}

/** Compare compiled preview and accepted base. walks counts successful
 * directed reachability probes, not frames, simulation steps or playtests. */
export function checkCandidate(before:Compiled,after:Compiled):{walks:number,notes:string[]}{
  if(before.world.id!==after.world.id)throw Error('预览与当前地图不匹配。')
  const old:Problems=new Map(),next:Problems=new Map()
  const reject=()=>{
    for(const [key,v] of next)if(v.amount>(old.get(key)?.amount??0)+epsilon)throw Error(v.message)
  }
  geometry(before,old)
  geometry(after,next)
  reject()
  doors(before,old)
  let walks=doors(after,next)
  reject()
  const notes:string[]=[]
  if(after.ground.decks.length){
    const a=roads(before,old),b=roads(after,next)
    reject()
    walks+=compareRoads(a,b)
    notes.push('已检查路面、入口和原有路口的连通性。')
  }else{
    const a=openGround(before),b=openGround(after)
    walks+=b.filter(Boolean).length
    // A new coastline or island need not reach the old map edges.
    const sameGround=JSON.stringify(before.world.terrain)===JSON.stringify(after.world.terrain)
    if(sameGround&&a.some((ok,i)=>ok&&!b[i]))throw Error('地块两端原本能走通，这次没找到通道，请留出缺口。')
    notes.push('没有道路，已按 5 × 5 格网抽查地块两端。')
  }
  if(next.size)notes.push('仍有原先的空间问题，本次没有加重。')
  if(!walks)notes.push('本次抽查未找到可通行路线。')
  return {walks,notes}
}
