import test from 'node:test'
import assert from 'node:assert/strict'
import {blank,worldSchema,type World} from '../../sdk/model.js'
import {compareWalk} from './walking.js'

const encode=(x:unknown)=>new TextEncoder().encode(JSON.stringify(x))
function pair(x:number,side:boolean){
  const world=blank('测试场地',871,'walk_check')
  const raised:World=worldSchema.parse({...world,nodes:[{
    id:'platform',name:'平台边缘',position:[x,1.25,0],snap:'absolute',
    body:{kind:'shape',shape:'box',width:2,height:.4,depth:2}
  }]})
  const markers=[{id:'entry',at:[x-4,0]},{id:'side',at:[x,5]},{id:'exit',at:[x+4,0]}]
  const links=[{id:'main',from:'exit',to:'entry'}]
  if(side)links.push({id:'sideA',from:'exit',to:'side'},{id:'sideB',from:'side',to:'entry'})
  return {world,raised,bytes:encode({worldId:world.id,markers,links})}
}
test('单向路线按实际可走方向检查，换位后阻挡点随之移动',()=>{
  for(const x of [-7,3]){
    const {world,raised,bytes}=pair(x,false)
    const original=bytes.slice()
    const result=compareWalk(world,raised,bytes)
    assert.equal(result?.state,'lost')
    if(result?.state!=='lost')throw Error('未找到受阻路线')
    assert.equal(result.name,'平台边缘')
    assert.equal(result.hit?.reason,'overhead')
    assert.ok(result.hit&&Math.abs(result.hit.at[0]-x)<1.4)
    assert.equal(compareWalk(raised,world,bytes)?.state,'restored')
    assert.equal(compareWalk(raised,raised,bytes)?.state,'alreadyBlocked')
    assert.equal(compareWalk(world,world,bytes)?.state,'clear')
    assert.deepEqual(bytes,original)
  }
})
test('原路被挡但仍可绕行时单独提醒',()=>{
  const {world,raised,bytes}=pair(1,true)
  assert.equal(compareWalk(world,raised,bytes)?.state,'detour')
})
test('缺少路线不显示提示，损坏或外图附件不会显示通过',()=>{
  const {world,raised,bytes}=pair(4,false)
  assert.equal(compareWalk(world,raised),undefined)
  assert.equal(compareWalk(world,raised,encode({worldId:world.id,markers:[]})),undefined)
  assert.equal(compareWalk(world,raised,new Uint8Array([0]))?.state,'unknown')
  assert.equal(compareWalk(blank(),raised,bytes)?.state,'unknown')
})
