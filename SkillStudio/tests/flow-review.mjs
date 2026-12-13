// Run from SkillStudio: node tests/flow-review.mjs <take> [new-take] [--edit] [--out report.json]
// Reads complete drive-ui exports. World metres in, centimetres out. No browser or GPU.
import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'

const args=process.argv.slice(2)
const outAt=args.indexOf('--out')
const out=outAt<0?null:args.splice(outAt,2)[1]
const edited=args.includes('--edit')
const dirs=args.filter(a=>a!=='--edit').map(a=>resolve(a))
assert.ok(dirs.length>=1&&dirs.length<=2,'node tests/flow-review.mjs <take> [new-take] [--edit] [--out report.json]')
if(outAt>=0)assert.ok(out,'missing --out file')
const cm=m=>Math.round(m*10000)/100
const xz=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)
const feet=['ankleL','ankleR']
const travel=c=>['dash','return','blink'].includes(c.kind)

function inspect(log){
  const {frames,fps,casts,actual}=log
  assert.ok(frames.length===log.end+1&&frames.every((f,i)=>i===f.frame),'需要完整作品帧，重新录制时去掉 FAST=1')
  for(const f of frames)for(const k of [...feet,'logical','hip','chest','tip'])
    assert.ok(['x','y','z'].every(axis=>Number.isFinite(f[k]?.[axis])),k+' missing on F'+f.frame)
  const floor=Object.fromEntries(feet.map(k=>[k,Math.min(...frames.map(f=>f[k].y-f.logical.y))]))
  const height=(f,k)=>f[k].y-f.logical.y-floor[k]
  const front=log.drive.front
  const advance=(a,b)=>(b.x-a.x)*front.x+(b.z-a.z)*front.z
  const active=casts.filter(c=>travel(c)||!c.targets&&!c.passive)
  const tick=t=>Math.ceil(t*fps-1e-7)
  const contacts=actual.map(h=>{
    const gaps=[h.previousGap,h.surface,h.nextGap]
    assert.ok(gaps.every(g=>Number.isFinite(g)&&g>=0),'incomplete three-frame contact '+h.frame)
    const closest=gaps.indexOf(Math.min(...gaps))
    return {target:h.target,action:h.name,frame:h.frame,seconds:h.sec,firstReported:h.observed,
      lagMs:Math.round((h.frame/fps-h.sec)*10000)/10,tipToSkinCm:gaps.map(cm),closestOffset:closest-1}
  })
  // Low, nearly stationary ankle windows in world coordinates. Excursion from the
  // first sample must stay bounded for the whole window (no slow unbounded slide).
  function support(rows,k){
    const spans=[]
    for(let i=0;i<rows.length;i++){
      if(height(rows[i],k)>.02)continue
      let end=i,drift=0,peak=0
      while(end+1<rows.length){
        const next=rows[end+1],d=xz(rows[i][k],next[k])
        if(height(next,k)>.02||d>.02||xz(next[k],rows[end][k])>.01)break
        drift=Math.max(drift,d)
        peak=Math.max(peak,height(next,k))
        end++
      }
      if(end-i<2)continue
      spans.push({from:rows[i].frame,to:rows[end].frame,driftCm:cm(drift),
        highCm:cm(Math.max(peak,height(rows[i],k))),landingWorld:rows[i][k]})
      i=end
    }
    return spans
  }
  const blocks=[]
  for(let i=0;i<active.length;i++){
    if(travel(active[i]))continue
    const entry=tick(active[i].start)
    while(i+1<active.length&&!travel(active[i+1]))i++
    const end=active[i+1]?tick(active[i+1].start)-1:log.end
    const first=frames[entry],rows=frames.slice(entry,end+1)
    const hits=contacts.filter(h=>h.frame>=entry&&h.frame<=end)
    const movement=Object.fromEntries([...feet,'hip','chest','logical'].map(k=>[k,{
      maxWorldXZCm:cm(Math.max(...rows.map(f=>xz(f[k],first[k])))),
      endWorldXZCm:cm(xz(rows.at(-1)[k],first[k])),
      forwardRangeCm:cm(Math.max(...rows.map(f=>advance(first[k],f[k])))-Math.min(...rows.map(f=>advance(first[k],f[k]))))
    }]))
    const handoffs=[]
    for(let j=1;j<hits.length;j++){
      const prev=frames[hits[j-1].frame],next=frames[hits[j].frame]
      if(next.frame<=prev.frame+1)continue
      // Gauge a return to the attack block's original footholds between two hits.
      // Compare world XZ for each foot. A retained step remains far from the entry pair.
      const distance=f=>Math.max(...feet.map(k=>xz(f[k],first[k])))
      const between=frames.slice(prev.frame+1,next.frame)
      const nearest=between.reduce((best,f)=>distance(f)<distance(best)?f:best)
      const lead=advance(prev.ankleL,prev.ankleR)>0?'ankleR':'ankleL'
      const recoil={}
      for(const k of ['hip','chest']){
        const least=frames.slice(prev.frame,next.frame+1).reduce((a,b)=>advance(a[k],b[k])<0?b:a)
        recoil[k]={frame:least.frame,backFromFirstHitCm:cm(-advance(prev[k],least[k]))}
      }
      handoffs.push({hits:[prev.frame,next.frame],leadAtFirst:lead,closestStance:nearest.frame,
        firstHitFromEntryCm:cm(distance(prev)),closestFromEntryCm:cm(distance(nearest)),
        nextHitFromEntryCm:cm(distance(next)),closestFootHeightsCm:feet.map(k=>cm(height(nearest,k))),
        leadingFootForwardToClosestCm:cm(advance(prev[lead],nearest[lead])),
        pelvisForwardToClosestCm:cm(advance(prev.hip,nearest.hip)),recoil})
    }
    blocks.push({entry,end,movement,handoffs,support:Object.fromEntries(feet.map(k=>[k,support(rows,k)]))})
  }
  return {fps,end:log.end,contacts,blocks,timing:casts.map(c=>[c.id,c.start,c.release,c.targets??null])}
}

const report={units:'Frame 0 origin. Distances in cm except landingWorld (world metres). Support proxies use ankle <=2 cm above the clip-relative ankle minimum, <=1 cm/frame and <=2 cm total horizontal excursion from window start. Minimum three samples. No sole pressure or intersection depth inferred. Gap samples are signed in time (F-1/F/F+1) and unsigned in distance, at the luminous blade apex (local y=.92) against visible target skinned triangles.',directories:dirs,takes:[]}
for(const key of ['guard','shadow','mix']){
  const name=key+'-'+(edited?'edit':'default')
  const runs=[]
  for(const dir of dirs)runs.push(inspect(JSON.parse(await readFile(join(dir,name+'.json'),'utf8'))))
  if(runs.length===2){
    const signature=r=>[r.fps,r.end,r.timing,r.contacts.map(c=>[c.action,c.target,c.frame,c.seconds])]
    assert.deepEqual(signature(runs[0]),signature(runs[1]),name+' 两份录制的调度、目标或作品帧已改变')
  }
  report.takes.push({name,runs})
  for(const [i,r] of runs.entries()){
    console.log(name+' ['+(i+1)+']',r.contacts.map(c=>'F'+c.frame+' '+c.tipToSkinCm.join('/')).join(' | '))
    for(const b of r.blocks)for(const h of b.handoffs)console.log('  F'+h.hits.join('→F')+' 原落点最大偏离',
      h.firstHitFromEntryCm+'→'+h.closestFromEntryCm+' (F'+h.closestStance+')→'+h.nextHitFromEntryCm+' cm',
      '首击后髋最大回撤',h.recoil.hip.backFromFirstHitCm+' cm (F'+h.recoil.hip.frame+')')
  }
}
if(out)await writeFile(out,JSON.stringify(report,null,2)+'\n')
