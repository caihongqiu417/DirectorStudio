import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {Session,blank,compile,landing,worldXZ,horizontal,v3,type Contact,type Provider,type View,type XZ} from '../sdk/index.js'
import {readCard,stage,recommendSets} from '../sdk/minisets/index.js'
import {checkedMedia,digest} from '../app/files.js'
import {matchingSets,starters} from '../app/sets/shelf.js'
import {nudge,SetPlacement} from '../app/sets/placement.js'
import {insideView,flatFloor,isInside} from '../app/sets/room.js'

test('从门里看随房屋转向和缩放，只有门内的可走首层地板接受点选',()=>{
  for(const yaw of [0,39,180,271]){
    const site=compile(new Session({...blank(),nodes:[{id:'room',name:'屋子',position:[13,0,-7],
      scale:[1.3,.8,.9],rotation:[0,yaw,0],body:{kind:'building',width:8,depth:6,entry:'front'}}]}).world)
    const house=site.byId.get('room')!,view=insideView(house,16/9)
    assert.ok(isInside(house,horizontal(view.eye))&&isInside(house,horizontal(view.target)))
    assert.ok(view.eye[1]>view.target[1])
    const floor=house.position[1]+landing*house.scale[1]
    const hit=(local:XZ,h=floor):Contact=>({id:house.id,point:v3(worldXZ(house,local),h),normal:[0,1,0]})
    assert.ok(flatFloor(site,hit([1,-1])))
    assert.ok(flatFloor(site,hit([1,-1],floor+.001)))
    for(const invalid of [hit([4,0]),hit([0,3.1]),hit([0,0],floor+3),hit([0,0],floor-.003),
      {...hit([0,0]),normal:undefined},{...hit([0,0]),id:'other'}])assert.ok(!flatFloor(site,invalid))
    assert.ok(!flatFloor(site,{...hit([1,1]),normal:[1,0,0]}))
    const closed={...house,body:{...house.body,entry:'closed' as const}}
    assert.throws(()=>insideView(closed,1),/进门/)
    assert.ok(!isInside(closed,horizontal(view.eye)))
  }
})

const asset=async(name:string)=>Uint8Array.from(await readFile(new URL('../data/sets/'+name,import.meta.url))).buffer
test('现成搭配按目录逐张查来源，落地、取消、微调后保留编号和媒体',async()=>{
  assert.equal(starters.length,12)
  for(const row of starters){
    const data=await asset(row.key+'.json')
    assert.equal((await digest(data)).slice(0,20),row.key)
    assert.ok((await asset(row.key+'.webp')).byteLength>100)
    const world=readCard(JSON.parse(new TextDecoder().decode(data)))
    assert.equal(row.title,world.title)
    assert.deepEqual(row.names,world.nodes.map(n=>n.name))
    const media=new Map<string,Blob>()
    for(const a of world.assets){
      assert.ok(a.source&&a.license)
      media.set(a.hash,await checkedMedia(a,await asset(a.hash+'.glb')))
    }
    const session=new Session(blank()),first=session.world
    const set=new SetPlacement(row,{world,media}),pose={at:[0,0] as [number,number],yaw:0,settle:false}
    const plan=set.plan(session,undefined,pose)
    set.laid={plan,token:stage(session,plan).id,...pose}
    for(const yaw of [15,105,255]){
      const next={...pose,yaw}
      const revised=set.checked(session,undefined,next)
      assert.deepEqual(revised.ids,plan.ids)
      set.laid={plan:revised,token:session.propose(revised.ops).id,...next}
    }
    const good=session.preview
    assert.throws(()=>set.checked(session,undefined,{...pose,at:[6000,0]}))
    assert.equal(session.preview,good)
    session.discard(good!.id)
    assert.equal(session.world,first)
  }
})
test('微调按当前镜头，正俯视上北下南',()=>{
  const view:View={eye:[0,25,0],target:[0,0,0],fov:45,aspect:1}
  assert.deepEqual(nudge(view,[0,0],.1,.1),[.1,-.1])
  assert.deepEqual(nudge({...view,eye:[0,3,-4]},[0,0],.1,.1),[-.1,.1])
})
test('搭配推荐不交出稳定编号、排除整组、拒绝错号和取消过期建议',async()=>{
  const choices=[{title:'野餐',names:['椅子','食物'],id:'private-key'},{title:'歇脚',names:['椅子'],id:'private-id'}]
  const brief={purpose:'歇脚',props:['椅子'],exclude:'别带吃的'}
  const run=async(answer:unknown)=>{
    let i=0
    const provider:Provider=async task=>{
      const text=JSON.stringify(task.messages)
      assert.ok(!text.includes('private-'))
      if(i===2)assert.ok(!text.includes('野餐'))
      return {model:'test',plan:[brief,{remove:['食物']},answer][i++]}
    }
    return recommendSets(choices,'坐下歇脚，别带吃的',provider,new AbortController().signal)
  }
  assert.deepEqual(await run({match:'椅子',choices:['2']}),[choices[1]])
  assert.deepEqual(await run({match:'帽子',choices:['2']}),[])
  await assert.rejects(run({match:'椅子',choices:['1']}))
  const controller=new AbortController()
  const pending=recommendSets(choices,'歇脚',async()=>{
    controller.abort()
    return {model:'test',plan:brief}
  },controller.signal)
  await assert.rejects(pending,{name:'AbortError'})
  assert.equal(matchingSets(starters,'来点覆盆子',false).length,0)
  assert.ok(matchingSets(starters,'覆盆子').length)
})
