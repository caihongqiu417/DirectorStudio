import {test} from 'node:test'
import assert from 'node:assert/strict'
import {sampleTravel} from '../contrib/movement/index.js'
import {actorAt,pt} from '../sdk/document.js'
import {sampleKinematics,sampleMovement,type Movement} from '../sdk/movement.js'
import type {Entity} from '../sdk/model.js'

const caster={...actorAt(1,'astral',0,1,2),velocity:pt(9,0)}
const a={...actorAt(2,'ranger',1,4,6),velocity:pt(2,1)}
const b=actorAt(3,'ember',1,-1,2)
const ally=actorAt(4,'ranger',0,1,2.5)
const immune={...actorAt(5,'ember',1,1.2,2),immune:true}
const actors:Entity[]=[caster,a,b,ally,immune]
const aim=pt(7,10)
const move=(kind:Movement['kind']):Movement=>({kind,duration:1,distance:5,height:2})
const sample=(kind:Movement['kind'],time:number,targets?:number[])=>sampleMovement(move(kind),actors,aim,.5,time,targets)
const near=(x:number,y:number)=>assert.ok(Math.abs(x-y)<1e-8,x+' != '+y)

test('三种主动位移按作品帧率与独立组件对齐，同帧回拖不受初速和历史影响',()=>{
  const before=structuredClone(actors)
  for(const kind of ['dash','return','blink'] as const){
    for(const fps of [24,30,60]){
      for(let frame=0;frame<=fps*2;frame++){
        const t=frame/fps
        const reference=sampleTravel({mode:kind,start:.5,duration:1,range:5},
          [{id:caster.id,pos:caster.pos}],{frame,fps},aim)
        const expected=[{id:1,pos:reference[1].pose.pos,active:t>=.5&&t<1.5}]
        assert.deepEqual(sample(kind,t),expected)
        assert.deepEqual(sample(kind,(frame*2)/(fps*2)),expected)
      }
    }
  }
  assert.deepEqual(actors,before)
})

test('突进按目标与最大距离裁剪，折返半程转向，闪现只在终点到达',()=>{
  assert.deepEqual(sample('dash',0)[0],{id:1,pos:caster.pos,active:false})
  assert.deepEqual(sample('dash',1)[0].pos,pt(2.5,4))
  assert.deepEqual(sample('dash',3)[0].pos,pt(4,6))
  assert.deepEqual(sample('return',1)[0].pos,pt(4,6))
  assert.deepEqual(sample('return',3)[0].pos,caster.pos)
  assert.deepEqual(sample('return',.75),sample('return',1.25))
  assert.deepEqual(sample('blink',1.49)[0].pos,caster.pos)
  assert.deepEqual(sample('blink',1.5)[0],{id:1,pos:pt(4,6),active:false})
  const blink={...move('blink'),duration:.2}
  assert.deepEqual(sampleMovement(blink,actors,{...pt(2,2),y:8},.1,.3)[0],{id:1,pos:pt(2,2),active:false})
  assert.deepEqual(sampleMovement(move('dash'),actors,caster.pos,0,5)[0].pos,caster.pos)
})

test('默认最近对手，空命中不位移，显式多目标去重并过滤本人、队友和免疫',()=>{
  for(const kind of ['launch','push'] as const){
    assert.deepEqual(sample(kind,1).map(x=>x.id),[3])
    assert.deepEqual(sample(kind,1,[]),[])
    assert.deepEqual(sample(kind,1,[1,2,2,3,4,5,999]).map(x=>x.id),[2,3])
    const tie=actorAt(8,'ember',1,3,2)
    assert.equal(sampleMovement(move(kind),[caster,tie,b],aim,0,.5)[0].id,b.id)
    assert.deepEqual(sampleMovement(move(kind),[caster,ally,immune],aim,0,.5),[])
  }
})

test('击飞以角色原地面为基准沿抛物线升降，推移减速且各自远离施法者',()=>{
  const snapshot=structuredClone(actors)
  const settled=sample('launch',2,[2,3])
  assert.deepEqual(settled,[{id:2,pos:pt(7,10),active:false},{id:3,pos:pt(-6,2),active:false}])
  assert.deepEqual(sample('push',2,[2,3]),settled)
  const lifted={...a,pos:{...a.pos,y:1.25}}
  const launch=(t:number)=>sampleMovement(move('launch'),[caster,lifted],aim,.5,t)[0]
  assert.deepEqual(launch(.25),{id:a.id,pos:lifted.pos,active:false})
  assert.deepEqual(launch(1).pos,{x:5.5,y:3.25,z:8})
  assert.deepEqual(launch(1.5),{id:a.id,pos:{x:7,y:1.25,z:10},active:false})
  for(let i=0;i<=60;i++){
    const u=i/60,t=u+.5
    const point=launch(t)
    near(point.pos.y,1.25+8*u*(1-u))
    near(point.pos.x,4+3*u)
    near(sample('push',t)[0].pos.x,-1-5*u*(2-u))
    assert.equal(point.active,t<1.5)
  }
  assert.deepEqual(actors,snapshot)
})

test('重合时沿瞄准方向推移，方向也重合时按正 Z，原地击飞可以只产生高度',()=>{
  const group=[caster,{...a,pos:{...caster.pos}}]
  assert.deepEqual(sampleMovement(move('push'),group,aim,0,1)[0].pos,pt(4,6))
  assert.deepEqual(sampleMovement(move('push'),group,caster.pos,0,1)[0].pos,pt(1,7))
  const up={...move('launch'),distance:0}
  assert.deepEqual(sampleMovement(up,group,caster.pos,0,.5)[0].pos,{x:1,y:2,z:2})
  assert.deepEqual(sampleMovement(up,[],aim,0,.3),[])
})

test('拒绝异常时窗、非有限距离和负高度',()=>{
  for(const patch of [{duration:0},{duration:Infinity},{height:-1},{distance:NaN},{distance:-1}]){
    assert.throws(()=>sampleMovement({...move('push'),...patch},actors,aim,.5,.75),RangeError)
  }
  assert.throws(()=>sample('launch',NaN),RangeError)
  assert.throws(()=>sampleMovement(move('blink'),actors,aim,-1,0),RangeError)
})

test('脚程不计击飞高度，推移与击飞速度按时窗取样，折返路程两程相加',()=>{
  const at=(kind:Movement['kind'],t:number)=>sampleKinematics(move(kind),actors,aim,.5,t,[2])[0]
  for(const kind of ['dash','return','blink','launch','push'] as const){
    const before=at(kind,.25),after=at(kind,1.5)
    assert.equal(before.distance,0)
    assert.deepEqual(before.velocity,pt(0,0))
    assert.deepEqual(after.velocity,pt(0,0))
    near(after.distance,kind==='return'?10:5)
    assert.deepEqual(after.pos,sample(kind,1.5,[2])[0].pos)
  }
  const middle=at('launch',1)
  assert.equal(middle.distance,2.5)
  assert.deepEqual(middle.velocity,pt(3,4))
  assert.equal(at('launch',.75).velocity.y,4)
  assert.equal(at('launch',1.25).velocity.y,-4)
  assert.deepEqual(at('push',.5).velocity,pt(6,8))
  assert.ok(at('return',.75).velocity.x>0)
  assert.ok(at('return',1.25).velocity.x<0)
  assert.equal(at('blink',1.499).distance,0)
})
