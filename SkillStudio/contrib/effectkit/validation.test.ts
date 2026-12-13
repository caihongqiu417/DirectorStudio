import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {build} from 'esbuild'
import {createRuntime} from '../../sdk/runtime.js'
import {Session,createSkill,emptyProject,projectSchema,pt} from '../../sdk/document.js'
import {fxSchema,emptyFx,reviseFx,reviseFxAsync,castAnchors,applyFxPlan,compileFx,sampleFx,valueAt,type FxDocument} from './index.js'
import {phrases} from './samples.js'

const make=()=>reviseFx(emptyFx(),'掌心六颗青色光点，命中十二颗红色光点，飞行金色光环，紫色拖尾').document
const point={x:1,y:0,z:2}

test('SDK graph excludes browser, renderer, and host imports',async()=>{
  const bundle=await build({entryPoints:['contrib/effectkit/index.ts'],platform:'neutral',format:'esm',
    bundle:true,external:['zod'],metafile:true,write:false})
  assert.ok(Object.keys(bundle.metafile.inputs).every(k=>k.startsWith('contrib/effectkit/')))
  assert.deepEqual([...new Set(Object.values(bundle.metafile.outputs)[0].imports.map(i=>i.path))],['zod'])
})

test('selection, negation and keep constrain independent operations',()=>{
  const d=make()
  const rev=reviseFx(d,'掌心光点改成紫色，其他层别动')
  assert.deepEqual(rev.changed,['l1'])
  assert.equal(rev.unresolved.length,0)
  assert.deepEqual(reviseFx(d,'第二层不要了，第一层保持原样').changed,['l2'])
  assert.equal(reviseFx(d,'不要拖尾').document.layers[3].visible,false)
  assert.deepEqual(reviseFx(d,'不要光点，保留第一层').changed,['l2'])
  assert.deepEqual(reviseFx(d,'全部改成紫色，保留光点颜色').changed,['l3'])
  assert.deepEqual(reviseFx(d,'不要红色，换成金色',['l2']).changed,['l2'])
  assert.deepEqual(reviseFx(d,'第二层不要红色换成金色，第一层颜色都别动').changed,['l2'])
  assert.deepEqual(reviseFx(d,'光环保留，其他改成蓝色').changed,['l1','l2','l4'])
  assert.deepEqual(reviseFx(d,'改成金色不要红色',['l1']).changed,['l1'])
  assert.deepEqual(reviseFx(d,'不要变得更亮',['l2']).changed,[])
  assert.deepEqual(reviseFx(d,'增加拟真体积云',['l2']).changed,[])
  assert.deepEqual(reviseFx(d,'命中光点换成蓝色',['l1']).changed,[]) // 选中的同类图层不能越过明确的挂点条件
  assert.equal(reviseFx(d,'第一层宽度0.09米，保留时间').document.emitters[0].curves.width[0].value,.09)
  assert.equal(reviseFx(d,'推迟四帧，数量减半',['l1']).document.emitters[0].count,3)
  assert.equal(reviseFx(d,'推迟四帧，数量减半',['l1']).document.layers[0].start,4)
  assert.equal(reviseFx(d,'把它移到左手',['l3']).document.layers[2].anchor,'left')
  assert.deepEqual(reviseFx(d,'把它变亮一点',['l1']).changed,['l1'])
  assert.equal(reviseFx(d,'再接三道光弧持续十帧').document.layers[4].start,24)
})
test('combine independent spatial and time parameters, no theme switches',()=>{
  const f=(prefix:string)=>reviseFx(emptyFx(60),prefix+'掌心三道光弧，青色，持续0.5秒').document
  const a=f('荒原上的')
  assert.deepEqual(a,f('小楼里的'))
  assert.equal(a.layers[0].material.color,'#54eaff')
  assert.equal(a.layers[0].anchor,'hand')
  assert.equal(a.emitters[0].life,30)
  const b=reviseFx(emptyFx(),'脚下12颗光点延迟3帧间隔2帧持续19帧，然后一道光环').document
  assert.equal(b.layers[1].start,44)
  const mod=reviseFx(b,'加粗一点，其他不变',['l2'])
  assert.equal(mod.document.emitters[1].curves.width[0].value,.085*1.25)
})

test('provider cannot override keep, selection or insert executable fields',async()=>{
  const d=make(),snap=JSON.stringify(d)
  const rev=await reviseFxAsync(d,'保留颜色',['l2'],async request=>{
    request.document.layers[0].visible=false
    return {operations:[{op:'edit',id:'l2',params:{color:'#000000',count:8}}],unresolved:[]}
  })
  assert.equal(JSON.stringify(d),snap)
  assert.equal(rev.document.layers[1].material.color,d.layers[1].material.color)
  assert.equal(rev.document.emitters[1].count,8)
  assert.deepEqual(rev.changed,['l2'])
  assert.throws(()=>reviseFx(d,'改选区',['l2'],()=>({operations:[{op:'edit',id:'l1',params:{visible:false}}],unresolved:[]})))
  assert.throws(()=>applyFxPlan(d,{operations:[{op:'add',kind:'spark',params:{}}],unresolved:[]},[]))
  assert.throws(()=>applyFxPlan(d,{operations:[{op:'edit',id:'l1',params:{script:'no'} as never}],unresolved:[]}))
  assert.throws(()=>reviseFx(d,'改成红色',['noSuchId']))
  assert.equal(JSON.stringify(d),snap)
})
test('schema rejects invalid references, infinite values, duplicate times and channels outside their ranges',()=>{
  for(const bad of [
    (d:FxDocument)=>d.layers[0].emitter='lost',
    (d:FxDocument)=>d.layers[0].id='l2',
    (d:FxDocument)=>d.layers[0].material.emission=Infinity,
    (d:FxDocument)=>d.emitters[0].curves.angle[1].frame=0,
    (d:FxDocument)=>d.emitters[0].curves.alpha[1].value=1.2,
    (d:FxDocument)=>d.emitters[0].life=2,
    (d:FxDocument)=>d.budget.commands=0
  ]){
    const d=make();bad(d);assert.throws(()=>compileFx(d))
  }
  assert.throws(()=>sampleFx(compileFx(make()),NaN))
  assert.throws(()=>sampleFx(compileFx(make()),6,{hand:[{pos:point},{pos:point}]}))
})
test('frame curves linear, hold and smooth, fractional subframes, exclusive end',()=>{
  const d=reviseFx(emptyFx(),'光环').document
  const keys=applyFxPlan(d,{operations:[{op:'edit',id:'l1',params:{keys:[
    {channel:'width',key:{frame:0,value:0,ease:'linear'}},
    {channel:'width',key:{frame:4,value:.5,ease:'hold'}},
    {channel:'width',key:{frame:8,value:1,ease:'smooth'}},
    {channel:'width',key:{frame:24,value:0,ease:'smooth'}}
  ]}}],unresolved:[]}).document
  const w=keys.emitters[0].curves.width
  assert.equal(valueAt(w,1.5),.1875)
  assert.equal(valueAt(w,7.99),.5)
  assert.equal(valueAt(w,12),.84375)
  const program=compileFx(keys)
  assert.equal(sampleFx(program,24).commands.length,0)
  assert.equal(sampleFx(program,-1).commands.length,0)
  assert.equal(sampleFx(program,1.5).commands[0].widths[0],.1875)
})
test('stable instance identity, rotations and birth poses are independent of seek order',()=>{
  const d=reviseFx(emptyFx(),'掌心三颗光点间隔2帧持续12帧').document
  d.layers[0].space='birth';d.layers[0].offset.x=.5
  const program=compileFx(d),at=(f:number)=>({pos:{x:f,y:0,z:0},yaw:Math.PI/2})
  const hand={id:'A',pos:point,at}
  const f=sampleFx(program,6,{hand})
  d.layers[0].visible=false
  for(let j=0;j<10;j++){
    sampleFx(program,28-j,{hand})
    assert.deepEqual(sampleFx(program,6,{hand}),f)
  }
  const f2=sampleFx(program,6,{hand:{...hand,at:n=>at(n+3)}})
  for(const [i,cmd] of f.commands.entries()){
    assert.ok(Math.abs((f2.commands[i].points[0].x-cmd.points[0].x)-3)<1e-8)
    assert.ok(cmd.id.includes('A'))
  }
  assert.equal(sampleFx(program,6).commands.length,0)
  assert.deepEqual(sampleFx(program,6).stats.missing,['hand'])
  const reordered=sampleFx(program,6,{hand:[{...hand,id:'B'},hand]}).commands
  assert.deepEqual(reordered.slice(3),f.commands)
})
test('priority is independent of layer order, seed or hiding siblings',()=>{
  const d=reviseFx(emptyFx(),'20颗光点，光环').document
  const baseline=sampleFx(compileFx(d),10)
  d.budget={commands:2,points:51}
  const reduced=sampleFx(compileFx(d),10)
  assert.deepEqual(reduced.commands,[baseline.commands[0],baseline.commands[20]])
  assert.equal(reduced.stats.points,51)
  assert.equal(reduced.stats.dropped,19)
  d.seed++
  assert.notDeepEqual(sampleFx(compileFx(d),10).commands[0],reduced.commands[0])
  d.layers[0].visible=false
  assert.deepEqual(sampleFx(compileFx(d),10).commands[0],reduced.commands[1])
})
test('runtime.sample + castAnchors respect IDs, events, tails, two origins and misses',async()=>{
  const runtime=await createRuntime(await readFile('public/runtime.wasm'))
  const p=emptyProject()
  p.actors=p.actors.slice(0,2);p.actors[0].id=19;p.actors[1].id=67
  p.actors[0].pos=pt(-1.85,0);p.actors[1].pos=pt(1.85,0);p.aim=pt(1.85,0)
  const skill={...createSkill('Test','a'),count:1,range:3.8,release:.7,bend:.15,lift:.32,effect:'none' as const}
  const session=new Session(p)
  session.propose({...p,skills:[skill]})
  assert.equal(session.accepted.skills.length,0)
  session.cancel()
  assert.equal(session.current.skills.length,0)
  session.propose({...p,skills:[skill]});session.accept()
  const saved=JSON.stringify(session.accepted)
  for(const [j,phrase] of phrases.entries()){
    const rev=reviseFx(emptyFx(),phrase)
    assert.equal(rev.unresolved.length,0)
    const program=compileFx(rev.document)
    for(const miss of [false,true]){
      const world=structuredClone(session.accepted)
      if(miss)world.actors[1].pos.z=-1.25
      const hand={x:-1.3,y:1.22,z:j*.15}
      let launched=false,touch=false,tail=false
      for(let n=0;n<=82;n++){
        const frame=runtime.sample(skill,world.actors,n/30,hand,world.aim)
        const snapshot=JSON.stringify(frame)
        const anchors=castAnchors({...world,...skill,hand,frame,yaw:Math.PI/2})
        const out=sampleFx(program,n,anchors)
        const hits=frame.contacts.filter(h=>h.target>0)
        const impact=out.commands.some(c=>c.layerId==='l6')
        if(impact)assert.ok(hits.length>0)
        if(!touch&&hits.length){assert.equal(impact,true);touch=true}
        if(frame.shots.length)launched=true
        if(frame.tails?.length)tail=true
        assert.equal(JSON.stringify(frame),snapshot)
      }
      assert.equal(launched,true);assert.equal(tail,true);assert.equal(touch,!miss)
    }
  }
  assert.equal(JSON.stringify(session.accepted),saved)
})
test('saved projects and paired documents reopen',async()=>{
  for(const name of ['light','weight']){
    const read=async (ext:string)=>JSON.parse(await readFile('contrib/effectkit/examples/'+name+'.'+ext,'utf8'))
    const pair=await read('fxscene.json')
    const d=fxSchema.parse(pair.fx)
    assert.deepEqual(projectSchema.parse(await read('skillproject')),projectSchema.parse(pair.project))
    assert.equal(pair.skillId,pair.project.skills[0].id)
    assert.deepEqual(d,reviseFx(emptyFx(),phrases[name==='light'?0:1]).document)
    assert.deepEqual(d,await read('fx.json'))
  }
})
