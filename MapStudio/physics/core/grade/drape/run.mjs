import {mkdir,mkdtemp,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {createTake} from '../../../index.mjs'
import {norm,sub} from '../../../cloth/contact.mjs'
import {sample} from './sample.mjs'
import {fitMesh} from './envelope.mjs'
import {propose,digest} from './index.mjs'
import assert from 'node:assert/strict'

const [root,folder,file,d]=process.argv.slice(2)
const {source,grab,request}=await sample(root,folder,file)
const distance=Number(d)
assert(Number.isFinite(distance))
const area=join(root,'grade/drape')
await mkdir(area,{recursive:true})
const dest=await mkdtemp(join(area,'study-'))
console.log(dest)
const save=(name,data)=>writeFile(join(dest,name+'.json'),JSON.stringify(data),{flag:'wx'})
const versions={}
let original
const skin={actor:grab.actor,stamp:request.stamp,capsules:fitMesh(grab),
  replace:source.systems.cloth.colliders.filter(c=>c.actor===grab.actor).map(c=>c.id)}
const instructions=process.argv[6]==='skin'?{skin:{distance,colliders:[],skin},fixed:{distance:0,colliders:[],skin}}:{}
Object.assign(instructions,{original:{distance:0,colliders:[]},moved:{distance,colliders:[]},
  calibrated:{distance},thin:{distance,thickness:.0015},without:{distance:0}})
const ordered=Object.keys(instructions).sort((a,b)=>Number(b==='original')-Number(a==='original'))
const measure=(project)=>{
  const take=createTake(project)
  const rows=[]
  try{
    for(let tick=0;tick<project.frames.length;tick++){
      const f=take.at(tick)
      const j=f.actors.find(a=>a.id===grab.actor).joints
      const input=source.frames[tick].actors.find(a=>a.id===grab.actor).joints
      for(const k of grab.meta.names)assert(norm(sub(j[k],input[k]))<1e-6,'演员骨架已改变')
      const item=f.channels.cloth.items.find(i=>i.id===request.item)
      const {hits,touching,maxStretch,pinError,penetration}=item.metrics
      rows.push({tick,vertices:item.vertices,hits,touching,maxStretch,pinError,penetration,limited:f.channels.cloth.limited,
        substeps:f.channels.cloth.substeps})
    }
    for(let tick=rows.length-1;tick>=0;tick-=7){
      const item=take.at(tick).channels.cloth.items.find(i=>i.id===request.item)
      assert.deepEqual(item.vertices,rows[tick].vertices)
    }
  }finally{take.dispose()}
  return rows
}
for(const version of ordered){
  const options=instructions[version]
  const {project,delta,range,token}=await propose(source,{...request,...options})
  if(version==='original')assert.equal(token,request.stamp)
  const item=project.systems.cloth.items.find(i=>i.id===request.item)
  const rows=measure(project)
  original??=rows
  const info={file:request.stamp,item:request.item,triangles:item.triangles,token,rows}
  await save(version,info)
  const hits=rows.filter(r=>r.hits.length).map(r=>r.tick)
  const differences=rows.map((r,t)=>Math.max(...r.vertices.map((v,i)=>1000*norm(sub(sub(v,original[t].vertices[i]),delta)))))
  const peak=Math.max(...differences)
  const summary={delta,range,token,proof:await digest(info),hits,
    peak,peakFrame:differences.indexOf(peak),end:differences.at(-1),limited:rows.filter(r=>r.limited).length,
    stretch:Math.max(...rows.map(r=>r.maxStretch)),pinError:Math.max(...rows.map(r=>r.pinError)),
    penetration:1000*Math.max(...rows.map(r=>r.penetration))}
  versions[version]={...summary,options}
  console.log(version,hits[0],hits.at(-1),peak,summary.end,summary.stretch,summary.penetration,summary.limited)
}
await save('report',{input:request.stamp,binary:grab.meta.binary,folder,file,request,versions})
