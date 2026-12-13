// Readers for the CMU Acclaim skeleton and the two BVH layouts in the studio.
// Keep the native right-handed space. No Unity Z reflection here.
import {add,mul,rotate,compose,axisAngle,inv} from './math.mjs'

const axes = {x:[1,0,0],y:[0,1,0],z:[0,0,1]}
const angle = (a,d) => axisAngle(axes[a],d*Math.PI/180)
const xyz = ([x,y,z]) => compose(angle('z',z),compose(angle('y',y),angle('x',x)))
const names = {
  root:'Pelvis',upperback:'Spine',thorax:'Chest',lowerneck:'Neck',head:'Head',
  hips:'Pelvis',spine:'Spine',spine1:'Chest',neck:'Neck'
}
for(const s of ['Left','Right']) {
  const prefix=s[0].toLowerCase()
  for(const [name,cmu,baked] of [
    ['Thigh','femur','UpLeg'],['Shin','tibia','Leg'],['Foot','foot','Foot'],['Toes','toes','ToeBase'],
    ['UpperArm','humerus','Arm'],['Forearm','radius','ForeArm'],['Hand','hand','Hand']
  ]) {
    names[prefix+cmu]=names[(s+baked).toLowerCase()]=s+name
  }
}

function sampled(frames,hz,fps,compute) {
  const stride=Math.round(hz/fps)
  if (!(fps>0 && stride>=1 && Math.abs(stride*fps-hz)<0.05)) throw Error('Use an integer rate divisor')
  const samples=[]
  for (let i=0;i<frames.length;i+=stride) {
    const joints=compute(frames[i])
    if(Object.values(joints).some(p=>!p.every(Number.isFinite))) throw Error('Invalid pose '+i)
    samples.push(joints)
  }
  return {samples,fps,hz,stride,sourceFrames:frames.length}
}

export function readAcclaim(asf,amc,fps=30,hz=120) {
  if(!/order\s+TX TY TZ RX RY RZ/.test(asf)||!amc.includes(':DEGREES')) throw Error('Expected CMU degrees, XYZ')
  const scale=.0254 / Number(asf.match(/:units[\s\S]*?length\s+(\S+)/)[1])
  const [data,tree]=asf.split(':bonedata')[1].split(':hierarchy')
  const defs=new Map(), links=[]
  for(const match of data.matchAll(/\bbegin\s+([\s\S]*?)\bend\b/g)){
    const fields=Object.fromEntries(match[1].trim().split('\n').map(l=>{
      const [k,...v]=l.trim().split(/\s+/)
      return [k,v]
    }))
    if(fields.axis[3]!=='XYZ') throw Error('Unsupported Acclaim axis order')
    defs.set(fields.name[0],{
      delta:mul(fields.direction.map(Number),+fields.length[0]*scale),
      basis:xyz(fields.axis.map(Number)), dof:fields.dof??[]
    })
  }
  for(const line of tree.trim().split('\n')){
    const [parent,...children]=line.trim().split(/\s+/)
    for(const child of children) links.push([parent,child,defs.get(child)])
  }
  const frames=amc.trim().split(/^\s*\d+\s*$/m).slice(1)
  return sampled(frames,hz,fps,block=>{
    const rows=Object.fromEntries(block.trim().split('\n').map(l=>{
      const [k,...v]=l.trim().split(/\s+/)
      return [k,v.map(Number)]
    }))
    const ends={root:mul(rows.root,scale)}, rotations={root:xyz(rows.root.slice(3))}
    const joints={Pelvis:ends.root}
    for(const [parent,key,b] of links){
      const angles={x:0,y:0,z:0}
      b.dof.forEach((d,i)=>{angles[d[1]]=rows[key][i]})
      const local=compose(b.basis,compose(xyz([angles.x,angles.y,angles.z]),inv(b.basis)))
      rotations[key]=compose(rotations[parent],local)
      ends[key]=add(ends[parent],rotate(rotations[key],b.delta))
      // ASF names describe a segment. Its joint lies at the parent's tip.
      if(names[key]) joints[names[key]]=ends[parent]
    }
    return joints
  })
}

export function readBVH(text,fps=30,scale=.0254/.45){
  const [rig,motion]=text.split(/\bMOTION\b/)
  const nodes=[], stack=[]
  let key, cursor=0
  for(const line of rig.split('\n')){
    const [cmd,...args]=line.trim().split(/\s+/)
    if(['ROOT','JOINT','End'].includes(cmd)) key=args.join(' ').toLowerCase()
    if(cmd==='{'){
      stack.push({key,parent:stack.at(-1)?.index,index:nodes.length,channels:[]})
      nodes.push(stack.at(-1))
    }
    if(cmd==='}') stack.pop()
    if(cmd==='OFFSET') stack.at(-1).offset=mul(args.map(Number),scale)
    if(cmd==='CHANNELS'){
      const channels=args.slice(1).map(c=>c.toLowerCase())
      Object.assign(stack.at(-1),{channels,start:cursor})
      cursor+=channels.length
    }
  }
  const [count,timing,...frames]=motion.trim().split('\n')
  if(frames.length!==+count.split(':')[1]) throw Error('BVH frame count')
  return sampled(frames,1/Number(timing.split(':')[1]),fps,line=>{
    const v=line.trim().split(/\s+/).map(Number)
    if(v.length!==cursor) throw Error('BVH channel count')
    const q=[],p=[],joints={}
    for(const {key,index:i,parent,offset,channels,start} of nodes) {
      let local=[0,0,0,1], delta=offset
      channels.forEach((ch,k)=>{
        if(ch.endsWith('position')) delta=add(delta,mul(axes[ch[0]],v[start+k]*scale))
        else local=compose(local,angle(ch[0],v[start+k]))
      })
      q[i]=parent==null?local:compose(q[parent],local)
      p[i]=parent==null?delta:add(p[parent],rotate(q[parent],delta))
      if(names[key]) joints[names[key]]=p[i]
    }
    return joints
  })
}
