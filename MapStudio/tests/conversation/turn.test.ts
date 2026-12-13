import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Session,blank,compile,contains,horizontal,type Action,type NewNode,type Provider,
  type Reference,type Selection,type View,type World} from '../../sdk/index.js'
import {proposeTurn,type TurnResult,type TurnInput} from '../../sdk/conversation/index.js'

const dry:Provider=async()=>{throw Error('本例不应需要模型')}
const reply=(...actions:Action[]):Provider=>async()=>({plan:{summary:'不能信任提供方的说明',actions},model:'controlled'})
const south:View={eye:[0,6,20],target:[0,0,0],aspect:1.5,fov:55}
const north:View={...south,eye:[0,6,-20]}
const selected={ids:['left']}
function stage(...nodes:NewNode[]){
  const s=new Session(blank('手排素材',58,'scene'))
  if(nodes.length){
    const p=s.propose(nodes.map(node=>({op:'insert',node})))
    s.approve(p.id)
  }
  return s
}
function piece(id:string,x=0,z=0,name='摆件'):NewNode{
  return {id,name,position:[x,0,z],body:{kind:'shape',width:1,depth:1}}
}
const turn=(s:Session,request:string,data:Partial<TurnInput>={},provider:Provider=dry)=>
  proposeTurn({world:s.world,request,...data},provider,AbortSignal.timeout(12000))
function peek(s:Session,out:TurnResult,k=0){
  assert.equal(out.kind,'candidates',JSON.stringify(out.ambiguities))
  assert.ok(out.candidates[k].checks.notes.length)
  const head=s.world
  const p=s.propose(out.candidates[k].ops)
  assert.equal(s.world,head)
  s.discard(p.id)
  assert.throws(()=>s.approve(p.id))
  return p.world
}
const previous=(turn:TurnResult,status:NonNullable<TurnInput['previous']>['status']='preview',index=0)=>({turn,status,index})

test('只圈不说时按凹形内部落位，大小地图分别检查所有候选',async()=>{
  for(const span of [32,220]){
    const s=stage()
    s.approve(s.propose([{op:'terrain',values:{span}}]).id)
    const selection:Selection={ids:[],stroke:{tool:'loop',points:[[-7,-7],[7,-7],[7,-1],[-1,-1],[-1,7],[-7,7]],radius:1}}
    const result=await turn(s,'',{selection})
    assert.equal(result.kind,'candidates',JSON.stringify(result))
    for(const [i] of result.candidates.entries()){
      const w=peek(s,result,i)
      assert.ok(w.nodes.length)
      assert.ok(compile(w).objects.every(n=>contains(selection.stroke!,horizontal(n.position))))
    }
    assert.equal(s.world.nodes.length,0)
  }
})

test('只依据本次点选恢复同名指代，提问不写数据',async()=>{
  const s=stage(piece('left',-4),piece('right',4))
  const q=await turn(s,'删掉那个摆件')
  assert.equal(q.kind,'question')
  assert.equal(q.answer,'selection')
  assert.equal(q.question.split('？').length,2)
  const result=await turn(s,'这个',{previous:previous(q,'question'),selection:selected},reply({action:'remove',target:'selection'}))
  assert.deepEqual(peek(s,result).nodes.map(n=>n.id),['right'])
  assert.equal(s.world.nodes.length,2)
})

test('不同镜头的同一笔可见面只能动一个，旧的选择不能扩权',async()=>{
  const s=stage(piece('left',-3),piece('right',2))
  const selection:Selection={ids:[],stroke:{tool:'brush',points:[[0,0]],radius:.5,
    surface:{ids:['left'],samples:[[-3,1,0]]}}}
  for(const [view,x] of [[south,-2],[north,-4]] as const){
    const w=peek(s,await turn(s,'朝画面右边挪一米',{view,selection}))
    assert.equal(w.nodes[0].position[0],x)
    assert.deepEqual(w.nodes[1],s.world.nodes[1])
  }
  const stale={...selection,ids:['right']}
  assert.equal((await turn(s,'向南移半米',{selection:stale})).kind,'question')
})

test('预览追改保留首版端点，重放仅一笔，废弃或换工程后不恢复',async()=>{
  const s=stage(),first=await turn(s,'画一条小路',{view:south})
  assert.equal(first.candidates.length,2)
  const road=(w:World)=>[...compile(w).ground.roads.values()][0]
  const a=road(peek(s,first)),b=road(peek(s,first,1))
  assert.ok(a.curve.at(.5).point[0]*b.curve.at(.5).point[0]<0)
  const chosen=await turn(s,'算了，还是第一种，再绕一下',{previous:previous(first,'preview',1)})
  const revised=road(peek(s,chosen))
  assert.equal(a.node.id,revised.node.id)
  assert.ok(revised.curve.length>a.curve.length)
  assert.deepEqual(revised.route.points.at(-1),a.route.points.at(-1))
  assert.deepEqual(revised.route.points[0],a.route.points[0])
  assert.equal((await turn(s,'放弃预览',{previous:previous(first)})).kind,'discard')
  assert.equal((await turn(s,'回到第一种',{previous:previous(first,'discarded')})).kind,'question')
  s.approve(s.propose([{op:'sky',values:{hour:8}}]).id)
  assert.equal((await turn(s,'第二种',{previous:previous(first)})).kind,'question')
  assert.ok(!s.preview&&!s.world.nodes.length)
})

test('同一对象更正方向撤回上一步位移，明确追加才叠加',async()=>{
  const s=stage(piece('left'))
  const a=await turn(s,'往东挪两米',{selection:selected})
  const b=await turn(s,'不对，改成往西挪三米',{previous:previous(a)})
  assert.deepEqual(peek(s,b).nodes[0].position,[-3,0,0])
  const c=await turn(s,'再往西挪三米',{previous:previous(a)})
  assert.deepEqual(peek(s,c).nodes[0].position,[-1,0,0])
  assert.equal(s.world.nodes[0].position[0],0)
})

test('假称已确认、篡改 DTO、跨进程丢失临时上下文均不能注入新改动',async()=>{
  const s=stage(piece('left'),piece('right',7))
  const a=await turn(s,'向北挪一点',{selection:selected})
  if(a.kind!=='candidates')assert.fail()
  a.candidates[0].ops.push({op:'delete',id:'right'})
  const c=peek(s,await turn(s,'再往右挪一点',{previous:previous(a)}))
  assert.equal(c.nodes.length,2)
  assert.equal((await turn(s,'它再向南移一点',{previous:previous(a,'approved')})).kind,'question')
  assert.equal((await turn(s,'第一种',{previous:previous(structuredClone(a))})).kind,'question')
})

test('同一对象又删又留、锁定、禁止全局光照都先停在一个问题',async()=>{
  const s=stage(piece('left'))
  const a=await turn(s,'保留这个，同时移除它',{selection:selected})
  assert.equal(a.kind,'question')
  assert.match(a.question,/保留.*删除/)
  s.approve(s.propose([{op:'lock',id:'left',value:true}]).id)
  assert.equal((await turn(s,'向右挪一点',{selection:selected})).kind,'question')
  const q=await turn(s,'气氛阴森些',{selection:{ids:[],stroke:{tool:'brush',points:[[1,1]],radius:2}}})
  assert.equal(q.kind,'question')
})

test('明度约束同时保留云量、曝光、时刻和日光，也能单独保留雾',async()=>{
  const s=stage(piece('left'))
  for(const request of ['有点吓人但别黑','紧张一点，雾量不变']){
    const w=peek(s,await turn(s,request))
    for(const k of ['hour','cloud','sun','exposure'] as const)assert.equal(w.sky[k],s.world.sky[k])
    if(request.includes('雾'))assert.equal(w.sky.haze,s.world.sky.haze)
    assert.ok(w.sky.warmth<s.world.sky.warmth)
    assert.deepEqual(w.nodes,s.world.nodes)
  }
})

test('换相机时重新计算后景，前景和参照物都保持原样',async()=>{
  const s=stage(piece('left'),piece('nearA',-3,4),piece('nearB',3,4),piece('farA',-3,-4),piece('farB',3,-4))
  for(const view of [south,north]){
    const t=await turn(s,'留着那个，后面别这么挤',{selection:selected,view})
    const w=peek(s,t)
    assert.deepEqual(t.preserve.ids,['left'])
    for(const [i,n] of w.nodes.entries()){
      if(view.eye[2]*n.position[2]<0)assert.ok(Math.abs(n.position[0])>3)
      else assert.deepEqual(n,s.world.nodes[i])
    }
  }
})

test('单字段改动拒绝模型附加染色、删除和工程信息',async()=>{
  const s=stage(piece('left'),piece('right',6))
  for(const provider of [
    reply({action:'edit',target:'selection',height:2.5,tint:'#000000'}),
    reply({action:'remove',target:'selection'}),
    reply({action:'edit',target:'selection',height:2.5},{action:'sky',exposure:-3}),
    reply({action:'edit',target:'selection',height:2.5},{action:'place',name:'多余',asset:'oak'}),
  ])assert.equal((await turn(s,'只改高度，改到 2.5 米',{selection:selected},provider)).kind,'question')
  assert.equal(s.world.nodes.length,2)
})

test('移动建筑若会带着门前路一起动，拒绝局部越界',async()=>{
  const s=stage({id:'left',name:'工坊',body:{kind:'building',entry:'front'}})
  const road=await turn(s,'修一条通往工坊门口的路',{},reply({action:'approach',name:'门径',building:'工坊',from:'南',width:2}))
  if(road.kind!=='candidates')assert.fail(JSON.stringify(road))
  s.approve(s.propose(road.candidates[0].ops).id)
  const q=await turn(s,'把这个向东移两米',{selection:selected})
  assert.equal(q.kind,'question')
  assert.match(q.ambiguities[0],/连带|终点/)
})

test('参考图按角色串行观察，解释器只改所选，结果不保存图片',async()=>{
  const s=stage(piece('left'),piece('right',8))
  const refs:Reference[]=[{image:'data:image/png;base64,AAAA',board:{id:'r1',role:'style',angle:'',name:'外观'}}]
  let calls=0
  const provider:Provider=async(task)=>{
    calls++
    if(calls===1){
      assert.ok(task.vision)
      return {model:'mock-vision',plan:{scene:'粗糙',palette:'金属板',lighting:'阴天'}}
    }
    assert.equal(calls,2)
    assert.match(JSON.stringify(task.messages),/金属板/)
    return {model:'mock-plan',plan:{summary:'多改了一个',actions:[{action:'edit',target:'selection',material:'metal'}]}}
  }
  const t=await turn(s,'只换材质，按图来',{selection:selected,refs,scope:'selected'},provider)
  const w=peek(s,t)
  assert.equal(calls,2)
  assert.doesNotMatch(JSON.stringify(t),/base64|多改了一个/)
  assert.deepEqual(w.nodes[1],s.world.nodes[1])
  assert.deepEqual(w.nodes[0].body,{...s.world.nodes[0].body,surface:'metal'})
})

test('提供方忽略取消或传输失败时，不能用默认物件替代',async()=>{
  const s=stage(),controller=new AbortController()
  const input={world:s.world,request:'放一件家具'}
  const ignored:Provider=async()=>{
    controller.abort()
    return {model:'test',plan:{summary:'试摆',actions:[{action:'place',asset:'chair',name:'椅子'}]}}
  }
  await assert.rejects(proposeTurn(input,ignored,controller.signal),{name:'AbortError'})
  await assert.rejects(proposeTurn(input,dry,AbortSignal.timeout(1000)),/本例不应需要模型/)
  assert.equal(s.preview,undefined)
})

test('只许新增时可以修订新路的走向，提交的仍只有新增',async()=>{
  const s=stage(piece('left',30,20))
  const a=await turn(s,'来条路',{scope:'add'})
  const b=await turn(s,'第一种，再绕一点',{scope:'add',previous:previous(a)})
  const w=peek(s,b)
  assert.deepEqual(b.candidates[0].ops.map(o=>o.op),['insert'])
  assert.deepEqual(w.nodes[0],s.world.nodes[0])
  assert.equal(w.nodes.length,2)
  assert.equal(w.nodes[1].body.kind==='path'&&w.nodes[1].body.points.length,4)
})

test('多轮追改保留手排的对象，追问后可改选同一批的第二种',async()=>{
  const s=stage(piece('left',25,20,'界碑'))
  const a=await turn(s,'保留界碑，这里有点空')
  assert.equal(a.candidates.length,2)
  const q=await turn(s,'向东挪两米',{previous:previous(a),selection:selected})
  assert.equal(q.kind,'question')
  const b=await turn(s,'还是第二种',{previous:previous(q,'question')})
  assert.deepEqual(peek(s,b),peek(s,a,1))
})

test('相反方向与冲突的保亮要求不能擅自取舍，明确纠正可解开',async()=>{
  const s=stage(piece('left'))
  for(const request of ['往左挪两米，往右挪三米','要漆黑的深夜，又不能暗','只改高度，高度不变']){
    const out=await turn(s,request,{selection:selected})
    assert.equal(out.kind,'question',request)
    assert.equal(out.question.split('？').length,2)
  }
  const corrected=await turn(s,'不是往东，而是往西两米',{selection:selected})
  assert.deepEqual(peek(s,corrected).nodes[0].position,[-2,0,0])
})

test('明示具体内容时交给已有规划器，不覆盖成默认小景',async()=>{
  const s=stage()
  const out=await turn(s,'这里太空，给我添点家具',{},reply({action:'place',name:'座椅',asset:'chair'}))
  const w=peek(s,out)
  assert.equal(w.nodes.length,1)
  assert.equal(w.nodes[0].body.kind==='prop'&&w.nodes[0].body.asset,'chair')
})
