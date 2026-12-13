// Compare cached 30 fps renders only at the same viewpoint and frame number.
import {readFile,writeFile} from 'node:fs/promises'
import {spawnSync} from 'node:child_process'
import {resolve,join} from 'node:path'
import assert from 'node:assert/strict'
const dir=resolve(process.env.USERPROFILE,'Documents/SkillStudioDev/contrib/fxlab',process.argv[2]||'court')
const read=async file=>JSON.parse(await readFile(join(dir,file+'.json'),'utf8'))
const {review,width,height,errors}=await read('report')
const playback=await read('playback')
const area=width*height
function gray(name){
  const proc=spawnSync('ffmpeg',['-v','error','-threads','1','-i',join(dir,name+'.mp4'),'-pix_fmt','gray','-f','rawvideo','pipe:1'],
    {windowsHide:true,maxBuffer:(review[name].end+2)*area})
  assert.equal(proc.status,0)
  assert.equal(proc.stdout.length,area*(review[name].end+1))
  return proc.stdout
}
const summary={
  clips:playback.length,frames:playback.reduce((a,b)=>a+b.totalVideoFrames,0),
  dropped:playback.reduce((a,b)=>a+b.droppedVideoFrames,0),errors,shots:{}
}
for(const name of Object.keys(review).filter(key=>key.endsWith('-wide')).map(key=>key.slice(0,-5))){
  const main=review[name+'-wide'],first=main.rows.find(row=>row.contacts.some(c=>c.target===7))
  const contact=first.contacts.find(c=>c.target===7)
  const clean=gray(name+'-clean')
  const readout={}
  for(const variant of ['old','wide','stack']){
    const recording=review[name+'-'+variant]
    if(!recording)continue
    const buf=gray(name+'-'+variant)
    const signals=[]
    for(let frame=0;frame<=main.end;frame++){
      let bright=0,delta=0
      for(let pixel=frame*area;pixel<(frame+1)*area;pixel++){
        const y=buf[pixel],diff=y-clean[pixel]
        if(y>=225&&diff>=45)bright++
        if(Math.abs(diff)>=28)delta++
      }
      signals.push({frame,bright,delta})
    }
    const sample=[-1,0,1,3,6,10,15,23].map(df=>signals[first.n+df])
    const peak=signals.slice(first.n,first.n+10).sort((a,b)=>b.bright-a.bright)[0]
    const late=signals.slice(first.n+10).sort((a,b)=>b.bright-a.bright)[0]
    readout[variant]={sample,peak,late}
  }
  const miss=review[name+'-miss']
  const final=main.rows.at(-1)
  assert.equal(final.parts.length,0)
  if(miss)assert(!miss.rows.some(row=>row.contacts.some(c=>c.target===7)))
  const active=k=>main.rows.filter(row=>row.parts.includes(k)).map(row=>row.n)
  const ranges=Object.fromEntries(['charge','body','trail','impact','status'].map(k=>[k,[active(k)[0],active(k).at(-1)]]))
  summary.shots[name]={contact,frame:first.n,ranges,readout}
  console.log(name,first.n,contact.time,contact.pos,ranges,'base / new / stacked bright')
  for(const [key,m] of Object.entries(readout))console.log(key,m.sample.map(s=>s.bright).join(','),m.peak,m.late)
}
await writeFile(join(dir,'measure.json'),JSON.stringify(summary,null,2))
console.log(summary.clips,summary.frames,summary.dropped)
