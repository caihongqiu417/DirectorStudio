/** Re-run conversational creation with the workbench's actual Ideas wrapper.
 * Case wording + assessment live in this test, never in model context. */
import {mkdir, writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {Ideas} from '../../app/ideas.js'
import {Session, blank, compile, type Provider, type View} from '../../sdk/index.js'

const requests=[
  '我想在山脚下开一家暖和的小店',
  '海边弄个能住的小木屋呗',
  '想要个雾蒙蒙的废工厂',
  '我想在山谷里搭个能歇脚的地方',
  '两边各有个家，中间有条小路',
  '来个傍晚亮着灯的码头仓库',
  '小山坡上有座塔就挺好',
  '林子里弄个能歇脚的亭子吧',
]
const root=process.env.MAP_REPORTS
assert(root,'Use MAP_REPORTS to specify a new local report folder')
await mkdir(root,{recursive:true})
const base=process.env.MAP_URL??'http://127.0.0.1:48239'
assert.match(base,/^http:\/\/127\.0\.0\.1:\d+$/)
const status=await (await fetch(base+'/api/status',{redirect:'error'})).json()
assert(status.local&&status.ready&&status.provider==='llama.cpp')
const seed=35,s=120/110
const view:View={eye:[s*12,s*10,s*24],target:[0,s*2,0],aspect:1.6,fov:47}
const cases=process.argv.slice(2).map(Number)
for(const [id,request] of requests.entries()){
  if(cases.length&&!cases.includes(id))continue
  const session=new Session(blank('未命名场景',347,'start_'+id))
  const ideas=new Ideas(),controller=new AbortController()
  const rows:unknown[]=[]
  async function step(request:string,ids:string[]){
    const calls:unknown[]=[],source=session.world
    const provider:Provider=async(task,signal)=>{
      assert(!task.vision)
      const response=await fetch(base+'/api/chat',{method:'POST',redirect:'error',signal,
        headers:{origin:base,'Content-Type':'application/json'},body:JSON.stringify({...task,seed})})
      const data=await response.json()
      calls.push({task,data})
      assert(response.ok,data.error)
      assert.equal(data.model,status.model)
      return data
    }
    const start=performance.now()
    try{
      const result=await ideas.request({session,view,selection:{ids},request,provider,signal:controller.signal})
      const ms=performance.now()-start
      assert.equal(source,session.world)
      assert(!session.preview)
      const option='round' in result?result.round.options[0]:undefined
      const turn='question' in result?result.question.turn:option?.origin?.turn
      if('round' in result&&option){
        const preview=session.propose(option.ops,result.round.title)
        ideas.begin(result.round,preview.id)
        assert.equal(source,session.world)
        session.approve(preview.id)
        ideas.finish(session,true)
      }
      const {world}=session
      const built=compile(world)
      rows.push({request,ids,ms,calls,source,turn,world,count:built.objects.length})
      console.log(id,request,Math.round(ms)+'ms',turn?.kind,turn?.ambiguities,
        world.terrain.form,world.nodes.map(n=>n.name).join('/'),world.sky.haze,world.sky.hour)
      return !!option
    }catch(e){
      if(e instanceof assert.AssertionError)throw e
      console.log(id,request,String(e))
      rows.push({request,ids,source,calls,error:String(e)})
      return false
    }
  }
  if(await step(request,[])){
    const focus=session.world.nodes.find(n=>n.body.kind==='building')
    if(focus)await step('就把它往东挪半米',[focus.id])
    await step('只把时间改成晚上九点',[])
  }
  await writeFile(join(root,id+'.json'),JSON.stringify({model:status.model,seed,view,rows},null,2),{flag:'wx'})
}
