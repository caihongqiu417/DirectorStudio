// 单独的演出复核夹具。正式朝向求值器没有 SDK 或演员依赖。
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {homedir} from 'node:os'
import assert from 'node:assert/strict'
import {pt,Session,emptyProject,projectSchema,actionDuration} from '../../sdk/document.ts'
import {fighterEdit} from '../../sdk/fighter.ts'
import {composeSlots,bindSlot} from '../../sdk/loadout.ts'
import {createRuntime} from '../../sdk/runtime.ts'
import {buildSequence} from '../../sdk/kit.ts'
import {strikePoseTime,nearestOpponent} from '../../sdk/combat.ts'
import {facingDuration,facingYaw} from './index.ts'

const out=join(homedir(),'Documents/SkillStudioDev/loadout/facing')
await mkdir(out,{recursive:true})
const write=(name,x)=>writeFile(join(out,name),JSON.stringify(x,null,2))
const runtime=await createRuntime(await readFile('public/runtime.wasm'))
const close=(a,b,eps=1e-8)=>assert.ok(Math.abs(a-b)<eps,a+' / '+b)
const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)
const face=(a,b)=>Math.atan2(b.x-a.x,b.z-a.z)
const wrap=d=>Math.atan2(Math.sin(d),Math.cos(d))
const deg=180/Math.PI
const journal=[]
function edit(){
  const session=new Session(emptyProject())
  function apply(text,p){
    session.propose(p)
    journal.push({text,revision:session.revision,preview:session.current})
    session.accept()
  }
  const base=session.current
  apply('两个人面对面站好',{...base,actors:base.actors.slice(0,2).map((a,i)=>({...a,pos:i?pt(0,0):pt(-1.56,-.24)})),aim:pt(1.56,.24)})
  for(const [text,role] of [['穿过对手','skill'],['普攻','basic'],['回到原地','ultimate']]){
    const answer=fighterEdit(session.current,text)
    assert.ok(answer)
    apply(text,answer.project)
    apply('绑定入口',bindSlot(session.current,answer.selectedId,role))
  }
  const p=session.current
  const [a,b,c]=p.slots.map(s=>s.id)
  const start=p.skills.length
  const ids=[a,b,c,b]
  // 替换角色入口的类别后，同一个组合仍然能工作。放弃时保留旧入口。
  session.propose(bindSlot(p,p.slots[0].entry,'basic','换绑',a))
  assert.equal(session.current.slots[0].role,'basic')
  assert.deepEqual(composeSlots(session.current,ids).skills.slice(start).map(s=>s.name),ids.map(id=>p.slots.find(s=>s.id===id).name))
  session.cancel()
  assert.deepEqual(session.current,p)
  apply('穿过对手，普攻，回到原地，再普攻',composeSlots(p,ids))
  const result=session.current
  assert.deepEqual(result.skills.slice(0,start),p.skills)
  assert.equal(new Set(result.skills.map(s=>s.id)).size,result.skills.length)
  session.undo()
  assert.deepEqual(session.current,p)
  session.redo()
  assert.deepEqual(session.current,result)
  return {session,start}
}
const {session,start}=edit()
await write('edits.json',journal)

async function save(name,p){
  const path=join(out,name+'.skillproject')
  await write(name+'.skillproject',p)
  const opened=projectSchema.parse(JSON.parse(await readFile(path,'utf8')))
  assert.deepEqual(opened,p)
  return opened
}
const p=await save('cross',session.current)
const before=JSON.stringify(p)
session.propose({...p,actors:p.actors.map(a=>({...a,pos:pt(-a.pos.x||0,a.pos.z)})),aim:pt(-p.aim.x,p.aim.z)})
session.accept()
const mirror=await save('mirror',session.current)
const shifted=structuredClone(p)
shifted.actors[1].pos=pt(0,3)
shifted.graph.behaviors[shifted.skills[start].id].distance=.45
session.propose(shifted)
session.accept()
const miss=await save('miss',session.current)

function build(p){
  const root=p.skills[start]
  return buildSequence(runtime,p.skills,root.id,p.actors,(s,t,actors)=>({
    origins:p.graph.behaviors[s.id]?[]:[actors[0].pos],
    aim:s.melee||p.graph.behaviors[s.id]?.travel==='through'?nearestOpponent(actors)?.pos??p.aim:p.aim
  }),p.graph.edges,p.graph.behaviors)
}
function checkHost(p){
  const chain=build(p)
  const elapsed=chain.casts[0].behavior.duration
  const arrived=chain.sample(elapsed).motion[0].pos
  const [a,b]=p.actors.map(a=>a.pos)
  const crossed=(arrived.x-b.x)*(a.x-b.x)+(arrived.z-b.z)*(a.z-b.z)<0
  return {crossed,arrived,returnError:dist(chain.sample(chain.span).motion[0].pos,a),
    casts:chain.casts.map(c=>({start:c.start,aim:c.aim,origin:c.actors[0].pos,contacts:c.contacts}))}
}
const host=checkHost(p)
await write('host.json',host)
assert.ok(host.crossed,'公共序列没有穿过目标')
close(host.returnError,0)

// 位移、判定和出手使用实际 SDK。只预排转身时窗，不修改动作节点或位移。
function compile(p){
  const source=p.actors[0].pos,target=p.actors[1].pos
  const sequence=build(p)
  const segments=sequence.casts.map(c=>({
    s:c.skill,move:c.behavior,start:c.start,end:c.start+(c.behavior?.duration??actionDuration(c.skill)),
    pos:c.actors[0].pos,aim:c.aim,contacts:c.contacts,event:c.start+c.skill.release
  }))
  const at=segments.at(-1).end
  assert.equal(segments.length,4)
  const moves=segments.filter(q=>q.move)
  const attacks=segments.filter(q=>!q.move)
  const initial=dist(source,moves[0].aim)>1e-7?face(source,moves[0].aim):face(source,target)
  const turns=[]
  let from=initial
  for(const [i,hit] of attacks.entries()){
    const move=moves[i],prev=attacks[i-1]
    const travelYaw=dist(move.pos,move.aim)>1e-7?face(move.pos,move.aim):from
    if(prev&&Math.abs(wrap(travelYaw-from))>1e-7){
      // 偏离目标的回位可借上一段收势转向，已经发生的主拍不变。
      const d=Math.min(facingDuration(from,travelYaw),move.start-prev.event-.05)
      turns.push({from,to:travelYaw,start:move.start-d,d,switchAt:move.start})
      from=facingYaw(from,travelYaw,d,d)
    }
    const to=face(hit.pos,hit.aim)
    const span=facingDuration(from,to)
    const lead=Math.min((hit.start-move.start)*.9,span*.875)
    const d=Math.min(span,lead+hit.s.release*.7)
    const lateStart=move.start+move.move.duration*.54
    const lateDuration=Math.min(span,Math.max(.01,hit.start+hit.s.release*.7-lateStart))
    turns.push({from,to,start:hit.start-lead,d,switchAt:hit.start,lateStart,lateDuration})
    from=facingYaw(from,to,d,d)
  }
  function state(t){
    const seg=segments.findLast(g=>t>=g.start)??segments[0]
    const {pos,velocity,distance}=sequence.sample(t).motion[0]
    const turn=turns.findLast(k=>t>=k.start)
    const yaw=turn?facingYaw(turn.from,turn.to,t-turn.start,turn.d):initial
    const late=turn?.lateStart!=null?facingYaw(turn.from,turn.to,t-turn.lateStart,turn.lateDuration):yaw
    const raw=turn&&t>=turn.switchAt?turn.to:turn?.from??initial
    const other0=face(target,source),other1=face(target,attacks[0].pos)
    const other=t<moves[1].start?facingYaw(other0,other1,t,.35):
      facingYaw(facingYaw(other0,other1,.35,.35),other0,t-moves[1].start,.35)
    const local=t-seg.start
    return {pos,yaw,raw,late,other,local,index:segments.indexOf(seg),
      phase:strikePoseTime(seg.s,seg.start,local,p.fps),
      distance,speed:Math.hypot(velocity.x,velocity.z)}
  }
  const events=attacks.map(g=>({time:g.event,contacts:g.contacts,at:g.pos,aim:g.aim}))
  return {state,events,turns,end:at,segments}
}

const tracks={}
for(const [name,project] of Object.entries({cross:p,mirror,miss})){
  const {state,events,turns,end,segments}=compile(project)
  for(const {time,contacts,at,aim} of events){
    close(wrap(state(time).yaw-face(at,aim)),0)
    assert.equal(contacts.some(c=>c.target===project.actors[1].id),name!=='miss')
  }
  const seam=[]
  for(const s of segments.slice(1)){
    const a=state(s.start-1e-6),b=state(s.start),c=state(s.start+1e-6)
    const shift=dist(a.pos,c.pos)
    assert.ok(shift<1e-6)
    assert.ok(Math.abs(a.yaw-c.yaw)<.00004)
    seam.push({time:s.start,pos:b.pos,shift,yawJump:Math.abs(a.yaw-c.yaw)*deg})
  }
  close(dist(state(end).pos,project.actors[0].pos),0)
  const rate={}
  for(const fps of [24,30,60,120]){
    const rows=Array.from({length:Math.ceil((end+.3)*fps)},(_,i)=>state(i/fps))
    let max=0,raw=0,step=0
    for(let f=1;f<rows.length;f++){
      const a=rows[f-1],b=rows[f]
      raw=Math.max(raw,Math.abs(wrap(b.raw-a.raw))*deg)
      max=Math.max(max,Math.abs(b.yaw-a.yaw)*deg)
      step=Math.max(step,dist(b.pos,a.pos))
      assert.ok(b.distance>=a.distance-1e-7)
      assert.deepEqual(state(f/fps),b)
    }
    assert.ok(max<30)
    rate[fps]={raw,max,step}
  }
  const rows=Array.from({length:81},(_,i)=>state(i/30))
  tracks[name]={project,rows,events,turns,seam,rate,segments:segments.map(({s,move,start,end})=>({s,move,start,end}))}
  console.log(name,rate[30],events.map(e=>[e.time,e.contacts.map(c=>c.target)]))
}
for(const [i,a] of tracks.cross.rows.entries()){
  const b=tracks.mirror.rows[i]
  close(a.yaw,-b.yaw)
  close(a.pos.x,-b.pos.x)
  close(a.pos.z,b.pos.z)
}
assert.equal(JSON.stringify(p),before)
await write('tracks.json',tracks)
console.log('公共 buildSequence 检查',host.crossed,host.returnError)
