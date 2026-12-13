// node --import tsx tests/playability/district-check.mjs before.json after.json
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { blank, buildNavigation, compile, dist, doorPoint, entrySlabs, horizontal, landing,
  replayWalk, Session, v3, walk, walker, worldXZ } from '../../sdk/index.ts'
import { evaluatePlaySpace, suggestRepair } from '../../sdk/playability/index.ts'
import { twoPoints } from '../../app/playability/probe.ts'
import { Texture, TextureLoader } from 'three'

// The archive module imports tree materials that require an HTML image at
// module initialization. This test has no renderer and uses no media files.
async function archiveTools(){
  const load=TextureLoader.prototype.load
  try{
    TextureLoader.prototype.load=()=>new Texture()
    return await import('../../app/files.ts')
  }finally{TextureLoader.prototype.load=load}
}
const {openProject,saveProject}=await archiveTools()

const [before,after]=process.argv.slice(2)
assert.ok(before&&after,'请提供原版和新版的街区编辑指令文件。')
const root=process.env.PLAY_REVIEW||join(homedir(),'Documents','ZaojingReview','street-1213-player')
await mkdir(root,{recursive:true})
const output=await mkdtemp(join(root,'district-'))
console.log(output)
const save=(name,data)=>writeFile(join(output,name),JSON.stringify(data,null,2))
const paths={mode:'paths',resolution:.125}
const maxStride=.075

function statistics(values){
  values.sort((a,b)=>a-b)
  const at=p=>values[Math.round((values.length-1)*p)]
  return {min:at(0),p05:at(.05),median:at(.5),p95:at(.95),max:at(1),range:at(1)-at(0)}
}

function profile(ground,span){
  const height=[],slope=[]
  const intervals=Math.min(256,Math.ceil(span)),spacing=span/intervals
  for(let i=0;i<intervals;i++)for(let j=0;j<intervals;j++){
    const point=[(i+.5)*spacing-span/2,(j+.5)*spacing-span/2]
    height.push(ground.height(point))
    slope.push(ground.slope(point))
  }
  return {spanM:span,spacingM:spacing,samples:height.length,heightM:statistics(height),slopeDeg:statistics(slope)}
}

// Contract reciprocal turns at one junction before counting paths that close
// a loop. Three intersecting streets must not form a fictitious tiny cycle.
function roadNetwork(graph){
  const parents=graph.vertices.map((_,i)=>i)
  function rootOf(i){
    while(parents[i]!==i){
      parents[i]=parents[parents[i]]
      i=parents[i]
    }
    return i
  }
  const shared=graph.edges.flat().filter(e=>e.from<e.to&&
    graph.edges[e.to].some(back=>back.kind===e.kind&&back.to===e.from&&back.source===e.source))
  for(const e of shared)if(e.kind==='turn')parents[rootOf(e.from)]=rootOf(e.to)
  const streets=shared.filter(e=>e.kind==='path')
  let loops=0
  for(const e of streets){
    const a=rootOf(e.from),b=rootOf(e.to)
    if(a===b)loops++
    else parents[b]=a
  }
  return {bidirectionalComponents:new Set(streets.map(e=>rootOf(e.from))).size,
    bidirectionalLoops:loops,bidirectionalLengthM:streets.reduce((sum,e)=>sum+e.length,0)}
}

function network(site,data){
  const graph=buildNavigation(site,data,paths)
  function journey(from,to){
    const route=graph.route(from,to)
    if(!route)return null
    const ordered=route.segments.filter(s=>s.kind==='path').map(s=>s.source)
    return {lengthM:route.length,minWidthM:route.minWidth,maxSlopeDeg:route.maxSlope,detour:route.detour,
      roads:ordered.filter((id,i)=>!i||id!==ordered[i-1]),replay:replayWalk(site,route,paths)}
  }
  return {...roadNetwork(graph),forward:journey('A','B'),backward:journey('B','A'),rejections:graph.rejections}
}

// Drive actual feet by the requested displacements, without resetting them at
// a tread, a road segment or the turn-around. Record the first missed target.
function roundTrip(site,start,streetY,stations){
  let feet=start,distanceM=0,steps=0
  const targets=[...stations,...stations.slice(0,-1).reverse(),horizontal(start)]
  const points=[horizontal(start),...targets]
  let streetFeet
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i]
    const n=Math.max(1,Math.ceil(dist(a,b)/maxStride))
    for(let j=1;j<=n;j++){
      const dx=(b[0]-a[0])/n,dz=(b[1]-a[1])/n
      feet=walk(site,feet,dx,dz)
      distanceM+=Math.hypot(dx,dz)
      steps++
      const expected=[a[0]+dx*j,a[1]+dz*j]
      if(dist(horizontal(feet),expected)>.0001)return {arrived:false,feet,expected,steps}
    }
    if(i===stations.length)streetFeet=feet
  }
  const arrived=Math.abs(streetFeet[1]-streetY)<.02&&Math.abs(feet[1]-start[1])<.02
  return {arrived,streetFeet,feet,steps,distanceM}
}

function doorway(site,building,side,data){
  const {ground}=site
  const step=doorPoint(building,side)
  const apron=ground.decks.find(r=>r.route.door?.building===building.id&&r.route.door.side===side)
  const meeting=apron?apron.curve.at(0).point:step
  const nearest=ground.decks.filter(r=>!r.route.door&&ground.deckAt(r,meeting,false))
    .map(road=>({road,...road.curve.nearest(meeting)})).sort((a,b)=>a.distance-b.distance)[0]
  const details={side,step,apron:apron?.node.id??null}
  if(!nearest)return {...details,connection:'gap'}
  const {road,t}=nearest
  const street=road.curve.at(t).point
  const start=v3(horizontal(building.position),building.position[1]+landing*building.scale[1])
  const sign=side==='front'?1:-1
  const stairs=entrySlabs(building.body).filter(slab=>slab.z*sign>0)
    .map(slab=>worldXZ(building,[0,slab.z]))
  const stations=[...stairs,step,...(apron?apron.curve.points.slice(0,-1).reverse():[]),street]
  const walked=roundTrip(site,start,ground.roadHeight(road,t),stations)
  const door=apron?{path:apron.node.id,t:1}:{at:step}
  const graph=buildNavigation(site,{...data,markers:[...data.markers,{id:'entrance',...door},
    {id:'street',path:road.node.id,t}]},paths)
  return {...details,street:road.node.id,connection:apron?'linked':'direct',walked,
    toStreetM:graph.route('entrance','street')?.length??null,
    fromStreetM:graph.route('street','entrance')?.length??null,
    fromFirstPinM:graph.route('A','entrance')?.length??null}
}

function buildingAccess(site,data){
  return site.objects.filter(n=>n.body.kind==='building'&&n.visible).map(building=>{
    const sides=building.body.entry==='through'?['front','back']:building.body.entry==='front'?['front']:[]
    return {id:building.id,name:building.name,entry:building.body.entry,
      doors:sides.map(side=>doorway(site,building,side,data))}
  })
}

// Keep the tested road in the route. Between two junctions a shorter route
// elsewhere in the district could otherwise hide a severed hillside path.
function roadChecks(site){
  const roads=site.ground.decks.filter(r=>!r.route.door)
  const markers=roads.flatMap((r,i)=>[0,.5,1].map((t,j)=>({id:'sample'+i+'_'+j,path:r.node.id,t})))
  const graph=buildNavigation(site,{worldId:site.world.id,markers},paths)
  return roads.map((r,i)=>{
    function test(indices){
      const routes=indices.slice(1).map((to,j)=>graph.route('sample'+i+'_'+indices[j],'sample'+i+'_'+to))
      if(routes.some(path=>!path||path.segments.some(e=>e.kind==='path'&&e.source!==r.node.id)))return null
      const points=routes.flatMap((path,index)=>path.points.slice(index?1:0))
      const segments=routes.flatMap(path=>path.segments)
      const heights=points.map(p=>p[1])
      return {lengthM:routes[0].length+routes[1].length,riseM:Math.max(...heights)-Math.min(...heights),
        minWidthM:Math.min(...routes.map(a=>a.minWidth)),maxSlopeDeg:Math.max(...routes.map(a=>a.maxSlope)),
        replay:replayWalk(site,{points,segments},paths)}
    }
    return {id:r.node.id,forward:test([0,1,2]),backward:test([2,1,0])}
  })
}

async function inspect(input,name){
  const source=await readFile(input)
  const {pins,ops}=JSON.parse(source)
  const draft=new Session(blank())
  const initial=draft.propose(ops,'街坊实测')
  const confirmed=draft.approve(initial.id)
  const file=name+'.zaojing'
  const blob=await saveProject(confirmed,new Map())
  await writeFile(join(output,file),new Uint8Array(await blob.arrayBuffer()))
  const loaded=await openProject(new File([await readFile(join(output,file))],file))
  assert.deepEqual(loaded.world,confirmed)
  const session=new Session(loaded.world),site=compile(session.world)
  const rules=twoPoints(site.world,pins.slice(0,2),{radius:walker.radius,spacing:1,margin:8,maxRelative:.1})
  const row=evaluatePlaySpace(site,rules).routes[0]
  const blocked=row.directFailure?.blocker
  const streets=network(site,rules.data)
  const buildings=buildingAccess(site,rules.data)
  let preview=null
  if(blocked){
    const repair=suggestRepair(site,rules,row.id,blocked)
    if(repair.length){
      const p=session.propose(repair,'检查路网恢复')
      try{preview={ops:repair,streets:network(compile(p.world),rules.data)}}
      finally{session.discard(p.id)}
      assert.deepEqual(session.world,confirmed)
    }
  }
  const report={input:resolve(input),sha256:createHash('sha256').update(source).digest('hex'),pins,
    walker,maxStrideM:maxStride,paths,rules,buildings,streets,preview,roadChecks:roadChecks(site),
    roads:site.ground.decks.map(r=>({id:r.node.id,name:r.node.name,lengthM:r.curve.length,widthM:r.width})),
    grid:{directFailure:row.directFailure,lengthM:row.journey?.length??null,walk:row.walk},
    terrain:profile(site.ground,site.world.terrain.span)}
  await save(name+'.json',report)
  const entries=buildings.flatMap(b=>b.doors)
  console.log(name,{buildings:buildings.length,doors:entries.length,walked:entries.filter(d=>d.walked?.arrived).length,
    routesM:[streets.forward?.lengthM,streets.backward?.lengthM],loops:streets.bidirectionalLoops,
    previewLoops:preview?.streets.bidirectionalLoops,terrain:report.terrain})
  return site
}

const original=await inspect(before,'before')
const revised=await inspect(after,'after')
const commonSpan=Math.min(original.world.terrain.span,revised.world.terrain.span)
await save('same-area.json',{before:profile(original.ground,commonSpan),after:profile(revised.ground,commonSpan)})
