import {test} from 'node:test'
import assert from 'node:assert/strict'
import {blank,Session,type Op,type Provider,type View} from '../sdk/index.js'
import {Ideas} from '../app/ideas.js'
import {current,switchDraft,type Round} from '../app/drafts.js'
import {explore,layout} from '../app/variations.js'

const view:View={eye:[0,6,20],target:[0,0,0],aspect:1.5,fov:55}
const signal=new AbortController().signal
const dry:Provider=async()=>{throw Error('这一轮无需规划器')}
const request='放一把椅子'
function chair(x:number,record:string[]=[],name='椅子'):Provider{
  return async task=>{
    record.push(String(task.messages[1].content))
    return {model:'mock',plan:{summary:'摆放',actions:[{action:'place',asset:'chair',name,at:[x,50]}]}}
  }
}

// Use the same order as Workspace.showOption. A round is only active once
// the preview was staged and rendered. The actual SDK owns all turn state.
function studio(){
  const session=new Session(blank()),ideas=new Ideas()
  const ask=(request:string,provider=dry,answerByPick=false)=>
    ideas.request({session,view,selection:{ids:[]},request,provider,signal,answerByPick})
  async function show(round:Round,render=async()=>{}){
    assert.ok(current(round,session))
    const old=session.preview,next=round.options[round.index]
    if(old){
      assert.equal(ideas.token,old.id)
      await switchDraft(session,old,ideas.current!.ops,next.ops,round.title,render,p=>{ideas.token=p.id})
    }else session.propose(next.ops,round.title,round.base)
    ideas.begin(round,session.preview!.id)
    return session.preview!
  }
  async function tryWords(words=request,provider=dry){
    const out=await ask(words,provider)
    assert.ok('round' in out,JSON.stringify(out))
    return show(out.round)
  }
  return {session,ideas,ask,show,tryWords,more:(provider:Provider)=>ideas.another(session,provider,signal)}
}

test('空工程先试摆，独立生成两次新布局，选中间一版追改，确认只写一条历史',async()=>{
  const {session:s,ideas:i,ask,show,more,tryWords}=studio(),base=s.world,log:string[]=[]
  const first=await tryWords(request,chair(30,log))
  assert.equal(i.canVary,true)
  assert.equal(i.active!.replay!.world,base)
  assert.equal(i.active!.replay!.request,request)
  assert.ok(i.current!.details.length)
  assert.doesNotMatch(log[0],/已试布局/)
  const second=await more(chair(65,log))
  assert.equal(s.preview,first)
  assert.equal(second.index,1)
  const chosen=await show(second)
  const third=await more(chair(80,log))
  assert.equal(third.index,2)
  assert.equal(log.length,3)
  for(const k of [1,2]){
    assert.ok(log[k].includes(request))
    assert.ok(log[k].includes(JSON.stringify(third.options.slice(0,k).map(o=>o.layout!.sketch))))
  }
  const turns=third.options.map(o=>o.origin!.turn)
  assert.equal(new Set(turns).size,3)
  assert.deepEqual(third.options.map(o=>o.origin!.index),[0,0,0])
  const last=await show(third)
  assert.equal(last.world.nodes.length,1)
  const picked=await show({...third,index:1})
  assert.deepEqual(picked.world,chosen.world)
  assert.equal(i.current!.origin!.turn,turns[1])
  const original=picked.world.nodes[0],[x,y,z]=original.position
  const updated=await tryWords('往东挪两米')
  assert.deepEqual(updated.world.nodes,[{...original,position:[x+2,y,z]}])
  assert.equal(i.active!.parent!.index,1)
  assert.equal(i.canVary,false)
  assert.equal(s.world,base)
  assert.equal(s.revision,0)
  assert.deepEqual(s.history,[])
  for(const p of [first,chosen,last,picked])assert.throws(()=>s.approve(p.id),/过期/)
  s.approve(updated.id)
  i.finish(s,true)
  assert.deepEqual(s.history,[updated.label])
  assert.equal(s.world,updated.world)
  assert.equal(i.active,undefined)
  assert.equal(i.token,undefined)
  const follow=await ask('再往南挪一米')
  assert.ok('round' in follow)
  assert.deepEqual(follow.round.options[0].ops.map(o=>o.op),['replace'])
  assert.equal(s.preview,undefined)
  const undo=s.undo()
  assert.equal(s.world,updated.world)
  assert.equal(undo.world,base)
  s.approve(undo.id)
  assert.equal(s.canUndo,false)
  const redo=s.redo()
  assert.equal(redo.world,updated.world)
  s.approve(redo.id)
  assert.deepEqual(s.history,[updated.label])
  assert.ok('question' in await ask('再往南挪一米'),'即使重做恢复了同一工程，旧对话也已过期')
})

test('换名称或编号仍属重复布局，早先和当前两版都不能再加一份',async()=>{
  const {session:s,ideas:i,show,more,tryWords}=studio()
  await tryWords(request,chair(35))
  const active=await more(chair(65)),old=await show(active)
  for(const x of [35,65]){
    await assert.rejects(more(chair(x,[],'不同的名字')),/太像/)
    assert.equal(s.preview,old)
    assert.equal(i.active,active)
    assert.equal(i.token,old.id)
  }
  await show(await more(chair(75)))
  await show(await more(chair(85)))
  assert.equal(i.canVary,false)
  await assert.rejects(more(dry),/预览/)
  assert.equal(i.active!.options.length,4)
  assert.equal(s.revision,0)
})

test('未确认时可跨两轮前后切换，回到早一轮另改会清掉后面的分支',async()=>{
  const {session:s,ideas:i,tryWords,show}=studio()
  const a=await tryWords(request,chair(45)),b=await tryWords('往东挪两米'),c=await tryWords('再往南挪一米')
  for(const p of [b,a])assert.deepEqual((await show(i.active!.parent!)).world,p.world)
  for(const p of [b,c])assert.deepEqual((await show(i.forward!)).world,p.world)
  assert.equal(i.forward,undefined)
  await show(i.active!.parent!)
  assert.ok(i.forward)
  const branch=await tryWords('再往北挪三米')
  const [x,y,z]=b.world.nodes[0].position
  assert.deepEqual(branch.world.nodes[0].position,[x,y,z-3])
  assert.equal(i.forward,undefined)
  assert.equal(s.canUndo||s.canRedo,false)
  assert.equal(s.revision,0)
})

test('同一轮的两条本地路线保留候选下标，继续绕行沿用选中路线的两端',async()=>{
  const {ideas:i,show,tryWords}=studio()
  await tryWords('画一条小路')
  assert.equal(i.canVary,false)
  const chosen=await show({...i.active!,index:1})
  assert.equal(i.current!.origin!.index,1)
  const a=chosen.world.nodes[0],b=(await tryWords('再绕一下')).world.nodes[0]
  assert.equal(a.id,b.id)
  assert.ok(a.body.kind==='path'&&b.body.kind==='path')
  assert.deepEqual(a.body.points[0],b.body.points[0])
  assert.deepEqual(a.body.points.at(-1),b.body.points.at(-1))
  assert.notDeepEqual(a.body.points,b.body.points)
})

test('口头放弃仅提示，显式丢弃清掉追改记录与未来轮次，旧令牌不能提交',async()=>{
  const {session:s,ideas:i,ask,show,tryWords}=studio(),base=s.world
  await tryWords(request,chair(55))
  await tryWords('往东挪两米')
  const p=await show(i.active!.parent!)
  assert.ok(i.forward)
  assert.deepEqual(await ask('放弃预览'),{cancel:true})
  assert.equal(s.preview,p)
  s.discard(p.id)
  i.finish(s,false)
  assert.equal(i.forward,undefined)
  assert.equal(i.active,undefined)
  assert.equal(i.token,undefined)
  assert.throws(()=>s.approve(p.id),/过期/)
  assert.ok('question' in await ask('再往南挪一米'))
  assert.equal(s.world,base)
  assert.equal(s.preview,undefined)
  assert.equal(s.canUndo,false)
})

test('生成期间另一笔预览接管，迟到结果和旧令牌无权覆盖新预览',async()=>{
  const {session:s,ideas:i,ask,more,tryWords}=studio()
  const old=await tryWords(request,chair(40)),before=i.current!.ops
  const next:Op[]=[{op:'info',values:{title:'新预览'}}]
  await assert.rejects(more(async(task,cancel)=>{
    s.propose(next)
    return chair(70)(task,cancel)
  }),/预览已变化/)
  const active=s.preview
  await assert.rejects(ask('再往南挪一米'),/先处理/)
  await assert.rejects(more(dry),/预览/)
  await assert.rejects(switchDraft(s,old,before,next,'失效',async()=>assert.fail(),()=>assert.fail()),/变化/)
  assert.equal(s.preview,active)
  assert.throws(()=>s.discard(old.id),/过期/)
  assert.equal(s.revision,0)
})

test('渲染失败恢复原操作和标题，用新令牌重新绑定，失败方案始终不可确认',async()=>{
  const {session:s,ideas:i,show,more,tryWords}=studio()
  const old=await tryWords(request,chair(35)),source=i.current
  const next=await more(chair(75)),tokens:string[]=[]
  await assert.rejects(show({...next,title:'另一版'},async()=>{
    tokens.push(s.preview!.id)
    assert.equal(i.token,s.preview!.id)
    if(tokens.length===1)throw Error('渲染失败')
  }),/渲染失败/)
  const restored=s.preview!
  assert.deepEqual(tokens,[tokens[0],restored.id])
  assert.equal(new Set([old.id,...tokens]).size,3)
  assert.equal(restored.label,old.label)
  assert.deepEqual(restored.world,old.world)
  assert.equal(i.current,source)
  assert.equal(i.token,restored.id)
  assert.throws(()=>s.approve(tokens[0]),/过期/)
  assert.throws(()=>s.approve(old.id),/过期/)
  assert.equal(s.revision,0)
  assert.equal((await tryWords('往西挪一米')).world.nodes[0].id,old.world.nodes[0].id)
})

test('渲染出错前已有别的预览接管，回退不能覆盖后来者',async()=>{
  const {session:s,show,more,tryWords}=studio()
  await tryWords(request,chair(40))
  const next=await more(chair(60))
  let renders=0
  await assert.rejects(show(next,async()=>{
    renders++
    s.propose([{op:'info',values:{title:'后来者'}}])
    throw Error('失败')
  }),/失败/)
  assert.equal(renders,1)
  assert.equal(s.preview!.world.title,'后来者')
  assert.equal(s.revision,0)
})

test('避重记录只看空间布置，路线按世界坐标测量，系统消息与原任务不改写',async()=>{
  const block=(id:string,x:number):Op=>({op:'insert',node:{id,name:id,position:[x,0,1],body:{kind:'shape'}}})
  const a=layout([block('a',-3),block('b',4)],100)!
  const b=layout([{op:'info',values:{title:'新标题'}},block('c',4),block('d',-3)],100)!
  assert.equal(a.key,b.key)
  assert.notEqual(a.key,layout([block('a',-3),block('b',5)],100)!.key)
  assert.equal(layout([{op:'delete',id:'a'}],100),undefined)
  const road=layout([{op:'insert',node:{id:'r',name:'小路',rotation:[0,90,0],scale:[2,1,1],
    body:{kind:'path',use:'road',points:[[-3,0],[3,0]]}}}],100)!
  assert.match(road.measure,/南北向.*12\.0 米/)
  const {ask}=studio()
  const original:string[]=[]
  const wrapped=explore(async task=>{
    assert.equal(task.messages[0].content,original[0])
    assert.ok(String(task.messages[1].content).startsWith(original[1]))
    assert.ok(String(task.messages[1].content).includes(road.measure))
    return chair(50)(task,signal)
  },[road])
  await ask(request,async(task,cancel)=>{
    original.push(...task.messages.map(m=>String(m.content)))
    const result=await wrapped(task,cancel)
    assert.deepEqual(task.messages.map(m=>String(m.content)),original)
    return result
  })
  assert.ok(original.length>=2)
})
