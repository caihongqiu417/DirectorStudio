/** CPU test only. Run with node --import tsx tests/grade-play.ts.
 * Reuse the content fixtures independently of the navigation test rules.
 * The only output is one report. No test snapshot replaces a user's world. */
import {mkdir,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {
  Session,blank,compile,buildNavigation,dist,horizontal,rect,replayWalk,traversalSchema,navigationSchema,readWorld,
  type Compiled,type Journey,type NavigationInput,type NavigationGraph,type NewNode,type Op,
  type Traversal,type World,type XZ
} from '../sdk/index.js'
import {lanes,speedway,strategy,road,box,type Scenario} from './navigation-cases.js'

const directory=join(process.env.MAP_REPORTS??join(tmpdir(),'Zaojing-dev','reports'),'checks')
const limit=.18
const digest=(obj:unknown)=>createHash('sha256').update(JSON.stringify(obj)).digest('hex')
const arena=lanes(),race=speedway(),field=strategy('hex')
type Trial={data:NavigationInput,rules:Traversal,targets?:string[],lap?:string[]}
const competitive:Trial={data:arena.data,targets:['crossing','camp'],
  rules:{mode:'paths',radius:.35,height:1.8,slope:11,resolution:.125}}
const ordered:Trial={data:race.data,lap:['a','b','c','d','a'],
  rules:{mode:'paths',radius:1.4,height:1.8,step:.25,drop:.35,slope:11,resolution:.125}}
function economy(mode:'square'|'hex',k:number):Trial{
  // All markers and the terrain stay identical between the two lattices.
  const at=(id:string,x:number,z:number)=>({id,at:[k*x,k*z] as XZ})
  return {data:{worldId:field.world.id,markers:[at('a',-8,0),at('b',8,0),
    at('ore',-4,0),at('clay',0,7),at('stone',4,0)],
    regions:[{id:'plot',area:rect([0,7*k],7*k,4*k)}]},
    targets:['ore','clay','stone'],rules:{mode,spacing:2*k,window:[[-12*k,-10*k],[12*k,10*k]],
      regionCosts:{plot:1.5},radius:.28,slope:20,resolution:.125}}
}

function scaled(node:NewNode,k:number):NewNode{
  const [x,y,z]=node.position??[0,0,0],[sx,sy,sz]=node.scale??[1,1,1]
  return {...node,position:[k*x,y,k*z],scale:[k*sx,sy,k*sz]}
}
function start(source:Scenario,nodes:NewNode[],relief:number,k:number){
  const {title,id,seed,terrain:{span}}=source.world
  const session=new Session(blank(title,seed,id))
  const preview=session.propose([{op:'terrain',values:{span:span*k,form:'hills',bearing:34,relief}},
    ...nodes.map(n=>({op:'insert' as const,node:scaled(n,k)}))])
  const candidate=compile(preview.world)
  assert.equal(session.world.nodes.length,0)
  assert.equal(session.approve(preview.id),candidate.world)
  return session
}
function switches(w:World){
  const ops:Op[]=[]
  for(const n of w.nodes)if(n.body.kind==='path'&&n.body.use==='road')
    ops.push({op:'replace',node:{...n,body:{...n.body,gradeLimit:limit}}})
  return ops
}
function failures(graph:NavigationGraph){
  const reasons=new Map<string,{count:number,first:typeof graph.rejections[number]}>()
  for(const bad of graph.rejections){
    const key=JSON.stringify([bad.reason,bad.source,bad.blocker])
    const entry=reasons.get(key)??{count:0,first:bad}
    entry.count++
    reasons.set(key,entry)
  }
  return [...reasons.values()]
}
function measure(site:Compiled,trial:Trial){
  const data=navigationSchema.parse(trial.data),rules=traversalSchema.parse(trial.rules)
  const graph=buildNavigation(site,data,rules)
  const common={data,rules,vertices:graph.vertices.length,samples:graph.samples,failures:failures(graph)}
  function route(from:string,to:string){
    const path=graph.route(from,to)
    if(!path)return {from,to,connected:false as const}
    const {points,segments,...metrics}=path
    const replay=replayWalk(site,path,rules)
    assert.ok(replay.maxError!==undefined)
    const run=points.slice(1).reduce((n,p,i)=>n+dist(horizontal(points[i]),horizontal(p)),0)
    return {from,to,connected:true as const,...metrics,run,replay,
      pass:replay.maxError<=.05,parts:segments.filter(s=>s.kind==='path').map(s=>s.source)}
  }
  if(trial.targets){
    const comparisons=graph.compare('a','b',trial.targets)
    const journeys=['a','b'].flatMap(from=>trial.targets!.map(to=>route(from,to)))
    const reachable=journeys.filter(j=>j.connected).length
    return {...common,comparisons,journeys,reachable,requested:journeys.length,
      verified:journeys.filter(j=>j.connected&&j.pass).length}
  }
  // A shortest route may go round the other three quarters of a broken
  // circuit. Require exact forward quarter lengths and replay a full lap.
  const full=site.ground.roads.get('track')!.curve.length
  const lap=(ids:string[])=>{
    const quarters=ids.slice(1).map((to,i)=>route(ids[i],to))
    const usable=quarters.every(q=>q.connected&&Math.abs(q.run-full/4)<1e-6)
    if(!usable)return {quarters,valid:false,reason:quarters.some(q=>!q.connected)?'disconnected':'wrong-way detour'}
    const legs=ids.slice(1).map((to,i)=>graph.route(ids[i],to)!)
    const path:Journey={...legs[0],points:legs.flatMap((q,i)=>i?q.points.slice(1):q.points),
      segments:legs.flatMap(q=>q.segments)}
    const replay=replayWalk(site,path,rules)
    assert.ok(replay.maxError!==undefined)
    return {valid:replay.maxError<=.05,quarters,replay,reason:replay.maxError>.05?'replay drift':undefined,
      length:legs.reduce((n,q)=>n+q.length,0),ascent:legs.reduce((n,q)=>n+q.ascent,0),
      minWidth:Math.min(...legs.map(q=>q.minWidth??Infinity)),peakAngle:Math.max(...legs.map(q=>q.maxSlope))}
  }
  const forward=lap(trial.lap!),reverse=lap([...trial.lap!].reverse())
  return {...common,full,forward,reverse,requested:2,
    verified:Number(forward.valid)+Number(reverse.valid)}
}
function observe(site:Compiled,rules:Trial[]){
  const base=site.ground
  const roads=base.decks.map(deck=>{
    const n=Math.ceil(deck.curve.length/.125),pitch=deck.curve.length/n
    let peak=0,last=base.roadHeight(deck,0)
    for(let i=1;i<=n;i++){
      const y=base.roadHeight(deck,i/n)
      peak=Math.max(peak,Math.abs(y-last)/pitch)
      last=y
    }
    if(deck.route.gradeLimit!==undefined)assert.ok(peak<=deck.route.gradeLimit+1e-6)
    return {id:deck.node.id,peak,report:base.roadbeds?.reports.get(deck.node.id)}
  })
  return {world:site.world,hash:digest(site.world),roads,checks:rules.map(rule=>measure(site,rule))}
}
type Variant={label:string,ops:Op[]}
function run(id:string,source:Scenario,nodes:NewNode[],relief:number,k:number,rules:Trial[],
  edits:(site:Compiled)=>Variant[]){
  const s=start(source,nodes,relief,k),rest=s.world
  const rows:({label:string}&ReturnType<typeof observe>)[]=[]
  const rejected:{label:string,reason:string}[]=[]
  const record=(label:string,site:Compiled)=>{
    const row={label,...observe(site,rules)}
    rows.push(row)
    console.log(id,label,row.checks.map(c=>c.verified+'/'+c.requested).join(' '))
    return row
  }
  const propose=(label:string,ops:Op[])=>{
    const before=s.world
    let preview
    try{preview=s.propose(ops)}
    catch(e){
      if(!(e instanceof Error)||!e.message.includes('限坡'))throw e
      assert.equal(s.world,before)
      assert.equal(s.preview,undefined)
      rejected.push({label,reason:e.message})
      console.log(id,label,e.message)
      return
    }
    const candidate=compile(preview.world)
    assert.equal(s.world,before)
    const data=record(label,candidate)
    assert.equal(s.approve(preview.id),candidate.world)
    return data
  }
  const raw=record('off',compile(rest))
  const on=propose('on',switches(rest))
  if(on){
    const settled=s.world
    for(const edit of edits(compile(settled))){
      const changed=propose(edit.label,edit.ops)
      if(!changed)continue
      const undo=s.undo()
      assert.equal(s.world,changed.world)
      const restored=observe(compile(undo.world),rules)
      assert.deepEqual({label:'on',...restored},on)
      assert.equal(s.approve(undo.id),settled)
    }
    const off=s.undo()
    assert.deepEqual({label:'off',...observe(compile(off.world),rules)},raw)
    assert.equal(s.approve(off.id),rest)
  }
  assert.equal(s.world,rest)
  return {id,k,relief,rows,rejected,restored:true}
}

const cases:ReturnType<typeof run>[]=[]
for(const k of [1,1.5]){
  const lanesOnly=arena.world.nodes.filter(n=>n.body.kind==='path')
  for(const relief of [3,5]){
    cases.push(run('lanes-'+k+'-'+relief,arena,lanesOnly,relief,k,[competitive],()=>[-1,1].map(sign=>({
      label:sign<0?'west-block':'east-block',ops:[{op:'insert',node:scaled({
        ...box('works',[6*sign,0],1,8,0,3,22*sign),snap:'surface'},k)}]
    }))))
  }
  const crossing=road('access',[[-12,0],[12,0]],'road',3)
  const spur=scaled({id:'branch',name:'支路',body:{kind:'path',points:[[0,0],[0,9]],
    width:3,curve:0,gradeLimit:limit}},k)
  cases.push(run('deposits-'+k,field,[crossing],3,k,[economy('hex',k),economy('square',k)],()=>[
    {label:'wall',ops:[{op:'insert',node:scaled(field.world.nodes[0],k)}]},
    {label:'branch',ops:[{op:'insert',node:spur}]},
    {label:'branch-shed',ops:[{op:'insert',node:spur},
      {op:'insert',node:scaled({...box('shed',[0,7],4,3),snap:'surface'},k)}]}
  ]))
  cases.push(run('ring-'+k,race,race.world.nodes,5,k,[ordered],site=>{
    const {curve,node}=site.ground.roads.get('track')!
    assert.ok(node.body.kind==='path')
    const obstruction={...box('barrier',curve.at(.125).point,3,3,0,3),snap:'surface' as const}
    const detour:XZ[]=[[-16,-12],[-4,-18],[16,-12],[16,12],[-16,12],[-16,-12]]
    return [
      {label:'barrier',ops:[{op:'insert',node:obstruction}]},
      {label:'narrow',ops:[{op:'replace',node:{...node,body:{...node.body,width:2.5}}}]},
      {label:'reroute',ops:[{op:'replace',node:{...node,body:{...node.body,points:detour}}}]}
    ]
  }))
}
// Isolate a measured floor discontinuity from the underlying continuous
// surface. Use the same flat terrain and markers throughout this control.
const controls=[]
for(const source of cases.filter(c=>c.id.startsWith('deposits-'))){
  const {world,checks}=source.rows.find(r=>r.label==='on')!
  const lane=world.nodes[0]
  assert.ok(lane.body.kind==='path')
  for(const pavement of ['none','plain','kerb']){
    const nodes=pavement==='none'?[]:[{...lane,body:{...lane.body,border:pavement==='kerb'}}]
    const snapshot=readWorld({...world,nodes,terrain:{...world.terrain,relief:0}})
    const site=compile(snapshot)
    for(const c of checks)for(const resolution of [.125,.25])for(const slope of [20,90]){
      const rules={...c.rules,slope,resolution}
      const net=buildNavigation(site,c.data,rules)
      const journey=net.route('a','clay')
      const replay=journey&&replayWalk(site,journey,rules)
      controls.push({source:source.id,pavement,mode:c.rules.mode,resolution,slope,
        connected:!!journey,cost:journey?.cost,peakAngle:journey?.maxSlope,replay,failures:failures(net)})
    }
  }
}
const report={node:process.version,limit,
  units:'metres. Grade = rise/run. Traversal slope and maxSlope in degrees. Replay tolerance 0.05 m. Cost uses weighted 3D length. Failure counts are rejected graph edges, not destinations. Controls replace relief by 0 and vary the first road border or remove the road entirely.',
  cases,controls}
await mkdir(directory,{recursive:true})
await writeFile(join(directory,'grade-play.json'),JSON.stringify(report,null,2)+'\n')
