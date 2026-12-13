/** Run in MapStudio. Default mode needs neither GPU nor HTTP. Pass --legacy
 * to run only the control. --local is opt-in for an idle, already warm 7B
 * worker. Verify it is idle before choosing that mode. */
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {performance} from 'node:perf_hooks'
import {isDeepStrictEqual} from 'node:util'
import {Session,blank,compile,contains,dist,horizontal,suggest,type Op,type Provider,
  type World,type XZ} from '../../sdk/index.js'
import type {TurnInput,TurnResult} from '../../sdk/conversation/types.js'
import {experiments,type Experiment,type Step} from './cases.js'

const base='http://127.0.0.1:47960'
const local=process.argv.includes('--local')
const legacy=process.argv.includes('--legacy')
const control=process.env.CONVERSATION_CONTROL
if(control)assert.ok(local&&!legacy,'只可复用同组已实测的本机控制数据。')
const out=process.env.CONVERSATION_STUDY
if(!out)throw Error('先把 CONVERSATION_STUDY 设为文档目录下新的报告路径。')
const folder=out
await mkdir(join(folder,'records'),{recursive:true})
const write=(file:string,value:unknown)=>writeFile(join(folder,file+'.json'),JSON.stringify(value,null,2),{flag:'wx'})
const hash=(s:unknown)=>createHash('sha256').update(JSON.stringify(s)).digest('hex')
const sdk=legacy?undefined:await import('../../sdk/conversation/index.js')
const model='Qwen2.5-Coder-7B-Instruct'
const signal=()=>AbortSignal.timeout(120_000)
const seed=35
const profile=local?'local-7b':'controlled'
class TransportError extends Error {}
const round=(x:number)=>Math.round(x*1000)/1000
// Field order in Zod's parsed object may differ from a hand-edited copy.
// Missing optional fields compare as they would after a JSON save/reload.
const clean=(v:unknown)=>v===undefined?undefined:JSON.parse(JSON.stringify(v))
const eq=(a:unknown,b:unknown)=>isDeepStrictEqual(clean(a),clean(b))
const subset=(process.env.CONVERSATION_GROUPS||'').split(',').map(Number).filter(Boolean)
const pairs=experiments.map((example,i)=>({example,n:i+1})).filter(x=>!subset.length||subset.includes(x.n))
assert.ok(pairs.length)
const roster=local?await (await fetch(base+'/api/status',{signal:signal(),redirect:'error',
  headers:{Connection:'close'}})).json():undefined
let worker=0
function ensureIdle(){
  assert.ok(roster.local&&roster.ready&&roster.provider==='llama.cpp'&&roster.model===model)
  // /api/status reports configured assets even when the *other* worker is
  // loaded. The service would replace it on a text request. Check only the
  // alias of the child process belonging to this loopback listener.
  const [alias,pid]=execFileSync('powershell.exe',['-NoProfile','-Command',
    "$owner=(Get-NetTCPConnection -State Listen -LocalPort 47960).OwningProcess;"+
    "if(Get-NetTCPConnection -LocalPort 47960 -State Established -ErrorAction SilentlyContinue){exit 3};"+
    "Get-CimInstance Win32_Process -Filter \"Name='llama-server.exe' AND ParentProcessId=$owner\" | "+
    "ForEach-Object {[regex]::Match($_.CommandLine,'--alias\\s+([^ ]+)').Groups[1].Value; $_.ProcessId}"],
    {encoding:'utf8',windowsHide:true}).trim().split(/\s+/)
  assert.equal(alias,model,'需要已空闲的本机 7B，禁止切换其他开发线正在用的服务。')
  worker=Number(pid)
  assert.ok(worker>0)
}
await write('manifest',{profile,legacy,roster,seed,control,started:new Date(),node:process.version,
  cases:hash(pairs),groups:pairs.map(x=>x.n)})

function supplier(s:Step,calls:unknown[]):Provider{
  return async(task,abort)=>{
    abort.throwIfAborted()
    if(local&&!worker)try{ensureIdle()}catch(e){throw new TransportError('共享模型未空闲。'+String(e))}
    const start=performance.now()
    const save=(response:unknown)=>calls.push({task:hash(task),response,ms:round(performance.now()-start)})
    if(local){
      assert.ok(!task.vision)
      const list=execFileSync('tasklist.exe',['/FI','PID eq '+worker,'/FO','CSV','/NH'],{windowsHide:true,encoding:'utf8'})
      assert.ok(list.includes('"llama-server.exe","'+worker+'"'),'本机模型已切换，停止实验。')
      const result=await fetch(base+'/api/chat',{method:'POST',redirect:'error',signal:abort,
        headers:{origin:base,'Content-Type':'application/json'},body:JSON.stringify({...task,seed})})
        .catch(e=>{throw new TransportError(String(e))})
      const data=await result.json().catch(e=>{throw new TransportError(String(e))})
      save(data)
      if(!result.ok)throw new TransportError(data.error)
      assert.equal(data.model,model)
      assert.equal(data.timing?.mode,'warm')
      return data
    }
    // The 'add' grammar may ask an auxiliary relationship survey. Reply
    // using the planner's neutral backward-compatible no-binding reading.
    const fields=task.schema.properties as Record<string,unknown>
    const plan=fields.route&&fields.travel?
      {route:'其他',quote:'',side:'未知',travel:'未知',objects:'其他',count:0}:
      {summary:s.request||'按圈画试摆',actions:structuredClone(s.replay)}
    const response={model:'fixed-action-input',plan}
    save(response)
    return response
  }
}

function existing(e:Experiment,n:number){
  const session=new Session(blank(e.label,seed,'conversation_'+n))
  if(e.setup.length){
    const p=session.propose(e.setup.map(node=>({op:'insert',node})),'装入测试者手排的已有工程')
    session.approve(p.id)
  }
  // Reload from JSON to catch undefined fields and references relying on
  // JS object identity. This is the common confirmed head for both arms.
  return new Session(JSON.parse(JSON.stringify(session.world)))
}

/** The retention denominator is the number of protected authored objects.
 * Also check compiled positions, since unchanged JSON may still move an
 * anchored object. Removed objects and invisible edits count against it. */
function grade(s:Step,source:World,result:World|undefined,prior?:World){
  const goal=s.goal,world=result??source
  const before=compile(source),after=compile(world)
  const protectedNodes=source.nodes.filter(n=>goal.kind==='edit'?n.id!==goal.id:
    goal.kind==='space'?n.id!=='b'&&n.id!=='c':true)
  const lost=protectedNodes.filter(n=>!eq(n,world.nodes.find(x=>x.id===n.id))||
    !eq(before.byId.get(n.id),after.byId.get(n.id))).map(n=>n.id)
  const extra:string[]=lost.map(id=>'nodes.'+id)
  const additions=world.nodes.filter(n=>!before.byId.has(n.id))
  const weather=goal.kind==='weather'||goal.kind==='mood'
  for(const k of ['title','story','seed','cameras','assets','boards','terrain','sky'] as const){
    if(!eq(source[k],world[k])&&!(weather&&k==='sky'))extra.push(k)
  }
  if(!['fill','route','bend'].includes(goal.kind)&&additions.length)extra.push('added')
  let matched=false
  if(goal.kind==='edit'){
    const a=source.nodes.find(x=>x.id===goal.id)!,b=world.nodes.find(x=>x.id===goal.id)
    const expected=structuredClone(a)
    const {dx=0,dz=0,...body}=goal.delta
    expected.position[0]+=dx
    expected.position[2]+=dz
    Object.assign(expected.body,body)
    matched=eq(expected,b)
    if(!b)extra.push('removed')
    else{
      // Flag even unrelated property changes on the *right* object.
      for(const key of Object.keys(a) as (keyof typeof a)[]){
        if(key==='position'){
          for(const i of [0,1,2])if(a.position[i]===expected.position[i]&&a.position[i]!==b.position[i])extra.push('position.'+i)
        }else if(key==='body'){
          for(const k of new Set([...Object.keys(a.body),...Object.keys(b.body)])){
            const at=(o:typeof a)=>Reflect.get(o.body,k)
            if(eq(at(a),at(expected))&&!eq(at(a),at(b)))extra.push('body.'+k)
          }
        }else if(!eq(a[key],b[key]))extra.push(key)
      }
    }
  }else if(goal.kind==='weather'){
    matched=eq(world.sky,{...source.sky,...goal.fields})
    for(const k of Object.keys(world.sky) as (keyof World['sky'])[]){
      if(!(k in goal.fields)&&world.sky[k]!==source.sky[k])extra.push('sky.'+k)
    }
  }else if(goal.kind==='mood'){
    // Parameter proxies, not a claim about rendered brightness.
    const a=source.sky,b=world.sky
    matched=b.haze>a.haze||b.warmth<a.warmth||b.cloud>a.cloud
    if(a.hour!==b.hour||a.sun>b.sun||a.exposure>b.exposure)extra.push('daylight')
  }else if(goal.kind==='fill'){
    const placed=after.objects.filter(n=>!before.byId.has(n.id))
    matched=placed.length>0
    const {stroke,hit}=s.selection
    if(stroke&&placed.some(n=>!contains(stroke,horizontal(n.position))))extra.push('outside-stroke')
    if(hit&&placed.some(n=>dist(hit,horizontal(n.position))>source.terrain.span/8))extra.push('away-from-hit')
  }else if(goal.kind==='route'||goal.kind==='bend'){
    const [r]=after.ground.roads.values(),brush=s.selection.stroke
    const curve=r?.curve
    matched=!!curve&&r.route.use==='road'&&(!brush||brush.points.every(p=>curve.nearest(p).distance<.1))
    if(additions.some(n=>n.body.kind!=='path')||additions.length>1)extra.push('unrequested-object')
    if(goal.kind==='bend'){
      const previous=prior&&compile(prior).ground.roads.values().next().value?.curve
      const ends=(c:typeof curve):XZ[]=>[c.at(0).point,c.at(1).point]
      if(!previous||!curve)matched=false
      else{
        if(ends(previous).some((p,i)=>dist(p,ends(curve)[i])>.01))extra.push('moved-endpoint')
        matched=matched&&curve.length>previous.length+.01
      }
    }
  }else if(goal.kind==='space'){
    const gap=(w:World)=>{
      const nodes=w.nodes.filter(x=>['b','c'].includes(x.id))
      return nodes.length===2?dist(horizontal(nodes[0].position),horizontal(nodes[1].position)):0
    }
    matched=gap(world)>gap(source)+.01
    for(const a of source.nodes.filter(x=>['b','c'].includes(x.id))){
      const b=world.nodes.find(n=>n.id===a.id)
      if(!b||!eq({...a,position:b.position},b)||a.position[1]!==b.position[1])extra.push('unexpected-rear-edit')
    }
  }else if(result)extra.push('should-not-propose')
  return {matched:matched&&!!result,extra,lost,protected:protectedNodes.length}
}

type Arm='旧流程'|'多轮'
type Row={arm:Arm,n:number,k:number,goal:string,request:string,base:string,preview:boolean,
  question:boolean,discard:boolean,pass:boolean,ms:number,error:string,calls:number,decision:string,
  choices:ReturnType<typeof grade>[],grade:ReturnType<typeof grade>}
const rows:Row[]=[]
if(control){
  // Reuse already measured legacy rows only, including the original wall
  // time. Never feed proposal contents to the conversation implementation.
  const old=JSON.parse(await readFile(join(control,'manifest.json'),'utf8'))
  assert.ok(old.legacy&&old.profile===profile&&old.seed===seed&&old.cases===hash(pairs))
  assert.equal(old.roster.model,model)
  const result=JSON.parse(await readFile(join(control,'summary.json'),'utf8'))
  assert.equal(result.rows.length,pairs.reduce((s,p)=>s+p.example.turns.length,0))
  for(const row of result.rows as Row[]){
    assert.equal(row.arm,'旧流程')
    rows.push(row)
  }
}
async function run(example:Experiment,n:number,arm:Arm){
  const session=existing(example,n)
  let previous:TurnInput['previous']
  for(const [k,s] of example.turns.entries()){
    const source=session.world,revision=session.revision,prior=session.preview,calls:unknown[]=[]
    const controller=signal(),provider=supplier(s,calls)
    let answer:TurnResult|undefined,error='',plans:Op[][]=[],worlds:World[]=[]
    const start=performance.now()
    try{
      if(arm==='旧流程'){
        // No automatic scope selection. Existing workspace.plan does not
        // submit an empty request. To make a follow-up, close its preview.
        if(prior)session.discard(prior.id)
        // Cancellation has no instruction in the legacy grammar. A user
        // can close the preview manually, but gets no text acknowledgement.
        if(s.request.trim()&&s.goal.kind!=='discard')
          plans=[(await suggest(provider,compile(source),{selection:s.selection},s.request,[],controller)).ops]
      }else{
        const turn:TurnResult=await sdk!.proposeTurn({world:source,request:s.request,view:example.view,
          selection:structuredClone(s.selection),previous},provider,controller)
        answer=turn
        if(prior)session.discard(prior.id)
        plans=turn.candidates.map(c=>c.ops)
      }
      for(const ops of plans){
        const p=session.propose(ops,s.request||'按笔迹预览',revision)
        compile(p.world)
        worlds.push(p.world)
        session.discard(p.id)
      }
    }catch(e){
      if(session.preview)session.discard(session.preview.id)
      if(local&&(e instanceof assert.AssertionError||e instanceof TransportError))throw e
      error=String(e).slice(0,700)
      worlds=[]
    }
    const ms=round(performance.now()-start)
    assert.equal(source,session.world)
    const choices=worlds.map(w=>grade(s,source,w,prior?.world))
    if(s.twoRoutes&&choices.length){
      // A second name/ID or a material change alone is not a new route.
      const [a,b]=worlds.map(w=>compile(w).ground.roads.values().next().value)
      if(!a||!b||!a.curve.points.some(p=>b.curve.nearest(p).distance>a.width/2))choices[0].matched=false
    }
    const score=choices[0]??grade(s,source,undefined,prior?.world)
    const question=answer?.kind==='question',discard=answer?.kind==='discard',preview=worlds.length>0
    const questionText=answer?.question?.trim()??''
    const oneQuestion=question&&questionText.length>1&&(questionText.match(/[？?]/g)?.length??0)===1
    const pass=!error&&(s.goal.kind==='question'?oneQuestion:s.goal.kind==='discard'?discard:
      preview&&choices.every(x=>x.matched&&!x.extra.length))
    let decision:NonNullable<TurnInput['previous']>['status']=question?'question':'discarded'
    if(preview){
      const p=session.propose(plans[0],s.request||'圈画',revision)
      assert.deepEqual(p.world,worlds[0])
      if(s.decision==='approve'&&pass){session.approve(p.id);decision='approved'}
      else if(s.decision==='preview')decision='preview'
      else session.discard(p.id)
    }
    if(decision!=='approved')assert.equal(source,session.world)
    previous=answer?{turn:answer,status:decision,index:0}:undefined
    const row:Row={arm,n,k:k+1,request:s.request,base:hash(source),goal:s.goal.kind,preview,question,discard,
      pass,ms,error,calls:calls.length,decision,choices,grade:score}
    rows.push(row)
    await write('records/'+n+'-'+(k+1)+'-'+arm,{row,source,step:s,view:example.view,calls,answer,plans,
      candidateWorlds:worlds,confirmed:session.world})
    console.log(n,k+1,arm,pass?'ok':error.slice(0,60)||score.extra.join(',')||'miss',ms)
  }
  if(session.preview)session.discard(session.preview.id)
}

// Alternate order to reduce persistent JIT/cache bias. No concurrent calls.
for(const {example,n} of pairs){
  const arms:Arm[]=control?['多轮']:legacy?['旧流程']:n%2?['旧流程','多轮']:['多轮','旧流程']
  for(const arm of arms)await run(example,n,arm)
}
const comparable=rows.filter(r=>legacy||rows.some(x=>x.n===r.n&&x.k===r.k&&x.arm!==r.arm&&x.base===r.base))
function summarize(arm:Arm){
  const all=comparable.filter(r=>r.arm===arm)
  const edits=all.filter(r=>!['question','discard'].includes(r.goal))
  const offered=all.filter(r=>r.preview)
  const protectedEdits=edits.filter(r=>r.preview)
  const sum=(data:Row[],value:(r:Row)=>number)=>data.reduce((total,r)=>total+value(r),0)
  const ms=all.map(r=>r.ms).sort((a,b)=>a-b)
  return {arm,turns:all.length,edits:edits.length,previewEdits:protectedEdits.length,
    previewRate:round(protectedEdits.length/edits.length),previews:offered.length,wrong:offered.filter(r=>r.grade.extra.length).length,
    missed:edits.filter(r=>!r.grade.matched).length,protectable:sum(offered,r=>r.grade.protected),
    preserved:sum(offered,r=>r.grade.protected-r.grade.lost.length),questions:all.filter(r=>r.question).length,
    expectedQuestions:all.filter(r=>r.goal==='question').length,questionMatches:all.filter(r=>r.question&&r.pass).length,
    cancelled:all.filter(r=>r.discard&&r.goal==='discard').length,pass:all.filter(r=>r.pass).length,
    errors:all.filter(r=>r.error).length,calls:sum(all,r=>r.calls),p50ms:ms[Math.ceil(ms.length*.5)-1],
    p90ms:ms[Math.ceil(ms.length*.9)-1],totalMs:round(sum(all,r=>r.ms))}
}
const report={profile,excluded:rows.filter(x=>!comparable.includes(x)).map(x=>[x.n,x.k,x.arm]),
  totals:legacy?[summarize('旧流程')]:[summarize('旧流程'),summarize('多轮')],rows}
await write('summary',report)
console.table(report.totals)
console.log('不配对的轮次',report.excluded)
