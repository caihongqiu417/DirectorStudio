// Source animation belongs to the shot. The physics experiment takes over
// the prop only after the observer has accumulated actual contact samples.
import assert from 'node:assert/strict'
import {createTimeline} from '../index.mjs'
import {createSystem as stage, rigidInputs, worldPoint} from '../../scene/index.mjs'
import {createSystem as grasp} from '../../grasp/index.mjs'
import {createSystem as rigid} from '../../rigid/index.mjs'
import {add,dist} from '../../grasp/geometry.mjs'
import {Quaternion} from 'three'

function between(a,b,u) {
  if(u===0)return a
  const lerp=(p,q)=>p.map((v,i)=>v+(q[i]-v)*u)
  const slerp=(p,q)=>new Quaternion(...p).slerp(new Quaternion(...q),u).toArray()
  const actors=a.actors.map(actor=>{
    const next=b.actors.find(x=>x.id===actor.id)
    const hands={}
    for(const [side,h] of Object.entries(actor.hands)){
      const m=next.hands[side], pads={}, fingers={}
      for(const [id,p] of Object.entries(h.pads))pads[id]=lerp(p,m.pads[id])
      for(const [digit,chain] of Object.entries(h.fingers))
        fingers[digit]=chain.map((p,i)=>lerp(p,m.fingers[digit][i]))
      hands[side]={palm:lerp(h.palm,m.palm),rotation:slerp(h.rotation,m.rotation),pads,fingers}
    }
    return {id:actor.id,joints:{},hands}
  })
  return {actors,body:{id:a.body.id,position:lerp(a.body.position,b.body.position),
    rotation:slerp(a.body.rotation,b.body.rotation)}}
}

function releaseToSolver(bodyId,mass) {
  let solver,initial
  function dispose(){
    solver?.dispose()
    solver=initial=undefined
  }
  return {
    step(frame) {
      if(!solver){
        if(!frame.events.some(e=>e.type==='grasp.acquire'&&e.bodyId===bodyId))return {}
        const body=rigidInputs(frame).bodies.find(b=>b.id===bodyId)
        assert(body,'No collision proxy for held body')
        initial={bodies:[{...body,mode:'dynamic',mass}]}
        solver=rigid(initial)
      }
      return solver.step(frame)
    },
    snapshot(){return solver?{initial,state:solver.snapshot()}:null},
    restore(data){
      dispose()
      if(data){
        initial=data.initial
        solver=rigid(initial)
        solver.restore(data.state)
      }
    },
    dispose
  }
}

export function makeTimeline(scene,take,project) {
  const {fps,duration:length}=scene
  const cue=scene.interactions.find(c=>c.kind==='handoff'&&c.body===take.rows[0].body.id)
  assert(cue)
  assert.equal(take.rows.length,length)
  assert.equal(take.fps,fps)
  const {body:id}=cue
  const n=project.substeps??1
  assert(Number.isSafeInteger(n)&&n>0&&n<=32)
  const host=stage({scene,liveIds:[id]})
  const systems={scene:{...host,step(input){
    const tick=Math.floor(input.tick/n)
    const output=host.step({...input,tick})
    if(input.tick%n)output.events=[]
    return output
  }},grasp:grasp(project.grasp)}
  if(project.dynamics)systems.rigid=releaseToSolver(id,project.massKg)
  const sample=step=>{
    const tick=Math.floor(step/n)
    const row=between(take.rows[tick],take.rows[tick+1],step%n/n)
    // Do not pass row.check, owner labels or precomputed body sockets.
    const {position,rotation}=row.body
    assert.equal(row.body.id,id)
    const actors=structuredClone(row.actors)
    if(project.intent && tick>=cue.start&&tick<cue.end){
      const {actor,hand,anchor}=cue.giver
      const giver=actors.find(a=>a.id===actor).hands[hand.toLowerCase()]
      Object.assign(giver,{intent:'offer',targetBody:id,targetGrip:anchor})
    }
    return {actors,bodies:[{id,position:add(position,project.offsetMetres),rotation}]}
  }
  const timeline=createTimeline({fps:fps*n,length:(length-1)*n+1,systems,sample,
    dynamicIds:project.dynamics?[id]:[],interval:Math.floor(fps/2)*n})
  return {fps,length,dispose:timeline.dispose,at(tick){
    assert(Number.isInteger(tick)&&tick>=0&&tick<length)
    const events=[]
    let out
    for(let t=Math.max(0,(tick-1)*n+1);t<=tick*n;t++){
      out=timeline.at(t)
      for(const event of out.events)events.push({...event,step:t,tick})
    }
    return {...out,tick,dt:1/fps,events}
  }}
}

export function measure(frame,cue,ref) {
  const body=frame.bodies.find(b=>b.id===cue.body)
  const {grasp:g,rigid:r}=frame.channels
  const padToAnchorMm={}
  for(const label of ['giver','receiver']){
    const {actor,hand,anchor}=cue[label]
    const a=body.anchors.find(x=>x.id===anchor)
    // Catch stale world-space anchors after the rigid solver overrides a pose.
    assert(dist(worldPoint(body,a.local),a.position)<1e-6)
    const pad=frame.actors.find(x=>x.id===actor).hands[hand.toLowerCase()].pads[anchor]
    padToAnchorMm[label]=dist(a.position,pad)*1000
  }
  return {tick:frame.tick,position:body.position,rotation:body.rotation,padToAnchorMm,
    deltaMm:1000*dist(ref.position,body.position),owner:g.owners[0]?.actorId??null,
    support:g.owners[0]?.support??[],solver:!!r,events:frame.events,
    errorMm:r?.grasp?.length?1000*r.grasp[0].error:null}
}
