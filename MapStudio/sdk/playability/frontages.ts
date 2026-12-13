import {
  Session, alignEntrance, clamp, compile, defaultGradeLimit, dist, doorOwner, doorPoint,
  hasDoorFrame, hash, horizontal, landing, mid, nodeSchema, opening, overlaps, v3, walk,
  walker, worldXZ, type Compiled, type Door, type Node, type Op, type Road, type XYZ, type XZ,
} from '../index.js'

type Access = { inside:XZ, tread:XZ, street:XZ, streetId:string, owner:string }

/** Validate the entire paved width outside the stair, not only the centre of
 * the character. A front path is a short, dry, terrain-following walkway. */
function clearStrip(site:Compiled, access:Access, width:number) {
  const {tread,street,owner}=access, distance=dist(tread,street)
  const count=Math.max(1,Math.ceil(distance/walker.radius))
  const half=width/2, bound=site.world.terrain.span/2
  const normal:XZ=distance?[(street[1]-tread[1])/distance,(tread[0]-street[0])/distance]:[0,0]
  const barriers=[...site.ground.roads.values()].filter(r=>r.node.visible&&['wall','rail','fence','river'].includes(r.route.use))
  const previous:number[]=[]
  for(let i=0;i<=count;i++){
    const p=mid(tread,street,i/count), y=site.ground.height(p)
    if(site.obstacles.some(o=>o.id!==owner&&o.low<y+.055+walker.height&&o.high>y+.055&&overlaps(o,p,half)))return false
    if(barriers.some(r=>r.curve.nearest(p).distance<half+r.width/2))return false
    for(const [j,offset] of [-half,0,half].entries()){
      const q:XZ=[p[0]+offset*normal[0],p[1]+offset*normal[1]]
      const h=site.ground.height(q),water=site.ground.waterAt(q)
      if(Math.max(Math.abs(q[0]),Math.abs(q[1]))>bound||water!==null&&water>h)return false
      if(i&&Math.abs(h-previous[j])>defaultGradeLimit*distance/count+1e-6)return false
      if(j&&Math.abs(h-previous[j-1])>half*defaultGradeLimit+1e-6)return false
      previous[j]=h
    }
  }
  return true
}

/** Test the opened doorway itself and its two-way grade transition at the
 * real walking height. Choosing the highest surface would jump onto bridges. */
function crosses(site:Compiled, access:Access) {
  const {inside,tread,street,streetId,owner}=access
  const b=site.byId.get(owner)!, r=site.ground.roads.get(streetId)!
  const homeY=b.position[1]+landing*b.scale[1], streetY=site.ground.streetHeight(r,street)
  const go=(points:XZ[],fromY:number,toY:number)=>{
    let foot:XYZ=v3(points[0],fromY)
    for(const p of points.slice(1)){
      const next=walk(site,foot,p[0]-foot[0],p[1]-foot[2],walker.radius,walker.step,{wade:0})
      if(dist(horizontal(next),p)>1e-5)return false
      foot=next
    }
    return Math.abs(foot[1]-toY)<.02
  }
  return go([inside,tread,street],homeY,streetY)&&go([street,tread,inside],streetY,homeY)
}

function pathId(owner:string, nodes:ReadonlyMap<string,Node>) {
  const base='frontage_'+hash(owner).toString(36)
  let id=base
  for(let i=1;nodes.has(id);i++)id=base+'_'+i
  return id
}

/** Plan entrances only for the supplied authored buildings. One Op[] is one
 * caller-owned Session.propose preview. Never turn, move or unlock a building.
 * Frontage roads meet the street centreline so path-mode navigation can join
 * the networks. Linked endpoints follow subsequent edits to their building. */
export function planFrontages(site:Compiled,buildingIds:readonly string[]):Op[] {
  const nodes=new Map(site.world.nodes.map(n=>[n.id,n]))
  const linked=new Set(site.world.nodes.flatMap(n=>n.body.kind==='path'&&n.body.door?[n.body.door.building]:[]))
  const streetIds=site.ground.decks.filter(r=>r.route.use==='road'&&!r.route.door&&r.node.snap==='surface'&&
    !r.route.height&&!r.node.position[1]&&r.width>=walker.radius*2).map(r=>r.node.id)
  const ops:Op[]=[], verified:Access[]=[]
  let current=site
  for(const id of new Set(buildingIds)){
    const source=nodes.get(id)
    if(!source||source.body.kind!=='building'||source.locked||!source.visible||linked.has(id)||
      source.snap!=='surface'||source.rest||source.position[1]||source.rotation[0]||source.rotation[2]||
      !hasDoorFrame(source.body.frame)||!streetIds.length)continue
    const body=source.body, section=opening(body), clear=section.clear*source.scale[0]
    if(clear<=walker.radius*2||section.clearance*source.scale[1]<walker.height||
      source.anchor&&current.ground.roads.get(source.anchor.path)?.route.door)continue
    const owner=doorOwner(nodes,id)
    const opened:Node=body.entry==='closed'?{...source,body:{...body,entry:'front'}}:source
    const edit:Op[]=opened===source?[]:[{op:'replace',node:opened}]
    const sides:Door['side'][]=body.entry==='through'?['front','back']:['front']
    const choices:{access:Access,road:Road,side:Door['side'],width:number,cost:number,already:boolean}[]=[]
    for(const side of sides){
      const sign=side==='front'?1:-1
      const tread=doorPoint({...owner,body:opened.body},side)
      const inside=worldXZ(owner,[0,sign*Math.max(0,body.depth/2-(walker.radius+.45)/owner.scale[2])])
      const center=horizontal(owner.position), extent=dist(tread,center)
      const outward:XZ=[(tread[0]-center[0])/extent,(tread[1]-center[1])/extent]
      for(const roadId of streetIds){
        const road=current.ground.roads.get(roadId)!
        const near=road.curve.nearest(tread)
        const reach=Math.max(body.width*owner.scale[0],body.depth*owner.scale[2])*2+road.width/2
        if(near.distance>reach)continue
        const width=Math.min(1.8,clear,road.width), already=!!current.ground.deckAt(road,tread,false)
        // If straight ahead is occupied, try neighbouring stations on this
        // street. Never run a driveway around the back wall or across a block.
        for(const offset of already?[0]:[0,width,-width,2*width,-2*width]){
          const street=road.curve.at(clamp(near.t+offset/road.curve.length)).point
          const length=dist(tread,street)
          if(length>reach||!already&&length<.01)continue
          const facing=(street[0]-tread[0])*outward[0]+(street[1]-tread[1])*outward[1]
          if(length>.01&&facing<length*.5)continue
          choices.push({access:{inside,tread,street,streetId:road.node.id,owner:id},
            road,side,width,already,cost:length})
        }
      }
    }
    choices.sort((a,b)=>a.cost-b.cost)
    let session:Session|undefined
    for(const {access,road,width,side,already} of choices){
      if(!clearStrip(current,access,width))continue
      const change=edit.slice()
      if(!already){
        const path=alignEntrance(nodeSchema.parse({id:pathId(id,nodes),name:(source.name+'门前路').slice(0,256),
          body:{kind:'path',use:'road',surface:road.route.surface,curve:0,border:false,width,
            door:{building:id,side},points:[access.street,access.tread]}}),{...owner,body:opened.body})
        change.push({op:'insert',node:path})
      }
      if(!change.length&&crosses(current,access))break
      if(!change.length)continue
      // Session enforces locked derived poses, grade limits and the door
      // constraint as a single edit. Discard every private scratch preview.
      let candidate:Compiled
      try{
        session??=new Session(current.world)
        const draft=session.propose(change)
        try{candidate=compile(draft.world)}finally{session.discard(draft.id)}
      }catch{continue}
      if(!clearStrip(candidate,access,width)||!crosses(candidate,access)||!verified.every(a=>crosses(candidate,a)))continue
      ops.push(...change)
      current=candidate
      verified.push(access)
      for(const op of change)if(op.op==='insert'||op.op==='replace')nodes.set(op.node.id,current.world.nodes.find(n=>n.id===op.node.id)!)
      break
    }
  }
  return ops
}
