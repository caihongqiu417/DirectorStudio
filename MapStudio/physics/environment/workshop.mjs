// A second take: two performers share a work surface. No water, grass, soil or rigid system.
import {createTake,createSession} from '../core/take.mjs'
import {createSystem} from './index.mjs'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const save=(name,x)=>writeFileSync(join(process.env.MAP_DIST,name),x)
const sum=(a,b,t=1)=>a.map((x,i)=>x+t*b[i])
const stations=[
  {id:'rinse',bounds:[-.88,-.12,-.65,.18],y:.88},
  {id:'dye',bounds:[-.61,-.12,-.4,.18],y:.88},
  {id:'paper',bounds:[-.33,-.12,.31,.18],y:.88}]
const environment={
  probes:[{id:'applicator',actor:'artist',joint:'LeftHand',radius:.06,load:12},
          {id:'support',actor:'assistant',joint:'RightHand',radius:.06,load:15}],
  transfer:{receivers:stations,media:[{id:'pigment',sources:['dye'],targets:['paper'],
    wash:['rinse'],pickupRate:14,washRate:32,halfLife:80,carryHalfLife:22,deposit:.5}]},
  zones:[{id:'together',center:[-.01,.88,.03],size:[.64,.018,.3],minSources:2,minLoad:20,
    onDelay:.09,offDelay:.05,rise:.04,fall:.08,travel:[0,.1,0]}]
}
function path(tick,keys) {
  let [t,x,h]=keys[0]
  for(const [time,X,H] of keys.slice(1)) {
    if(tick<time) {
      const u=(tick-t)/(time-t),k=u*u*(3-2*u)
      const lift=.17*Math.sin(Math.PI*u)**2*Math.min(1,Math.abs(X-x)*8)
      return [x+k*(X-x),.94+h+k*(H-h)+lift,.03]
    }
    t=time; x=X; h=H
  }
  return [x,.94+h,.03]
}
function actor(id,x,side,target) {
  const lean=(1.16-target[1])*.13
  const joints={Pelvis:[x,.91,-.26],Chest:[x,1.35-lean,-.19+lean],Head:[x,1.64-lean,-.15+lean]}
  for(const s of ['Left','Right']) {
    const sign=s==='Left'?1:-1
    joints[s+'Thigh']=[x+sign*.1,.91,-.26]
    joints[s+'Shin']=[x+sign*.1,.48,-.18]
    joints[s+'Foot']=[x+sign*.1,.067,-.27]
    joints[s+'Toes']=[x+sign*.1,.067,-.13]
    const a=joints[s+'UpperArm']=sum(joints.Chest,[sign*.19,0,0])
    const b=joints[s+'Hand']=side===s?target:sum(a,[sign*.02,-.555,-.03])
    const d=sum(b,a,-1),len=Math.hypot(...d),hint=[sign*.55,-.52,-.54]
    assert.ok(len<.67)
    const v=sum(hint,d,-hint.reduce((s,h,i)=>s+h*d[i],0)/(len*len))
    joints[s+'Forearm']=sum(sum(a,d,.5),v,Math.sqrt(.335**2-(len/2)**2)/Math.hypot(...v))
  }
  return {id,joints}
}
function poses(tick,alternate) {
  const finger=path(tick,[[0,-.36,.22],[15,-.51,0],[26,-.51,0],[40,-.24,0],[48,-.24,0],
    [60,-.06,0],[68,-.06,0],[88,-.75,0],[104,-.75,0],[124,-.15,0],[134,-.15,0],[155,-.36,.22]])
  const x=alternate ? .49 : .205
  const support=path(tick,[[0,.4,.21],[16,.4,.21],[34,x,0],[78,x,0],[96,.4,.21]])
  return {actors:[actor('artist',-.53,'Left',finger),actor('assistant',.53,'Right',support)],bodies:[]}
}
const source={format:'cine/take@1',fps:24,systems:{environment},
  preview:{colors:['48bbcb','d4564a','e2d2a5']},frames:Array.from({length:168},(_,t)=>poses(t,false))}
function run(doc,name) {
  const timeline=createTake(doc,{environment:createSystem})
  const lines=[],events=[],marks=[]
  try {
    for(let tick=0;tick<doc.frames.length;tick++) {
      const {actors,time,dt,events:edges,channels:{environment:e}}=timeline.at(tick)
      lines.push(JSON.stringify({frame:{tick,time,dt,actors},edges,...e}))
      events.push(...edges.map(e=>[e.phase,tick]))
      marks.push(...e.transfer.deposits)
      if(tick===104) assert.equal(e.transfer.carried.length,0)
    }
    for(const tick of [123,41,67,4,135])
      assert.deepEqual(timeline.at(tick).channels.environment.transfer,JSON.parse(lines[tick]).transfer)
  } finally {timeline.dispose()}
  const bytes=lines.join('\n')+'\n'
  save(name+'.json',JSON.stringify(doc,null,2))
  save(name+'.ndjson',bytes)
  assert.equal(marks.length,2)
  assert.ok(marks[1].amount<marks[0].amount)
  return {events,marks,hash:createHash('sha256').update(bytes).digest('hex')}
}
const session=createSession(source), primary=run(session.project,'print')
const edit=session.project
edit.frames=edit.frames.map((_,t)=>poses(t,true))
const proposal=session.propose(edit), secondary=run(proposal.project,'solo')
session.approve(proposal.id)
const undone=run(session.undo().project,'restore-print')
assert.deepEqual(undone,primary)
assert.deepEqual(secondary.marks,primary.marks)
assert.equal(primary.events.length,4)
assert.equal(secondary.events.length,0)
save('workshop-report.json',JSON.stringify({primary,secondary,undone},null,2))
console.log(primary)
