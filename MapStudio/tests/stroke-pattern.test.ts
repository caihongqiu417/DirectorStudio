import test from 'node:test'
import assert from 'node:assert/strict'
import {dist,inside,rect,rotate} from '../sdk/geometry.js'
import {patternStations} from '../sdk/stroke-pattern.js'
import type {XZ} from '../sdk/model.js'

const close=(a:number,b:number,eps=1e-8)=>assert.ok(Math.abs(a-b)<=eps,a+' ≠ '+b)
const near=(a:XZ,b:XZ)=>close(dist(a,b),0)
const facing=(yaw:number)=>rotate([0,1],yaw)
const square=rect([0,0],8)

test('开线保留两端，按地表折线长度均分，忽略相邻重笔但不改输入',()=>{
  const line:XZ[]=[[0,0],[0,0],[3,4],[3,4.000001],[3,4],[10,4]]
  const before=structuredClone(line)
  const {length,pitch,stations}=patternStations(line,false,5,'forward')
  close(length,12)
  close(pitch,3)
  const expected:XZ[]=[[0,0],[1.8,2.4],[4,4],[7,4],[10,4]]
  assert.equal(stations.length,5)
  stations.forEach((s,i)=>near(s.at,expected[i]))
  near(facing(stations[0].yaw),[.6,.8])
  near(facing(stations.at(-1)!.yaw),[1,0])
  stations[0].at[0]=20
  assert.deepEqual(line,before)
  assert.deepEqual(patternStations(line,false,2,'fixed').stations,[{at:[0,0],yaw:0},{at:[10,4],yaw:0}])
})

test('朝向以局部 +Z 为前，向东画时左手朝北，反画交换左右',()=>{
  for(const [end,left,right] of [
    [[10,0],[0,-1],[0,1]], [[0,10],[1,0],[-1,0]],
    [[-10,0],[0,1],[0,-1]], [[0,-10],[-1,0],[1,0]],
  ] as [XZ,XZ,XZ][]){
    const points:XZ[]=[[0,0],end]
    for(const s of patternStations(points,false,3,'left').stations)near(facing(s.yaw),left)
    for(const s of patternStations(points,false,3,'right').stations)near(facing(s.yaw),right)
    for(const s of patternStations(points.slice().reverse(),false,3,'left').stations)near(facing(s.yaw),right)
  }
})

test('折角用两侧相同弧长，重采样、旋转和反画不改变几何含义',()=>{
  const sparse:XZ[]=[[-5,0],[0,0],[0,5]]
  const dense:XZ[]=[[-5,0],[-.15,0],[-.02,0],[0,0],[0,.8],[0,5]]
  const a=patternStations(sparse,false,5,'forward')
  close(a.stations[2].yaw,45)
  for(const degrees of [0,39,-120]){
    const points=dense.map(p=>rotate(p,degrees))
    const b=patternStations(points,false,5,'forward')
    const c=patternStations(points.reverse(),false,5,'forward')
    for(const [i,s] of a.stations.entries()){
      near(rotate(s.at,degrees),b.stations[i].at)
      near(b.stations[i].at,c.stations[4-i].at)
      near(facing(s.yaw+degrees),facing(b.stations[i].yaw))
      near(facing(s.yaw+degrees+180),facing(c.stations[4-i].yaw))
    }
  }
})

test('闭环自动补全最后一段，首尾占位一次，反画后内外不变',()=>{
  const first=patternStations(square,true,8,'inward')
  close(first.length,32)
  close(first.pitch,4)
  close(first.stations[0].yaw,45)
  assert.deepEqual(first,patternStations([...square,square[0],square[0]],true,8,'inward'))
  const reverse=[square[0],...square.slice(1).reverse()]
  const back=patternStations(reverse,true,8,'inward')
  const out=patternStations(square,true,8,'outward')
  for(const [i,s] of first.stations.entries()){
    const r=back.stations[(8-i)%8]
    near(s.at,r.at)
    near(facing(s.yaw),facing(r.yaw))
    near(facing(s.yaw+180),facing(out.stations[i].yaw))
    close(dist(s.at,first.stations[(i+1)%8].at),4)
  }
})

test('凹角沿局部内法线，不追着包围盒中心，跨尺度和远离原点也一致',()=>{
  const loop:XZ[]=[[0,0],[6,0],[6,2],[2,2],[2,6],[0,6]]
  for(const scale of [.1,1,300]){
    const points=loop.map(([x,z]):XZ=>[8100+x*scale,-2900+z*scale])
    for(const mode of ['inward','outward'] as const){
      const {stations,pitch}=patternStations(points,true,24,mode)
      close(pitch,scale)
      for(const {at:[x,z],yaw} of stations){
        const [u,v]=rotate([0,.1*scale],yaw)
        assert.equal(inside([x+u,z+v],points),mode==='inward')
      }
    }
  }
})

test('等距点落在窄凹口短边上时不能隔着两次转弯取方向',()=>{
  const points:XZ[]=[[0,0],[1.975,0],[1.975,.05],[2.025,.05],[2.025,0],[4.95,0],[4.95,5],[0,5]]
  const front=patternStations(points,true,10,'inward')
  const reverse=patternStations([points[0],...points.slice(1).reverse()],true,10,'inward')
  close(front.pitch,2)
  for(const s of [front.stations[1],reverse.stations[9]]){
    near(s.at,[1.975,.025])
    near(facing(s.yaw),[-1,0])
  }
})

test('件数上下限和非法输入明确拒绝',()=>{
  for(const closed of [false,true]){
    const low=closed?3:2
    for(const count of [low,128])assert.equal(patternStations(square,closed,count,'fixed').stations.length,count)
    for(const count of [low-1,3.1,129,NaN,Infinity])
      assert.throws(()=>patternStations(square,closed,count,'forward'),/整数件数/)
  }
  assert.throws(()=>patternStations(square,false,3,'inward'),/画圈/)
  assert.throws(()=>patternStations(square,false,3,'outward'),/画圈/)
  assert.throws(()=>patternStations([],false,3,'right'),/长度/)
  assert.throws(()=>patternStations([[0,0],[0,0]],true,3,'fixed'),/三个/)
  assert.throws(()=>patternStations([[0,0],[3,0],[6,0]],true,3,'forward'),/折返|面积/)
  assert.throws(()=>patternStations([[0,0],[1,0],[.2,0]],false,3,'forward'),/折返/)
  assert.throws(()=>patternStations([...square,square[0]],false,3,'forward'),/重合/)
  for(const x of [NaN,Infinity,100001])assert.throws(()=>patternStations([[0,0],[x,0]],false,3,'left'),/坐标/)
  assert.throws(()=>patternStations(square,true,3,'diagonal' as never),/朝向/)
})

test('交叉、非相邻边触碰与有符号面积非零的交叉环均无唯一内外方向',()=>{
  for(const loop of [
    [[0,0],[4,4],[0,4],[4,0]],
    [[0,0],[5,0],[5,3],[2,0],[0,3]],
    [[0,0],[6,3],[0,4],[2,0]],
  ] as XZ[][]){
    for(const mode of ['inward','outward'] as const)
      assert.throws(()=>patternStations(loop,true,7,mode),/交叉/)
    assert.equal(patternStations(loop,true,7,'fixed').stations.length,7)
  }
})
