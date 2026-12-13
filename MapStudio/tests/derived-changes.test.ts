import assert from 'node:assert/strict'
import test from 'node:test'
import {blank,type NewNode} from '../sdk/model.js'
import {rect,horizontal} from '../sdk/geometry.js'
import {compile} from '../sdk/compiler.js'
import {Session,readWorld,type Op} from '../sdk/session.js'
import {checkDerivedChanges} from '../sdk/derived-changes.js'

const base=blank('既有场景',347,'site')
const noChange={moved:[],scatter:[],notes:[]}
const jar:NewNode={id:'jar',name:'水壶',position:[2.9,0,0],body:{kind:'prop',asset:'jar'}}
const meadow:NewNode={id:'bed',name:'草花',body:{kind:'scatter',area:rect([6,0],16,4),
  assets:['poppy'],grove:{abundance:1},density:500,spacing:.38}}

function lockedPreview(session:Session,id:string,ops:Op[]){
  const original=session.world
  const prior=session.propose([{op:'sky',values:{hour:9}}])
  assert.deepEqual(checkDerivedChanges(compile(original),compile(prior.world)),noChange)
  const unlock:Op={op:'lock',id,value:false}
  for(const changes of [ops,[unlock,...ops]]){
    assert.throws(()=>session.propose(changes),/锁定|解锁/)
    assert.equal(session.world,original)
    assert.equal(session.preview,prior)
    assert.equal(session.revision,0)
    assert.equal(session.canUndo,false)
  }
  session.discard(prior.id)
  session.approve(session.propose([unlock]).id)
  const allowed=session.propose(ops)
  assert.equal(session.revision,1)
  assert.equal(session.preview,allowed)
  session.discard(allowed.id)
}

test('新增地基会移动已有贴地物体，即使预览只包含新增操作',()=>{
  for(const locked of [false,true]){
    const session=new Session({...base,terrain:{...base.terrain,form:'hills',relief:6},
      nodes:[{...jar,locked},{...jar,id:'absolute',snap:'absolute',locked:true}]})
    const original=session.world,site=compile(original)
    const buildings:NewNode[]=[0,12].map(x=>({id:'b'+x,name:'建筑',position:[x,0,0],body:{kind:'building'}}))
    const ops:Op[]=buildings.map(node=>({op:'insert',node}))
    // The session must reject unsafe previews. Construct both snapshots
    // independently so we can still measure the displacement it prevented.
    const next=compile(readWorld({...original,nodes:[...original.nodes,...buildings]}))
    assert.ok(Math.abs(site.byId.get('jar')!.position[1]-next.byId.get('jar')!.position[1])>.1)
    assert.deepEqual(checkDerivedChanges(site,next,new Set(['absolute'])),noChange)
    if(locked){
      assert.throws(()=>checkDerivedChanges(site,next),/锁定.*水壶/)
      lockedPreview(session,'jar',ops)
      continue
    }
    const preview=session.propose(ops)
    assert.deepEqual(preview.diff.modified,[])
    const result=checkDerivedChanges(site,compile(preview.world))
    assert.deepEqual(result.moved,['jar'])
    assert.match(result.notes.join(),/水壶/)
    assert.equal(session.world,original)
    assert.equal(session.preview,preview)
    session.discard(preview.id)
    assert.equal(session.revision,0)
  }
})

test('沿路物件的原点没动，但转向也须提示，平移则同时检测多件',()=>{
  const road:NewNode={id:'way',name:'路',body:{kind:'path',points:[[-5,0],[5,0]]}}
  const attached={...jar,position:[0,0,0],anchor:{path:'way',t:.5,side:0}}
  const session=new Session({...base,nodes:[road,attached,{...attached,id:'still',anchor:{...attached.anchor,face:false}}]})
  const before=compile(session.world)
  const turn=session.propose([{op:'replace',node:{...road,rotation:[0,90,0]}}])
  const rotated=compile(turn.world)
  assert.deepEqual(rotated.byId.get('jar')!.position,before.byId.get('jar')!.position)
  assert.deepEqual(checkDerivedChanges(before,rotated).moved,['jar'])
  const slide=session.propose([{op:'replace',node:{...road,position:[0,0,2]}}])
  assert.deepEqual(checkDerivedChanges(before,compile(slide.world)).moved,['jar','still'])
  assert.throws(()=>session.approve(turn.id),/过期/)
})

test('方体覆盖草花后逐个核对实例，锁定时拒绝，反向可测恢复',()=>{
  for(const locked of [false,true]){
    const session=new Session({...base,nodes:[{...meadow,locked}]})
    const before=compile(session.world)
    const blocks:NewNode[]=[0,12].map(x=>({id:'block'+x,name:'方体',
      position:[x,0,0],body:{kind:'shape',shape:'box'}}))
    const ops:Op[]=blocks.map(node=>({op:'insert',node}))
    const after=compile(readWorld({...session.world,nodes:[...session.world.nodes,...blocks]}))
    const removed=before.objects.filter(n=>!after.byId.has(n.id)).length
    assert.ok(removed>0)
    if(locked){
      assert.throws(()=>checkDerivedChanges(before,after),/锁定.*草花/)
      assert.throws(()=>checkDerivedChanges(after,before),/锁定.*草花/)
      lockedPreview(session,'bed',ops)
      const restore=new Session(after.world)
      assert.throws(()=>restore.propose(blocks.map(n=>({op:'delete',id:n.id}))),/锁定|解锁/)
    }else{
      const draft=session.propose(ops)
      const forward=checkDerivedChanges(before,compile(draft.world))
      assert.deepEqual(forward.scatter,[{id:'bed',removed,added:0,moved:0}])
      assert.match(forward.notes.join(),/草花.*减少/)
      assert.deepEqual(checkDerivedChanges(after,before).scatter,[{id:'bed',removed:0,added:removed,moved:0}])
    }
  }
})

test('普通散布总数不变时，仍区分清除区域换位与地表整体升高',()=>{
  const plants:NewNode={id:'grass',name:'花圃',body:{kind:'scatter',assets:['poppy'],
    area:rect([0,0],8),density:100,spacing:.1}}
  const initial=compile(new Session({...base,nodes:[plants]}).world)
  function masked(i:number){
    const at=horizontal(initial.objects[i].position)
    return compile(new Session({...base,nodes:[plants,{id:'brush',name:'清除',
      body:{kind:'patch',mode:'clear',area:rect(at,.02),fade:0}}]}).world)
  }
  const a=masked(0),b=masked(initial.objects.length-1)
  assert.equal(a.objects.length,b.objects.length)
  assert.deepEqual(checkDerivedChanges(a,b).scatter,[{id:'grass',added:1,removed:1,moved:0}])
  const elevated=compile(new Session({...base,nodes:[plants,{id:'lift',name:'抬高',
    body:{kind:'patch',mode:'raise',amount:1,area:rect([0,0],16),fade:0}}]}).world)
  assert.deepEqual(checkDerivedChanges(initial,elevated).scatter,
    [{id:'grass',added:0,removed:0,moved:initial.objects.length}])
  const locked=new Session({...base,nodes:[{...plants,locked:true},a.world.nodes[1]]})
  assert.throws(()=>locked.propose([{op:'replace',node:b.world.nodes[1]}]),/锁定|解锁/)
  assert.throws(()=>locked.propose([{op:'insert',node:elevated.world.nodes[1]}]),/锁定|解锁/)
})

test('直接移动锁定物也不能在同一次预览里先解锁',()=>{
  const session=new Session({...base,nodes:[{...jar,locked:true}]})
  lockedPreview(session,'jar',[{op:'replace',node:{...jar,position:[8,0,-2]}}])
})

test('锁定物件和散布不阻止远处新增物件，撤销仍能还原',()=>{
  const session=new Session({...base,nodes:[{...jar,locked:true},{...meadow,locked:true}]})
  const original=session.world
  const draft=session.propose([{op:'insert',node:{id:'far',name:'远处的方体',
    position:[30,0,30],body:{kind:'shape',shape:'box'}}}])
  assert.deepEqual(checkDerivedChanges(compile(original),compile(draft.world)),noChange)
  assert.deepEqual(draft.diff.added,['far'])
  session.approve(draft.id)
  assert.equal(session.approve(session.undo().id),original)
})

test('排除直接改动，按指定编号可复核，整圈旋转与数值噪声不误报',()=>{
  const session=new Session({...base,nodes:[jar,meadow]})
  const before=compile(session.world)
  const edited=compile(session.propose([{op:'replace',node:{...jar,position:[15,0,0]}}]).world)
  assert.deepEqual(checkDerivedChanges(before,edited,new Set(['jar'])).moved,['jar'])
  assert.deepEqual(checkDerivedChanges(before,edited).moved,[])
  const nearby=compile(session.propose([{op:'replace',node:{...jar,position:[2.9,1e-9,0],rotation:[0,360,0]}}]).world)
  assert.deepEqual(checkDerivedChanges(before,nearby,new Set(['jar'])),noChange)
  const light=compile(session.propose([{op:'sky',values:{hour:9}}]).world)
  assert.deepEqual(checkDerivedChanges(before,light),noChange)
  assert.throws(()=>checkDerivedChanges(before,compile(blank('另一个工程',347,'other'))),/同一个工程/)
})
