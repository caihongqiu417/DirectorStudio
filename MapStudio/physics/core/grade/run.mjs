import {readFile,writeFile,mkdir,mkdtemp} from 'node:fs/promises'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {scene,createTake,createSession} from '../../index.mjs'
import {dist,flat,sub,len} from '../../actors/math.mjs'
import {sides} from '../../actors/contacts.mjs'
import {createFloorSampler} from '../placement/mixed/terrain/index.mjs'
import {fitWalking} from './index.mjs'
import {createIndexedFloor} from './cells.mjs'

const base=process.env.ZAOJING_REVIEW??join(homedir(),'Documents/ZaojingReview')
const root=join(base,'CinePhysics-1213/core')
const src=process.argv[2]??join(root,'ensemble02')
const out=join(root,'grade')
await mkdir(out,{recursive:true})
const dir=await mkdtemp(join(out,'run-'))
console.log(dir)
const save=(name,data)=>writeFile(join(dir,name+'.json'),JSON.stringify(data),{flag:'wx'})
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
const map=await scene.loadScene(join(base,'dock-shift01/dressed.zaojing'),{exchangePath:join(base,'engines/dock-v2/exchange')})
const query=createFloorSampler(map)
const indexed=createIndexedFloor(map)
const hits=new Map()
const sample=p=>{
  const key=p.join(',')
  if(!hits.has(key))hits.set(key,indexed(p))
  return hits.get(key)
}
function stats(arr){
  const a=arr.map(Math.abs).sort((a,b)=>a-b)
  return {n:arr.length,meanAbs:a.reduce((n,v)=>n+v,0)/a.length,min:Math.min(...arr),max:Math.max(...arr),p95Abs:a[Math.ceil(a.length*.95)-1]}
}
function audit(frames,rows,{rig,floor},field){
  const gaps=[],pads=[],lengths=[],slide=[],knees=[],lift=[],stride=[],roll=[]
  for(const {tick,before,after} of frames){
    const j=field==='before'?before:after
    const contacts=rows[tick].contacts
    lift.push(1000*(j.Pelvis[1]-before.Pelvis[1]))
    for(const side of sides){
      const locked=contacts.some(c=>c.side===side&&c.weight===1&&c.touching&&c.kind==='foot')
      for(const [a,b] of [['Thigh','Shin'],['Shin','Foot'],['Foot','Toes']]){
        const bone=j=>dist(j[side+a],j[side+b])
        lengths.push(1000*(bone(j)-bone(before)))
      }
      for(const [joint,radius] of [['Foot',rig.heel],['Toes',rig.toe]]){
        const p=j[side+joint]
        const point=[p[0],floor,p[2]]
        const hit=query(point)
        assert.deepEqual(indexed(point),hit)
        assert(hit.valid)
        const gap=1000*(p[1]-radius-hit.point[1])
        pads.push(gap)
        if(locked&&Math.abs(before[side+joint][1]-radius-floor)<.003){
          gaps.push(gap)
          if(rows[tick-1]?.contacts.some(c=>c.side===side&&c.weight===1&&c.touching&&c.kind==='foot')){
            slide.push(1000*dist(flat(p),flat(frames[tick-1][field][side+joint])))
          }
        }
      }
      const knee=j[side+'Shin']
      if(tick){
        const prev=frames[tick-1][field]
        knees.push(1000*dist(knee,prev[side+'Shin']))
        stride.push(1000*dist(j.Pelvis,prev.Pelvis))
        const drift=t=>sub(t[side+'Shin'],t.Pelvis)
        const dk=sub(drift(j),drift(prev)),bk=sub(drift(before),drift(frames[tick-1].before))
        roll.push(1000*len(sub(dk,bk)))
      }
    }
  }
  return {support:stats(gaps),allPads:stats(pads),legLengthError:stats(lengths),plantDriftPerFrame:stats(slide),
    kneeTravelPerFrame:stats(knees),relativeKneeChangeVsSource:stats(roll),pelvisTravelPerFrame:stats(stride),pelvisShift:stats(lift)}
}
const report={revision:map.revision,units:'mm',variants:{}}
for(const label of ['original','moved']){
  const source=JSON.parse(await readFile(join(src,'dock.'+label+'.take.json'),'utf8'))
  assert.equal(map.revision,source.metadata.sceneBase)
  const id=source.frames[0].actors[0].id
  const actor=source.systems.actors
  const options={floor:actor.floor,rig:actor.tracks[id].rig,fps:source.fps}
  const timeline=createTake(source),rows=[]
  try{
    for(let i=0;i<timeline.length;i++){
      const f=timeline.at(i)
      rows.push({joints:f.actors.find(a=>a.id===id).joints,contacts:f.channels.actors.find(a=>a.id===id).contacts})
    }
  }finally{timeline.dispose()}
  const raw=hash(rows),start=performance.now()
  const adjusted=fitWalking(rows,{...options,sample})
  const fitMs=performance.now()-start
  const warmStart=performance.now()
  const warm=fitWalking(rows,{...options,sample:indexed})
  const warmMs=performance.now()-warmStart
  assert.deepEqual(warm,adjusted)
  assert.deepEqual(adjusted,fitWalking(structuredClone(rows),{...options,sample}))
  assert.equal(raw,hash(rows))
  const frames=rows.map(({joints},tick)=>({tick,before:joints,after:adjusted[tick].joints}))
  const stage={format:'cine/take@1',fps:source.fps,title:source.title+' · 坡面步态',
    metadata:{description:'只检查走路骨架，未包含水面、布料与动态物件。',sceneBase:map.revision,source:hash(source),options},
    frames:rows.map(({joints})=>({actors:[{id,joints}]}))}
  const editor=createSession(stage)
  const candidate=editor.propose({...stage,frames:adjusted.map(({joints})=>({actors:[{id,joints}]}))})
  assert.deepEqual(editor.project,stage)
  editor.approve(candidate.id)
  await save(label+'.grade.take',editor.project)
  const reread=JSON.parse(await readFile(join(dir,label+'.grade.take.json'),'utf8'))
  const replay=createTake(reread)
  try{for(let i=replay.length-1;i>=0;i--)assert.equal(hash(replay.at(i).actors[0].joints),hash(adjusted[i].joints))}
  finally{replay.dispose()}
  editor.approve(editor.undo().id)
  assert.deepEqual(editor.project,stage)
  await save(label+'.flat.take',editor.project)
  await save(label,{fps:source.fps,frames})
  const before=audit(frames,rows,options,'before'),after=audit(frames,rows,options,'after')
  console.log(label,{fitMs,queries:hits.size},JSON.stringify(after))
  report.variants[label]={fitMs,warmMs,options,before,after,digest:hash(reread)}
  assert.equal(after.support.n,before.support.n)
  assert(after.legLengthError.meanAbs<1e-6&&after.support.meanAbs<1)
  assert(after.allPads.min>-.02)
}
report.indexedChecks=Object.values(report.variants).reduce((n,v)=>n+v.before.allPads.n+v.after.allPads.n,0)
await save('report',report)
