import {readFile,mkdir,mkdtemp,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {createTake,createSession} from '../../../../index.mjs'
import {hash} from '../replay.mjs'
import {visualFit,poseLayer,displayFrame} from './index.mjs'
import {audit} from './audit.mjs'
import {projectFloor} from './case.mjs'

const [input,root]=process.argv.slice(2)
if(!input||!root)throw Error('需要原始可编辑镜头和独立输出目录')
await mkdir(root,{recursive:true})
const out=await mkdtemp(join(root,'fit-'))
console.log(out)
const load=async file=>JSON.parse(await readFile(file,'utf8'))
const save=(name,data)=>writeFile(join(out,name+'.json'),JSON.stringify(data))
const take=await load(input),digest=hash(take)
const {id,supports}=take.metadata.grade
const rig=take.systems.actors.tracks[id].rig
const proxy=take.systems.rigid.proxies.filter(p=>p.actor===id)
const shin=proxy.find(p=>p.joint==='LeftShin').radius
assert.equal(shin,proxy.find(p=>p.joint==='RightShin').radius)
const props=new Set(take.systems.environment.probes.map(p=>p.body).filter(Boolean))
assert.equal(props.size,1,'需要唯一的受水域影响的箱体')
const [boxId]=props
const timeline=createTake(take)
const actors=[],boxes=[],actual=[],solved=[]
try{
  for(let tick=0;tick<timeline.length;tick++){
    const f=timeline.at(tick)
    actors.push(f.actors.find(a=>a.id===id))
    const body=f.bodies.find(b=>b.id===boxId)
    assert.ok(body.proxies.length===1&&body.proxies[0].kind==='box')
    boxes.push(body.proxies[0])
    const feet=f.channels.rigid.proxies.filter(p=>p.actor===id&&p.joint.endsWith('Foot'))
    actual.push(Object.fromEntries(feet.map(p=>[p.joint,p.position])))
    solved.push(hash(f))
  }
  const params={actors,boxes,rig,shin,supports,sample:projectFloor(take),fps:take.fps}
  const report={input:digest,solved:hash(solved),sourceFrames:actors.length,visualOnly:true,trials:[]}
  let result
  for(const yawDegrees of [0,3,-3,6,-6]){
    let proposal
    try{proposal=visualFit({...params,yawDegrees})}
    catch(error){
      if(!/无连续可达姿势/.test(error.message))throw error
      report.trials.push({yawDegrees,error:error.message})
      continue
    }
    const {rows,summary:s}=audit(params,proposal,actual)
    const failure=[]
    for(const [k,limit] of Object.entries({lengthError:.001,gapChange:.001,worseFloor:.1,worseShin:.001,
      bendChange:5,rotationChange:9,rotationStepChange:3,footStep:8,kneeStep:12})){
      if(!(s[k].value<=limit))failure.push(k)
    }
    if(s.after.soleBox.value<0)failure.push('sole')
    if(s.windows.some(w=>w.after>w.before+.1))failure.push('drift')
    const cost=rows.reduce((a,r)=>a+r.footShift**2+.2*r.kneeShift**2,0)
    report.trials.push({yawDegrees,cost,failure,summary:s})
    if(!failure.length&&(!result||cost<result.cost))result={yawDegrees,cost,proposal,rows,summary:s}
  }
  await save('report',report)
  if(!result)throw Error('没有通过检查的修正，请保留原动作')
  const layer=poseLayer(digest,actors,result.proposal)
  const session=createSession({layer:null})
  const offer=session.propose({layer})
  assert.equal(session.project.layer,null)
  await save('preview',offer.project.layer)
  const reopened=await load(join(out,'preview.json'))
  assert.equal(hash(reopened),hash(layer))
  session.approve(offer.id)
  const undo=session.undo()
  assert.equal(undo.project.layer,null)
  const visual=[]
  for(let tick=0;tick<actors.length;tick++){
    const f=timeline.at(tick)
    assert.equal(hash(f),solved[tick])
    const view=displayFrame(f,reopened,digest)
    assert.equal(hash(view.actors.find(a=>a.id===id)),hash(result.proposal[tick]))
    assert.equal(hash({...view,actors:f.actors}),solved[tick])
    assert.equal(hash(displayFrame(f,undo.project.layer,digest)),solved[tick])
    visual.push(hash(view))
  }
  session.approve(undo.id)
  assert.equal(hash(session.redo().project.layer),hash(layer))
  assert.equal(hash(await load(input)),digest)
  assert.throws(()=>displayFrame(timeline.at(0),layer,digest+'-changed'),/已改变/)
  const worst=result.summary.before.toeBox
  const probe=result.rows.find(row=>row.tick===worst.tick&&row.side===worst.side)
  Object.assign(report,{verified:true,selected:result.yawDegrees,summary:result.summary,probe,undoFrames:solved.length,
    visual:hash(visual),layer:hash(layer),changed:layer.frames.flatMap((f,i)=>f?[i]:[])})
  await save('trace',result.rows)
  await save('report',report)
  console.log('accepted offline',result.yawDegrees,'frames',report.changed.length,'focus',probe.tick,
    'toe',probe.before.toeBox,probe.after.toeBox,'sole',result.summary.after.soleBox)
}finally{timeline.dispose()}
