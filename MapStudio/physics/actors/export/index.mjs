import {axisAngle,clamp,compose,dist,inv,len,mul,rotate,sub} from '../math.mjs'
import {aim,body,curve,identity,normalize} from './rotation.mjs'

const up=[0,1,0], down=[0,-1,0], front=[0,0,1], zero=[0,0,0]
const bend=rad=>axisAngle([1,0,0],rad)
const tolerance=1e-7 // metres, fixed offsets
const fmt=v=>Number(v.toFixed(10))
const names=['Pelvis','Spine','Chest','Neck','Head']
for(const s of ['Left','Right'])
  for(const n of ['UpperArm','Forearm','Hand','Thigh','Shin','Foot','Toes']) names.push(s+n)

function validate(samples,fps,metersPerUnit){
  if(!Array.isArray(samples) || !samples.length) throw TypeError('samples: expected at least one frame')
  if(!Number.isFinite(fps) || fps<=0 || !Number.isFinite(Math.fround(samples.length/fps)) || !Math.fround(1/fps))
    throw RangeError('fps: expected a positive finite frame rate and duration')
  if(!Number.isFinite(metersPerUnit) || metersPerUnit<=0 || !fmt(1/metersPerUnit) || !Number.isFinite(Math.fround(1/metersPerUnit)))
    throw RangeError('metersPerUnit: expected a positive representable scale')
  for(const [tick,j] of samples.entries()) for(const name of names){
    const p=j?.[name]
    if(!Array.isArray(p) || p.length!==3 || ![0,1,2].every(i=>Number.isFinite(p[i]) && Number.isFinite(Math.fround(p[i]/metersPerUnit))))
      throw TypeError(`frame ${tick} ${name}: expected [x,y,z] finite world metres`)
  }
}

// The reduced actor rig skips intermediate cervical joints. Represent
// changing neck-to-head distance by a symmetric, fixed-length pair.
// Small bend reserve keeps the pole on one side at maximum extension.
function neckSpan(samples,strict){
  let min=Infinity,max=0
  for(const [t,j] of samples.entries()){
    const d=dist(j.Neck,j.Head)
    min=Math.min(min,d); max=Math.max(max,d)
    if(min<tolerance || (max-min>tolerance && (strict || min<.95*max)))
      throw RangeError(`frame ${t} Neck->Head: invalid length range ${min}..${max} m`)
  }
  return max-min>tolerance?max*1.001:0
}

function skeleton(samples,span){
  const nodes=[]
  function bone(name,key,parent,axis,tip){
    const node={name,key,parent,axis,tip,children:[],keys:[],offset:zero,previous:identity}
    nodes.push(node)
    parent?.children.push(node)
    return node
  }
  const root=bone('Hips','Pelvis')
  const pivot=bone('LumbarPivot','Pelvis',root)
  const spine=bone('Spine','Spine',pivot,up)
  const chest=bone('Spine1','Chest',spine,up)
  const neck=bone('Neck','Neck',chest)
  const mid=span?bone('NeckMid',null,neck,up):null
  const head=bone('Head','Head',mid??neck,up,up)
  if(mid) mid.offset=head.offset=mul(up,span/2)
  for(const s of ['Left','Right']){
    const arm=bone(s+'Arm',s+'UpperArm',chest)
    const elbow=bone(s+'ForeArm',s+'Forearm',arm,down)
    bone(s+'Hand',s+'Hand',elbow,down,down)
  }
  for(const s of ['Left','Right']){
    const hip=bone(s+'UpLeg',s+'Thigh',root)
    const knee=bone(s+'Leg',s+'Shin',hip,down)
    const ankle=bone(s+'Foot',s+'Foot',knee,down)
    bone(s+'ToeBase',s+'Toes',ankle,front,front)
  }

  for(const [t,j] of samples.entries()){
    const half=span?Math.acos(clamp(dist(j.Neck,j.Head)/span)):0
    for(const n of nodes){
      const parent=n.parent?.world??identity
      let local=identity
      if(n===root || n===chest){
        const world=body(j,n===root,t)
        local=compose(inv(parent),world)
        // Sibling vectors must form the same rigid fan throughout the take.
        for(const child of n.children){
          const offset=rotate(inv(world),sub(j[child.key],j[n.key]))
          if(child!==pivot && child!==neck && len(offset)<tolerance)
            throw RangeError(`frame ${t} ${n.key}->${child.key}: collapsed offset`)
          if(!t) child.offset=offset
          const drift=dist(child.offset,offset)
          if(drift>tolerance)
            throw RangeError(`frame ${t} ${n.key}->${child.key}: non-rigid offset, drift ${drift} m`)
        }
      }else if(n===mid){
        local=bend(-2*half)
      }else if(n===head){
        local=bend(half)
      }else if(n.children.length){
        const child=n.children[0], target=child===mid?head:child
        const direction=sub(j[target.key],j[n.key]), d=len(direction)
        if(child!==mid){
          if(d<tolerance) throw RangeError(`frame ${t} ${n.key}->${child.key}: collapsed offset`)
          if(!t) child.offset=mul(child.axis,d)
          const reference=len(child.offset)
          if(Math.abs(d-reference)>tolerance)
            throw RangeError(`frame ${t} ${n.key}->${child.key}: length ${d} m, expected ${reference} m`)
        }
        n.previous=aim(n.previous,child.axis,rotate(inv(parent),direction))
        local=child===mid?compose(n.previous,bend(half)):n.previous
      }
      n.keys.push(normalize(local))
      n.world=normalize(compose(parent,local))
    }
  }
  return nodes
}

/** World-space actor joint maps in metres, one per frame. No reference key is prepended. */
export function exportBVH(samples,{fps=30,metersPerUnit=1,strict=false}={}){
  validate(samples,fps,metersPerUnit)
  if(typeof strict!=='boolean') throw TypeError('strict: expected a boolean')
  const nodes=skeleton(samples,neckSpan(samples,strict))
  const position=v=>v.map(x=>metersPerUnit<=1?fmt(x/metersPerUnit):Number((x/metersPerUnit).toPrecision(13))).join(' ')
  const lines=['HIERARCHY']
  function emit(n,indent){
    const {channels,angles}=curve(n.keys)
    n.angles=angles
    n.keys=null
    const prefix=n.parent?'JOINT':'ROOT', tab=indent+'\t'
    const count=n.parent?'3':'6 Xposition Yposition Zposition'
    lines.push(indent+prefix+' '+n.name,indent+'{',tab+'OFFSET '+position(n.offset),tab+'CHANNELS '+count+' '+channels)
    for(const child of n.children) emit(child,tab)
    if(n.tip) lines.push(tab+'End Site',tab+'{',tab+'\tOFFSET '+position(mul(n.tip,len(n.offset)*.3)),tab+'}')
    lines.push(indent+'}')
  }
  emit(nodes[0],'')
  lines.push('MOTION','Frames: '+samples.length,'Frame Time: '+1/fps)
  for(const [t,j] of samples.entries())
    lines.push(position(j.Pelvis)+' '+nodes.map(n=>n.angles[t].map(fmt).join(' ')).join(' '))
  return lines.join('\n')+'\n'
}
