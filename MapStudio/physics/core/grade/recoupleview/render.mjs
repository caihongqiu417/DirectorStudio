import {readFile} from 'node:fs/promises'
import {once} from 'node:events'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {actor,terrain} from './mesh.mjs'
import {fit,camera,cube,draw,close} from './raster.mjs'

const [series,swing,checks,extra,preview]=process.argv.slice(2)
const read=async (path,key)=>JSON.parse(await readFile(join(path,key+'.json'),'utf8'))
const sha=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex')
const index=await read(checks,'index')
const w=560,h=586
async function load(name,dir,review){
  const raw=await read(dir,name),take=await read(dir,name+'.take')
  const proof=await read(review,'summary'),rows=await read(review,'rows')
  assert.ok(raw.source===sha(take)&&proof.source===raw.source&&proof.proof===sha(raw))
  assert.ok(proof.fps===24&&proof.hz===192&&raw.frames.length===124&&rows.length===985)
  const model=actor(take,raw,proof)
  const chart=raw.frames.map(({box,contacts,tick},i)=>{
    const frame=rows[8*i]
    assert.ok(i===tick&&frame.endpoint&&frame.timeFrame===tick)
    const at=rows.slice(Math.max(0,8*i-7),8*i+1)
    const deepest=at.reduce((a,b)=>a.gapMM<b.gapMM?a:b)
    const [x,,z]=box.position,[a,,b]=raw.frames[0].box.position
    return {travel:1000*Math.hypot(x-a,z-b),impulse:contacts.reduce((s,c)=>s+c.impulse,0),
      mm:Math.max(0,-frame.gapMM),peak:Math.max(0,-deepest.gapMM),time:deepest.timeFrame,
      bone:deepest.bone,point:frame.gapMM<0?frame.pointXYZ:null}
  })
  const info={name,source:raw.source,actor:proof.actorAsset,proof:proof.proof,maxJointMM:model.maxMM,
    chart,path:join(dir,name+'.take.json'),review}
  return {frames:raw.frames,actor:model,crates:raw.frames.map(f=>cube(f.box)),ground:terrain(take),info}
}
const parts=[]
for(const k of ['original','forward','swing']){
  parts.push(await load(k,k==='swing'?swing:series,k==='swing'?extra:join(checks,index[k].folder)))
}
const all=parts.flatMap(p=>[...p.actor.frames,...p.crates].map(m=>m.xyz))
const front=fit(all,w,h,camera(-.39,.205)),back=fit(all,w,h,camera(Math.PI-.39,.18))
const views=[front,back]
const detail=camera(.93,.32)
const targets=parts[0].frames.map((f,t)=>close(detail,w,parts,t))
const smooth=targets.map((c,i)=>{
  const run=targets.slice(Math.max(0,i-3),i+4)
  return {...c,center:c.center.map((v,k)=>run.reduce((s,f)=>s+f.center[k],0)/run.length)}
})
async function send(msg){
  const buffer=Buffer.isBuffer(msg)?msg:Buffer.from(JSON.stringify(msg)+'\n')
  if(!process.stdout.write(buffer))await once(process.stdout,'drain')
}
const ticks=preview?preview.split(',').map(Number):Array.from({length:124},(_,i)=>i)
await send({w,h,ticks,parts:parts.map(p=>p.info),front,back,smooth})
for(let mode=0;mode<3;mode++)for(const tick of ticks){
  const cam=mode===1?smooth[tick]:views[mode===0?0:1]
  const drawings=parts.map(p=>draw(w,h,cam,p,tick))
  const points=parts.map((p,i)=>{
    const witness=p.info.chart[tick].point
    return witness?drawings[i].mark(witness):null
  })
  await send({tick,mode,points})
  for(const {rgb} of drawings)await send(rgb)
}
