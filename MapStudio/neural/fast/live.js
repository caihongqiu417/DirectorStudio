import './bench.js'
import '../../tests/sequence.ts'
import {Session,blank} from '../../sdk/index.ts'
import {openProject,saveProject} from '../../app/files.ts'

const {monitor,display,now,png,tick,sync}=window.lab
const v=window.sequence.viewport
const gl=v.canvas.getContext('webgl2')
const ext=gl.getExtension('WEBGL_debug_renderer_info')
const device=gl.getParameter(ext?ext.UNMASKED_RENDERER_WEBGL:gl.RENDERER)
const pack=async blob=>btoa(String.fromCharCode(...new Uint8Array(await blob.arrayBuffer())))
const load=bytes=>openProject(new File([Uint8Array.from(atob(bytes),c=>c.charCodeAt(0))],'test.zaojing'))
const codec=process.env.PREVIEW_TEST_CODEC
const preview=monitor(codec)
display.style.cssText='position:fixed;inset:0;pointer-events:none'
document.body.append(display)
let view,revision=0
async function setup(file,rebuild,inspect){
  const {world:w,media}=await load(file)
  view={...w.cameras[0].view,aspect:16/9}
  const snapshots={}
  async function show(world,name){
    preview.reset()
    const start=now()
    if(!await v.show(world,media))throw Error('视口已过期')
    v.renderAt(view,0,'surface')
    if(v.canvas.width!==512||v.canvas.height!==288)throw Error('视口尺寸变化')
    const draw=now()
    const info=await preview.request(v.canvas,'surface',++revision)
    sync()
    const end=now()
    if(!info.reset)throw Error('上一版本历史未清除')
    snapshots[name]={timing:{...info,start,draw,end,total:end-start},src:png(v.canvas),dst:png(display)}
    if(inspect)await inspect(name,view)
  }
  if(!rebuild){
    await show(w,'opened')
    return {snapshots}
  }
  // Replay an external saved recipe as a single proposal on a blank world.
  const s=new Session(blank(w.title,w.seed,w.id))
  await show(s.world,'blank')
  const draft=s.propose([{op:'terrain',values:w.terrain},{op:'sky',values:w.sky},
    {op:'info',values:{cameras:w.cameras}},...w.nodes.map(node=>({op:'insert',node}))])
  await show(draft.world,'candidate')
  if(s.world.nodes.length)throw Error('候选提前写入')
  s.approve(draft.id)
  const initial=s.world
  const node=initial.nodes.find(n=>!n.locked&&n.body.shape==='cylinder')
  const [x,y,z]=node.position
  const swap=()=>s.propose([{op:'replace',node:{...node,position:[-x,y,z]}}])
  const before=now()
  const move=swap()
  const proposalMs=now()-before
  await show(move.world,'swap')
  s.discard(move.id)
  await show(s.world,'restored')
  if(s.world!==initial)throw Error('放弃未恢复')
  s.approve(swap().id)
  const undo=s.undo()
  s.approve(undo.id)
  if(s.world!==initial)throw Error('撤销未恢复')
  const saved=await pack(await saveProject(s.world,media))
  const reopened=await load(saved)
  if(JSON.stringify(reopened.world)!==JSON.stringify(initial))throw Error('保存不一致')
  await show(reopened.world,'reopened')
  return {saved,snapshots,edit:{xBefore:x,xAfter:-x,id:node.id,proposalMs,
    responseMs:proposalMs+snapshots.swap.timing.total,revision:s.revision}}
}

// 24 fps source clock. Sweep right/left, then orbit behind the subject and
// reverse to the same pose. The final forward cut has no history.
function pose(i){
  const [x,y,z]=view.eye,[tx,,tz]=view.target
  const a=i<48||i===96?0:Math.PI*(1-Math.abs(i-72)/24)
  const dx=i<48?6*Math.sin(2*Math.PI*i/48):0
  const c=Math.cos(a),s=Math.sin(a)
  const eye=[tx+dx+(x-tx)*c+(z-tz)*s,y,tz+(z-tz)*c-(x-tx)*s]
  return {...view,eye}
}
let recorded=[]
async function play(record=false,pace=false){
  const rows=[]
  recorded=[]
  preview.reset()
  let jpeg
  const original=HTMLCanvasElement.prototype.toDataURL
  if(record)HTMLCanvasElement.prototype.toDataURL=function(...args){
    const result=original.apply(this,args)
    if(args[0]==='image/jpeg')jpeg=result.split(',')[1]
    return result
  }
  const epoch=now()
  try{
    for(let i=0;i<=96;i++){
      if(pace){
        const delay=epoch+i*1000/24-now()
        if(delay>0)await new Promise(resolve=>setTimeout(resolve,delay))
      }else await tick()
      const camera=pose(i)
      if(i===96){preview.reset();revision++}
      const start=now()
      v.renderAt(camera,i/24,'surface')
      const draw=now()
      if(codec==='legacy')window.lab.traceStart()
      const info=await preview.request(v.canvas,'surface',revision)
      sync()
      const end=now()
      if(!info||info.reset!==(i===0||i===96))throw Error('历史状态或帧序错误')
      if(codec==='legacy')window.lab.traceEnd(info,draw,end)
      else info.showMs=end-draw-info.readMs-info.wireMs-info.processMs
      const due=pace?epoch+i*1000/24:undefined
      rows.push({...info,start,draw,end,i,camera,due})
      if(record)recorded.push({jpeg,output:png(display)})
    }
    return rows
  }finally{if(record)HTMLCanvasElement.prototype.toDataURL=original}
}
// Record a whole 30 s run in real time, including any missed deadlines.
// The capture track follows the submission clock, never a retimed PNG list.
let take
// Store each actual VP8 packet once. IVF timestamps use a microsecond
// timebase, so a late frame retains its actual display time on playback.
function packets(board){
  const header=new ArrayBuffer(32),view=new DataView(header)
  view.setUint32(0,0x444b4946) // DKIF
  view.setUint16(6,32,true)
  view.setUint32(8,0x56503830) // VP80
  view.setUint16(12,board.width,true)
  view.setUint16(14,board.height,true)
  view.setUint32(16,1000000,true)
  view.setUint32(20,1,true)
  const parts=[header]
  let count=0,failed
  const encoder=new VideoEncoder({
    output(chunk){
      const bytes=new Uint8Array(12+chunk.byteLength)
      const meta=new DataView(bytes.buffer)
      meta.setUint32(0,chunk.byteLength,true)
      meta.setBigUint64(4,BigInt(chunk.timestamp),true)
      chunk.copyTo(bytes.subarray(12))
      parts.push(bytes)
      count++
    },error(e){failed=e}
  })
  encoder.configure({codec:'vp8',width:board.width,height:board.height,framerate:24,
    hardwareAcceleration:'prefer-software',latencyMode:'quality',bitrate:7000000})
  return {
    push(ms,i){
      if(failed)throw failed
      const frame=new VideoFrame(board,{timestamp:Math.round(ms*1000)})
      try{encoder.encode(frame,{keyFrame:i%96===0})}finally{frame.close()}
    },
    async finish(){
      await encoder.flush()
      encoder.close()
      if(failed)throw failed
      if(count!==720)throw Error('录屏编码缺帧 '+count)
      view.setUint32(24,count,true)
      take=new Blob(parts)
    }
  }
}
function recorderTrack(board){
  const stream=board.captureStream(0)
  const track=stream.getVideoTracks()[0]
  const recorder=new MediaRecorder(stream,{mimeType:'video/webm;codecs=vp8',videoBitsPerSecond:7000000})
  const chunks=[]
  const done=new Promise((resolve,reject)=>{
    recorder.onstop=resolve
    recorder.onerror=e=>reject(e.error)
    recorder.ondataavailable=e=>chunks.push(e.data)
  })
  recorder.start()
  return {
    push(){track.requestFrame()},
    async finish(){
      await new Promise(resolve=>setTimeout(resolve,100))
      recorder.stop()
      await done
      track.stop()
      take=new Blob(chunks,{type:'video/webm'})
    }
  }
}
async function soak(){
  const board=document.createElement('canvas')
  board.width=1024;board.height=332
  const ctx=board.getContext('2d',{alpha:false})
  ctx.fillStyle='#171e20'
  ctx.fillRect(0,0,1024,332)
  ctx.font='bold 18px Microsoft YaHei'
  ctx.fillStyle='#c1d6df'
  ctx.fillText('三维视口   /   材质稿',16,28)
  ctx.fillStyle='#aff4d0'
  ctx.fillText('时序试色   /   CPU',528,28)
  const recording=codec==='blob'?packets(board):recorderTrack(board)
  const rows=[]
  preview.reset()
  const epoch=now()
  try{
    for(let i=0;i<720;i++){
      const due=epoch+i*1000/24,delay=due-now()
      if(delay>0)await new Promise(resolve=>setTimeout(resolve,delay))
      const camera=pose(i%96)
      const start=now()
      v.renderAt(camera,i/24,'surface')
      const draw=now()
      const info=await preview.request(v.canvas,'surface',revision)
      sync()
      const end=now()
      if(!info||info.index!==i||info.reset!==(i===0))throw Error('预览帧序中断')
      info.showMs=end-draw-info.readMs-info.wireMs-info.processMs
      ctx.drawImage(v.canvas,0,44)
      ctx.drawImage(display,512,44)
      ctx.fillStyle='#171e20';ctx.fillRect(820,0,204,44)
      ctx.fillStyle='#fff';ctx.font='16px Consolas'
      ctx.fillText('24 fps    '+String(i).padStart(3,'0')+' / 719',827,28)
      recording.push(end-epoch,i)
      rows.push({...info,i,due,start,draw,end,submitted:now(),camera})
    }
  }finally{await recording.finish()}
  return rows
}
async function video(){
  const reader=new FileReader()
  return new Promise((resolve,reject)=>{
    reader.onload=()=>resolve(reader.result.split(',')[1])
    reader.onerror=()=>reject(reader.error)
    reader.readAsDataURL(take)
  })
}
window.live={device,setup,pose,play,soak,video,frame:i=>recorded[i]}
