/** CPU only. node --import tsx tests/grade-mesh.mjs <checks folder> <tag> [source|0.18] [case filter]
 * Uses saved worlds, without inference, a canvas, GPU or the generated dist SDK. */
import {strict as assert} from 'node:assert'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {unzipSync,strFromU8} from 'fflate'
import {Ray,Vector3,DoubleSide} from 'three'
import {MeshBVH} from 'three-mesh-bvh'
import {blank,compile,readWorld,rect,rotate} from '../sdk/index.ts'
import {Palette,TextureBank,disposeGeometry} from '../renderer/kit.ts'
import {terrain,meadow} from '../renderer/landscape.ts'
import {ribbon} from '../renderer/routes.ts'

const [checks,tag,mode='source',filter='']=process.argv.slice(2)
assert.ok(checks&&tag&&/^[a-z0-9-]+$/.test(tag))
const limit=mode==='source'?undefined:Number(mode)
assert.ok(limit===undefined||limit>=.02&&limit<=1)
const sha=b=>createHash('sha256').update(b).digest('hex')
const files=['sdk/roadbed.ts','sdk/land.ts','sdk/streets.ts','renderer/routes.ts','renderer/landscape.ts','renderer/meadow.ts']
const hashes=Object.fromEntries(files.map(path=>[path,sha(readFileSync(new URL('../'+path,import.meta.url)))]))
const jobs=JSON.parse(readFileSync(join(checks,'..','道路全程-过程批次.json')))
const cases=jobs.map(({batch,id})=>{
  const key=batch+'/'+id
  const data=readFileSync(join(checks,'..',key,'reopened.zaojing'))
  return {key,sha:sha(data),world:readWorld(JSON.parse(strFromU8(unzipSync(data)['world.json'])))}
})
// Same 9 m relief, lengths and placement used by the initial road profile study.
for(const span of [48,96,192])for(const reverse of [false,true]){
  const width=span/24,length=span*.82,points=[[0,-length/2],[0,length/2]]
  const nodes=[
    {id:'lane',name:'generated',rotation:[0,21,0],body:{kind:'path',points:reverse?points.reverse():points,width}},
    {id:'entry',name:'gate',scale:[1.22,.87,.85],anchor:{path:'lane',t:reverse?.57:.43,side:(reverse?-1:1)*(width/2+4.56+1),face:true},
      body:{kind:'building',width:7,depth:8,floorHeight:4.8,entry:'through',frame:'portal'}},
  ]
  const terrain={span,relief:9,form:'hills',bearing:36,gradeEntries:true,profile:'weathered'}
  cases.push({key:'test/'+span+(reverse?'r':'f'),world:readWorld({...blank('generated',82,'study'),nodes,terrain})})
  if(span===48&&!reverse){
    const cliff={id:'rise',name:'raised end',body:{kind:'patch',area:rect(rotate(points[0],21),4),mode:'raise',amount:22,fade:.15}}
    cases.push({key:'test/fixed-cliff',world:readWorld({...blank('generated',82,'study'),nodes:[...nodes,cliff],terrain})})
  }
}
cases.push({key:'test/plane',world:readWorld({...blank('flat',42,'flat'),terrain:{form:'plane',span:80},
  nodes:[{id:'flat',name:'flat',body:{kind:'path',border:false,width:6,points:[[-31,-28],[-13,19],[25,14],[32,-11]]}}]})})

// Only stub the empty texture bank's bitmap read. The vertices, triangulation
// and UV/material grouping come from the same renderer as interactive previews.
function tile(site,pal){
  const previous=Object.getOwnPropertyDescriptor(globalThis,'document')
  const ctx={translate(){},scale(){},fillRect(){},getImageData:()=>({data:new Uint8ClampedArray()})}
  Object.defineProperty(globalThis,'document',{configurable:true,value:{createElement:()=>({getContext:()=>ctx})}})
  try{return terrain(site,pal).mesh}
  finally{if(previous)Object.defineProperty(globalThis,'document',previous);else Reflect.deleteProperty(globalThis,'document')}
}
function raycast(mesh){
  assert.ok(mesh.isMesh&&mesh.geometry.index)
  assert.ok(mesh.position.lengthSq()===0&&mesh.quaternion.w===1&&mesh.scale.equals(new Vector3(1,1,1)))
  const bvh=new MeshBVH(mesh.geometry,{indirect:true})
  const ray=new Ray(new Vector3(),new Vector3(0,-1,0))
  return p=>{
    ray.origin.set(p[0],1e4,p[1])
    return bvh.raycastFirst(ray,DoubleSide)?.point.y
  }
}
function metric(){
  const values=[]
  let maximum,minimum
  return {
    add(value,p,stationM,offsetM){
      if(!Number.isFinite(value))throw Error('Non-finite height')
      if(!maximum||maximum.value<value)maximum={value,p,stationM,offsetM}
      if(!minimum||minimum.value>value)minimum={value,p,stationM,offsetM}
      values.push(value)
    },
    summarize(){
      if(!values.length)return {n:0}
      values.sort((a,b)=>a-b)
      const rank=q=>values[Math.ceil(q*values.length)-1]
      return {n:values.length,p05:rank(.05),p95:rank(.95),p99:rank(.99),maximum,minimum}
    }
  }
}
function measure(site){
  const {ground}=site,bank=new TextureBank(),pal=new Palette(site.world,bank)
  const mesh=tile(site,pal),land=raycast(mesh)
  const objects=ground.decks.filter(r=>r.route.use==='road').map(road=>{
    const group=ribbon(ground,road,pal)
    const [deck,kerb]=group.children
    assert.ok(deck&&group.children.length<=2)
    return {road,group,deck:raycast(deck),kerb:kerb&&raycast(kerb)}
  })
  const out=[]
  try{
    // The static mesh is also what GLB exports. Count real stationary roots,
    // not bounding volumes. Extra wind layers are covered by meadow.test.ts.
    let vegetation
    if(site.world.terrain.cover>0){
      const grass=meadow(site,{value:0},mesh.geometry)
      const p=grass.geometry.attributes.position,flex=grass.geometry.attributes.sway
      let roots=0,missing=0,floating=0,insideRoad=0,maxY=-Infinity
      for(let i=0;i<p.count;i++){
        if(flex.getX(i)!==0)continue
        const point=[p.getX(i),p.getZ(i)],y=land(point)
        roots++
        if(y===undefined){missing++;continue}
        const delta=p.getY(i)-y
        if(delta>.0001)floating++
        maxY=Math.max(maxY,delta)
        if(objects.some(o=>o.deck(point)!==undefined||o.kerb?.(point)!==undefined))insideRoad++
      }
      vegetation={roots,missing,floating,insideRoad,maxY}
      grass.geometry.dispose()
      grass.material.dispose()
    }
    for(const {road,group,deck,kerb} of objects){
      const {width,curve}=road
      const stats=Object.fromEntries(['asphaltError','terrainError','meshGap','floorError','kerbError','vergeError','centerError','centerSeam'].map(k=>[k,metric()]))
      const counts={probes:0,missingDeck:0,missingKerb:0,coveredByKerb:0,groundAbove:0,gapOver100mm:0,visibleTerrain:0,entryExcluded:0}
      const misses=[]
      const n=Math.ceil(curve.length/.125)
      const half=width/2
      const offsets=[0,...[-1,1].flatMap(sign=>[half*.5,Math.max(0,half-.16),half-.04,half+.25,half+1].map(d=>sign*d))]
      for(let k=0;k<n;k++){
        const t=(k+.5)/n,s=t*curve.length
        const [l,r]=[-1,1].map(sign=>deck(curve.at(t,.00005*sign).point))
        if(l!==undefined&&r!==undefined)stats.centerSeam.add(Math.abs(l-r),curve.at(t).point,s,0)
        for(const d of offsets){
          const p=curve.at(t,d).point,base=ground.height(p),bed=land(p)
          assert.notEqual(bed,undefined)
          if(Math.abs(d)>half){
            stats.vergeError.add(Math.abs(bed-base),p,s,d)
            continue
          }
          if(!ground.deckAt(road,p,false))continue
          counts.probes++
          const design=ground.streetHeight(road,p),surface=deck(p)
          const kerbY=ground.sections(road).height(p)
          const edge=kerb?.(p)
          if(surface===undefined){
            counts.missingDeck++
            if(edge!==undefined)counts.coveredByKerb++
            const q=curve.nearest(p,true)
            misses.push({stationM:s,offsetM:d,p,edgeDistance:half-q.distance,edge,kerbY,
              nearby:[.00005,.001,.01,.05,.2].map(delta=>[[-1,0],[1,0],[0,-1],[0,1]]
                .filter(([x,z])=>deck([p[0]+x*delta,p[1]+z*delta])!==undefined).length)})
            continue
          }
          if(kerbY!==undefined){
            if(edge===undefined)counts.missingKerb++
            else stats.kerbError.add(Math.abs(kerbY-edge),p,s,d)
          }
          stats.asphaltError.add(Math.abs(surface-design),p,s,d)
          if(d===0)stats.centerError.add(Math.abs(surface-design),p,s,d)
          stats.terrainError.add(Math.abs(bed-base),p,s,d)
          stats.meshGap.add(surface-bed,p,s,d)
          if(bed>surface+.0001)counts.groundAbove++
          if(surface-bed>.1)counts.gapOver100mm++
          let roadTop=Math.max(surface,edge??-Infinity),expected=Math.max(base,design,kerbY??-Infinity)
          for(const other of objects)if(other.road!==road){
            roadTop=Math.max(roadTop,other.deck(p)??-Infinity,other.kerb?.(p)??-Infinity)
            expected=Math.max(expected,ground.deckAt(other.road,p)?.y??-Infinity)
          }
          const floor=ground.floor(p)
          if(bed>roadTop+.0001)counts.visibleTerrain++
          if(floor>expected+.00001)counts.entryExcluded++
          else stats.floorError.add(Math.abs(floor-Math.max(bed,roadTop)),p,s,d)
        }
      }
      out.push({id:road.node.id,width,length:curve.length,pitch:curve.length/n,counts,misses,
        triangles:group.children.reduce((sum,m)=>sum+m.geometry.index.count/3,0),
        fit:ground.roadbeds?.reports.get(road.node.id),...Object.fromEntries(Object.entries(stats).map(([k,v])=>[k,v.summarize()]))})
    }
    return {terrainTriangles:mesh.geometry.index.count/3,vegetation,roads:out}
  }finally{
    mesh.geometry.dispose()
    for(const {group} of objects)disposeGeometry(group)
    pal.dispose()
    bank.dispose()
  }
}
const results=[]
for(const {key,sha,world:raw} of cases){
  if(filter&&!new RegExp(filter).test(key))continue
  const world=structuredClone(raw)
  if(limit!==undefined)for(const n of world.nodes)if(n.body.kind==='path'&&n.body.use==='road')n.body.gradeLimit=limit
  let site
  try{site=compile(readWorld(world))}
  catch(e){
    // A broken renderer or a schema regression cannot count as an infeasible
    // grade. Only an explicit solver diagnosis may leave the paired sample.
    if(limit===undefined||!(e instanceof Error)||!/无法满足 [\d.]+% 限坡|无法保持限坡|高度冲突|路面进入水域|穿过保护区/.test(e.message))throw e
    results.push({key,sha,conflict:String(e)})
    console.log(key,String(e))
    continue
  }
  const data=measure(site)
  if(limit!==undefined)assert.ok(data.roads.every(r=>r.fit),'Missing road fit report')
  results.push({key,sha,...data})
  console.log(key,data.roads.map(r=>[r.counts.visibleTerrain,r.counts.gapOver100mm,r.counts.missingDeck,
    ...[r.meshGap.minimum,r.meshGap.maximum,r.asphaltError.maximum,r.terrainError.maximum,r.floorError.maximum].map(o=>+(o.value*1000).toFixed(2))]))
}
assert.ok(results.some(r=>r.roads?.length))
const report={tag,mode,hashes,units:'m. Probe mid-stations <= 0.125 m apart, 7 lateral on deck + 4 on verges. Double-sided vertical BVH rays on production triangles including static meadow roots. No dynamic layers, stairs, buildings, shading, GPU or full-host collision. floorError excludes higher SDK entries. meshGap = deck minus ground. Negative means intrusion. Nominal gap 0.055 m. 0.1 mm clipping tolerance, 100 mm gap diagnostic. centerSeam compares deck at ±0.05 mm. misses.nearby counts cardinal hits at 0.05/1/10/50/200 mm.',results}
writeFileSync(join(checks,'grade-mesh-'+tag+'.json'),JSON.stringify(report,null,2),{flag:'wx'})
