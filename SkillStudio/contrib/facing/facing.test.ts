import {test} from 'node:test'
import assert from 'node:assert/strict'
import {facingYaw as yaw, facingDuration as duration} from './index.js'

const pi = Math.PI
const rad = (deg:number) => deg*pi/180
function near(a:number,b:number,eps=1e-11) {
  assert.ok(Math.abs(a-b) <= eps, `${a} ≠ ${b}`)
}

test('右手系跨 ±π 不绕远，结束值延续给下一段',()=>{
  const a=rad(179),b=rad(-179),c=rad(-168)
  near(yaw(a,b,.5,1),pi)
  near(yaw(b,a,.5,1),-pi)
  const arrival=yaw(a,b,2,1)
  near(arrival,rad(181))
  assert.equal(yaw(arrival,c,0,.4),arrival)
  near(yaw(arrival,c,.4,.4),rad(192))
  near(yaw(0,2*pi,.5,1),0)
  near(yaw(0,-4*pi,.5,1),0)
})

test('正反半圈保留原始符号，边界两侧各走短弧',()=>{
  for(const sign of [-1,1]){
    for(const n of [1,3,5]){
      near(yaw(0,sign*n*pi,.5,1),sign*pi/2)
      near(yaw(0,sign*n*pi,1,1),sign*pi)
    }
    near(yaw(0,sign*(pi-1e-8),1,1),sign*(pi-1e-8))
    near(yaw(0,sign*(pi+1e-8),1,1),-sign*(pi-1e-8))
  }
  near(yaw(pi/2,-pi/2,.5,1),0)
  near(yaw(-pi/2,pi/2,.5,1),0)
})

test('7200 个反向向量的 atan2 舍入误差不翻转半圈方向',()=>{
  for(let i=0;i<7200;i++){
    const a=i*pi/3600,x=Math.sin(a),z=Math.cos(a)
    const from=Math.atan2(x,z), to=Math.atan2(-x,-z)
    near(yaw(from,to,.5,1)-from,Math.sign(to-from)*pi/2)
  }
})

test('窗前窗后保持、零时长切换、异常值无污染',()=>{
  assert.equal(yaw(-2,-1,-.1,1),-2)
  assert.equal(yaw(-2,-1,1.1,1),-1)
  assert.equal(yaw(3,1,-.1,0),3)
  assert.equal(yaw(3,1,0,0),1)
  assert.equal(yaw(3,1,0,-1),1)
  assert.equal(duration(1,1),0)
  near(duration(0,pi/4),.18)
  near(duration(0,pi/2),.24)
  near(duration(0,pi),.36)
  for(const v of [NaN,Infinity,-Infinity]){
    for(let i=0;i<4;i++){
      const a:[number,number,number,number]=[1,2,3,4]
      a[i]=v
      assert.throws(()=>yaw(...a), RangeError)
    }
  }
})

test('角速、角加速度在起止为零，内侧接缝二阶连续',()=>{
  const angle=(t:number)=>yaw(0,1,t,1)
  const h=1e-5
  const v=(t:number)=>(angle(t+h)-angle(t-h))/(2*h)
  const a=(t:number)=>(angle(t+h)+angle(t-h)-2*angle(t))/(h*h)
  for(const t of [0,1]){
    near(v(t),0,2e-9)
    near(a(t),0,.0003)
  }
  for(const t of [.25,.5,.75]){
    near(v(t),4/3,1e-8)
    near(a(t),0,.0003)
  }
  assert.ok(v(.02)<v(.10)&&v(.10)<v(.24)&&v(.8)>v(.9)&&v(.9)>v(.98))
})

test('一万组角差，独立方向向量核对，乱序回拖与左右镜像一致',()=>{
  let seed=0x14b7e8
  const sample=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32-.5)*100*pi
  for(let k=0;k<10000;k++){
    const a=sample(),b=sample(),d=duration(a,b)
    const cross=Math.sin(b)*Math.cos(a)-Math.cos(b)*Math.sin(a)
    const dot=Math.cos(b)*Math.cos(a)+Math.sin(b)*Math.sin(a)
    const arc=Math.atan2(cross,dot)
    near(yaw(a,b,d,d)-a,arc)
    const y=Array.from({length:17},(_,i)=>yaw(a,b,d*i/16,d))
    for(const i of [10,2,15,0,4,12,3,6,11,14,7,16,1,5,13,9,8]){
      assert.equal(yaw(a,b,d*i/16,d),y[i])
      near(yaw(-a,-b,d*i/16,d),-y[i])
      if(i>0)assert.ok(Math.sign(arc)*(y[i]-y[i-1])>=-1e-12)
    }
  }
})

test('24、30、60、120 fps 反向转身，错开帧边界也不超过角速上限',()=>{
  for(const fps of [24,30,60,120]){
    for(const phase of [0,.13,.5,.97]){
      const a=rad(90), b=rad(-90), d=duration(a,b)
      let prev=a
      for(let f=0;f<=Math.ceil(d*fps)+1;f++){
        const y=yaw(a,b,(f-phase)/fps,d)
        assert.ok(Math.abs(y-prev)*fps <= 4*pi/(3*d)+1e-10)
        prev=y
      }
      near(prev,b)
    }
  }
})
