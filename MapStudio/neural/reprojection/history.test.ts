import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {Matrix4,OrthographicCamera,PerspectiveCamera} from 'three'
import {createHistory,labels,type Sample} from './history.js'
import {createPreview} from './preview.js'

const w=8,h=6,i=(w*2+3)*4
const rgba=(r=100,g=100,b=100)=>Uint8Array.from({length:w*h*4},(_,i)=>[r,g,b,255][i%4])
function frame(n=0){
  return {
    width:w,height:h,keys:[null,null,null,'near','far'],revision:1,seconds:n/24,
    id:rgba(3,0,0),depth:rgba(160,15,0),normal:rgba(128,128,255),
    projection:new PerspectiveCamera(90,w/h,.1,100).projectionMatrix.toArray(),
    cameraToWorld:new Matrix4().toArray()
  }
}
const tag=(n=0):Sample=>({scope:'original',frame:n})
const create=()=>createHistory({fps:24})
const why=(m:Uint8Array)=>labels[m[i/4]]

test('慢推理在编辑后才返回，不能污染画面或写入下一帧的历史',async()=>{
  const resolve:Array<(value:Uint8Array)=>void>=[]
  const r=createPreview({fps:24},()=>new Promise<Uint8Array>(done=>resolve.push(done)))
  const log:Array<string|null>=[]
  const send=(n:number)=>r.submit({...frame(n),block:null},tag(n),x=>log.push(x.reset))
  const a=send(0),b=send(1)
  resolve[1](rgba())
  assert.equal(await b,true)
  resolve[0](rgba(200))
  assert.equal(await a,false)
  const c=send(2)
  resolve[2](rgba())
  await c
  const d=send(3)
  r.clear()
  resolve[3](rgba())
  assert.equal(await d,false)
  const e=send(4)
  resolve[4](rgba())
  await e
  assert.deepEqual(log,['first',null,'first'])
})

test('同机位的次帧能融合，复用捕获缓冲或改输出不会改掉私有历史',()=>{
  const r=create(),a=frame(),image=rgba()
  const before=structuredClone(a)
  const previous=r.push(a,image,tag())
  assert.deepEqual(a,before)
  previous.rgba.fill(0)
  image.fill(0)
  a.normal.fill(0);a.depth.fill(0);a.keys.reverse();a.cameraToWorld.fill(0)
  const current=rgba(110)
  const b=r.push(frame(1),current,tag(1))
  assert.ok(b.mask.every(reason=>reason===0))
  assert.ok(b.rgba[i]>100&&b.rgba[i]<110)
  assert.equal(current[i],110)
  r.clear()
  assert.equal(r.push(frame(2),current,tag(2)).reset,'first')
})

test('透视、正交和偏心机位下，四米平面的精确横移和反向采样',()=>{
  for(const sign of [-1,1])for(const lens of [new PerspectiveCamera(90,w/h,.1,100),new OrthographicCamera(-4,4,3,-3,.1,100)]){
    lens.setViewOffset(w+2,h+2,2,0,w,h)
    const r=create(),a=frame(),b=frame(1),c=frame(2),input=rgba()
    const p=lens.projectionMatrix.toArray()
    a.projection=b.projection=c.projection=p
    b.cameraToWorld[12]=sign*2*(p[15]-4*p[11])/(w*p[0])
    input[i+sign*4]=120
    r.push(a,input,tag())
    const x=r.push(b,rgba(),tag(1))
    assert.equal(x.rgba[i],108)
    assert.equal(x.rgba[i+sign*4],100)
    assert.equal(labels[x.mask[sign>0?w-1:0]],'outside')
    const y=r.push(c,rgba(),tag(2))
    assert.ok(y.rgba[i+sign*4]>100)
  }
})

test('同 ID 前后表面、法线、色差和双线性边界分别拒绝历史',()=>{
  for(const reason of ['nearer','farther','other','normal','empty','color','edge']){
    const r=create(),a=frame(),b=frame(1),old=rgba(115)
    if(reason==='nearer')a.depth.set([208,7,0],i)
    if(reason==='farther')a.depth.set([112,23,0],i)
    if(reason==='other')a.id[i]=4
    if(reason==='normal')a.normal.set([255,128,128],i)
    if(reason==='empty')a.id[i]=0
    if(reason==='color')old[i]=210
    if(reason==='edge'){a.id[i+4]=4;b.cameraToWorld[12]=.1}
    r.push(a,old,tag())
    const x=r.push(b,rgba(),tag(1))
    assert.equal(why(x.mask),reason==='edge'?'other':reason)
    assert.equal(x.rgba[i],100)
  }
})

test('对象表重排按稳定键比较，局部修改同时拒绝旧位置和新位置，保留旁边物件',()=>{
  const r=create(),a=frame(),b=frame(1)
  a.id[i]=4
  b.id.fill(0);for(let j=0;j<w*h;j++)b.id[j*4]=4
  b.keys=[null,null,null,'far','near']
  b.id[i+4]=3
  b.revision++
  r.push(a,rgba(110),tag())
  const x=r.push(b,rgba(),{...tag(1),changed:['far']})
  assert.equal(why(x.mask),'edited')
  assert.equal(labels[x.mask[i/4+1]],'edited')
  assert.equal(labels[x.mask[i/4+2]],'used')
  assert.equal(x.rgba[i+4],100)
  assert.ok(x.rgba[i+8]>100)
})

test('切镜、时间中断、方案切换和未知修改首帧必须逐字节等于当前增强图',()=>{
  for(const reason of ['scope','gap','time','cut','revision','overlap','lens','turn','reverse','size']){
    const r=create(),b=frame(1),s=tag(1)
    if(reason==='scope')s.scope='preview'
    if(reason==='gap')s.frame=2
    if(reason==='time')b.seconds=.2
    if(reason==='reverse')b.seconds=0
    if(reason==='cut')s.cut=true
    if(reason==='revision')b.revision++
    if(reason==='overlap')b.cameraToWorld[12]=100
    if(reason==='lens')b.projection[5]*=2
    if(reason==='turn')b.cameraToWorld=new Matrix4().makeRotationZ(1.4).toArray()
    if(reason==='size'){b.width=h;b.height=w}
    r.push(frame(),rgba(),tag())
    const x=r.push(b,rgba(110),s)
    assert.equal(x.reset,['time','reverse'].includes(reason)?'gap':reason)
    assert.deepEqual(x.rgba,rgba(110))
    assert.ok(x.mask.every(m=>labels[m]==='reset'))
  }
})

test('错误尺寸、重复键、缩放相机和退化投影在写入前报错',()=>{
  const r=create()
  assert.throws(()=>createHistory({fps:0}))
  for(const f of [{height:0},{keys:[null,null,null,'x','x']},{depth:rgba().slice(4)},
    {projection:Array(16).fill(0)},{cameraToWorld:new Matrix4().makeScale(2,1,1).toArray()}]){
    assert.throws(()=>r.push({...frame(),...f},rgba(),tag()))
  }
  assert.equal(r.push(frame(),rgba(),tag()).reset,'first')
})
