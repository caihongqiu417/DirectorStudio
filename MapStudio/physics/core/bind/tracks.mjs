import {analyzeTrack} from '../../actors/index.mjs'
import {defaults} from '../../actors/contacts.mjs'
import {add,axisAngle,compose,rotate} from '../../actors/math.mjs'

export const check=(ok,message)=>{if(!ok)throw new TypeError(message)}
export const validId=id=>typeof id==='string' && id.trim().length>0
export const positive=v=>Number.isFinite(v)&&v>0
export const vec=(v,n=3)=>Array.isArray(v)&&v.length===n&&v.every(Number.isFinite)
export function index(rows,kind){
  const ids=new Map()
  check(Array.isArray(rows),kind+'需要数组')
  for(const r of rows){
    check(validId(r?.id),kind+'缺少编号')
    check(!ids.has(r.id),kind+'编号重复 '+r.id)
    ids.set(r.id,r)
  }
  return ids
}

const defaultParts=rig=>[
  {joint:'Pelvis',end:'Chest',radius:.115},
  {joint:'Head',radius:.104},
  ...['Left','Right'].flatMap(side=>[
    {joint:side+'Hand',radius:rig.hand},
    {joint:side+'Foot',radius:rig.heel},
    {joint:side+'Forearm',end:side+'Hand',radius:.034},
    {joint:side+'Shin',end:side+'Foot',radius:.047}
  ])
]

export function prepareActors({tracks,fps,frames,floor,surfaces,warn}){
  const analyzed=new Map(),proxies=[],probes=[]
  for(const {id,samples,rotations,fps:rate,rig={},offset=[0,0,0],yaw=0,proxies:parts,footLoad} of tracks){
    check(Array.isArray(samples)&&samples.length===frames.length,id+' 动作长度与镜头不符，请先按作品帧率裁剪')
    check(rate===undefined||rate===fps,id+' 动作帧率与工程不符，请先重新采样')
    check(!rotations||rotations.length===samples.length,id+' 旋转帧数与动作不符')
    check(vec(offset)&&Number.isFinite(yaw),id+' 的走位或朝向无效')
    check(Object.keys(rig).every(k=>Object.hasOwn(defaults,k)&&positive(rig[k])),id+' 的身体接触半径无效')
    check(footLoad===undefined||positive(footLoad),id+' 每只脚的载荷需要正数，单位为牛')
    const q=axisAngle([0,1,0],yaw),limits={...defaults,...rig}
    const seen=new Map()
    const points=samples.map((joints,tick)=>{
      check(joints&&Object.keys(joints).length,id+' 第 '+tick+' 帧缺少关节')
      const pose={id,joints:Object.fromEntries(Object.entries(joints).map(([name,p])=>{
        check(validId(name)&&vec(p),id+' 第 '+tick+' 帧的关节坐标无效 '+name)
        seen.set(name,(seen.get(name)??0)+1)
        return [name,add(rotate(q,p),offset)]
      }))}
      if(rotations){
        check(rotations[tick]&&typeof rotations[tick]==='object',id+' 缺少旋转帧 '+tick)
        pose.rotations=Object.fromEntries(Object.entries(rotations[tick]).map(([name,r])=>{
          check(vec(r,4)&&Math.abs(Math.hypot(...r)-1)<1e-4,id+' 第 '+tick+' 帧关节旋转无效 '+name)
          return [name,compose(q,r)]
        }))
      }
      frames[tick].actors.push(pose)
      return pose.joints
    })
    const continuous=k=>seen.get(k)===frames.length
    const sparse=[...seen.keys()].filter(k=>!continuous(k))
    if(sparse.length)warn('partial-track',id,'仅保留原始采样，不固定缺帧的关节 '+sparse.join('、'))
    const stable=sparse.length?points.map(row=>Object.fromEntries(Object.entries(row).filter(([k])=>continuous(k)))):points
    const track=analyzeTrack(stable,{fps,rig,floor,surfaces})
    analyzed.set(id,{...track,rig})
    const absent=new Set()
    const candidates=parts??defaultParts(limits)
    check(Array.isArray(candidates),id+' 的关节代理需要数组')
    for(const {joint,end,radius,load} of candidates){
      check(validId(joint)&&(end==null||validId(end))&&positive(radius),id+' 的代理缺少关节或有效半径')
      check(load===undefined||positive(load),id+' 的代理载荷需要正数')
      const needed=end?[joint,end]:[joint]
      if(!needed.every(continuous)){
        for(const k of needed)if(!continuous(k))absent.add(k)
        continue
      }
      // Structured identifiers keep two hands of the same performer independent.
      const p={id:JSON.stringify(['joint',id,joint,end??null]),actor:id,joint,radius,...(end?{end}:{})}
      proxies.push(p)
      // Environment endpoints are sampled as a swept disc on soil and grass.
      // Do not also stamp arm/leg capsules over the same hands and feet.
      if(!end){
        const foot=joint==='LeftFoot'||joint==='RightFoot'
        const toe=foot?joint.slice(0,-4)+'Toes':null
        probes.push({...p,...(toe&&continuous(toe)?{toe}:{}),load:load??(foot?footLoad:0)??0})
      }
    }
    if(absent.size)warn('missing-joint',id,'跳过缺失关节的碰撞代理 '+[...absent].join('、'))
  }
  return {tracks:Object.fromEntries(analyzed),proxies,probes}
}
