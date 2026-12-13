import {temporalPreview} from '../stream/preview.mjs'
import {fastPreview} from './preview.mjs'

const W=512,H=288
const display=document.createElement('canvas')
const now=()=>performance.now()
const tick=()=>new Promise(resolve=>requestAnimationFrame(resolve))
const png=canvas=>canvas.toDataURL().split(',')[1]
const image=async data=>{
  const i=new Image()
  i.src='data:image/png;base64,'+data
  await i.decode()
  if(i.width!==W||i.height!==H)throw Error('样本尺寸不符')
  return i
}
const monitor=mode=>mode==='legacy'?temporalPreview(display):fastPreview(display,{codec:mode})
const sync=()=>display.getContext('2d').getImageData(0,0,1,1)
let samples,anchor

// Time the unchanged client from the outside. res.json includes body transfer.
const fetchOriginal=window.fetch
let trace,recordBody
window.fetch=async (...args)=>{
  if(recordBody)recordBody.body=args[1].body
  if(!trace)return fetchOriginal(...args)
  const row=trace
  row.sent=now()
  const res=await fetchOriginal(...args)
  const json=res.json.bind(res)
  res.json=async ()=>{
    const value=await json()
    row.received=now()
    return value
  }
  return res
}

async function run(mode,pass='surface',key=false){
  const preview=monitor(mode),rows=[]
  document.body.append(display)
  for(const input of samples){
    await tick()
    const start=now()
    if(mode==='legacy')trace={}
    const info=await preview.request(input,pass,0,key&&!rows.length?anchor:undefined,key)
    sync()
    const end=now()
    if(!info)throw Error('基准意外丢帧')
    if(trace){
      info.readMs=trace.sent-start
      info.wireMs=trace.received-trace.sent-info.processMs
      info.showMs=end-trace.received
      trace=null
    }else info.showMs=end-start-info.readMs-info.wireMs-info.processMs
    rows.push({...info,start,end})
  }
  return {rows,output:png(display)}
}

// Export a separate, unmetered pass. Keep PNGs out of timing data.
let proof
async function record(mode,index){
  if(!index)proof=monitor(mode)
  if(mode==='blob')recordBody={}
  const r=await proof.request(samples[index],'surface',0)
  if(!r)throw Error('证据缺帧')
  if(recordBody){
    const bytes=new Uint8Array(await recordBody.body.arrayBuffer())
    recordBody=undefined
    return {output:png(display),jpeg:bytes.toBase64()}
  }
  const src=document.createElement('canvas')
  src.width=W;src.height=H
  src.getContext('2d',{alpha:false}).drawImage(samples[index],0,0)
  return {output:png(display),jpeg:src.toDataURL('image/jpeg',.94).split(',')[1]}
}
async function checks(){
  const p=monitor('rgba')
  const a=p.request(samples[0],'surface',0)
  const busy=await p.request(samples[1],'surface',0)
  p.reset()
  const cancelled=await a
  await new Promise(resolve=>setTimeout(resolve,100))
  const warm=await p.request(samples[0],'surface',0),original=png(display)
  const next=await p.request(samples[1],'surface',0)
  const newRevision=await p.request(samples[0],'surface',1)
  const same=png(display)===original
  const newLayer=await p.request(samples[0],'block',1)
  const reference=await p.request(samples[0],'surface',2,anchor,true)
  const cleared=await p.request(samples[0],'surface',3)
  return {busy:!busy,cancelled:!cancelled,initial:warm.reset,continues:!next.reset,
    newRevision:newRevision.reset&&same,newLayer:newLayer.reset,reference:reference.palette,
    cleared:!cleared.palette&&png(display)===original}
}
function traceStart(){trace={}}
function traceEnd(info,start,end){
  info.readMs=trace.sent-start
  info.wireMs=trace.received-trace.sent-info.processMs
  info.showMs=end-trace.received
  trace=null
}
window.lab={traceStart,traceEnd,async load(inputs,first){
  samples=await Promise.all(inputs.map(image))
  anchor=await image(first)
},run,record,checks,display,monitor,tick,png,sync,now}
