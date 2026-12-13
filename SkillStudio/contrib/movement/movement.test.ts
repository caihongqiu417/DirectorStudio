import {test} from 'node:test'
import assert from 'node:assert/strict'
import {sampleTravel,type TravelPlan,type TravelQuery} from './index.ts'
const p=(x:number,y=0,z=0)=>({x,y,z})
const actors=[{id:7,pos:p(0),yaw:-Math.PI/2},{id:41,pos:p(4),velocity:p(2)}]
const base:TravelPlan={mode:'dash',duration:1,range:3}
const run=(t:number,edit:Partial<TravelPlan>={},query:TravelQuery={})=>sampleTravel({...base,...edit},actors,t,{targetId:41},query)[7]
const near=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`)
test('任意寻帧、帧率、输入快照',()=>{
 const snapshot=JSON.stringify(actors)
 for(const mode of ['dash','return','blink'] as const){
   for(let f=63;f>=0;f--){
     const calc=(frame:number,fps:number)=>sampleTravel({...base,mode},actors,{frame,fps},p(3))
     assert.deepEqual(calc(f,30),calc(2*f,60));assert.deepEqual(calc(f,30),calc(f,30))
   }
 }
 assert.equal(JSON.stringify(actors),snapshot)
})
test('离开目标、超距、转身与原地',()=>{
 near(run(.5).pose.pos.x,1.5);near(run(1).pose.pos.x,3)
 near(run(.35).pose.yaw,Math.PI/2);near(run(1,{mode:'return'}).distance,6)
 near(run(1,{mode:'return'}).pose.pos.x,0)
 near(sampleTravel(base,actors,1,p(0))[7].distance,0)
 const s=sampleTravel({...base,start:1,range:20},actors,2,{targetId:41})
 near(s[7].pose.pos.x,6);near(s[41].pose.pos.x,8)
})
test('障碍物与斜坡的实际行程',()=>{
 const wall:TravelQuery={sweep:(_,a,b)=>b.x>2&&b.x>a.x?(2-a.x)/(b.x-a.x):1}
 const stuck=run(1,{},wall)
 near(stuck.pose.pos.x,2);near(stuck.distance,2);near(stuck.velocity.x,0)
 assert.deepEqual(stuck.events.map(e=>e.kind),['start','blocked'])
 near(run(1,{mode:'return'},wall).distance,4)
 const slope=run(.5,{}, {ground:x=>x*.5})
 near(slope.pose.pos.y,.75);near(slope.distance,Math.hypot(1.5,.75))
 near(slope.velocity.y,slope.velocity.x*.5)
})
test('打断与跃迁落点占用',()=>{
 const cut=run(1,{interruptAt:.25});near(cut.pose.pos.x,run(.25).pose.pos.x)
 near(cut.velocity.x,0);assert.equal(cut.events.at(-1)?.kind,'interrupt')
 near(run(.999,{mode:'blink'}).distance,0);near(run(1,{mode:'blink'}).distance,3)
 near(run(1,{mode:'blink',interruptAt:.99}).distance,0)
 assert.equal(run(1,{mode:'blink'},{canLand:()=>false}).events.at(-1)?.kind,'blocked')
})
