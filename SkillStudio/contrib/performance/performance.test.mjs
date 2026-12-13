import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {Group,Vector3,Quaternion} from 'three'
import {rigModule,gltf} from './rig.mjs'
import {record} from './measure.mjs'
const {rigActor,HeldProps,projectSchema,createRuntime}=await rigModule('after')
const reference=await rigModule('before')
const rt=await createRuntime(await readFile('public/runtime.wasm'))
const read=async name=>projectSchema.parse(JSON.parse(await readFile('contrib/performance/'+name+'.skillproject')))
const study=await read('study'),swap=await read('swap')
const input=(s,time)=>({time,release:s.release,duration:s.release+s.recovery,action:s.action,hand:s.hand,
  power:s.power,channel:{count:s.count,interval:s.interval}})
const xyz=b=>b.getWorldPosition(new Vector3())
const maximum=(rows,key)=>Math.max(...rows.map(r=>r[key]))
const near=(a,b,eps=1e-5)=>assert.ok(a.distanceTo(b)<eps,'误差 '+a.distanceTo(b))
const at=(actor,s,time)=>{
  actor.sample(input(s,time))
  return actor.point(s.hand)
}
for(const id of ['astral','ember','ranger']){
  test(id+' | 支撑脚、鞋底、髋、手腕和持物',async()=>{
    const actor=rigActor(id,await gltf(id)),held=new HeldProps(new Group())
    const project=id==='ember'?swap:study
    actor.root.rotation.y=.632
    actor.root.position.set(1.6,.23,-.8)
    for(const s of project.skills){
      const {stats:m,rows}=record(actor,held,s)
      assert.ok(m.minY>-.001)
      assert.ok(m.propSpeed<460)
      assert.ok(Math.max(m.bend_l,m.bend_r)<25)
      assert.ok(Math.max(m.turn_l,m.turn_r)<22)
      assert.ok(Math.max(m.turn_local_l,m.turn_local_r)<3)
      const check=(side,from,to)=>{
        const active=rows.filter(r=>r.f>=from&&r.f<=to)
        const x='soleX_'+side,z='soleZ_'+side
        const dist=Math.max(...active.map(r=>Math.hypot(r[x]-active[0][x],r[z]-active[0][z])))
        assert.ok(dist<.003,'鞋底水平漂移 '+s.action+' '+dist)
        assert.ok(maximum(active,'low_'+side)<.009,'鞋底高度 '+s.action)
      }
      if(s.action==='leap'){
        assert.ok(m.low>.55)
        for(const j of ['l','r']){
          check(j,0,12)
          check(j,33,52)
        }
      }else{
        assert.ok(m.low<.00001)
        assert.ok(m.hipTravel>.17)
        check('l',0,rows.at(-1).f)
        check('r',Math.ceil(s.release*.49*30),Math.floor((s.release+(s.count-1)*s.interval+s.recovery*.43)*30))
        assert.ok(maximum(rows,'low_r')>.045)
        if(s.action==='sweep')assert.ok(m.arc>.78)
      }
    }
    held.dispose();actor.dispose()
  })
  test(id+' | 导入入口待机、行走、受击与冻结保持基线',async()=>{
    const actor=rigActor(id,await gltf(id))
    const original=reference.rigActor(id,await gltf(id))
    for(const action of ['idle','move','hit','frozen'])for(const time of [.01,.18,.53,1.1]){
      at(actor,study.skills[0],.52)
      const pose={...input(study.skills[0],time),action,distance:time,speed:1}
      actor.sample(pose);original.sample(pose)
      for(const n of ['pelvis','foot_r','hand_l','middle_01_r','Head']){
        near(xyz(actor.root.getObjectByName(n)),xyz(original.root.getObjectByName(n)))
      }
    }
    actor.dispose();original.dispose()
  })
  test(id+' | 三发挂点与实体、倒拖、换位及手调节奏',async()=>{
    const actor=rigActor(id,await gltf(id))
    const held=new HeldProps(new Group())
    const p=structuredClone(study),snapshot=structuredClone(p)
    const caster=p.actors[0].pos,other=p.actors[1].pos
    const turn=Math.atan2(other.x-caster.x,other.z-caster.z)
    const s=p.skills[1]
    const focus=i=>{
      const time=s.release+s.interval*i
      at(actor,s,time)
      const pt=held.point(actor,s,time)
      held.update(actor,s,time)
      const jewel=held.root.getObjectByName('Held/'+s.prop).getObjectByName('Prop/spark')
      near(pt,xyz(jewel))
      return pt
    }
    const local=Array.from({length:s.count},(_,i)=>focus(i))
    actor.root.rotation.y=turn;actor.root.position.copy(caster)
    const points=local.map((pt,i)=>{
      const actual=focus(i)
      near(actor.root.localToWorld(pt.clone()),actual)
      return actual
    })
    for(const i of [2,0,1]){
      at(actor,p.skills[3],.77)
      near(focus(i),points[i])
      const f=rt.sample(s,p.actors,s.release+i*s.interval,points[0],p.aim,points)
      const shot=f.shots.find(shot=>shot.id===i)
      assert.equal(shot?.target,p.actors[1].id)
      near(points[i],shot.pos,.0001)
    }
    for(let f=24;f<=34;f++){
      const first=at(actor,s,s.release)
      near(first,at(actor,s,f/30),.09)
    }
    actor.root.rotation.y=0;actor.root.position.set(0,0,0)
    const left=at(actor,{...s,hand:'left'},s.release)
    const right=at(actor,s,s.release)
    assert.ok(left.x>0&&right.x<0&&Math.abs(left.z-right.z)<.06)
    const soft=at(actor,{...s,power:.5},s.release)
    assert.ok(soft.distanceTo(at(actor,{...s,power:1.5},s.release))>.04)
    assert.deepEqual(p,snapshot)
    held.dispose();actor.dispose()
  })
}
test('24/30/60 fps 时间边界、左右和双手均可重复求值',async()=>{
  const actor=rigActor('astral',await gltf('astral'))
  for(const [fps,release,recovery,power] of [[24,.25,.25,.5],[30,.8,1,1],[60,2.5,2,1.5]]){
    for(const skill of study.skills)for(const hand of ['left','right','center']){
      const s={...skill,hand,release,recovery,power,count:1}
      const frames=Math.ceil(fps*(release+recovery))
      let prev
      const b=actor.root.getObjectByName(hand==='left'?'hand_l':'hand_r')
      for(let f=0;f<=frames;f++){
        const pt=at(actor,s,f/fps)
        assert.ok(Number.isFinite(pt.length()))
        const q=b.getWorldQuaternion(new Quaternion())
        if(prev)assert.ok(q.angleTo(prev)<Math.PI/2,'异常翻腕 '+[s.action,fps,hand,f])
        prev=q
      }
      const after=actor.point(hand)
      near(after,at(actor,{...s,action:'idle'},frames/fps))
      const point=at(actor,s,release)
      at(actor,s,release*.53)
      near(point,at(actor,s,release))
    }
  }
  actor.dispose()
})
