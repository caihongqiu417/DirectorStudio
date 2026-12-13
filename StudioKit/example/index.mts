import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'
import { blank, Session, compile, buildNavigation, replayWalk, walk,
  type World, type XYZ, type NavigationInput } from '../../MapStudio/sdk/index.ts'
import { compile as direct, Stage } from '../../NpcSandbox/sdk/index.mjs'
import { blockingAt } from '../../NpcSandbox/sdk/blocking.mjs'
import { createTake } from '../../MapStudio/physics/core/take.mjs'
import { createSystem as cloth } from '../../MapStudio/physics/cloth/index.mjs'

/** A silent two-person rehearsal. Marker IDs are actor IDs, independent of array order. */
export function example() {
  const map = new Session(blank('驿站前的结绳排练', 347, 'station'))
  const preview = map.propose([
    {op:'terrain', values:{span:32, ground:'soil'}},
    {op:'insert', node:{id:'yard', name:'院前石路', body:{
      kind:'path', points:[[-7,0],[7,0]], width:3, surface:'stone'
    }}},
    {op:'insert', node:{id:'station', name:'驿站', position:[0,0,-5], body:{
      kind:'building', width:6, depth:4, entry:'front', roof:'swept'
    }}}
  ], '铺石路，搭驿站')
  // Only approve this new in-memory example. Imported projects remain read-only.
  const world = map.approve(preview.id)
  const navigation: NavigationInput = {
    worldId:world.id,
    markers:[{id:'east', at:[1.2,0]}, {id:'west', at:[-1.2,0]}],
    links:[{id:'cross', from:'west', to:'east', twoWay:true}]
  }
  const script = {
    story:'驿站门前，两人各持绳子一端。阿南走近松绳，秋水退一步试绳，最后停下。',
    cast:[{id:'west', name:'阿南'}, {id:'east', name:'秋水'}],
    beats:[
      {actor:'west', target:'east', action:'listen', text:''},
      {actor:'west', target:'east', action:'approach', text:''},
      {actor:'east', target:'west', action:'react', text:''},
      {actor:'east', target:'west', action:'retreat', text:''},
      {actor:'west', target:'east', action:'react', text:''},
      {actor:'east', target:'west', action:'listen', text:''}
    ]
  }
  return {world, navigation, script, rope:{height:1.15, sag:.18, segments:16}}
}

type Project = ReturnType<typeof example>
type Input = {world:World} & Omit<Project,'world'>
const digest = (v:unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex')

export async function rehearse({world, navigation, script, rope}:Input) {
  const site = compile(new Session(world).world)
  const graph = buildNavigation(site, navigation, {mode:'links'})
  if (script.cast.length !== 2) throw Error('示例需要两位演员')
  const [a,b] = script.cast.map(p=>p.id)
  const route = graph.route(a,b)
  if (!route || route.segments.length !== 1) throw Error('演员之间没有可通行的直连路线')
  const check = replayWalk(site,route)
  if (check.maxError === undefined || check.maxError > .001) throw Error('地图行走复核失败')
  const [x,y,z] = route.points[0], end = route.points.at(-1)!
  const dx = end[0]-x, dz = end[2]-z, span = Math.hypot(dx,dz)
  if (span < 1.4 || span > 5 || route.points.some(p=>Math.abs(p[1]-y)>.001))
    throw Error('此示例需要相距 1.4 至 5 米的平坦直路')
  if (!Array.isArray(script.beats) || script.beats.some(c=>c.text || !['listen','react','approach','retreat'].includes(c.action)))
    throw Error('只支持无对白的倾听、反应、接近和退后')
  const take = await direct(script, script.beats, {
    synthesize:async (lines:unknown[])=>lines.map(()=>Buffer.alloc(0))
  })
  const {fps,frames:length} = take
  const stage = new Stage({start(){},stop(){}})
  await stage.replace(async()=>take)
  // Convert the sandbox pair's local X axis to the map's two ground markers.
  // Changing spread only places actors. Their strides remain measured in metres.
  const base = blockingAt(take,0)
  const spread = span/(base[1].x-base[0].x)
  const {height,sag,segments} = rope
  if (!(Number.isInteger(segments) && segments>=4 && segments<=64 &&
        Number.isFinite(height) && height>.1 && height<=2 && Number.isFinite(sag) && sag>=0 && sag<height))
    throw Error('绳索参数不合法')
  const feet = [route.points[0],end]
  const frames = Array.from({length},(_,tick)=>{
    stage.tick(tick/fps)
    const poses = blockingAt(take,stage.frame,spread)
    const actors = script.cast.map(({id},i)=>{
      const p = poses[i]
      const along = .5+p.x/span, across = p.z/span
      const X = x+dx*along-dz*across, Z = z+dz*along+dx*across
      const old = feet[i]
      const root = walk(site,old,X-old[0],Z-old[2])
      if (Math.hypot(root[0]-X,root[1]-y,root[2]-Z)>.001)
        throw Error('演员 '+id+' 在第 '+tick+' 帧离开可行走的平面')
      feet[i] = root
      // Grip is a host-defined proxy. This does not require a character mesh or IK.
      return {id, joints:{Root:root,Grip:[root[0],root[1]+height,root[2]] as XYZ}}
    })
    return {actors}
  })
  stage.tick(length/fps)
  const pins = [a,b].map((actor,i)=>({actor,joint:'Grip',index:i*segments}))
  const vertices = Array.from({length:segments+1},(_,i)=>{
    const t = i/segments
    return [x+t*dx,y+height-4*sag*t*(1-t),z+t*dz]
  })
  const physics = {format:'cine/take@1',fps,interval:Math.floor(fps/2),frames,
    systems:{cloth:{groundY:y,items:[{id:'cord',kind:'rope',vertices,pins}]}}}
  const result = replay(physics)
  return {take,physics, ...result, report:{...result.report,routeMetres:route.length,
    walkErrorMetres:check.maxError,markers:[{id:a,at:route.points[0]},{id:b,at:end}]}}
}

export function replay(source:unknown) {
  const timeline = createTake(source,{cloth})
  try {
    const {fps,length} = timeline
    const read = (tick:number)=>{
      const frame = timeline.at(tick)
      const item = frame.channels.cloth.items[0]
      if (!item.vertices.flat().every(Number.isFinite)) throw Error('绳索求解异常')
      return {tick,actors:frame.actors,vertices:item.vertices,pinError:item.metrics.pinError}
    }
    const samples = Array.from({length},(_,i)=>read(i))
    const scrub = [Math.floor(length*.5),0,length-1]
    for (const tick of scrub) if (digest(read(tick))!==digest(samples[tick]))
      throw Error('回放结果不同，帧号 '+tick)
    const report = {fps,frames:length,scrub,maxPinErrorMetres:Math.max(...samples.map(v=>v.pinError)),
      sha256:digest(samples)}
    return {samples,report}
  } finally { timeline.dispose() }
}

export async function save(output:string, source=example()) {
  const {take,physics,samples,report} = await rehearse(source)
  const dir = resolve(output)
  await mkdir(dirname(dir),{recursive:true})
  await mkdir(dir)
  for (const [name,value] of Object.entries({...source,'npc.take':take,'physics.take':physics,samples,report})) {
    await writeFile(join(dir,name+'.json'), JSON.stringify(value,null,name==='samples'?0:2)+'\n',{flag:'wx'})
  }
  return report
}

export async function open(dir:string):Promise<Project> {
  const load = async (name:string)=>JSON.parse(await readFile(join(dir,name+'.json'),'utf8'))
  return {world:await load('world'), navigation:await load('navigation'),
    script:await load('script'), rope:await load('rope')}
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  const [output,source] = process.argv.slice(2)
  if (!output) throw Error('用法：index.mts <新输出目录> [已有样例目录]')
  console.log(await save(output,source?await open(source):example()))
}
