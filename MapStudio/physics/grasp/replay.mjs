// Generate independent, editable readback projects from a blank timeline.
// All writes go under MAP_DIST. A user-supplied file is only previewed.
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {createSystem} from './index.mjs'
import {add,dist,angle} from './geometry.mjs'

const dir=process.env.MAP_DIST
if(!dir||!path.isAbsolute(dir)) throw new Error('Set MAP_DIST to the absolute review folder')
const read=name=>JSON.parse(fs.readFileSync(path.join(dir,name),'utf8'))
const write=(name,data)=>fs.writeFileSync(path.join(dir,name),JSON.stringify(data,null,2))
const hash=data=>createHash('sha256').update(JSON.stringify(data)).digest('hex')
const blank=()=>({format:'grasp/review/1',source:'baseline.json',shots:[],config:{}})
function translate(hand,v){
  hand.palm=add(hand.palm,v)
  for(const [k,p] of Object.entries(hand.pads)) hand.pads[k]=add(p,v)
  for(const [k,chain] of Object.entries(hand.fingers)) hand.fingers[k]=chain.map(p=>add(p,v))
}
function run(project){
  assert.equal(project.format,'grasp/review/1')
  const source=read(project.source)
  return project.shots.map(shot=>{
    const take=source.find(x=>x.name===shot.name)
    const {fps,rows}=take
    const settings={...project.config,...shot.config}
    const sys=createSystem(settings)
    const frames=[], events=[]
    let labels=0, maxError=0, maxAngle=0
    for(const [tick,{actors:original,body,check}] of rows.entries()){
      const actors=structuredClone(original)
      for(const edit of shot.edits){
        if(tick<(edit.start??0)||tick>=(edit.end??Infinity)) continue
        const actor=actors.find(a=>a.id===edit.actor)
        if(edit.offset) for(const hand of Object.values(actor.hands)) translate(hand,edit.offset)
        if(edit.side) Object.assign(actor.hands[edit.side],edit.hand)
      }
      const input={actors,bodies:[body],events:[],dt:1/fps,tick,time:tick/fps}
      const before=sys.snapshot()
      const out=sys.step(input)
      // Test restoring independently, including immediately before each transition.
      const replay=createSystem(settings)
      replay.restore(JSON.parse(JSON.stringify(before)))
      assert.deepEqual(replay.step(input),out)
      const {owners,constraints,contacts,wrists,freeHandTargets}=out.channels.grasp
      const target=constraints.find(c=>c.bodyTarget)?.bodyTarget
      const error=target?dist(target.position,body.position):null
      const rotationError=target?angle(target.rotation,body.rotation):null
      maxError=Math.max(maxError,error??0)
      maxAngle=Math.max(maxAngle,rotationError??0)
      const owner=owners[0]?.actorId??null
      events.push(...out.events)
      // Labels and surface crossings are consulted only after the step.
      if(owner===check.owner) labels++
      frames.push({tick,owner,support:owners[0]?.support??[],error,rotationError,events:out.events,contacts,wrists,freeHandTargets})
    }
    const proxy=shot.edits.some(e=>e.offset)
    return {name:take.name,fps,proxy,events,labels:proxy?null:labels,maxError,maxAngle,frames,
      handCrossings:proxy?null:rows.flatMap(({check},i)=>check.hands.trianglePairs?[i]:[])}
  })
}

if(process.argv[2]){
  const project=JSON.parse(fs.readFileSync(process.argv[2],'utf8'))
  write('preview.json',run(project))
} else {
  const project=blank(), history=[]
  write('empty.grasp.json',project)
  for(const take of read(project.source)) project.shots.push({name:take.name,edits:[]})
  const review={}
  function save(name,p){
    write(name+'.grasp.json',p)
    review[name]=run(read(name+'.grasp.json'))
    write(name+'.frames.json',review[name])
    return hash(review[name])
  }
  const original=save('original',project)
  history.push(structuredClone(project))
  const edited=structuredClone(project)
  for(const shot of edited.shots) shot.edits.push({actor:'Einar',side:'right',hand:{intent:'offer'}})
  const preview=run(edited)
  const approvedTestCopy=save('edited',edited)
  assert.equal(hash(preview),approvedTestCopy)
  const undo=save('undo',history.pop())
  assert.equal(original,undo)
  assert.equal(save('redo',edited),approvedTestCopy)
  save('centroid',{...edited,config:{usePads:false}})
  const reach=structuredClone(edited)
  for(const shot of reach.shots) shot.edits.push({actor:'Sintel',side:'left',start:17,
    hand:{intent:'receive',targetBody:'keepsake',targetGrip:'receive'}})
  save('reach',reach)
  const moved=structuredClone(reach)
  for(const shot of moved.shots) shot.edits.push({actor:'Sintel',offset:[0,0,.20]})
  save('moved',moved)
  save('candidate',{...project,source:'candidate.json'})
  const report={}
  for(const [name,shots] of Object.entries(review)){
    report[name]=shots.map(({frames,...other})=>({...other,frames:frames.length}))
    for(const shot of shots){
      const take=shot.events.filter(e=>e.type==='grasp.transfer')
      if(name==='moved'){
        assert.equal(take.length,0)
        assert.equal(shot.events.filter(e=>e.type==='grasp.miss').length,1)
        assert.equal(shot.frames.at(-1).owner,null)
      } else {
        assert.equal(take.length,1)
        if(name==='edited') assert.equal(take[0].tick,24)
        assert.equal(shot.frames.at(-1).owner,'Sintel')
      }
      console.log(name,shot.name,shot.labels,shot.events.map(e=>e.tick+' '+e.type).join(', '),
        (shot.maxError*1000).toFixed(2)+' mm',(shot.maxAngle*180/Math.PI).toFixed(2)+' deg')
    }
  }
  write('report.json',{original,undo,preview:approvedTestCopy,report})
}
