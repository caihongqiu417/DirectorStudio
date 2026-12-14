import {mkdir,mkdtemp,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {createSystem} from '../../../cloth/index.mjs'
import {norm,sub} from '../../../cloth/contact.mjs'
import {sample} from './sample.mjs'
import {propose} from './index.mjs'
const [root,folder,file]=process.argv.slice(2)
const {source,grab,request}=await sample(root,folder,file)
const area=join(root,'grade/drape')
await mkdir(area,{recursive:true})
const dest=await mkdtemp(join(area,'study-'))
console.log(dest)
const fmt=x=>Number(x.toFixed(3))
console.log(request.support,request.colliders.map(c=>[c.id,...[c.fit.left,c.fit.right,c.fit.radius].map(fmt)]))
let neutral
const summary=[]
for(const [distance,fit,thickness] of [[0,false],[.16,false],[.2,false],
  ...[.13,.14,.15,.16,.17,.18,.19,.2,.21,.22,.24,.26].map(d=>[d,true,.0015])]){
  const {project,delta:slide}=await propose(source,{...request,distance,colliders:fit?request.colliders:[],thickness})
  const config=project.systems.cloth
  const system=createSystem(config)
  const items=project.frames.map((f,t)=>system.step({...f,tick:t,dt:1/project.fps}).channels.cloth)
  const piece=items.map(c=>c.items.find(i=>i.id===request.item))
  neutral??=piece
  const active=piece.flatMap((s,t)=>s.metrics.hits.length?[t]:[])
  const peak=(f)=>Math.max(...piece.map(f))
  const delta=piece.map((s,t)=>Math.max(...s.vertices.map((p,i)=>1000*norm(sub(sub(p,neutral[t].vertices[i]),slide)))))
  const mask=new Set(request.colliders.map(c=>source.systems.cloth.colliders.find(k=>k.id===c.id).jointA))
  const times=piece.map((_,t)=>t)
  const tests=times.map(t=>({tick:t,...grab.measure(piece[t],t,mask)}))
  const closest=tests.reduce((a,b)=>b.mm<a.mm?b:a)
  const pairs=tests.reduce((s,x)=>s+x.pairs,0)
  const info={distance,fit,thickness,active,closest,pairs,peakMM:Math.max(...delta),
    endMM:delta.at(-1),limits:items.filter(c=>c.limited).length,
    extension:peak(s=>s.metrics.maxStretch),penetration:1000*peak(s=>s.metrics.penetration),checks:tests}
  console.log(distance,fit,active[0],active.at(-1),closest.tick,closest.bone,fmt(closest.mm),pairs,
    ...[info.peakMM,info.endMM,info.extension,info.penetration].map(fmt))
  summary.push(info)
}
await writeFile(join(dest,'summary.json'),JSON.stringify(summary),{flag:'wx'})
