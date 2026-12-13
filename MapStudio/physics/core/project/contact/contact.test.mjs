import {test} from 'node:test'
import assert from 'node:assert/strict'
import {zipSync} from 'fflate'
import {contactTake} from './prepare.mjs'
import {animationGap} from './model.mjs'
import {readPack,sha,bytesOf} from '../pack.mjs'
import {fromPackage,savePackage} from '../browser.mjs'
import {choose,choices} from '../model.mjs'
import {createTake} from '../../../index.mjs'
import {bake} from '../../studio/bake.mjs'
import {inspectSkin,annotateSkin} from '../motionfit/inspect.mjs'

async function fixture(){
  const point=(x,y,z)=>({x,y,z})
  const repeat=v=>Array.from({length:60},()=>v)
  const actor={id:'walk',joint:['Pelvis','RightFoot'],points:[]}
  for(let i=0;i<60;i++)actor.points.push(point(.9-i*.03,.85,0),point(.9-i*.03,.11,.02))
  const doc={title:'Blank',duration:60,fps:30,actors:[{id:actor.id}],stage:{},props:[{id:'platform',walkSurface:true}],
    dialogue:[],shots:[]}
  const file=bytesOf(doc)
  const bytes=zipSync({'project.director':file,'package.sha256':new TextEncoder().encode(await sha(file)+'  project.director\n')})
  const platform={id:'platform',min:point(-2,-.1,-3),max:point(2,0,3),scales:repeat(point(1,1,1)),
    rotations:repeat({...point(0,0,0),w:1}),positions:repeat(point(0,0,0))}
  const data={actors:[actor],props:[platform],duration:60,fps:30}
  const measured={min:point(-.2,-.01,-.1),max:point(.6,.39,.2)}
  return {bytes,signature:await sha(bytes),file:'blank.directorpack',data,asset:'catalog',name:'测试物件',id:'draft',
    measured,scale:[.35,.5,.5],at:28}
}

test('an unseen walk triggers a prop by contact alone, moving it out of reach removes the hit',async()=>{
  const sample=await fixture()
  const take=await contactTake(sample)
  const render=p=>bake(createTake(p),undefined,p)
  for(const [where,touched] of [[0,true],[.9,false]]){
    const work=choose(take,{...choices(take)[0],value:[0,0,where]})
    const cache=render(work)
    assert.equal(cache.frames.some(f=>f.flags[2]),touched)
    const output=await savePackage(work,cache)
    const result=await readPack(output)
    assert.equal(result.doc.props[1].motion.length,60)
    assert.equal(result.doc.props[1].motion[0].frame,0)
    assert.deepEqual(result.doc.actors,[{id:'walk'}])
    const opened=await fromPackage(output,'copy.directorpack',[take])
    opened.validate(render(opened.source))
    assert.deepEqual(opened.source.native.active.offset,[0,0,where])
  }
  assert.equal(take.native.active,undefined)
  assert.throws(()=>choose(take,{...choices(take)[0],value:[4,0,0]}),/超出/)
  assert.throws(()=>choose(take,{...choices(take)[0],value:[0,.2,0]}),/摆放/)
  await assert.rejects(contactTake({...sample,signature:'changed'}),/不匹配/)
  sample.data.props[0].positions[2]={x:1,y:0,z:0}
  await assert.rejects(contactTake(sample),/静止/)
})

test('an oriented box reports visible pose sphere overlap in metres, separately from solver hits',()=>{
  const native={kind:'contact',active:{},id:'box',proxies:[{actor:'a',joint:'LeftToes',radius:.025}],spec:{size:[.8,.2,.4]}}
  const actors=[{id:'a',joints:{LeftToes:[0,0,.423]}}]
  const body={id:'box',position:[0,0,0],rotation:[0,Math.SQRT1_2,0,Math.SQRT1_2]}
  const result=animationGap(native,actors,[body])
  assert.equal(result.label,'左脚尖')
  assert(Math.abs(result.gap+.002)<1e-12)
  body.rotation=[0,0,0,1]
  assert(animationGap(native,actors,[body]).gap>.19)
})

test('未见过的演员可从左右两侧推动道具，换方案后只保留当前碰撞形状',async()=>{
  for(const direction of [1,-1]){
    const sample=await fixture()
    for(const pt of sample.data.actors[0].points)pt.x*=direction
    const source=await contactTake(sample)
    const n=source.native
    const anchor=source.frames.map(f=>f.actors[0].joints.RightFoot)
    const pieces=[{position:structuredClone(anchor),rotation:anchor.map(()=>[0,0,0,1]),size:[.1,.1,.1],
      sites:[[direction*.06,0,0],[0,0,0]]}]
    n.fitted={source:n.signature,outputId:'new-prop',margin:.004,hz:240,
      parts:{format:'cine/parts@1',frames:60,fps:30,actor:'walk',segments:[{joint:'RightFoot',anchor:structuredClone(anchor),pieces}]}}
    const [old,control]=choices(source)
    const render=p=>bake(createTake(p),undefined,p)
    const next=choose(source,control)
    assert.equal(next.systems.rigid.proxies.length,0)
    assert.equal(next.metadata.surfaceDrive.colliders,2)
    const cache=render(next)
    await inspectSkin(next,cache)
    assert.match(cache.diagnostics.join(''),/尚未实测/)
    assert(cache.frames.every(f=>f.bodies.length===2))
    assert(cache.frames.some(f=>f.flags[2]))
    const loc=f=>f.bodies.find(b=>b.id===n.id).position[0]
    assert((loc(cache.frames.at(-1))-loc(cache.frames[0]))*direction>.1)
    const copy=await savePackage(next,cache)
    const opened=await fromPackage(copy,'copy.directorpack',[source])
    opened.validate(render(opened.source))
    assert.equal(opened.source.native.active.outputId,'new-prop')
    const again=choose(opened.source,{...control,value:[0,0,-.6]})
    assert.equal(again.systems.rigid.bodies.length,3)
    assert(!render(again).frames.some(f=>f.flags[2]))
    const restored=choose(again,old)
    assert.equal(restored.metadata.surfaceDrive,undefined)
    assert.equal(restored.systems.rigid.bodies.length,2)
    const initial=choose(source,old)
    assert.deepEqual(await savePackage(restored,render(restored)),await savePackage(initial,render(initial)))
    const touched=structuredClone(source)
    touched.frames[3].actors[0].joints.RightFoot[2]+=.01
    assert.throws(()=>choose(touched,control),/表演版本/)
    const bad=structuredClone(source)
    bad.native.fitted.parts.segments[0].pieces[0].position[0]=next.systems.rigid.bodies[1].position
    assert.throws(()=>choose(bad,control),/起点/)
    n.fitted.source='other'
    assert.throws(()=>choose(source,control),/作品已改变/)
  }
})

test('只读当前版本蒙皮检查，换摆位后不沿用旧相交记录',()=>{
  const copy='3'.repeat(64)
  const cache=()=>({fps:25,frames:[0,1,2].map(tick=>({tick,flags:Array(16).fill(false),details:[]})),diagnostics:[]})
  const record={copy,minimum:0,tick:1,pairs:[[1,6]],frames:3,fps:25}
  const match=cache()
  annotateSkin(match,[record],copy)
  assert(match.frames[1].flags[5]&&match.frames[1].flags[19])
  assert.equal(match.skin.hits,1)
  const other=cache()
  annotateSkin(other,[record],'4'.repeat(64))
  assert.equal(other.skin,undefined)
  assert.match(other.diagnostics[0],/尚未实测/)
  for(const update of [{fps:30},{frames:2},{pairs:[[1,2],[1,3]]},{tick:3},{minimum:1}])
    assert.throws(()=>annotateSkin(cache(),[{...record,...update}],copy))
})
