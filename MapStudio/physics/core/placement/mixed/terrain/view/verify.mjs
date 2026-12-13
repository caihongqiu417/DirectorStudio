import {execFileSync} from 'node:child_process'
import {readFile,writeFile} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import assert from 'node:assert/strict'

const out=resolve(process.argv[2])
const prior=resolve(process.argv[3]??join(out,'../../run-5neew2'))
const read=async (d,name)=>JSON.parse(await readFile(join(d,name+'.json'),'utf8'))
const terrain=await read(out,'ground')
assert.equal(terrain.debug,false)
const report={revision:terrain.revision,sources:terrain.sources,checks:{}}
for(const name of ['original','moved']){
  const trace=await read(out,name+'.gaps')
  const reference=await read(prior,name)
  assert.equal(reference.revision,terrain.revision)
  const summary={checked:0,unsupported:0,deltaMM:0,support:[]}
  for(const row of reference.rows){
    if(!row.valid){summary.unsupported++;continue}
    const key=row.side+(row.pad==='heel'?'Foot':'Toes')
    const current=trace[row.tick]
    assert.equal(current.tick,row.tick)
    const before=current.before[key].mm
    const after=current.after[key].mm
    summary.checked++
    summary.deltaMM=Math.max(summary.deltaMM,Math.abs(row.gapY*1000-before))
    if(row.phase==='support')summary.support.push({tick:row.tick,key,before,after})
  }
  assert.equal(summary.checked+summary.unsupported,trace.length*4)
  assert.ok(summary.deltaMM<.001,'Ground changes or wrong source track')
  const {support,...stats}=summary
  for(const field of ['before','after']){
    const vals=support.map(p=>Math.abs(p[field]))
    const maximum=Math.max(...vals)
    stats[field]={n:vals.length,meanAbsMM:vals.reduce((a,b)=>a+b,0)/vals.length,maxAbsMM:maximum,
      worst:support[vals.indexOf(maximum)]}
  }
  const video=join(out,name+'.mp4')
  const info=JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries',
    'stream=width,height,r_frame_rate,duration,nb_frames','-of','json',video])).streams[0]
  assert.equal(+info.nb_frames,trace.length)
  assert.equal(info.r_frame_rate,'24/1')
  assert.ok(Math.abs(+info.duration-trace.length/24)<1e-4)
  const log=execFileSync('ffmpeg',['-nostdin','-v','error','-xerror','-threads','1','-re','-i',video,
    '-nostats','-progress','pipe:1','-f','null','-']).toString()
  const last=Object.fromEntries(log.trim().split(/\r?\n/).map(l=>l.split('=')))
  assert.equal(+last.frame,trace.length)
  assert.equal(+last.drop_frames,0)
  assert.equal(last.progress,'end')
  report.checks[name]={...stats,video:info,decoded:last}
  console.log(name,stats,last.frame,last.speed)
}
await writeFile(join(out,'verification.json'),JSON.stringify(report))
