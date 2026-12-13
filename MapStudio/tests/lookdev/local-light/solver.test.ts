import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import { blank, compile, Session, type Node, type World, type XYZ } from '../../../sdk/index.js'
import type { Viewport } from '../../../renderer/viewport.js'
import { installLocalLights } from '../../../renderer/lookdev/local-light/fixtures.js'
import { aimRotation, directTransfer, lightAxis, solveLocalLight, type LightSurvey, type Mount, type SurfaceProbe } from '../../../renderer/lookdev/local-light/solver.js'

const up:XYZ=[0,1,0]
const sample=(point:XYZ,role:SurfaceProbe['role']='target',normal:XYZ=up):SurfaceProbe=>({point,normal,role})
const mount:Mount={position:[0,2.2,0],source:'钢架底面',kind:'surface',normal:[0,-1,0]}
const probes=[sample([-.2,0,0]),sample([.2,0,0]),sample([2.4,0,0],'outside'),sample([3,0,1],'protected')]
function survey(world:World,points=probes,mounts=[mount]):LightSurvey{
  return {probes:points,mounts,placedLights:compile(world).objects.filter(n=>n.body.kind==='light'),visible:()=>true}
}
function staged(){
  const session=new Session(blank())
  const result=solveLocalLight(session.world,survey(session.world),{exposureEV:1,temperature:'warm'})
  assert.ok(result.report.targetAfter>3)
  assert.ok(result.report.rounds.at(-1)!<result.report.rounds[0])
  assert.equal(result.report.protectedMax,0)
  assert.equal(result.ops.length,1)
  const draft=session.propose(result.ops)
  assert.equal(session.world.nodes.length,0)
  session.approve(draft.id)
  return session
}
test('inverse square, range window, cone penumbra, surface normal and Euler aim',()=>{
  const position:XYZ=[.3,2,.8]
  const target:XYZ=[1.7,.4,-.5]
  const axis=lightAxis(aimRotation(position,target))
  const length=Math.hypot(...target.map((v,i)=>v-position[i]))
  axis.forEach((v,i)=>assert.ok(Math.abs(v-(target[i]-position[i])/length)<1e-10))
  const beam={type:'spot' as const,cone:70,distance:4}
  assert.equal(directTransfer([0,2,0],[0,-1,0],beam,sample([0,0,0])),(1-(2/4)**4)**2/4)
  assert.equal(directTransfer([0,2,0],[0,-1,0],beam,sample([0,0,0],'target',[0,-1,0])),0)
  assert.equal(directTransfer([0,2,0],[0,1,0],beam,sample([0,0,0])),0)
  assert.equal(directTransfer([0,2,0],[0,-1,0],beam,sample([2,0,0])),0)
  assert.equal(directTransfer([0,4,0],[0,-1,0],beam,sample([0,0,0])),0)
})
test('empty → add → dim → recolour the same fixture, transaction, discard, undo and reopen',()=>{
  const session=staged()
  const first=session.world.nodes[0]
  const dim=solveLocalLight(session.world,survey(session.world),{exposureEV:-1})
  assert.equal(dim.ops.length,1)
  assert.ok(Math.abs(dim.report.targetAfter*2-dim.report.targetBefore)<1e-6)
  const dark=session.propose(dim.ops)
  assert.equal(dark.world.nodes[0].id,first.id)
  session.discard(dark.id)
  assert.deepEqual(session.world.nodes[0],first)
  const cool=solveLocalLight(session.world,survey(session.world),{exposureEV:0,temperature:'cool'})
  assert.ok(Math.abs(cool.report.targetAfter/cool.report.targetBefore-1)<.006)
  session.approve(session.propose(cool.ops).id)
  const again=new Session(JSON.parse(JSON.stringify(session.world)))
  assert.equal(again.world.nodes[0].id,first.id)
  const lamp=again.world.nodes[0].body
  assert.ok(lamp.kind==='light'&&first.body.kind==='light'&&lamp.color!==first.body.color)
  const reverse=session.undo()
  assert.notDeepEqual(session.world.nodes[0],first)
  assert.deepEqual(reverse.world.nodes[0],first)
  session.approve(reverse.id)
})
test('repeating a warm instruction shifts chromaticity again at steady direct illuminance',()=>{
  const session=staged()
  const first=session.world.nodes[0]
  const update=solveLocalLight(session.world,survey(session.world),{exposureEV:0,temperature:'warm'})
  assert.ok(Math.abs(update.report.targetAfter/update.report.targetBefore-1)<.006)
  const next=session.propose(update.ops).world.nodes[0]
  assert.equal(first.id,next.id)
  assert.ok(first.body.kind==='light'&&next.body.kind==='light'&&parseInt(next.body.color.slice(5),16)<parseInt(first.body.color.slice(5),16))
})
test('wall occlusion prevents invented energy; hidden and locked lamps are unavailable to dim',()=>{
  const empty=blank()
  const blocked=survey(empty)
  blocked.visible=()=>false
  assert.deepEqual(solveLocalLight(empty,blocked,{exposureEV:1}).ops,[])
  assert.deepEqual(solveLocalLight(empty,survey(empty),{exposureEV:-1}).ops,[])
  const session=staged()
  const n=session.world.nodes[0]
  session.approve(session.propose([{op:'lock',id:n.id,value:true}]).id)
  assert.deepEqual(solveLocalLight(session.world,survey(session.world),{exposureEV:-2}).ops,[])
})
test('exterior highlight in same beam bounds the entire fit, even with many dark samples',()=>{
  const world=blank()
  const bright={...sample([0,0,0],'outside'),baselineLuma:.9}
  const data=survey(world,[sample([0,0,0]),bright,...Array.from({length:40},(_,i)=>sample([10+i,0,0],'outside'))])
  const result=solveLocalLight(world,data,{exposureEV:1})
  assert.ok(result.report.protectedMax<=.035*Math.sqrt(3)*4+1e-7)
  assert.equal(result.report.coverage,0)
})
test('disconnected painted patches allocate two motivated fixtures by residual',()=>{
  const world=blank(),points=[sample([-4,0,0]),sample([4,0,0]),sample([0,0,0],'outside')]
  const mounts:Mount[]=[{position:[-4,2.1,.1],source:'左侧顶面'},{position:[4,2.1,.1],source:'右侧顶面'}]
  const data=survey(world,points,mounts)
  data.visible=(from,to)=>Math.sign(from[0])===Math.sign(to[0])
  const fit=solveLocalLight(world,data,{exposureEV:1})
  assert.equal(fit.ops.length,2)
  assert.equal(fit.report.coverage,1)
  assert.ok(fit.report.rounds.length>=3)
})
test('equally effective supported bracket wins over floor pole; visible fit still controls location',()=>{
  const world=blank(),target=[sample([0,0,0])]
  const stand:Mount={position:[1,2,0],source:'底座',kind:'stand',height:2}
  const bracket:Mount={position:[-1,2,0],source:'墙架',kind:'surface'}
  const selected=solveLocalLight(world,survey(world,target,[stand,bracket]),{exposureEV:1})
  assert.equal(selected.report.source,bracket.source)
  const blocked=survey(world,target,[stand,bracket])
  blocked.visible=from=>from[0]>0
  assert.equal(solveLocalLight(world,blocked,{exposureEV:1}).report.source,stand.source)
  const obstructing={...bracket,sightOcclusion:.2}
  const widestView=solveLocalLight(world,survey(world,target,[obstructing,stand]),{exposureEV:1})
  assert.equal(widestView.report.source,stand.source)
})
test('a second floor stand must recover a material part of the painted area',()=>{
  const world=blank()
  const mounts:Mount[]=[{position:[-4,2,.1],kind:'stand',source:'左底座',height:2},
    {position:[4,2,.1],kind:'stand',source:'右底座',height:2}]
  function fit(samples:SurfaceProbe[]){
    const scene=survey(world,samples,mounts)
    scene.visible=(from,to)=>Math.sign(from[0])===Math.sign(to[0])
    return solveLocalLight(world,scene,{exposureEV:1})
  }
  const left=sample([-4,0,0]),right=sample([4,0,0])
  assert.equal(fit([left,right]).ops.length,2)
  assert.equal(fit([...Array<SurfaceProbe>(30).fill(left),right]).ops.length,1)
})
test('prefers a complete bracket fit close to the best fit, but accepts a stand when the bracket loses half the painted area',()=>{
  const world=blank(),a=sample([0,0,0]),b=sample([.05,0,0])
  const mounts:Mount[]=[{position:[1,2,0],source:'靠壁灯座',kind:'surface'},
    {position:[0,2,.1],source:'脚座',kind:'stand',height:2}]
  function solve(points:SurfaceProbe[]){
    const scene=survey(world,points,mounts)
    scene.visible=(from,to)=>from[0]===0||to[0]===0
    return solveLocalLight(world,scene,{exposureEV:1}).report
  }
  assert.equal(solve([...Array<SurfaceProbe>(30).fill(a),b]).source,mounts[0].source)
  assert.equal(solve([a,b]).source,mounts[1].source)
})
test('rejects an obstructing installation and a pair whose combined silhouette or floor clearance fails; existing lights remain editable',()=>{
  const world=blank(),targets=[sample([-4,0,0]),sample([4,0,0])]
  const mounts:Mount[]=[{position:[-4,2.2,.1],source:'横梁'},{position:[4,2.2,.1],source:'墙柱'}]
  const scene=survey(world,targets,mounts)
  scene.visible=(from,to)=>Math.sign(from[0])===Math.sign(to[0])
  scene.canInstall=(_mount,installed)=>installed.length===0
  const pair=solveLocalLight(world,scene,{exposureEV:1})
  assert.equal(pair.ops.length,1)
  assert.equal(pair.report.coverage,.5)
  scene.canInstall=()=>false
  scene.mountIssue='候选支架会挡住保护区或侵入通行净空。'
  const blocked=solveLocalLight(world,scene,{exposureEV:1})
  assert.equal(blocked.ops.length,0)
  assert.equal(blocked.report.reason,scene.mountIssue)
  const confirmed=staged().world
  const existing=survey(confirmed)
  existing.canInstall=()=>false
  const update=solveLocalLight(confirmed,existing,{exposureEV:1})
  assert.equal(update.ops.length,1)
  assert.equal(update.ops[0].op,'replace')
})
test('translated, yaw-rotated and uniformly scaled receivers preserve beam coverage, incidence, spill and inverse-square intensity',()=>{
  const world=blank(),axis:XYZ=[0,.6,.8]
  const points=[sample([-.21,.06,-.32],'target',axis),sample([.16,.18,-.08],'target',axis),
    sample([.44,.12,.09],'target',axis),sample([.82,.05,.4],'outside',axis),sample([4,.1,1],'protected',axis)]
  const original:Mount={position:[1.3,2.1,1.1],kind:'surface',source:'候选壁面'}
  const base=solveLocalLight(world,survey(world,points,[original]),{exposureEV:1})
  const scale=2.4
  const rotate=([x,y,z]:XYZ):XYZ=>[-z,y,x]
  const transform=(p:XYZ):XYZ=>{
    const [x,y,z]=rotate(p)
    return [14+scale*x,4.5+scale*y,-23+scale*z]
  }
  const moved=points.map(p=>({...p,point:transform(p.point),normal:rotate(p.normal)}))
  const fit=solveLocalLight(world,survey(world,moved,[{...original,position:transform(original.position)}]),{exposureEV:1})
  const lamp=(result:typeof base)=>{
    const n=new Session(world).propose(result.ops).world.nodes[0]
    if(n.body.kind!=='light')throw Error('预期一个工程灯光。')
    return {axis:lightAxis(n.rotation),body:n.body}
  }
  const a=lamp(base),b=lamp(fit)
  const close=(actual:number,wanted:number)=>assert.ok(Math.abs(actual-wanted)<1e-7*Math.max(1,Math.abs(wanted)))
  b.axis.forEach((v,i)=>close(v,rotate(a.axis)[i]))
  close(b.body.distance,a.body.distance*scale)
  close(b.body.power,a.body.power*scale**2)
  close(b.body.cone,a.body.cone)
  close(fit.report.targetAfter,base.report.targetAfter)
  close(fit.report.outsideMax,base.report.outsideMax)
  close(fit.report.protectedMax,base.report.protectedMax)
  close(fit.report.coverage,base.report.coverage)
})
test('old terrain-relative placement, roll and authored metadata survive a lamp update',()=>{
  const session=new Session(blank())
  session.approve(session.propose([{op:'insert',node:{id:'legacy',name:'旧工作灯',snap:'surface',position:[1,2,3],rotation:[5,13,15],group:'道具',note:'原作者备注',
    body:{kind:'light',type:'point',power:30,color:'#ffffff',distance:8,cone:50}}}]).id)
  const before=session.world.nodes[0]
  const fit=solveLocalLight(session.world,survey(session.world,[sample([1,0,3])],[]),{exposureEV:-1})
  const after=session.propose(fit.ops).world.nodes[0]
  const withoutBody=(n:Node)=>({...n,body:null})
  assert.deepEqual(withoutBody(before),withoutBody(after))
})

test('rendered spot emits at the authored head, lights toward the fitted surface and retains legacy offsets',()=>{
  const source=staged().world.nodes[0]
  assert.equal(source.body.kind,'light')
  // Stock Three starts a SpotLight one metre ABOVE its parent. In a low
  // room that put the emitter through the ceiling while its bulb stayed below.
  const make=(note:string)=>{
    const root=new T.Group(),light=new T.SpotLight()
    root.position.fromArray(source.position)
    root.rotation.set(...source.rotation.map(a=>a*Math.PI/180) as XYZ,'YXZ')
    light.target.position.set(0,-1,0)
    root.add(light,light.target)
    return {node:{...source,note},root,light}
  }
  const authored=make(source.note),legacy=make('手排旧灯')
  const view={parts:[authored,legacy],dispose(){},boxes:new Map()}
  const viewport={active:view,draw(){}} as unknown as Viewport
  const emitterPosition=(entry:typeof authored)=>entry.light.getWorldPosition(new T.Vector3())
  const expected=new T.Vector3(...source.position),legacyPosition=emitterPosition(legacy)
  assert.equal(emitterPosition(authored).distanceTo(expected).toFixed(5),'1.00000')
  const adapter=installLocalLights(viewport)
  try{
    assert.ok(emitterPosition(authored).distanceTo(expected)<1e-8)
    const actual=authored.light.target.getWorldPosition(new T.Vector3()).sub(expected).normalize()
    assert.ok(actual.distanceTo(new T.Vector3(...lightAxis(source.rotation)))<1e-8)
    assert.deepEqual(emitterPosition(legacy).toArray(),legacyPosition.toArray())
  }finally{adapter.dispose()}
})
