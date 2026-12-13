import {mkdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawn,execFileSync} from 'node:child_process'
import {createInterface} from 'node:readline'
import {compile,Session,observe,suggest,type Compiled,type Provider,type Reference,type IntentContext} from '../sdk/index.js'

export const root=process.env.MAP_REPORTS||join(tmpdir(),'Zaojing-dev','reports')
const base=process.env.MAP_URL||'http://127.0.0.1:47960'
const out=join(root,process.env.STUDY||'study-'+Date.now())
if(new URL(base).hostname!=='127.0.0.1')throw Error('研究仅使用本机服务。')
const config=await (await fetch(base+'/api/status',{redirect:'error'})).json()
if(!config.ready||!config.local||config.provider!=='llama.cpp'||!config.vision)throw Error('需要本地文本和视觉模型。')
await mkdir(out,{recursive:true})
export const seed=35
let hardware:string|null=null
try{
  hardware=execFileSync('nvidia-smi',['--query-gpu=name,memory.total,driver_version','--format=csv'],{windowsHide:true,encoding:'utf8'}).trim()
}catch{console.warn('无法读取整卡显存，报告将留空。')}
await writeFile(join(out,'run.json'),JSON.stringify({config,hardware,seed,node:process.version,time:new Date()},null,2),{flag:'wx'})
console.log(out)
export const modes=['text7','joint2','split2','split7'] as const
export type Mode=typeof modes[number]

/** Do not spawn nvidia-smi synchronously during inference. Keep a single
 * read-only sampler so the timer covers just model calls and the SDK preview. */
function sampleMemory(){
  let first:number|null=null,peak:number|null=null
  const proc=hardware?spawn('nvidia-smi',['--id=0','--query-gpu=memory.used','--format=csv,noheader,nounits','--loop-ms=500'],
    {windowsHide:true,stdio:['ignore','pipe','ignore']}):null
  proc?.on('error',()=>{})
  if(proc)createInterface({input:proc.stdout}).on('line',line=>{
    const used=Number(line)
    if(Number.isFinite(used)&&used>0){first??=used;peak=Math.max(peak??0,used)}
  })
  return ()=>{proc?.kill();return {deviceFirstMiB:first,deviceUsedMiB:peak}}
}

type Trial={
  mode:Mode,id:string|number,source:unknown,request:string,refs:Reference[],context:IntentContext,
  evaluate:(current:Compiled,source:Compiled)=>unknown,goal?:unknown,
}
export async function trial({mode,id,source,request,context,refs,goal,evaluate}:Trial){
  const session=new Session(source),site=compile(session.world)
  const calls:unknown[]=[]
  const stop=sampleMemory()
  const began=performance.now()
  const control=new AbortController()
  const protocol:Provider=async(payload,signal)=>{
    const t=performance.now()
    const r=await fetch(base+'/api/chat',{method:'POST',redirect:'error',headers:{origin:base,'Content-Type':'application/json'},body:JSON.stringify({...payload,seed}),signal})
    const result=await r.json()
    calls.push({...result,sec:(performance.now()-t)/1000,requestedVision:!!payload.vision})
    if(!r.ok)throw Error(result.error)
    return result
  }
  const report:Record<string,unknown>={mode,case:id,calls,request,goal,source:site.world,context}
  try{
    const input:Reference[]=[]
    if(mode!=='text7')for(const ref of refs){
      const observed=mode.startsWith('split')?await observe(protocol,ref,control.signal,context.scope==='arrange'?'arrange':undefined):ref
      const host=process.env.MAP_SEARCH_URL
      if(host&&observed.boxes){
        if(new URL(host).hostname!=='127.0.0.1')throw Error('只在本机运行检索。')
        const r=await fetch(host+'/api/search',{method:'POST',redirect:'error',headers:{origin:host,'Content-Type':'application/json'},
          body:JSON.stringify({image:ref.image,boxes:observed.boxes})})
        const result=await r.json()
        if(!r.ok)throw Error(result.error)
        observed.matches=result.matches
        report.search={model:result.model,elapsedMs:result.elapsedMs,boxes:observed.boxes,
          top:observed.matches!.map(row=>row.slice(0,4))}
      }
      input.push(observed)
    }
    report.observations=input.map(x=>x.observation).filter(Boolean)
    const provider:Provider=(t,s)=>protocol({...t,vision:mode.endsWith('2')},s)
    const p=await suggest(provider,site,context,request,input,control.signal)
    const preview=session.propose(p.ops)
    const current=compile(preview.world)
    report.elapsedSec=(performance.now()-began)/1000
    report.diff=preview.diff
    report.world=preview.world
    report.notes=p.notes
    report.metric=evaluate(current,site)
    session.discard(preview.id)
  }catch(e){report.error=String(e).slice(0,550)}
  finally{Object.assign(report,stop())}
  report.elapsedSec??=(performance.now()-began)/1000
  await writeFile(join(out,mode+'-'+id+'.json'),JSON.stringify(report,null,2),{flag:'wx'})
  console.log(mode,id,Math.round(Number(report.elapsedSec)),report.metric??String(report.error).slice(0,160))
}
