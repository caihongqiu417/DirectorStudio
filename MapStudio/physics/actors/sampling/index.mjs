import {add, mul, rotate, compose, axisAngle, inv} from '../math.mjs'
import {acclaim, bvh} from './parse.mjs'

const aliases=new Map(Object.entries({
  root:'Pelvis', hips:'Pelvis', pelvis:'Pelvis', upperback:'Spine', spine:'Spine',
  thorax:'Chest', spine1:'Chest', chest:'Chest', lowerneck:'Neck', neck:'Neck', head:'Head'
}))
for (const side of ['Left','Right']) {
  for (const [part,cmu,baked] of [
    ['Thigh','femur','UpLeg'], ['Shin','tibia','Leg'], ['Foot','foot','Foot'], ['Toes','toes','ToeBase'],
    ['UpperArm','humerus','Arm'], ['Forearm','radius','ForeArm'], ['Hand','hand','Hand']
  ]) {
    for (const name of [side[0]+cmu,side+baked,side+part]) aliases.set(name.toLowerCase(),side+part)
  }
}

const axes=[[1,0,0],[0,1,0],[0,0,1]]
const angle=(axis,deg)=>axisAngle(axes[axis],deg*Math.PI/180)
const xyz=([x,y,z])=>compose(angle(2,z),compose(angle(1,y),angle(0,x)))
const dot4=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]+a[3]*b[3]
function normalized(q, previous) {
  const length=Math.hypot(...q)
  const sign=previous && dot4(q,previous)<0 ? -1 : 1
  return q.map(x=>sign*x/length)
}

function slerp(a,b,t) {
  const d=dot4(a,b), sign=d<0 ? -1 : 1
  const theta=Math.acos(Math.min(1,Math.abs(d)))
  const weight=u=>theta<1e-7 ? u : Math.sin(u*theta)/Math.sin(theta)
  const left=weight(1-t), right=sign*weight(t)
  return normalized(a.map((v,i)=>left*v+right*b[i]))
}

// ASF lists rotations in applied order (column vectors), BVH lists factors
// of the local quaternion product. The ASF axis basis surrounds the motion.
function prepare(nodes) {
  const output=new Set()
  for (const node of nodes) {
    const key=node.name.split(':').at(-1)
    node.label=aliases.get(key)
    if (node.label && output.has(node.label)) {
      // Some project rigs have a separate scene root above the anatomical Hips.
      if (node.label==='Pelvis' && node.parent===0 && nodes[0].label && nodes[0].name.split(':').at(-1)==='root')
        nodes[0].label=undefined
      else throw Error('Ambiguous joint '+node.name+' for '+node.label)
    }
    if (node.label) output.add(node.label)
    if (node.axis) node.basis=xyz(node.axis)
    node.moves=[]
    node.turns=[]
    node.channels.forEach((ch,k)=>{
      const axis='xyz'.indexOf(node.axis ? ch[1] : ch[0])
      const move=node.axis ? ch[0]==='t' : ch.endsWith('position')
      const list=move ? node.moves : node.turns
      list.push([axis,node.start+k])
    })
  }
  if (!output.has('Pelvis')) throw Error('Expected root, Hips or Pelvis')
}

function orientation(node, frame) {
  let q=[0,0,0,1]
  for (const [axis,k] of node.turns) {
    const r=angle(axis,frame[k])
    q=node.basis ? compose(r,q) : compose(q,r)
  }
  return node.basis ? compose(node.basis,compose(q,inv(node.basis))) : q
}

function pose({nodes,frames,scale}, {from,to,alpha}, previous, lastRoot) {
  const a=frames[from], b=frames[to], positions=[], world=[], joints={}, rotations={}
  for (const node of nodes) {
    const {parent,offset,label}=node
    const q=orientation(node,a)
    const local=from===to ? q : slerp(q,orientation(node,b),alpha)
    const delta=offset.slice()
    for (const [axis,k] of node.moves) {
      delta[axis]+=(from===to ? a[k] : a[k]+(b[k]-a[k])*alpha)*scale
    }
    const rotation=parent<0 ? local : compose(world[parent],local)
    const point=parent<0 ? delta : add(positions[parent],rotate(world[parent],delta))
    if (!point.every(Number.isFinite) || !rotation.every(Number.isFinite))
      throw Error('Non-finite transform '+node.name+' at source frames '+from+'..'+to)
    positions.push(point)
    world.push(rotation)
    if (label) {
      joints[label]=point
      rotations[label]=normalized(rotation,previous?.[label])
    }
  }
  const root={position:positions[0].slice(),rotation:normalized(world[0],lastRoot?.rotation)}
  return {joints,rotations,root}
}

function positive(value, name) {
  if (!(Number.isFinite(value) && value>0)) throw RangeError(name+' must be positive and finite')
}

// Snap only round-off at integer boundaries. Never advance a fractional
// cursor by repeated addition, even for rates such as 24000/1001.
const near=(x,y)=>Math.abs(x-y)<=8*Number.EPSILON*Math.max(1,Math.abs(x),Math.abs(y))
const snap=x=>near(x,Math.round(x)) ? Math.round(x) : x

function sample(clip, fps, options) {
  const {nodes,frames,scale,firstNumber,fileHz,hz}=clip
  positive(hz,'hz')
  positive(fps,'fps')
  positive(scale,'scale')
  if (!options || typeof options!=='object' || Array.isArray(options)) throw TypeError('Invalid options')
  const allowed=['startFrame','endFrame','startTime','endTime','includeEnd']
  if (!nodes[0].axis) allowed.push('hz')
  for (const key of Object.keys(options)) if (!allowed.includes(key)) throw Error('Unknown option '+key)
  const {includeEnd=false}=options
  if (typeof includeEnd!=='boolean') throw TypeError('includeEnd must be boolean')
  const sourceFrames=frames.length, stride=hz/fps
  positive(stride,'stride')
  function boundary(name,fallback) {
    const f=options[name+'Frame'], t=options[name+'Time']
    if (f!==undefined && t!==undefined) throw Error('Specify '+name+'Frame or '+name+'Time once')
    const v=t!==undefined ? (Number.isFinite(t) ? t*hz : NaN) : f!==undefined ? f : fallback
    if (!Number.isFinite(v) || v<0 || snap(v)>sourceFrames-1) throw RangeError(name+' outside source range')
    return snap(v)
  }
  const startFrame=boundary('start',0), endFrame=boundary('end',sourceFrames-1)
  if (endFrame<startFrame) throw RangeError('end precedes start')
  // With a short cut late in a clip, subtracting two large source indices
  // loses precision. Compare the nearest tick in the original coordinates.
  const exact=(endFrame-startFrame)/stride, nearest=Math.round(exact)
  const span=nearest>0 && near(startFrame+nearest*stride,endFrame) ? nearest : exact
  const last=includeEnd ? Math.ceil(span) : Math.floor(span)
  if ((last+1)*nodes.length>4_000_000 || !Number.isFinite(endFrame/hz))
    throw RangeError('Invalid duration or more than 4 million joint samples. Trim the clip.')
  prepare(nodes)
  const samples=[], rotations=[], rootMotion=[], mapping=[]
  for (let tick=0;tick<=last;tick++) {
    const sourceFrame=tick>=span ? endFrame : Math.min(endFrame,snap(startFrame+tick*stride))
    const from=Math.floor(sourceFrame), to=Math.ceil(sourceFrame), alpha=sourceFrame-from
    const row={tick,time:tick/fps,sourceTime:sourceFrame/hz,sourceFrame,sourceNumber:firstNumber+sourceFrame,from,to,alpha}
    const frame=pose(clip,row,rotations.at(-1),rootMotion.at(-1))
    samples.push(frame.joints)
    rotations.push(frame.rotations)
    rootMotion.push(frame.root)
    mapping.push(row)
  }
  return {samples,rotations,rootMotion,mapping,fps,hz,fileHz,sourceFrames,stride,startFrame,endFrame,scale}
}

export function readAcclaim(asf, amc, fps=30, hz=120, options={}) {
  return sample(acclaim(asf,amc,hz),fps,options)
}

export function readBVH(text, fps=30, scale=.0254/.45, options={}) {
  positive(scale,'scale')
  const clip=bvh(text,scale)
  if (options?.hz!==undefined) clip.hz=options.hz==='file' ? clip.fileHz : options.hz
  return sample(clip,fps,options)
}
