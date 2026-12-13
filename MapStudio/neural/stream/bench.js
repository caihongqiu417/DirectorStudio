// Detached test page. Both scene editing and rendering call the real SDK.
import '../../tests/sequence.ts'
import {Session, blank} from '../../sdk/index.ts'
import {saveProject,openProject} from '../../app/files.ts'
import {temporalPreview} from './preview.mjs'

const {viewport:v}=window.sequence
const el=v.canvas
const display=document.createElement('canvas')
display.style.cssText='position:fixed;inset:0;pointer-events:none'
document.body.append(display)
const monitor=temporalPreview(display)
const gl=el.getContext('webgl2')
const ext=gl.getExtension('WEBGL_debug_renderer_info')
const device=gl.getParameter(ext?ext.UNMASKED_RENDERER_WEBGL:gl.RENDERER)
const png=c=>c.toDataURL().split(',')[1]
const pack=async blob=>btoa(String.fromCharCode(...new Uint8Array(await blob.arrayBuffer())))
const tick=()=>new Promise(ok=>requestAnimationFrame(ok))
const now=()=>performance.now()
const image=async b64=>{
  const img=new Image()
  img.src='data:image/png;base64,'+b64
  await img.decode()
  return img
}
const view={eye:[0,2.3,9],target:[0,2,-3],fov:56,aspect:16/9}

async function run(inputs,pass,first){
  const rows=[]
  monitor.reset()
  for(const input of inputs){
    await tick()
    const start=now()
    const row=await monitor.request(input,pass,0,rows.length?undefined:first,!!first)
    if(!row)throw Error('预览忙')
    display.getContext('2d').getImageData(0,0,1,1)
    rows.push({...row,start,end:now()})
  }
  return {rows,output:png(display)}
}

async function edit(){
  if(!device.includes('SwiftShader'))throw Error(device)
  const session=new Session(blank('砂岩拱廊',347,'arch_lab'))
  const media=new Map()
  const frames={}
  async function show(world,name,revision){
    const start=now()
    const ready=await v.show(world,media)
    if(!ready)throw Error('预览已过期')
    v.renderAt(view,0,'surface')
    const drawn=now()
    const row=await monitor.request(el,'surface',revision)
    if(!row||!row.reset)throw Error('新版本仍在使用上一版的颜色')
    display.getContext('2d').getImageData(0,0,1,1)
    const end=now()
    frames[name]={source:png(el),output:png(display),timing:{...row,drawMs:drawn-start,totalMs:end-start}}
  }
  // A small, test-only set. The model never receives this recipe.
  const shape=(id,name,x,z,body)=>({op:'insert',node:{id,name,position:[x,0,z],body:{kind:'shape',...body}}})
  const ops=[
    {op:'terrain',values:{ground:'sand',cover:0}},
    {op:'info',values:{cameras:[{name:'正面',view}]}},
    {op:'sky',values:{hour:16,azimuth:70}},
    ...[1,-3,-7].map((z,i)=>shape('arch'+i,'拱门',0,z,
        {shape:'arch',width:6,height:5,depth:1,surface:'brickwork'})),
    ...[-1,1].map(x=>shape('wall'+x,'矮墙',x*3.5,-3,
        {width:1,height:1,depth:11,surface:'ashlar'})),
    shape('cylinder','铜柱',-1,4,{shape:'cylinder',width:1.5,height:3,depth:1.5,surface:'bronze'}),
    shape('pillar','石柱',0,-11,{width:2,height:6,depth:2,surface:'stone'})
  ]
  await show(session.world,'empty',0)
  const plan=session.propose(ops)
  await show(plan.world,'candidate',1)
  if(session.world.nodes.length)throw Error('预览泄漏到工程')
  session.approve(plan.id)
  const initial=session.world
  const node=initial.nodes.find(n=>n.id==='cylinder')
  // A preview may have the same Session.revision as the original.
  // The display generation must still change.
  const move=()=>session.propose([{op:'replace',node:{...node,position:[1,0,4]}}])
  const start=now()
  const candidate=move(),proposalMs=now()-start
  await show(candidate.world,'moved',2)
  frames.moved.timing.proposalMs=proposalMs
  const editMs=frames.moved.timing.totalMs+proposalMs
  session.discard(candidate.id)
  await show(session.world,'restored',3)
  if(session.world!==initial)throw Error('放弃后工程变化')
  session.approve(move().id)
  const undo=session.undo()
  session.approve(undo.id)
  if(session.world!==initial)throw Error('撤销失败')
  const file=await saveProject(session.world,media)
  const reopened=await openProject(new File([file],'arch.zaojing'))
  if(JSON.stringify(reopened.world)!==JSON.stringify(session.world))throw Error('重开不一致')
  const rows=[]
  monitor.reset()
  for(let i=0;i<10;i++){
    await tick()
    const start=now()
    v.renderAt({...view,eye:[Math.sin(Math.PI*2*i/9)*2,2.3,9]},i/6,'surface')
    const draw=now()
    const row=await monitor.request(el,'surface',4)
    if(!row)throw Error('帧丢失')
    display.getContext('2d').getImageData(0,0,1,1)
    rows.push({...row,start,draw,end:now()})
  }
  return {file:await pack(file),device,frames,rows,editMs,revision:session.revision,
          changed:frames.candidate.output!==frames.moved.output,
          restored:frames.candidate.output===frames.restored.output,
          restoredSource:frames.candidate.source===frames.restored.source}
}
window.bench={device,edit,view,play:async (bytes,pass,first)=>run(
  await Promise.all(bytes.map(image)),pass,first?await image(first):undefined)}
