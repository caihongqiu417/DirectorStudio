/** Audit UI captures offline. A plausible summary alone cannot satisfy
 * the preview or rollback checks. Run against the saved, untouched pair. */
import assert from 'node:assert/strict'
import {readFile,access,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {strFromU8,unzipSync} from 'fflate'

const root=process.env.MAP_REPORTS
assert.ok(root&&process.argv[2])
const path=join(root,process.argv[2])
const rows=JSON.parse(await readFile(join(path,'report.json'),'utf8'))
const checks=[]
assert.deepEqual(rows.map(r=>r.pair),['ae','be'])
assert.equal(rows[0].request,rows[1].request)
assert.equal(rows[0].inputs[1].hash,rows[1].inputs[1].hash)
assert.notEqual(rows[0].inputs[0].hash,rows[1].inputs[0].hash)
for(const r of rows){
  const dir=join(path,r.pair)
  const load=async n=>JSON.parse(strFromU8(unzipSync(await readFile(join(dir,n+'.zaojing')))['world.json']))
  const source=await load('references')
  assert.equal(source.nodes.length,0)
  assert.deepEqual(source.boards.map(b=>b.role),['view','style'])
  assert.deepEqual(await load('discarded'),source)
  assert.ok(r.discardedUnchanged)
  assert.deepEqual(r.errors,[])
  assert.equal(r.scope,'添路和物件')
  const direction=r.pair==='ae'?'西':'东'
  const [action]=r.plan.instructions.actions
  assert.equal(r.plan.instructions.actions.length,1)
  assert.equal(action.action,'build')
  assert.equal(action.at,direction)
  assert.equal(action.floors,3)
  assert.equal(action.wall,'wood')
  for(const text of [direction+'侧','木板外墙','3 层','新增 1'])assert.ok(r.review.includes(text))
  for(const name of ['03-input','04-preview','05-plan','06-original','07-return','08-discard']){
    await access(join(dir,name+'.jpg'))
  }
  const checked={pair:r.pair,direction,floors:action.floors,wall:action.wall,discardedUnchanged:true,sec:r.elapsedSec}
  if(process.env.TRANSFER_VIDEO==='1'){
    const raw=await readFile(join(dir,'process-time.json'),'utf8')
    const time=JSON.parse(raw)
    const json=execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_entries',
      'stream=width,height,nb_frames,duration,r_frame_rate,codec_name','-of','json',join(dir,'process.mp4')],
      {windowsHide:true,encoding:'utf8'})
    const [track]=JSON.parse(json).streams
    assert.equal(track.r_frame_rate,'30/1')
    assert.ok(Math.abs(Number(track.duration)-time.duration)<.05)
    assert.equal(Number(track.nb_frames),Math.round(time.duration*30))
    checked.video=track
    checked.sourceFrames=time.frames.length
    checked.timestamps=Object.fromEntries(r.steps.map(s=>[s.name,+(s.time/1000-time.frames[0].t).toFixed(3)]))
    assert.ok(checked.timestamps['04-preview']<Number(track.duration))
  }
  checks.push(checked)
}
console.log(JSON.stringify(checks,null,2))
if(process.env.TRANSFER_REPORT)await writeFile(join(path,process.env.TRANSFER_REPORT),JSON.stringify(checks,null,2),{flag:'wx'})
