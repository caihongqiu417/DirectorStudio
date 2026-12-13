import './live.js'
import {drawGuide,shotCamera} from './guide.js'
import {fastPreview} from './preview.mjs'
import {localShotCamera,shotDisplay} from './local.js'

const {now,png,tick,display,sync}=window.lab
const {pose}=window.live
const v=window.sequence.viewport
const preview=fastPreview(display,{codec:'blob'})
const camera=shotCamera(v,preview)
const localCanvas=document.createElement('canvas')
const local=localShotCamera(v,localCanvas)
const localSync=()=>local.gl.readPixels(0,0,1,1,local.gl.RGBA,local.gl.UNSIGNED_BYTE,pixel)
const gl=v.gl.getContext()
const pixel=new Uint8Array(4)
const waitGL=()=>gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
const image=(i,source)=>drawGuide(v,pose(i),i/24,source)

async function timing(source,count){
  if(source==='local'){
    const rows=[]
    const start=now()
    const first=await local.begin(pose(0),0)
    localSync()
    rows.push({i:0,start,end:now(),fitMs:first.inferMs})
    const epoch=now()
    for(let i=1;i<count;i++){
      const due=epoch+i*1000/24
      const delta=due-now()
      if(delta>0)await new Promise(resolve=>setTimeout(resolve,delta))
      const start=now()
      if(!await local.picture(pose(i),i/24))throw Error('本机试色中断')
      localSync()
      rows.push({start,end:now(),i,due})
    }
    local.reset()
    return rows
  }
  const predict=source==='predict'
  const rows=[]
  const start=now()
  if(predict){
    const response=await camera.begin(pose(0),0)
    sync()
    rows.push({...response,start,draw:now()-response.frameMs,end:now(),i:0})
  }else{
    image(0,source)
    waitGL()
    rows.push({start,end:now(),i:0})
  }
  const epoch=now()
  for(let i=1;i<count;i++){
    const due=epoch+(i-1)*1000/24
    if(predict){
      const delta=due-now()
      if(delta>0)await new Promise(resolve=>setTimeout(resolve,delta))
    }else await tick()
    const start=now()
    if(predict){
      const row=await camera.picture(pose(i),i/24)
      const done=now()
      sync()
      if(!row||row.index!==i||row.reset)throw Error('时序中断')
      rows.push({...row,start,draw:done-row.frameMs,end:now(),i,due})
    }else{
      image(i,source)
      waitGL()
      rows.push({start,end:now(),i})
    }
  }
  camera.reset()
  return rows
}

// Separate unmetered evidence. Only the guide's key uses a finished image.
// Save the scored render after inference. No model can read the target.
async function record(i){
  let seed
  if(i===0)seed=await local.begin(pose(0),0)
  else if(!await local.picture(pose(i),i/24))throw Error('未返回画面')
  const predicted=png(localCanvas)
  const lit=png(v.canvas)
  const surface=png(image(i,'surface'))
  const sky=png(image(i,'sky'))
  const beauty=png(image(i,'beauty'))
  if(i===0){
    // The direct pass must leave the standard rendering reproducible.
    image(i,'lit')
    if(beauty!==png(image(i,'beauty')))throw Error('原始视口未恢复')
  }
  return {surface,sky,lit,beauty,predicted,view:pose(i),map:seed?.shotMap}
}
async function setup(file,rebuild){
  const frames={}
  const {saved,edit}=await window.live.setup(file,rebuild,async (name,view)=>{
    const start=now()
    const result=await local.begin(view,0)
    localSync()
    const elapsed=now()-start
    frames[name]={ms:elapsed,fitMs:result.inferMs,src:png(v.canvas),dst:png(localCanvas)}
    local.reset()
  })
  return {saved,edit,frames}
}
// Measure each stage independently. Synchronize the input before timing
// texture transfer + projection. Never use these fences in the main loop.
async function stages(count){
  const display=shotDisplay(document.createElement('canvas'))
  const keys=[],draws=[]
  try{
    for(let i=0;i<count;i++){
      await tick()
      const start=now()
      const r=await local.begin(pose(0),0)
      localSync()
      keys.push({index:i,fit:r.inferMs,total:now()-start,read:r.readMs,wire:r.wireMs,
        inputBytes:r.inputBytes,outputBytes:r.outputBytes})
      if(r.outputBytes!==0)throw Error('多传了首帧')
      display.prepare(r.shotMap)
    }
    local.reset()
    const g=display.gl
    for(let i=0;i<=count*4;i++){
      await tick()
      const frame=image(i,'lit')
      waitGL()
      const start=now()
      display.draw(frame)
      g.readPixels(0,0,1,1,g.RGBA,g.UNSIGNED_BYTE,pixel)
      if(i>0)draws.push(now()-start)
    }
    return {keys,draws}
  }finally{display.dispose()}
}
window.look={record,timing,setup,stages}
