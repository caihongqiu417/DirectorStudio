// 世界坐标，米。仅由本模块构造绑定姿势和低模，输入只需 takes 的关节位置。
import { add, sub, mul, dot, norm, cross } from '../contact.mjs'
export { measureSkin } from './distance.mjs'

const sides=['Left','Right']
const X=[1,0,0], Y=[0,1,0], Z=[0,0,1], down=[0,-1,0], back=[0,0,-1]
function unit(d) {
  const n=norm(d)
  if (!(n>1e-9)) throw new RangeError('skin: degenerate bone')
  return mul(d,1/n)
}

// 用身体坐标系的向下轴作四肢的中立方向。最短弧旋转避免前伸时叉积换向。
function limb(p,q,up,reference,length) {
  const axis=sub(q,p), d=unit(axis), from=mul(up,-1)
  const k=cross(from,d), c=dot(from,d)
  const x=c < -0.99999999 ? reference :
    add(add(mul(reference,c),cross(k,reference)),mul(k,dot(k,reference)/(1+c)))
  return [p,x,cross(d,x),mul(axis,1/length)]
}

function pose(j) {
  function point(name) {
    const v=j?.[name]
    if (!Array.isArray(v) || v.length!==3 || !v.every(Number.isFinite)) throw new TypeError('skin: missing or invalid '+name)
    return v
  }
  const pelvis=point('Pelvis'), chest=point('Chest'), neck=point('Neck'), head=point('Head')
  const up=unit(sub(chest,pelvis))
  const front=unit(cross(sub(point('LeftUpperArm'),point('RightUpperArm')),up))
  const left=cross(up,front)
  const bones={
    spine:[pelvis,left,mul(front,-1),mul(sub(chest,pelvis),1/.39)],
    chest:[chest,left,mul(front,-1),mul(sub(neck,chest),1/.16)],
    head:[head,left,mul(front,-1),unit(sub(head,neck))]
  }
  for (const side of sides) {
    const [shoulder,elbow,palm,hip,knee,foot,toes]=['UpperArm','Forearm','Hand','Thigh','Shin','Foot','Toes']
      .map(key=>point(side+key))
    bones[side+'UpperArm']=limb(shoulder,elbow,up,front,.34)
    const lower=bones[side+'Forearm']=limb(elbow,palm,up,front,.34)
    bones[side+'Hand']=[palm,lower[1],lower[2],unit(lower[3])]
    bones[side+'Thigh']=limb(hip,knee,up,left,.42)
    bones[side+'Shin']=limb(knee,foot,up,left,.42)
    const toe=unit(sub(toes,foot)), width=unit(cross(Y,toe))
    bones[side+'Foot']=[foot,width,cross(toe,width),mul(sub(toes,foot),1/.137)]
  }
  return bones
}

function transform([p,x,y,z],a,b,c) {
  return [0,1,2].map(i=>p[i]+a*x[i]+b*y[i]+c*z[i])
}

// 绑定帧的三轴正交。每个影响只存一次 B^-1 v，播放时按权重合成 G(t) B^-1 v。
function bind() {
  const bones={spine:[[0,.93,0],X,back,Y],chest:[[0,1.32,0],X,back,Y],head:[[0,1.63,0],X,back,Y]}
  const weights=[], triangles=[], materials=[]
  function face(a,b,c,material) {
    triangles.push(Object.freeze([a,b,c]))
    materials.push(material)
  }
  function vertex(v,influences) {
    weights.push(influences.map(([name,w])=>{
      const [p,x,y,z]=bones[name], d=sub(v,p)
      return [name,w,dot(d,x),dot(d,y),dot(d,z)]
    }))
  }
  // 截面参数为轴向位置、两个半径、至此截面的材质、次骨权重、两项横向偏移（米）。
  function shell(n,base,rings) {
    const start=weights.length
    for (const [j,[h,rx,ry,material,blend,dx=0,dy=0]] of rings.entries()) {
      const influences=blend ? [[blend[2]??base,1-blend[1]],blend].filter(([,w])=>w>0) : [[base,1]]
      const at=weights.length
      for (let k=0;k<n;k++) {
        const angle=2*Math.PI*k/n
        vertex(transform(bones[base],dx+rx*Math.cos(angle),dy+ry*Math.sin(angle),h),influences)
        if (!j) continue
        const a=at+k,b=at+(k+1)%n
        const m=typeof material==='function'?material(k):material
        face(a-n,b-n,b,m)
        face(a-n,b,a,m)
      }
    }
    const end=weights.length-n
    for (let k=1;k<n-1;k++) {
      face(start,start+k+1,start+k,rings[0][3])
      face(end,end+k,end+k+1,rings.at(-1)[3])
    }
  }
  shell(12,'spine',[
    [-.097,.148,.097,'torso'],[-.021,.175,.125,'torso'],[.115,.145,.10,'torso'],
    [.283,.174,.128,'torso',['chest',.25]],[.403,.194,.134,'torso',['chest',.78]],
    [.472,.199,.101,'torso',['chest',1]],[.51,.089,.067,'torso',['chest',1]]
  ])
  shell(8,'chest',[[.10,.058,.057,'neck'],[.205,.054,.052,'neck',['head',.6]]])
  const fringe=k=>k<6?'hair':'face'
  shell(12,'head',[
    [-.11,.048,.069,'face',null,0,-.024],[-.057,.085,.102,fringe,null,0,-.01],
    [.009,.098,.117,fringe],[.062,.095,.109,fringe],[.10,.079,.091,'hair'],[.126,.042,.051,'hair']
  ])
  for (const s of sides) {
    const side=s==='Left'?1:-1, sx=side*.19, hx=side*.104
    const upper=s+'UpperArm', lower=s+'Forearm', hand=s+'Hand'
    const thigh=s+'Thigh', shin=s+'Shin', foot=s+'Foot'
    const armAt=y=>[[sx,y,0],Z,[-1,0,0],down]
    bones[upper]=armAt(1.39)
    bones[lower]=armAt(1.05)
    bones[hand]=armAt(.71)
    bones[thigh]=[[hx,.92,0],X,back,down]
    bones[shin]=[[hx,.5,0],X,back,down]
    bones[foot]=[[hx,.08,0],X,Y,Z]
    const sleeve=s+'Sleeve', cuff=s+'Cuff', glove=s+'Palm', leg=s+'Leg', shoe=s+'Boot'
    shell(8,upper,[
      [-.049,.039,.037,sleeve,['chest',.5]],[.014,.067,.064,sleeve,['chest',.18]],
      [.17,.057,.054,sleeve],[.272,.05,.049,sleeve,[lower,.06]],[.34,.058,.058,sleeve,[lower,.5]],
      [.41,.052,.049,sleeve,[lower,.94]],[.541,.041,.04,sleeve,[lower,1]],
      [.568,.045,.044,cuff,[lower,1]],[.623,.041,.04,cuff,[lower,1]],
      [.631,.031,.029,cuff,[lower,1]],[.658,.04,.025,glove,[hand,.65,lower]],
      [.692,.046,.023,glove,[hand,1]],[.72,.041,.019,glove,[hand,1]]
    ])
    for (let i=0;i<4;i++) {
      const length=[.083,.099,.11,.104][i], center=(i-1.5)*.020, m=s+'Fingers'
      shell(6,hand,[
        [.036,.010,.012,m,null,center,0],[length*.72,.009,.01,m,null,center,side*.005],
        [length,.006,.006,m,null,center*.98,side*.019]
      ])
    }
    const thumb=s+'Thumb'
    shell(6,hand,[[-.016,.013,.013,thumb,null,.03,side*.007],
      [.018,.013,.013,thumb,null,.052,side*.025],[.05,.009,.009,thumb,null,.055,side*.042]])
    shell(8,thigh,[
      [-.008,.079,.088,leg,['spine',.42]],[.111,.085,.083,leg],[.34,.06,.067,leg,[shin,.06]],
      [.42,.058,.066,leg,[shin,.5]],[.53,.063,.071,leg,[shin,1]],[.76,.042,.047,leg,[shin,1]],
      [.849,.04,.045,shoe,[shin,1]]
    ])
    shell(8,foot,[[-.059,.045,.057,shoe,null,0,-.015],[0,.064,.068,shoe,null,0,-.012],
      [.068,.065,.050,shoe,null,0,-.021],[.137,.065,.041,shoe,null,0,-.022],
      [.181,.046,.027,shoe,null,0,-.029]])
  }
  return {weights,triangles:Object.freeze(triangles),materials:Object.freeze(materials)}
}

const rig=bind()
// 可选的手套背面系点。取掌骨前 12 mm 那圈的背侧顶点，
// 用相邻两段截面斜率的外法向角平分线把绳轴推出管半径和装配间隙。
export function glovePin(actor,hand,radius,clearance=.0001) {
  if (!['LeftHand','RightHand'].includes(hand) ||
      ![radius,clearance].every(v=>Number.isFinite(v) && v>=0)) throw new RangeError('skin: invalid glove pin')
  const side=hand==='LeftHand'?-1:1
  const angle=(Math.atan2(.002,.034)+Math.atan2(.004,.028))/2
  const offset=radius+clearance
  return transform(pose(actor?.joints)[hand],0,side*(.023+offset*Math.cos(angle)),.012+offset*Math.sin(angle))
}

export function skinActor(actor) {
  const bones=pose(actor?.joints)
  const vertices=rig.weights.map(influences=>{
    const out=[0,0,0]
    for (const [name,w,a,b,c] of influences) {
      const [p,x,y,z]=bones[name]
      for (let i=0;i<3;i++) out[i]+=w*(p[i]+x[i]*a+y[i]*b+z[i]*c)
    }
    return out
  })
  return {vertices,triangles:rig.triangles,materials:rig.materials}
}
