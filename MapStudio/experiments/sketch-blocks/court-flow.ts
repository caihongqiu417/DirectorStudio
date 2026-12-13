import {strict as assert} from 'node:assert'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {blank,buildNavigation,readWorld,rect,replayWalk,type XZ} from '../../sdk/index.js'
import {buildAssembly,place} from '../../sdk/assembly-query.js'
import {strFromU8,strToU8,unzipSync,zipSync} from 'fflate'
import {assemblyView} from '../../app/project-layers.js'
import {checkDoors,cover,Desk,inset,resize} from './blocks.js'
import {roofOf,type Roof} from './roof.js'
import {courtDoors} from './court.js'

const dir=process.argv[2]
const curved=process.argv.includes('--curved')
const results=[]
for(const flipped of [false,true]){
  const desk=new Desk(blank())
  const shape=(points:XZ[])=>points.map(([x,z]):XZ=>[flipped?-x*.88:x,flipped?z*.88:z])
  const base=buildAssembly(desk.original.site,
    {points:shape(rect([0,0],26,16)),closed:true,yaw:flipped?37:0,origin:flipped?[14,0,12]:[0,0,0]},
    {kind:'wall',height:3.2,thickness:.24,roof:false,openings:[{edge:'p0',t:.5,width:1.6,height:2.3}]})
  const {recipe:r}=base
  desk.session.approve(desk.book.stage(base,'建外墙').id)
  const state=desk.book.save()
  const edit=new Desk(state.world,state.manifest)
  const trace=(points:XZ[])=>inset(r,shape([...points,points[0]]).map(q=>place(r.sketch,q))).points
  const holes=[trace(rect([-6,0],4,5)),trace(rect([6,0],4,5))]
  const upper={points:trace(rect([0,1],4,6)),height:curved?8.7:6,kind:'gable' as const}
  const spec:Roof={kind:curved?(flipped?'swept':'dome'):'hip',pitch:29,eave:.38,surface:'terracotta',holes,
    ...(curved?{openCeiling:true}:{})}
  const propose=edit.stage(cover(r,spec))
  assert.deepEqual(edit.session.world,state.world)
  edit.session.approve(propose.id)
  const first=edit.book.save()
  for(const withUpper of [false,true]){
    const input:Roof=withUpper?{...spec,masses:[upper],
      ...(curved?{openCeiling:false,kind:flipped?'spire' as const:'vault' as const}:{})}:spec
    if(withUpper){
      const pending=edit.stage(cover(r,input))
      assert.deepEqual(edit.session.world,first.world)
      edit.session.approve(pending.id)
      const saved=edit.book.save()
      edit.session.approve(edit.session.undo().id)
      assert.deepEqual(edit.book.save(),first)
      edit.session.approve(edit.session.redo().id)
      assert.deepEqual(edit.book.save(),saved)
    }
    const {world,manifest}=edit.book.save()
    const blob=zipSync({'world.json':strToU8(JSON.stringify(world)),'assemblies.json':strToU8(JSON.stringify(manifest))})
    const name='courts'+(curved?'-'+input.kind:'')+(flipped?'-mirror':'')+(withUpper?'-raised':'')+'.zaojing'
    if(dir)writeFileSync(join(dir,name),blob)
    const incoming=unzipSync(blob),restored=readWorld(JSON.parse(strFromU8(incoming['world.json'])))
    assert(assemblyView(restored,incoming['assemblies.json']))
    const reopened=new Desk(restored,JSON.parse(strFromU8(incoming['assemblies.json'])))
    const pristine=reopened.book.save()
    // A JSON round trip canonicalises signed zero.
    assert.deepEqual(pristine,JSON.parse(JSON.stringify({world,manifest})))
    assert.deepEqual(roofOf(reopened.session.world,r.id),JSON.parse(JSON.stringify(input)))
    const checks=checkDoors(reopened.original,r.id)
    assert.equal(checks.length,3)
    assert(checks.every(e=>e.test.pass))
    const {site}=reopened.original
    const entries=courtDoors(site.world.nodes,r.id)
    const wp=(x:number,z:number)=>place(r.sketch,shape([[x,z]])[0])
    const navSamples=[]
    for(const [i,entry] of entries.entries()){
      const x=i?6:-6
      assert.equal(site.ground.walkSpace(wp(x,0)).ceiling,Infinity)
      const p=entry.point,via=[wp(0,-10),wp(0,-5),wp(x,-5),p,wp(x,0)]
      const markers=via.map((at,j)=>({at,id:'p'+j}))
      const links=via.slice(1).map((_,j)=>({id:'l'+j,from:'p'+j,to:'p'+(j+1),twoWay:true}))
      const rules={mode:'links' as const,resolution:.08,height:1.75,radius:.28}
      const nav=buildNavigation(site,{worldId:world.id,markers,links},rules)
      for(const [a,b] of [['p0','p4'],['p4','p0']]){
        const route=nav.route(a,b)
        assert(route,JSON.stringify({entry,via,rejected:nav.rejections}))
        const playback=replayWalk(site,route,rules)
        assert((playback.maxError??Infinity)<1e-5)
        navSamples.push(nav.samples)
      }
    }
    reopened.session.approve(reopened.stage(resize(site,reopened.book.recipes[0],4.1)).id)
    assert.deepEqual(roofOf(reopened.session.world,r.id),JSON.parse(JSON.stringify(input)))
    assert(checkDoors(reopened.original,r.id).every(e=>e.test.pass))
    reopened.session.approve(reopened.session.undo().id)
    assert.deepEqual(reopened.book.save(),pristine)
    results.push({name,flipped,withUpper,nodes:world.nodes.length,doors:checks.length,navSamples})
    console.log(name,world.nodes.length,navSamples)
  }
}
if(dir)writeFileSync(join(dir,curved?'court-flow-curved.json':'court-flow.json'),JSON.stringify(results,null,2))
