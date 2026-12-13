/** Recheck a recording and its paired evidence with the current SDK. No
 * browser, service, GPU or model. Pass path to an existing review folder. */
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {unzipSync,strFromU8} from 'fflate'
import {Session,compile,readWorld,type Provider} from '../../sdk/index.js'
import {proposeTurn,type TurnInput} from '../../sdk/conversation/index.js'
import {checkCandidate} from '../../sdk/conversation/checks.js'

const [dir,take,paired,local]=process.argv.slice(2)
if(!dir||!take||!paired)throw Error('请指定记录根目录、录制目录名、对照目录名，可选本机结果目录名。')
const ui=join(dir,'ui',take)
const json=async(...p:string[])=>JSON.parse(await readFile(join(...p)+'.json','utf8'))
const open=async(name:string)=>{
  const files=unzipSync(await readFile(join(ui,name+'.zaojing')))
  return readWorld(JSON.parse(strFromU8(files['world.json'])))
}
const first=await open('road'),reopened=await open('reopened')
const planted=await open('garden'),saved=await open('editable')
assert.deepEqual(first,reopened)
assert.deepEqual(planted,await open('discarded'))
assert.deepEqual(first.nodes[0],saved.nodes[0])
assert.deepEqual(saved.nodes,planted.nodes)
assert.notDeepEqual(saved.sky,planted.sky)
const checks=checkCandidate(compile(first),compile(saved))
const s=new Session(saved)
const target=s.world.nodes.find(n=>n.body.kind==='prop')!
const t=await proposeTurn({world:s.world,request:'向右挪半米',selection:{ids:[target.id]}},
  async()=>{throw Error('不应联网')},AbortSignal.timeout(5000))
assert.equal(t.kind,'candidates')
const preview=s.propose(t.candidates[0].ops)
assert.deepEqual(preview.diff.modified,[target.id])
s.discard(preview.id)
assert.deepEqual(s.world,saved)
const log=await json(ui,'run')
assert.deepEqual(log.errors,[])
const movie=join(ui,process.argv[6]??'review-final.mp4')
const info=JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries',
  'stream=width,height,duration,r_frame_rate,nb_frames','-of','json',movie],{encoding:'utf8',windowsHide:true})).streams[0]
assert.equal(info.r_frame_rate,'25/1')
assert.ok(Math.abs(Number(info.duration)-log.recording.seconds)<1/25)
console.log({movie,info,seconds:log.recording.seconds,recorded:log.recording.frames.length,checks,
  nodes:s.world.nodes.map(n=>({name:n.name,id:n.id})),sky:s.world.sky})

const study=await json(dir,'study',paired,'summary')
assert.equal(study.excluded.length,0)
assert.equal(study.rows.length,96)
for(const r of study.rows.filter((r:any)=>r.arm==='多轮')){
  assert.ok(r.pass,r.request)
  assert.ok(r.choices.every((c:any)=>c.matched&&!c.extra.length))
}
console.table(study.totals)

// The shared planner can change after a run. A new instruction line can be
// uniquely identified by the original request digest. Report such a change
// explicitly, without patching the planner or claiming a new inference.
if(local){
  const path=join(dir,'study',local)
  const manifest=await json(path,'manifest')
  assert.equal(manifest.profile,'local-7b')
  for(const n of manifest.groups){
    let previous:TurnInput['previous']
    for(const i of [1,2]){
      const r=await json(path,'records',n+'-'+i+'-多轮')
      const session=new Session(r.source)
      let call=0
      const provider:Provider=async task=>{
        const measured=r.calls[call++]
        const hash=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
        if(measured.task!==hash(task)){
          const copy=structuredClone(task)
          const system=copy.messages.find(m=>m.role==='system')
          assert.ok(system&&typeof system.content==='string')
          const lines=system.content.split('\n')
          const extra=lines.filter((_,k)=>{
            system.content=lines.filter((_,i)=>k!==i).join('\n')
            return hash(copy)===measured.task
          })
          assert.equal(extra.length,1,'请求已发生其他变化，请在测量版本复现')
          console.warn('仅验证历史答复的执行。现有规划器多出一行',extra[0])
        }
        return measured.response
      }
      const a=await proposeTurn({world:session.world,request:r.step.request,selection:r.step.selection,
        view:r.view,previous},provider,AbortSignal.timeout(12000))
      assert.equal(call,r.calls.length)
      assert.equal(a.kind,'candidates')
      const p=session.propose(a.candidates[0].ops)
      assert.deepEqual(p.world,readWorld(r.candidateWorlds[0]))
      session.discard(p.id)
      previous={turn:a,index:0,status:r.row.decision}
      console.log('候选工程一致',n,i,'复用本机历史答复次数',call)
    }
  }
}
