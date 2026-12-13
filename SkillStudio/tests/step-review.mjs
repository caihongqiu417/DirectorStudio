// node tests/step-review.mjs before.json [after.json] [--out results.json]
// 输入为 drive-ui.mjs 的完整逐帧记录。只读数据，不启动工作台。
import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'

const joints=['ankleL','ankleR','hip','chest','hand']
const sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z})
const xz=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)
const span=a=>Math.max(...a)-Math.min(...a)
const cm=m=>Math.round(m*10000)/100
const read=async path=>JSON.parse(await readFile(path,'utf8'))
const travel=c=>['dash','return','blink'].includes(c.kind)

function review(log){
  const {frames,fps,end,casts,drive:{front}}=log
  assert.ok(frames.length===end+1&&frames.every((f,i)=>f.frame===i),'需要完整逐帧记录，请去掉 FAST=1 再采样')
  for(const f of frames)for(const k of ['logical',...joints])
    assert.ok(['x','y','z'].every(axis=>Number.isFinite(f[k]?.[axis])),'缺少 F'+f.frame+' '+k)
  const forward=p=>p.x*front.x+p.z*front.z
  const side=p=>p.x*front.z-p.z*front.x
  const leftLead=f=>forward(sub(f.ankleL,f.ankleR))
  const floor=Object.fromEntries(joints.slice(0,2).map(k=>[k,Math.min(...frames.map(f=>f[k].y-f.logical.y))]))
  const height=(f,k)=>f[k].y-f.logical.y-floor[k]
  const bothLow=f=>height(f,'ankleL')<=.02&&height(f,'ankleR')<=.02

  // 从同一帧起算两脚滞留，防止把每帧很小但持续累积的滑移算成脚锁。
  function linger(rows,withHip){
    let from=0,to=0
    for(const [i,a] of rows.entries()){
      if(!bothLow(a))continue
      for(let j=i+1;j<rows.length;j++){
        const b=rows[j]
        if(!bothLow(b)||xz(a.ankleL,b.ankleL)>.02||xz(a.ankleR,b.ankleR)>.02||withHip&&dist(a.hip,b.hip)>.02)break
        if(j-i>to-from){from=i;to=j}
      }
    }
    if(to===from)return null
    const a=rows[from],b=rows[to]
    return {from:a.frame,to:b.frame,ms:Math.round((to-from)*1000/fps),handExcursion:cm(Math.max(...rows.slice(from,to+1).map(f=>dist(a.hand,f.hand))))}
  }
  function segment(start,stop){
    const rows=frames.slice(start,stop+1)
    const metrics={start,stop,rootXZ:cm(xz(rows[0].logical,rows.at(-1).logical)),
      feetStill:linger(rows,false),lowerBodyStill:linger(rows,true)}
    for(const k of [...joints,'chestFromHip']){
      const pts=rows.map(f=>k==='chestFromHip'?sub(f.chest,f.hip):sub(f[k],f.logical))
      const u=pts.map(forward)
      metrics[k]={forward:cm(u.at(-1)-u[0]),forwardSpan:cm(span(u)),sideSpan:cm(span(pts.map(side))),
        verticalSpan:cm(span(pts.map(p=>p.y))),peakFrameStep:cm(Math.max(0,...pts.slice(1).map((p,i)=>dist(p,pts[i]))))}
      if(k!=='chestFromHip')metrics[k].worldExcursionXZ=cm(Math.max(...rows.map(f=>xz(f[k],rows[0][k]))))
    }
    return metrics
  }
  function steps(rows){
    const leads=[],landings=[]
    for(const f of rows){
      const lead=leftLead(f)
      if(!bothLow(f)||Math.abs(lead)<.05)continue
      const foot=lead>0?'L':'R'
      if(leads.at(-1)?.foot!==foot)leads.push({frame:f.frame,foot,gap:cm(Math.abs(lead))})
    }
    // 只有抬起后再次落低才算落步。分别记录腾挪、前进和另一脚的水平移动。
    for(const foot of ['L','R']){
      const k='ankle'+foot,other=foot==='L'?'ankleR':'ankleL'
      let from=rows[0],peak=0
      for(const f of rows){
        peak=Math.max(peak,height(f,k))
        if(height(f,k)>.02)continue
        if(peak>=.035){
          const delta=sub(sub(f[k],f.logical),sub(from[k],from.logical))
          const distance=xz(f[k],from[k])
          landings.push({foot,start:from.frame,land:f.frame,partial:height(from,k)>.02,
            lift:cm(peak),worldXZ:cm(distance),advance:cm(forward(delta)),lateral:cm(side(delta)),
            oppositeExcursionXZ:cm(Math.max(...frames.slice(from.frame,f.frame+1).map(q=>xz(q[other],from[other]))))})
        }
        from=f;peak=0
      }
    }
    landings.sort((a,b)=>a.land-b.land)
    const placed=landings.filter(e=>!e.partial&&e.worldXZ>=6)
    return {leads,landings,alternations:placed.slice(1).filter((e,i)=>e.foot!==placed[i].foot).length}
  }
  const tick=t=>Math.ceil(t*fps-1e-8)
  // 排除受击者的击飞等行为层。回位从其第一帧另算，避免转身或移动虚增换脚次数。
  const actions=casts.filter(c=>travel(c)||!c.targets&&!c.passive)
  const hits=[],blocks=[],cuts=[]
  let block
  for(const [i,c] of actions.entries()){
    const start=tick(c.start),next=actions[i+1]
    const stop=next?Math.min(end,tick(next.start)-1):end
    if(stop<start)continue
    if(travel(c)){
      block=undefined
      cuts.push({name:c.name,entry:segment(Math.max(0,start-1),start),travel:segment(start,stop)})
      continue
    }
    if(!block){
      block={start,handoff:segment(Math.max(0,start-3),Math.min(end,start+3))}
      blocks.push(block)
    }
    const hit=c.contacts.find(h=>h.target>0&&!h.immune&&!h.secondary)
    const release=tick(c.start+(hit?.time??c.release))
    const middle=Math.min(stop,release)
    hits.push({name:c.name,release,hit:!!hit,prepare:segment(start,middle),recover:segment(middle,stop)})
    if(!next||travel(next))Object.assign(block,segment(block.start,stop),steps(frames.slice(block.start,stop+1)))
  }
  return {name:log.name,fps,cuts,blocks,hits}
}

const args=process.argv.slice(2)
const out=args.at(-2)==='--out'?args.splice(-2)[1]:null
assert.ok(args.length===1||args.length===2,'node tests/step-review.mjs before.json [after.json] [--out results.json]')
const logs=await Promise.all(args.map(read))
const report={units:'零基帧，厘米。朝向取首次接触。前后、侧向和高度相对于逻辑根，世界水平位移按段起点计。',
  notes:'记录踝关节和胸口，不代表鞋底、实际承重或肩旋转。低位为该踝最低点上方 2 cm 内，抬起至少 3.5 cm，完整落步水平位移至少 6 cm 才计交替。前脚领先需双踝低位且差至少 5 cm。滞留按两踝水平及可选髋三维离起点均不超过 2 cm 计。',records:logs.map(review)}
if(logs.length===2){
  const [a,b]=logs
  const signature=s=>[s.fps,s.end,s.casts.map(c=>[c.id,c.kind,c.start,c.release,c.targets]),s.actual.map(h=>[h.target,h.sec,h.frame])]
  assert.deepEqual(signature(b),signature(a),'两份记录的动作、时序或接触不同')
  report.maxRootChange=cm(Math.max(...a.frames.map((q,i)=>dist(q.logical,b.frames[i].logical))))
  report.steps=report.records.map(r=>r.blocks.map(b=>({frames:[b.start,b.stop],
    lead:b.leads.map(e=>e.foot).join('→'),alternations:b.alternations,feetStillMs:b.feetStill?.ms??0,
    leftXZ:b.ankleL.worldExcursionXZ,rightXZ:b.ankleR.worldExcursionXZ,hipForwardSpan:b.hip.forwardSpan})))
}
if(out)await writeFile(out,JSON.stringify(report,null,2))
console.log(JSON.stringify(out?report.steps??report.records[0].blocks:report,null,2))
