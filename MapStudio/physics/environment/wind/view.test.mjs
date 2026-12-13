import {test} from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import {createWind} from './index.mjs'
import {createWindView} from '../../../../StudioKit/wind-view.js'

test('wind view shares one external clock and disposes all drawables',()=>{
  const stage={scene:new THREE.Scene(),camera:new THREE.PerspectiveCamera(),THREE}
  const wind=createWind({surface:(x,z)=>({y:.04*x}),wind:[3,.25]})
  const view=createWindView(stage,{wind})
  const player={id:'a',x:0,y:0,z:0}
  const anchor={x:0,y:2,z:0}
  const first=view.draw(1/60,{player,weather:'clear'})
  assert.ok(first.leaves>0&&first.dust>0&&!first.snow&&!first.rain)
  const [leaves,dust,snow,rain,silk]=stage.scene.children[0].children
  const initial=leaves.instanceMatrix.array.slice()
  assert.equal(wind.time,0)
  assert.equal(silk.visible,false)
  let moving
  for(let i=0;i<100;i++){
    player.z=i/30
    wind.step(1/60,{actors:[player]})
    moving=view.draw(1/60,{player,weather:'clear',ribbonAnchor:anchor})
  }
  assert.ok(moving.dust>first.dust)
  assert.ok(silk.visible)
  const points=silk.geometry.attributes.position
  const x=(points.getX(points.count-1)+points.getX(points.count-2))*.5
  assert.ok(x>.1)
  assert.equal((points.getX(0)+points.getX(1))*.5,anchor.x)
  const storm=view.draw(1/60,{player,weather:'rain'})
  assert.ok(storm.rain>0&&!storm.snow&&!storm.dust)
  const cold=view.draw(1/60,{player,weather:'snow'})
  assert.ok(cold.snow>0&&!cold.rain&&!cold.dust)
  for(const m of [leaves,dust,rain,snow])assert.ok(m.instanceMatrix.array.every(Number.isFinite))
  assert.ok(points.array.every(Number.isFinite))
  wind.reset()
  view.reset()
  player.z=0
  view.draw(1/60,{player,weather:'clear'})
  assert.deepEqual(initial,leaves.instanceMatrix.array)
  assert.equal(silk.visible,false)
  view.dispose()
  view.dispose()
  assert.equal(stage.scene.children.length,0)
})

test('pond surfaces suppress dust but do not suppress rain',()=>{
  const stage={scene:new THREE.Scene(),camera:new THREE.PerspectiveCamera(),THREE}
  const wind=createWind({surface:()=>({height:-1,water:0}),wind:[0,0]})
  const view=createWindView(stage,{wind})
  const player={x:0,y:0,z:0}
  const [,dust,,rain]=stage.scene.children[0].children
  view.draw(1/60,{player,weather:'clear'})
  const m=new THREE.Matrix4()
  for(let i=0;i<dust.count;i++){
    dust.getMatrixAt(i,m)
    assert.equal(m.getMaxScaleOnAxis(),0)
  }
  view.draw(1/60,{player,weather:'rain'})
  let visible=0
  for(let i=0;i<rain.count;i++){
    rain.getMatrixAt(i,m)
    if(m.getMaxScaleOnAxis()>0)visible++
  }
  assert.ok(visible>0)
  view.dispose()
})
