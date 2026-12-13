import {test} from 'node:test'
import assert from 'node:assert/strict'
import {blank,Session,compile,interpret,nodeSchema,suggest,task,supportSuggestions,restImpact,settle,checkRest,type Reference} from '../sdk/index.js'
import {reviewFacts} from '../app/review.js'
import {clearShot,focusShot} from '../renderer/focus.js'
import {Box3,BoxGeometry,Vector3,Mesh,MeshBasicMaterial,DoubleSide} from 'three'
import type {SceneView} from '../renderer/set.js'

const parent=nodeSchema.parse({name:'柜',id:'a',rotation:[0,90,0],position:[5,0,2],body:{kind:'prop',asset:'desk'}})
const other={...parent,id:'b',position:[0,0,0]}
const session=()=>new Session({...blank('档案'),nodes:[other,parent]})
const context={scope:'arrange' as const,selection:{ids:['a']}}
const scene=compile(session().world)
const refs:Reference[]=[{image:'data:image/jpeg;base64,AA==',board:{id:'a',role:'view',name:'构图',angle:''}}]
test('scoped rows tie every occurrence to exactly one side of one selected prop',async()=>{
  const items=[{side:'左边',object:'油灯',count:1},{side:'右边',object:'书册',count:2}]
  for(const input of [[],refs,[{...refs[0],observation:'两本书'}]]){
    const s=session()
    const out=await suggest(async payload=>{
      assert.equal(Array.isArray(payload.messages.at(-1)?.content),input===refs)
      return {model:'test',plan:{items:input.length?items.map((v,i)=>({...v,object:i?'books':'lanternOil'})):items}}
    },scene,context,'摆放',input,new AbortController().signal)
    const p=s.propose(out.ops)
    assert.equal(p.diff.added.length,3)
    assert.deepEqual(p.diff.modified,[])
    const children=p.world.nodes.slice(2)
    assert.ok(children.every(n=>n.rest==='a'))
    assert.deepEqual(children.map(n=>Math.sign(n.position[0])),[-1,1,1])
    assert.match(reviewFacts(s.world,p).join(' '),/油灯、书册、书册/)
    assert.equal(s.world.nodes.length,2)
    s.discard(p.id)
  }
})
test('no references, target, quantity or unresolved catalogue key can escape the scope',async()=>{
  const action={action:'arrange' as const,target:'b',assets:['books']}
  assert.throws(()=>interpret(scene,{summary:'越界',actions:[action]},context))
  assert.throws(()=>task(scene,{...context,selection:{ids:['a','b']}},'摆放'))
  assert.throws(()=>task(scene,context,'摆放',[{...refs[0],board:{...refs[0].board,role:'plan'}}]))
  for(const items of [[{side:'左边',object:'木碗',count:17}],[{side:'左边',object:'假模型',count:2}],[{side:'右边',object:'油灯',target:'b',count:1}]]){
    await assert.rejects(suggest(async()=>({plan:{items},model:'test'}),scene,context,'摆放',[],new AbortController().signal))
  }
})
test('legacy hand placement requires real contact and explicit opt-in, changes to the base are reviewable',()=>{
  const lamp={name:'灯',id:'old',snap:'absolute',position:[5,.78,2],body:{kind:'prop',asset:'lanternOil'}}
  const s=new Session({...blank(),nodes:[other,parent,lamp,{...lamp,id:'floating',position:[5,.8,2]}]})
  const site=compile(s.world)
  const [link]=supportSuggestions(site,s.world.nodes[2])
  assert.equal(link.rest,'a')
  assert.deepEqual(supportSuggestions(site,s.world.nodes[3]),[])
  const p=s.propose([{op:'replace',node:link}])
  assert.equal(s.world.nodes[2].rest,undefined)
  assert.deepEqual(site.byId.get('old')!.position,compile(p.world).byId.get('old')!.position)
  s.approve(p.id)
  const moved=s.propose([{op:'replace',node:{...parent,position:[4,0,2]}}])
  assert.deepEqual(restImpact(s.world,moved.world),['old'])
  assert.match(reviewFacts(s.world,moved).join(' '),/一起变化的 1 件/)
})
test('the picked contact carries only the measured id, including on offset probes',()=>{
  const item=scene.library.get('bowl')!
  const support=settle(scene,{point:[5,.78,2],id:'wrong'},item,([x,z])=>({point:[x,.78,z],id:'a'}))
  assert.equal(support.id,'a')
  const obj=nodeSchema.parse({name:'碗',id:'test',snap:'absolute',rest:support.id,body:{kind:'prop',asset:'bowl'},position:[0,.78,0]})
  checkRest(parent,obj,scene.library)
  assert.equal(settle(scene,{point:[9,0,9],id:'wrong'},item).id,undefined)
})
test('camera keeps distance, FOV and subject through a wall on either side of review',()=>{
  const cam={eye:[0,1.2,2] as [number,number,number],target:[0,1,0] as [number,number,number],aspect:1.61,fov:47}
  assert.equal(clearShot(cam,()=>0),cam)
  const make=(z:number)=>{
    const wall=new Mesh(new BoxGeometry(2,4,.18),new MeshBasicMaterial({side:DoubleSide}))
    wall.position.z=z;wall.updateMatrixWorld()
    const target=new Box3(new Vector3(-.12,.8,-.12),new Vector3(.12,1.2,.12))
    return {boxes:new Map([['subject',target],['wall',new Box3().setFromObject(wall)]]),models:[],
      parts:[{node:{id:'wall',body:{kind:'building'}},root:wall}],land:{mesh:new Mesh()}} as unknown as SceneView
  }
  const a=make(1),b=make(-1)
  const fixed=focusShot(cam,['subject'],[a,b])
  assert.deepEqual(fixed,focusShot(cam,['subject'],[b,a]))
  assert.deepEqual(fixed.target,cam.target)
  assert.ok(Math.abs(fixed.eye[0])>1.4)
  assert.ok(Math.abs(fixed.eye[2])<=1.01)
  assert.equal(fixed.fov,cam.fov)
  assert.ok(Math.abs(new Vector3(...fixed.eye).distanceTo(new Vector3(...fixed.target))-Math.hypot(2,.2))<1e-9)
})

test('the measured horizontal order remains bound to each detection, not the order of provider fields',async()=>{
  const subjects=[{x:74,y:22,name:'小壶',appearance:'白'},{x:11,y:60,name:'壶',appearance:'蓝'}]
  const ref={...refs[0],observation:JSON.stringify({从左到右:subjects})}
  for(const reverse of [false,true]){
    const s=session()
    const out=await suggest(async({schema})=>{
      assert.deepEqual(Object.keys((schema.properties as any).matches.properties),['1 壶','2 小壶'])
      return {model:'fixture',plan:{mode:reverse?'倒序排一行':'按图排一行',matches:{'2 小壶':'水壶 (jar)','1 壶':'瓷瓶 (vase)'}}}
    },scene,context,'照图摆一排',[ref],new AbortController().signal)
    const preview=s.propose(out.ops)
    const order=preview.world.nodes.slice(2).sort((a,b)=>a.position[0]-b.position[0])
    assert.deepEqual(order.map(n=>n.name),reverse?['水壶','瓷瓶']:['瓷瓶','水壶'])
    assert.ok(order.every(n=>n.rest==='a'))
    s.discard(preview.id)
  }
})
test('a custom request on a photo can choose just one object, with no implicit reconstruction',async()=>{
  const subjects=[{x:71,y:38,name:'甲',appearance:'白'},{x:11,y:60,name:'乙',appearance:'蓝'}]
  const ref={...refs[0],observation:JSON.stringify({从左到右:subjects})}
  let calls=0
  const out=await suggest(async()=>({model:'fixture',plan:++calls===1?
    {mode:'另作安排',matches:{}}:{items:[{side:'中间',object:'vase',count:1}]}}),scene,context,'只放一件',[ref],new AbortController().signal)
  assert.equal(calls,2)
  const s=session(),p=s.propose(out.ops)
  assert.equal(p.diff.added.length,1)
  assert.equal(p.world.nodes.at(-1)?.name,'瓷瓶')
  assert.equal(p.world.nodes.at(-1)?.rest,'a')
})
