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
