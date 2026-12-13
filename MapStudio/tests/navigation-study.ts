/**
 * Offline verification. No browser, model, remote asset or engine is required.
 * Every saved .zaojing contains only a confirmed world and builtin assets.
 */
import { mkdir,writeFile } from 'node:fs/promises'
import { cpus,platform,release,tmpdir } from 'node:os'
import { join } from 'node:path'
import { strToU8,zipSync } from 'fflate'
import { compile, buildNavigation, navigationSchema, traversalSchema, Session, traceSight, replayWalk,
  type Journey, type Op, type View, type XYZ, type XZ } from '../sdk/index.js'
import { samples, upland, type Scenario } from './navigation-cases.js'
import { linear, queries } from './navigation-nearest.js'

const root=process.env.NAV_REPORTS||join(tmpdir(),'Zaojing-dev','reports','navigation')
const json=(path:string,value:unknown)=>writeFile(path,JSON.stringify(value,null,2)+'\n')
const state={time:new Date().toISOString(),node:process.version,os:platform()+' '+release(),cpu:cpus()[0]?.model}
const reports=[]
await mkdir(root,{recursive:true})
const curve=compile(upland().world).ground.decks[0].curve
const points=queries(curve,1024)
const start=performance.now(),reference=points.map(p=>linear(curve,p)),split=performance.now()
const exact=points.map(p=>curve.nearest(p)),end=performance.now()
const nearest={segments:curve.points.length-1,queries:points.length,scanMs:split-start,treeMs:end-split,
  mismatches:exact.filter((x,i)=>x.t!==reference[i].t||x.distance!==reference[i].distance).length}
console.log(nearest)

// Horizontal change only. Fixed human dimensions, heights, jump limits and
// collision rules make scale-dependent failures visible.
function resized(s:Scenario,k:number):Scenario{
  const scale=([x,z]:XZ):XZ=>[x*k,z*k]
  const session=new Session(s.world)
  const ops:Op[]=[{op:'terrain',values:{span:s.world.terrain.span*k}}]
  for(const n of s.world.nodes)ops.push({op:'replace',node:{
    ...n,position:[n.position[0]*k,n.position[1],n.position[2]*k],scale:[n.scale[0]*k,n.scale[1],n.scale[2]*k],
  }})
  const world=session.approve(session.propose(ops).id)
  const data={...s.data,
    markers:s.data.markers?.map(m=>'at' in m?{...m,at:scale(m.at)}:m),
    regions:s.data.regions?.map(r=>({...r,area:r.area.map(scale)})),
  }
  const w=s.rules.window
  return {...s,world,data,rules:{...s.rules,spacing:(s.rules.spacing??1)*k,window:w?[scale(w[0]),scale(w[1])]:undefined}}
}

function compact(route:Journey|null){
  if(!route)return null
  const {segments,points,...metrics}=route
  return {...metrics,samples:points.length,sources:[...new Set(segments.map(e=>e.source).filter(Boolean))]}
}

async function inspect(name:string,s:Scenario,factor:number){
  const dir=join(root,name)
  await mkdir(dir,{recursive:true})
  const data=navigationSchema.parse(s.data),rules=traversalSchema.parse(s.rules)
  const t0=performance.now(),site=compile(s.world),t1=performance.now()
  const graph=buildNavigation(site,data,rules),t2=performance.now()
  const [a,b]=s.query,forward=graph.route(a,b),reverse=graph.route(b,a)
  const comparison=s.compare?graph.compare(...s.compare):undefined
  const t3=performance.now()
  const eye=(id:string):XYZ=>{
    const [x,y,z]=graph.vertices[graph.markers.get(id)!]
    return [x,y+1.6,z]
  }
  const span=s.world.terrain.span
  const shot=(name:string,eye:XYZ,target:XYZ):{name:string,view:View}=>({name,view:{eye,target,fov:58,aspect:16/9}})
  const cameras=[shot('入口',eye(a),eye(b)),shot('回望',eye(b),eye(a)),shot('总览',[0,.9*span,.55*span],[0,0,0])]
  const views=cameras.map(({name,view})=>({name,hit:traceSight(site,view.eye,view.target)}))
  const worldSession=new Session(s.world)
  const saved=worldSession.approve(worldSession.propose([{op:'info',values:{cameras}}]).id)
  const report={
    name,factor,title:s.world.title,span,query:s.query,vertices:graph.vertices.length,objects:site.objects.length,
    edges:graph.edges.reduce((n,a)=>n+a.length,0),rejected:graph.rejections.length,samples:graph.samples,
    timesMs:{compile:t1-t0,build:t2-t1,query:t3-t2},views,forward:compact(forward),reverse:compact(reverse),comparison,
    blocked:[...new Set(graph.rejections.map(x=>x.reason+(x.blocker?' '+x.blocker:'')))],
    walk:{forward:forward&&replayWalk(site,forward,rules),reverse:reverse&&replayWalk(site,reverse,rules)},
  }
  const pack=zipSync({'world.json':strToU8(JSON.stringify(saved,null,2))})
  await Promise.all([writeFile(join(dir,name+'.zaojing'),pack),json(join(dir,'world.json'),saved),
    json(join(dir,'navigation.json'),data),json(join(dir,'rules.json'),rules),json(join(dir,'result.json'),report),
    json(join(dir,'traces.json'),{forward:forward?.points,reverse:reverse?.points,rejections:graph.rejections})])
  console.log(name,report.forward?.length.toFixed(3)??'blocked',report.walk.forward?.endError?.toFixed(3)??'—',
    report.reverse?.length.toFixed(3)??'blocked',Math.round(report.timesMs.build)+' ms')
  return report
}

for(const [key,s] of Object.entries(samples())){
  reports.push(await inspect(key,s,1))
  reports.push(await inspect(key+'-150',resized(s,1.5),1.5))
}
await json(join(root,'report.json'),{state,nearest,reports})
console.log('Saved',reports.length,'measurements to',root)
