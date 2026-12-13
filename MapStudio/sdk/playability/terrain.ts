import {
  Session, checkDerivedChanges, clamp, compile, deg, edgeDistance, hash, inside,
  kerbHalfWidth, placeFootprint, rng, rotate, v3, walker, xz,
  type Compiled, type Op, type XZ,
} from '../index.js'

/** Radius and setbacks in horizontal metres. Keep a pedestrian-width strip
 * outside the footprint and leave the whole graded road shoulder undisturbed. */
function availableSpace(site:Compiled,point:XZ){
  const {ground,world}=site
  const [x,z]=point
  let room=world.terrain.span/2-Math.max(Math.abs(x),Math.abs(z))
  let yaw=world.terrain.bearing,nearest=Infinity
  for(const {curve,route,width,node} of ground.roads.values()){
    if(!node.visible&&!node.locked)continue
    const hit=curve.nearest(point)
    const shoulder=route.gradeLimit!==undefined?clamp(width+.4,2.4,12):
      route.use==='river'?width*.24:kerbHalfWidth
    const distance=hit.distance-width/2-shoulder
    if(distance<nearest){
      nearest=distance
      yaw=curve.at(hit.t).yaw
    }
    room=Math.min(room,distance)
  }
  for(const {patch,node,points} of ground.masks){
    if(!node.locked&&(patch.mode==='paint'||patch.mode==='clear'))continue
    // Measure the complete boundary. A thin protection strip between two
    // sample points must still cap the radius, even with feathered edges.
    if(inside(point,points))return {radius:0,yaw}
    room=Math.min(room,edgeDistance(point,points))
  }
  for(const node of site.objects){
    if(node.body.kind==='path'||node.body.kind==='patch')continue
    const [u,v]=rotate([x-node.position[0],z-node.position[2]],-node.rotation[1])
    const {width,depth}=placeFootprint(site,node)
    const gap=Math.hypot(Math.max(0,Math.abs(u)-width/2),Math.max(0,Math.abs(v)-depth/2))
    room=Math.min(room,gap)
  }
  return {radius:Math.min(room-2*walker.radius,world.terrain.span*.16,32),yaw}
}

/** Terrain-only grade, measured over the SDK's one-metre slope baseline.
 * Keep the new flank below rise/run 1:2 at the sampled grade. For a global
 * lake also check the surrounding shore, which has no polygon boundary. */
function liftBudget(site:Compiled,[x,z]:XZ,radius:number){
  const {ground,world}=site
  const lake=world.terrain.water
  const reach=radius+2*walker.radius
  const count=Math.ceil(reach)
  const pitch=reach/count
  let grade=0
  for(let i=-count;i<=count;i++)for(let j=-count;j<=count;j++){
    if(i*i+j*j>count*count)continue
    const p:XZ=[x+i*pitch,z+j*pitch]
    if(lake!==null&&ground.height(p)<=lake+walker.step)return 0
    grade=Math.max(grade,Math.tan(ground.slope(p)*deg))
    if(grade>=.5)return 0
  }
  // The peak derivative of Ground.makeMask's smoothstep is 1.5 / fade.
  return (.5-grade)/1.5
}

/** One click adds a single editable rise. The long axis follows the nearest
 * route. The low-frequency lobes stay inside the measured clearance disc. */
export function planLandform(site:Compiled,point:XZ):Op[]{
  if(!xz.safeParse(point).success)return []
  const {radius,yaw}=availableSpace(site,point)
  const key=hash([site.world.seed,...point].join('/')).toString(36)
  const random=rng(key)
  const phase=random()*2*Math.PI
  const base='rise_'+key
  let id=base
  const ids=new Set(site.world.nodes.map(n=>n.id))
  for(let i=1;ids.has(id)||site.byId.has(id);i++)id=base+'_'+i

  // A large brush can reach the shoreline or a steep bank. Retry at the
  // clicked point with a smaller footprint, never relocate the edit.
  for(let size=radius;size>=1.6;size*=.7){
    const budget=liftBudget(site,point,size)
    if(!budget)continue
    const area=Array.from({length:36},(_,i):XZ=>{
      const a=2*Math.PI*i/36
      const r=size*(.88+.08*Math.sin(3*a+phase)+.04*Math.cos(5*a-phase))
      return [.76*r*Math.cos(a),r*Math.sin(a)]
    })
    const fade=edgeDistance([0,0],area)
    const amount=budget*fade
    if(amount<.2)continue
    const ops:Op[]=[{op:'insert',node:{id,name:'缓坡',position:v3(point),rotation:[0,yaw,0],
      body:{kind:'patch',mode:'raise',area,amount,fade}}}]
    // Ground support and procedural populations can change indirectly even
    // when a patch misses all authored pivots. Never move them on this click.
    const trial=new Session(site.world)
    try{
      const preview=trial.propose(ops)
      try{
        const candidate=compile(preview.world)
        const delta=checkDerivedChanges(site,candidate)
        if(!delta.moved.length&&!delta.scatter.length&&
          candidate.ground.height(point)-site.ground.height(point)>=.2)return ops
      }finally{trial.discard(preview.id)}
    }catch{
      // A protected dependency or invalid roadbed can reject the transaction.
      continue
    }
  }
  return []
}
