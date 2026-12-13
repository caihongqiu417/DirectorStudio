/** Aggregate saved evidence only. Sequentially joined revisions catch
 * accidentally running a later request against a reset or rejected world. */
import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {scenes} from './multiturn-cases.js'

const root=process.env.MAP_REPORTS
if(!root||!process.argv[2])throw Error('设置 MAP_REPORTS 并提供一个或多个实测目录名。')
const phases=['open','ambient','local','locked']
const datasets=[]
for(const run of process.argv.slice(2)){
  const dir=join(root,run)
  const load=async(name:string)=>JSON.parse(await readFile(join(dir,name+'.json'),'utf8'))
  const config=await load('run'),rows=[]
  const expected=scenes.filter(s=>config.cases.some((c:{id:string})=>c.id===s.id))
  assert.deepEqual(config.cases,JSON.parse(JSON.stringify(expected)))
  const totals=[]
  let complete=0
  for(const scene of expected){
    let head
    for(const phase of phases){
      const key=scene.id+'-'+phase
      const record=await load(key)
      const {row,source,preview,committed}=record
      if(head)assert.deepEqual(head,source,key)
      else assert.equal(source.nodes.length,0)
      assert.equal(row.scene,scene.id)
      assert.equal(row.phase,phase)
      assert.equal(row.calls,record.calls.length)
      assert.deepEqual(committed,row.decision.endsWith('approve')?preview.world:source,key)
      if(phase==='locked')assert.deepEqual(source,committed,key)
      if(record.guard){
        const old=source.nodes.find((n:{id:string})=>n.id===record.guard)
        assert.ok(old.locked)
        assert.deepEqual(old,committed.nodes.find((n:{id:string})=>n.id===record.guard),key)
      }
      head=record.userLock?.world??committed
      rows.push({...row,attempted:row.failed!=='missingTarget',label:scene.kind,
        retries:Math.max(row.calls-1,0),request:record.request,
        cold:record.calls.some((c:any)=>c.reply?.timing?.mode==='cold'),
        attemptedOnLock:phase==='locked'&&!!record.calls.at(-1)?.reply?.plan?.actions.some(
          (a:any)=>['edit','remove','unlock'].includes(a.action))})
    }
    if(rows.slice(-phases.length).every(r=>r.pass))complete++
  }
  for(const phase of [...phases,'all']){
    const cohort=rows.filter(r=>phase==='all'||r.phase===phase)
    const attempted=cohort.filter(r=>r.attempted)
    const t=attempted.map(r=>r.seconds).sort((a,b)=>a-b)
    const rank=(p:number)=>t[Math.ceil(p*t.length)-1]??null
    totals.push({phase,planned:cohort.length,attempted:t.length,calls:attempted.reduce((n,r)=>n+r.calls,0),
      retries:attempted.reduce((n,r)=>n+r.retries,0),preview:attempted.filter(r=>r.preview).length,
      approved:attempted.filter(r=>r.decision.endsWith('approve')).length,
      rejected:attempted.filter(r=>r.decision==='discard').length,
      exact:attempted.filter(r=>r.pass).length,unrequested:attempted.filter(r=>r.grade?.extra.length).length,
      wrongOrMissed:attempted.filter(r=>r.grade?.missed.length).length,
      cold:attempted.filter(r=>r.cold).length,attemptedOnLock:attempted.filter(r=>r.attemptedOnLock).length,
      totalSec:+t.reduce((s,n)=>s+n,0).toFixed(3),p50:rank(.5),p90:rank(.9)})
  }
  datasets.push({run,totals,complete,rows})
  console.log(run,'complete',complete)
  console.table(totals)
}
if(process.env.MULTITURN_REPORT)
  await writeFile(join(root,process.env.MULTITURN_REPORT),JSON.stringify(datasets,null,2),{flag:'wx'})
