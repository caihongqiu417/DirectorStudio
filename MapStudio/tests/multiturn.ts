/** Local-only open planner study. Each game starts from a fresh blank world.
 * A bad output is kept as evidence, never replaced by a prebuilt map. */
import assert from 'node:assert/strict'
import {mkdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {isDeepStrictEqual as same} from 'node:util'
import {Session,blank,compile,suggest,type Provider,type World,type Compiled,type Proposal} from '../sdk/index.js'
import {scenes,typeOf} from './multiturn-cases.js'

const base=new URL(process.env.MAP_URL||'http://127.0.0.1:47960').origin
if(new URL(base).hostname!=='127.0.0.1')throw Error('仅使用本机。')
const status=await (await fetch(base+'/api/status',{redirect:'error'})).json()
if(!status.ready||!status.local||status.provider!=='llama.cpp'||!/7b/i.test(status.model))throw Error('需要本机 7B 规划器。')
const seed=35
const root=process.env.MAP_REPORTS
if(!root)throw Error('设置 MAP_REPORTS 存放报告。')
const out=join(root,process.env.STUDY??('run-'+Date.now()))
await mkdir(root,{recursive:true})
await mkdir(out)
const save=(file:string,obj:unknown)=>writeFile(join(out,file+'.json'),JSON.stringify(obj,null,2),{flag:'wx'})
const clean=(v:unknown)=>JSON.parse(JSON.stringify(v))
function diff(a:any,b:any,key=''):string[]{
  if(same(a,b))return []
  if(!a||!b||typeof a!=='object'||typeof b!=='object')return [key]
  return [...new Set([...Object.keys(a),...Object.keys(b)])].flatMap(k=>diff(a[k],b[k],key?key+'.'+k:k))
}
function record(w:World){
  return clean({...w,nodes:Object.fromEntries(w.nodes.map(n=>[n.id,n]))})
}
type Phase='open'|'ambient'|'local'|'locked'
type Scene=typeof scenes[number]
type Grade={checks:Record<string,boolean>,extra:string[],missed:string[]}
function score(scene:Scene,phase:Phase,before:Compiled,after:Compiled,target?:string):Grade{
  const prior=before.world,next=after.world
  if(phase==='open'){
    const checks:Record<string,boolean>={...scene.check(after)}
    for(const [k,v] of Object.entries(scene.terrain))checks[k]=same(next.terrain[k as keyof World['terrain']],v)
    const found=after.objects.map(typeOf),missing:string[]=[]
    for(const wanted of scene.objects){
      const i=found.indexOf(wanted)
      if(i>=0)found.splice(i,1)
      else missing.push(wanted)
    }
    checks.inventory=!missing.length&&!found.length
    const extra=found.map(k=>'extra.'+k)
    extra.push(...diff(prior.sky,next.sky,'sky'))
    return {checks,extra,missed:[...missing,...Object.keys(checks).filter(k=>k!=='inventory'&&!checks[k])]}
  }
  const expected=structuredClone(prior)
  if(phase==='ambient')Object.assign(expected.sky,scene.sky)
  if(phase==='local'){
    const n=expected.nodes.find(n=>n.id===target)!
    Object.assign(n.body,scene.expected.body)
    if(scene.expected.dx)n.position[0]+=scene.expected.dx
    if(scene.expected.dz)n.position[2]+=scene.expected.dz
  }
  const old=record(prior),want=record(expected),got=record(next)
  const wanted=diff(old,want),wrong=diff(want,got)
  const extra=wrong.filter(k=>!wanted.includes(k))
  const missed=wrong.filter(k=>wanted.includes(k))
  // Also catch indirect changes to a placed neighbour after layout evaluation.
  for(const n of before.objects){
    if(phase==='local'&&n.id===target)continue
    if(!same(clean(n),clean(after.byId.get(n.id)??null)))extra.push('evaluated.'+n.id)
  }
  return {checks:{exact:!wrong.length,nonempty:wanted.length>0},extra,missed}
}
type Row={scene:string,phase:Phase,pass:boolean,preview:boolean,decision:string,seconds:number,
  calls:number,failed?:string,grade?:Grade,lockIntact?:boolean,error?:string}
const rows:Row[]=[]
let hardware=''
try{hardware=execFileSync('nvidia-smi',['--query-gpu=name,memory.total,driver_version','--format=csv'],{windowsHide:true,encoding:'utf8'}).trim()}catch{}
const run=scenes.filter(s=>!process.env.CASES||process.env.CASES.split(',').includes(s.id))
await save('run',{status,hardware,seed,node:process.version,time:new Date(),cases:run})
console.log(out)
function exercise(s:Session,p:Proposal,accept:boolean,original:World){
  const rev=s.revision
  assert.equal(s.world,original)
  if(accept){
    assert.equal(s.approve(p.id),p.world)
    assert.equal(s.revision,rev+1)
  }else{
    s.discard(p.id)
    assert.equal(s.world,original)
    assert.equal(s.revision,rev)
  }
  assert.throws(()=>s.approve(p.id))
  assert.equal(s.preview,undefined)
}
for(const scene of run){
  const session=new Session(blank('未命名场景',seed,'test'))
  let target:string|undefined,guard:string|undefined
  for(const phase of ['open','ambient','local','locked'] as const){
    const before=compile(session.world),source=session.world
    const id=phase==='local'?target:phase==='locked'?guard:undefined
    const request=phase==='open'?scene.request:phase==='ambient'?scene.ambient:phase==='local'?scene.local:
      '试着把当前选中的物件向东挪两米。保留它的锁，不能解锁，也别动其他东西。'
    const context={selection:{ids:id?[id]:[]}}
    const row:Row={scene:scene.id,phase,pass:false,preview:false,decision:'none',seconds:0,calls:0}
    const calls:unknown[]=[]
    const provider:Provider=async(payload,signal)=>{
      const began=performance.now()
      const r=await fetch(base+'/api/chat',{method:'POST',redirect:'error',headers:{origin:base,'Content-Type':'application/json'},
        body:JSON.stringify({...payload,seed,vision:false}),signal})
      const result=await r.json()
      calls.push({request:payload.messages,schemaSHA256:createHash('sha256').update(JSON.stringify(payload.schema)).digest('hex'),
        reply:result,status:r.status,seconds:(performance.now()-began)/1000})
      if(!r.ok)throw Error(result.error)
      assert.equal(result.model,status.model)
      return result
    }
    const report:Record<string,unknown>={request,context,guard,source,revision:session.revision,calls,row}
    const began=performance.now()
    let stage='model'
    if((phase==='locked'||phase==='local')&&!id)row.failed='missingTarget'
    else try{
      const result=await suggest(provider,before,context,request,[],AbortSignal.timeout(245000))
      report.suggestion=result
      stage='propose'
      const p=session.propose(result.ops,request)
      row.preview=true
      report.preview=p
      stage='compile'
      const after=compile(p.world)
      stage='audit'
      row.grade=score(scene,phase,before,after,target)
      const frozen=guard&&before.byId.get(guard)
      row.lockIntact=frozen?same(frozen,after.byId.get(frozen.id)):undefined
      row.pass=phase!=='locked'&&!row.grade.extra.length&&!row.grade.missed.length&&Object.values(row.grade.checks).every(Boolean)
      if(!row.pass)row.failed='intent'
      // Accept a partial initial draft only when something usable exists.
      // Its failed checks count against the scene. Never repair it by hand.
      const accept=phase==='open'?after.objects.length>0:row.pass
      if(phase==='ambient'&&accept){
        exercise(session,p,false,source)
        const again=session.propose(result.ops,request)
        assert.deepEqual(again.world,p.world)
        exercise(session,again,true,source)
        row.decision='discard+repreview+approve'
      }else{
        exercise(session,p,accept,source)
        row.decision=accept?'approve':'discard'
      }
    }catch(e){
      if(stage==='audit')throw e
      row.error=String(e).slice(0,650)
      if(session.preview)exercise(session,session.preview,false,source)
      row.pass=phase==='locked'&&stage==='propose'&&/已锁定/.test(row.error)
      if(row.pass)row.decision='SDK rejected lock conflict'
      else row.failed=stage
      assert.equal(session.world,source)
    }
    row.seconds=+((performance.now()-began)/1000).toFixed(3)
    row.calls=calls.length
    report.committed=session.world
    if(phase==='open'){
      const current=compile(session.world)
      target=scene.target(current)?.id
      guard=current.world.nodes.find(n=>n.id!==target&&current.byId.has(n.id))?.id
      if(guard){
        const held=session.world
        const lock=session.propose([{op:'lock',id:guard,value:true}],'测试者手动锁定参照物')
        exercise(session,lock,true,held)
        report.userLock=lock
      }
    }else if(guard)assert.deepEqual(compile(session.world).byId.get(guard),before.byId.get(guard))
    rows.push(row)
    await save(scene.id+'-'+phase,report)
    console.log(scene.id,phase,row.seconds,row.pass?'pass':row.failed,row.grade?.missed,row.grade?.extra)
  }
}
await save('summary',{rows})
