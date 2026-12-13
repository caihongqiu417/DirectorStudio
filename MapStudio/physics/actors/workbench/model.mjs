import {createSystem, analyzeTrack} from '../index.mjs'
import {createSession} from '../../core/take.mjs'
import {add,sub,rotate,compose,axisAngle} from '../math.mjs'

const xyz=p=>Array.isArray(p)&&p.length===3&&p.every(Number.isFinite)
const axes=['Left','Right']
const names=['Pelvis','Spine','Chest','Neck','Head',...axes.flatMap(s=>
  ['UpperArm','Forearm','Hand','Thigh','Shin','Foot','Toes'].map(k=>s+k))]
const fmt='cine/actor-edit@1'
export const identity=[0,0,0,1]
export function shot(input) {
  if(!input||typeof input!=='object')throw Error('缺少工程数据')
  if(input.format&&input.format!==fmt)throw Error('无法读取此工程版本')
  const {fps,raw}=input
  if(!Number.isFinite(fps)||fps<1||fps>240)throw Error('作品帧率须在 1–240 fps 之间')
  if(!Array.isArray(raw)||!raw.length||raw.length>18000)throw Error('请导入 1–18000 帧的动作')
  const frames=raw.map((j,i)=>Object.fromEntries(names.map(k=>{
    if(!xyz(j?.[k]))throw Error('第 '+i+' 帧缺少有效的 '+k)
    return [k,j[k].slice()]
  })))
  const surfaces=input.surfaces??input.config?.surfaces??[]
  if(!Array.isArray(surfaces)||surfaces.length>32)throw Error('支持面列表无效')
  const known=new Set()
  const refs=surfaces.map(s=>{
    const q=s.rotation??identity
    if(typeof s.id!=='string'||!s.id||known.has(s.id)||!xyz(s.position)||!xyz(s.halfExtents)||
      s.halfExtents.some(x=>x<=0)||!Array.isArray(s.supports)||!s.supports.every(k=>['hand','seat','back'].includes(k))||
      !Array.isArray(q)||q.length!==4||!q.every(Number.isFinite)||Math.abs(Math.hypot(...q)-1)>1e-4||
      Math.abs(q[0])+Math.abs(q[2])>1e-5)throw Error('支持面须为绕 Y 轴旋转的有效盒体，且编号唯一')
    known.add(s.id)
    return {id:s.id,position:s.position.slice(),halfExtents:s.halfExtents.slice(),supports:[...s.supports],rotation:[...q]}
  })
  const seat=refs.find(s=>s.supports.includes('seat'))
  const refHeight=seat?seat.position[1]+seat.halfExtents[1]:0
  const rig={}
  for(const [key,value] of Object.entries(input.rig??{})){
    if(!['hand','seat','toe','heel','back'].includes(key)||!(value>0&&value<1&&Number.isFinite(value)))throw Error('接触半径无效')
    rig[key]=value
  }
  const edit={height:refHeight,x:0,z:0,yaw:0,enabled:true,...input.edit}
  validate(edit)
  return {format:fmt,name:String(input.name??'未命名表演').slice(0,96),credit:String(input.credit??'').slice(0,800),
    fps,raw:frames,rig,surfaces:refs,edit}
}
export function validate(e) {
  if(!e||!['height','x','z','yaw'].every(k=>Number.isFinite(e[k]))||typeof e.enabled!=='boolean'||
    Math.max(Math.abs(e.x),Math.abs(e.z))>10||Math.abs(e.yaw)>2*Math.PI||Math.abs(e.height)>10)
    throw Error('参数超出编辑范围')
}

export function createEditSession(source) {
  return createSession(source.edit,{validate,capacity:50})
}

export function compile(source,edit){
  validate(edit)
  const {raw,fps,surfaces,rig}=source
  const q=axisAngle([0,1,0],edit.yaw)
  const seat=surfaces.find(o=>o.supports.includes('seat'))
  const dy=seat?edit.height-(seat.position[1]+seat.halfExtents[1]):0
  const place=p=>add(rotate(q,p),[edit.x,0,edit.z])
  const refs=surfaces.map(b=>({...b,position:place(b.position),rotation:compose(q,b.rotation)}))
  const targets=surfaces.map(b=>({...b,position:add(b.position,[0,dy,0])}))
  const input=raw.map(j=>Object.fromEntries(Object.entries(j).map(([k,p])=>[k,place(p)])))
  const plan=analyzeTrack(input,{fps,surfaces:refs,rig})
  const config={surfaces:refs,rig,tracks:{lead:plan}}
  const sys=createSystem(config)
  const issues=[],events=[],channels=[]
  const solved=input.map((joints,tick)=>{
    if(!edit.enabled){
      channels.push({contacts:[],diagnostics:[]})
      return joints
    }
    const result=sys.step({tick,time:tick/fps,dt:1/fps,bodies:targets,actors:[{id:'lead',joints}],events:[]})
    const {contacts,diagnostics,soleGaps,clearances}=result.channels.actors[0]
    channels.push({contacts,diagnostics,soleGaps,clearances})
    if(diagnostics.length)issues.push(tick)
    events.push(...result.events)
    return result.actors[0].joints
  })
  return {input,solved,config,bodies:targets,issues,channels,events,plan,edit}
}

// Export source, bindings and current prop transforms, never a twice-solved pose.
export function portable(source,preview){
  return {format:'cine/take@1',fps:source.fps,bodies:preview.bodies,
    systems:preview.edit.enabled?{actors:preview.config}:{},
    frames:preview.input.map(joints=>({actors:[{id:'lead',joints}]})),
    metadata:{name:source.name,credit:source.credit}}
}

export function project(source,edit){
  validate(edit)
  return {...source,edit:structuredClone(edit)}
}

// A fixed projection is shared by both panels, including the full clip bounds.
export function fit(samples){
  const lo=[Infinity,0,Infinity],hi=[-Infinity,0,-Infinity]
  for(const list of samples)for(const j of list)for(const p of Object.values(j)){
    for(let i=0;i<3;i++){lo[i]=Math.min(lo[i],p[i]);hi[i]=Math.max(hi[i],p[i])}
  }
  return {center:lo.map((v,i)=>(hi[i]+v)/2),span:sub(hi,lo)}
}
