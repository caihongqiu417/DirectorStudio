import assert from 'node:assert/strict'
import test from 'node:test'
import {readFile} from 'node:fs/promises'
import * as T from 'three'
import {BVHLoader} from 'three/addons/loaders/BVHLoader.js'
import {loadMotion} from '../motion/index'
import {createMotionService,sprongProvider,type InferenceInput} from '../motion/service'

async function read(name:string) {
  return Uint8Array.from(await readFile(new URL('../public/'+name,import.meta.url))).buffer
}
test('检索只提取一段骨架动画，完整复用本地角色，不打包模型或纹理',async()=>{
  const generate=createMotionService({read})
  for(const text of ['施法','蓄力','跳跃','受击','横扫','举手施法','跑步','待机','走路','慢跑','腾空','投掷']){
    const take=await generate({text,duration:1.85})
    assert.equal(take.method,'library')
    assert.ok(take.data.byteLength<128*1024)
    const {clips}=await loadMotion(take.filename,take.data)
    assert.equal(clips.length,1)
    assert.equal(clips[0].name,take.prompt)
    assert.ok(Math.abs(clips[0].duration-1.85)<.0001)
  }
})

test('动作请求保留自定义英文、左右手、秒和种子，检索失败与未知动作明确反馈',async()=>{
  const seen:InferenceInput[]=[]
  const generate=createMotionService({
    provider:async input=>{
      seen.push(input)
      return {filename:'test.bvh',data:new ArrayBuffer(0),duration:input.duration,source:'mock'}
    }
  })
  await generate({text:'画圆',hand:'left',duration:2.25,seed:73})
  await generate({text:'双手向前推',seed:0})
  await generate({text:'跳跃',english:'a short hop'})
  assert.deepEqual(seen,[
    {prompt:'a person draws a circle with the left hand',duration:2.25,seed:73},
    {prompt:'a person pushes forward with both hands',duration:2,seed:0},
    {prompt:'a short hop',duration:2,seed:1},
  ])
  await assert.rejects(()=>generate({text:'旋转',mode:'library'}),/精确匹配/)
  await assert.rejects(()=>generate({text:'颜色'}),/无法识别/)
  await assert.rejects(()=>generate({text:'抬手',duration:NaN}),/时长/)
  await assert.rejects(()=>generate({text:'抬手',seed:-1}),/种子/)
})

function poseAt(text:string) {
  const {clip,skeleton}=new BVHLoader().parse(text)
  const root=skeleton.bones[0]
  const mixer=new T.AnimationMixer(root)
  mixer.clipAction(clip).setLoop(T.LoopOnce,1).play()
  return (ratio:number)=>{
    mixer.setTime(clip.duration*ratio)
    root.updateMatrixWorld()
    return skeleton.bones.map(b=>new T.Vector3().setFromMatrixPosition(b.matrixWorld))
  }
}

test('真实 CPU 推理输出可导入 BVH，校验变换前后全部骨骼的世界轨迹',async()=>{
  const {loadEngine}=await import(new URL('../public/models/sprongmotion.js',import.meta.url).href)
  const infer=await loadEngine(await read('models/sprongmotion.wasm'),await read('models/sprongmotion.bin'))
  let raw=''
  const generate=createMotionService({provider:sprongProvider(input=>(raw=infer(input)))})
  const result=await generate({text:'右手挥手',duration:1.5,seed:7})
  assert.equal(result.method,'model')
  const {clips:[clip]}=await loadMotion(result.filename,result.data)
  assert.equal(clip.joints,22)
  assert.equal(clip.duration,1.5)
  const original=poseAt(raw),converted=poseAt(new TextDecoder().decode(result.data))
  let max=0
  for(let i=0;i<30;i++){
    const a=original(i/30),b=converted(i/30)
    a.forEach((v,j)=>max=Math.max(max,v.distanceTo(b[j])))
  }
  assert.ok(max<.001,'转换误差 '+max+' cm')
})
