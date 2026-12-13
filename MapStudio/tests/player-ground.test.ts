import assert from 'node:assert/strict'
import {test} from 'node:test'
import {blank,compile,readWorld} from '../sdk/index.js'
import {playerGround} from '../renderer/player-ground.js'

const ground=(data:object)=>playerGround(compile(readWorld({...blank(),...data})))
const wall={id:'wall',name:'障碍',body:{kind:'shape',shape:'box',width:4,depth:2,height:3}}

test('spawn follows a clear authored sightline, including mirrored headings',()=>{
  for(const s of [-1,1]){
    const nav=ground({cameras:[{name:'view',view:{eye:[s*10,2,0],target:[0,1,0],fov:55,aspect:1.7}}]})
    const {x,z,yaw}=nav.spawn()
    assert.equal(x,s*10)
    assert.equal(z,0)
    assert.equal(yaw,-s*Math.PI/2)
  }
})

test('spawn rejects solid and underwater ground, movement sweeps thin obstacles',()=>{
  const nav=ground({nodes:[wall],cameras:[{name:'inside',view:{eye:[0,2,0],target:[0,1,10],fov:55,aspect:1.7}}]})
  assert.ok(!nav.walkable(0,0))
  assert.ok(!nav.walkable(60,10))
  const {x,z}=nav.spawn()
  assert.ok(nav.walkable(x,z))
  assert.ok(nav.move(0,-6,0,15).z<-1)
  assert.throws(()=>ground({terrain:{water:1}}).spawn(),/没有找到/)
})

test('a walkable platform and a passage under it keep separate heights',()=>{
  const nav=ground({nodes:[{...wall,position:[0,3,0],snap:'absolute',body:{...wall.body,walkable:true,height:.25}}]})
  assert.equal(nav.ground(0,0),3.25)
  assert.equal(nav.ground(0,0,0),0)
  assert.equal(nav.move(0,-3,0,3,0).y,0)
  assert.ok(nav.walkable(0,0,0))
})

test('the follow camera retracts on-axis where an actor slides along a wall',()=>{
  const nav=ground({nodes:[wall]})
  const eye=nav.sight(0,-4,2,6)
  assert.ok(eye.z<-1.28&&eye.z>-1.30)
  assert.ok(Math.abs(eye.x*3-eye.z-4)<1e-6)
  assert.ok(nav.move(0,-4,2,6).x>eye.x)
  assert.deepEqual(nav.sight(-8,1,0,4),nav.move(-8,1,0,4))
})
