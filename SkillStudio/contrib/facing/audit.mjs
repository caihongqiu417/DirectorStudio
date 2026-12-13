import {join} from 'node:path'
import {readFile,writeFile} from 'node:fs/promises'
import {homedir} from 'node:os'
import assert from 'node:assert/strict'

const out=join(homedir(),'Documents/SkillStudioDev/loadout/facing')
const read=async name=>JSON.parse(await readFile(join(out,name+'.json'),'utf8'))
const {cross}=await read('tracks')
const delta=(p,q)=>Math.hypot(...p.map((v,i)=>v-q[i]))
const dq=(a,b)=>2*Math.acos(Math.min(1,Math.abs(a.reduce((sum,v,i)=>sum+v*b[i],0))))*180/Math.PI
const diff=(a,b)=>Math.hypot(a[0]-b[0],a[2]-b[2])
const stats={}
for(const name of ['snap','late','cross']){
  const r=await read(name)
  assert.equal(r.length,cross.rows.length)
  const values=r.map((row,f)=>{
    const prev=r[Math.max(f-1,0)]
    const waist=cross.rows[f].pos
    return {f,low:Math.min(...row.sole),hip:delta(row.hip,prev.hip),palm:delta(row.palm,prev.palm),
      centered:Math.hypot(row.hip[0]-waist.x,row.hip[2]-waist.z),
      toe:Math.max(...row.toe.map((p,i)=>diff(p,prev.toe[i]))),wrist:dq(row.wrist,prev.wrist),prop:dq(row.prop,prev.prop)}
  })
  const max=(key,rows=values)=>{const show=rows.reduce((a,b)=>a[key]>b[key]?a:b);return [show[key],show.f]}
  const windows=[[8,19],[41,52]]
  const turns=windows.map(([lo,hi])=>Object.fromEntries(['hip','palm','wrist','prop','toe'].map(k=>[k,max(k,values.slice(lo,hi+1))])))
  const support=[[11,19],[19,23],[44,52],[52,56]].map(([lo,hi])=>{
    const drift=[0,1].map(i=>{
      const fixed=r[lo].toe[i]
      const rows=r.slice(lo,hi+1)
      return {toe:Math.max(...rows.map(row=>diff(row.toe[i],fixed))),height:Math.max(...rows.map(row=>row.sole[i]))}
    })
    return {lo,hi,drift}
  })
  stats[name]={turns,support,low:Math.min(...values.map(v=>v.low)),high:max('low'),maxHip:max('hip'),
    maxWrist:max('wrist'),maxProp:max('prop'),maxHand:max('palm')}
  console.log(name,JSON.stringify(stats[name]))
  await writeFile(join(out,name+'-motion.json'),JSON.stringify(values))
}
for(const [i,t] of stats.cross.turns.entries()){
  assert.ok(t.wrist[0]<stats.snap.turns[i].wrist[0])
  assert.ok(t.palm[0]<stats.snap.turns[i].palm[0])
  assert.ok(stats.cross.support[i*2].drift[0].toe<.02)
  assert.ok(stats.cross.support[i*2].drift[0].toe<stats.late.support[i*2].drift[0].toe)
}
await writeFile(join(out,'audit.json'),JSON.stringify(stats,null,2))
