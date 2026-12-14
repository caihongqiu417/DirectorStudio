// 世界空间，米，Y 向上。只输出可撤销的骨架预览。每帧独立，可任意方向定位。
const add = (a,b) => a.map((x,i)=>x+b[i])
const sub = (a,b) => a.map((x,i)=>x-b[i])
const mul = (v,k) => v.map(x=>x*k)
const dot = (a,b) => a.reduce((s,x,i)=>s+x*b[i],0)
const cross = ([a,b,c],[x,y,z]) => [b*z-c*y,c*x-a*z,a*y-b*x]
const length = v => Math.hypot(...v)
const dist = (p,q) => length(sub(p,q))
const mix = (p,q,w) => add(p,mul(sub(q,p),w))
const clamp = (x,a,b) => Math.min(b,Math.max(a,x))
const ease = x => x*x*(3-2*x)
const deg = 180/Math.PI
const id = [0,0,0,1]
function check(pass,msg) { if (!pass) throw Error(msg) }
function vec(v,n=3) {
  check(Array.isArray(v) && v.length===n && [...v].every(Number.isFinite),'骨点或旋转缺失')
  return v
}
function unit(v) {
  const l=length(v)
  check(l>1e-10,'缺少稳定方向')
  return mul(v,1/l)
}
function turn(a,b) {
  const u=unit(a), v=unit(b)
  check(dot(u,v)>-0.999999,'方向翻转，需要显式弯曲方向')
  return unit([...cross(u,v),1+dot(u,v)])
}
export function composeWorld(a,b) {
  const u=a.slice(0,3), v=b.slice(0,3)
  return [...add(add(mul(u,b[3]),mul(v,a[3])),cross(u,v)),a[3]*b[3]-dot(u,v)]
}
export function rotate(q,p) {
  const a=q.slice(0,3), s=mul(cross(a,p),2)
  return add(add(p,mul(s,q[3])),cross(a,s))
}
function rotationBetween(a,b) {
  check(Math.abs(length(vec(a,4))-1)<1e-4 && Math.abs(length(vec(b,4))-1)<1e-4,'手的旋转未归一')
  return unit(composeWorld(mul(b,dot(a,b)<0?-1:1),[-a[0],-a[1],-a[2],a[3]]))
}
const degrees = q => 2*Math.acos(clamp(Math.abs(q[3]),0,1))*deg

// 在两球交圆上取最贴近原关节的点。拒绝过伸或不稳定的翻肘。
function hinge(root,current,end,a,b) {
  const d=dist(root,end)
  check(d>Math.abs(a-b)+1e-8 && d<a+b-1e-8,'目标超出可达范围')
  const axis=unit(sub(end,root))
  const x=(d*d+a*a-b*b)/(2*d)
  const tangent=sub(current,root)
  const pole=unit(sub(tangent,mul(axis,dot(axis,tangent))))
  return add(add(root,mul(axis,x)),mul(pole,Math.sqrt(Math.max(0,a*a-x*x))))
}

function chain({joints},s,hand) {
  const parts=hand?['Shoulder','UpperArm','Forearm','Hand']:['Thigh','Shin','Foot','Toes']
  return parts.map(k=>vec(joints?.[s+k]))
}

// 原片稳定区间只提供运动学证据，不替代鞋底接触、材质或受力。
function stances(samples,s,fps) {
  const a=samples.map(x=>chain(x,s,false).slice(2))
  const floor=[0,1].map(j=>a.reduce((m,r)=>Math.min(m,r[j][1]),Infinity))
  const eligible=a.map(r=>r.every((v,j)=>v[1]-floor[j]<=.001))
  const spans=[]
  for (let i=0;i<a.length;i++) {
    if (!eligible[i]) continue
    const first=i
    while(i+1<a.length && eligible[i+1] &&
        a[i].every((v,j)=>dist(v,a[i+1][j])*fps<=.012)) i++
    // 对称检验，慢滑超过一毫米也不算站定。
    const run=a.slice(first,i+1)
    if (i-first>=2 && run.every(r=>r.every((v,j)=>
      dist(v,run[0][j])<=.001 && dist(v,run.at(-1)[j])<=.001))) spans.push([first,i])
  }
  return spans
}
const distanceTo = (t,[a,b]) => Math.max(0,a-t,t-b)
function weight(t,spans,fade) {
  // 两端都在过渡时不要突然换到较近的端点，按剩余自由度合成。
  return 1-spans.reduce((free,span)=>free*ease(Math.min(1,distanceTo(t,span)/fade)),1)
}

function solveHand(before,current,s,side,w,anchor) {
  const [root,upper,elbow,wrist]=chain(current,s,true)
  const from=current.hands[side], to=before.hands[side]
  const q=unit(mix(id,rotationBetween(from.rotation,to.rotation),w))
  const palm=mix(from.palm,anchor??to.palm,w)
  const end=sub(palm,rotate(q,sub(from.palm,wrist)))
  // 几乎伸直的手臂保留原弯曲度，把距离差通过小幅转动肩带消化。
  const shoulder=hinge(root,upper,end,dist(root,upper),dist(upper,wrist))
  const swivel=turn(sub(upper,root),sub(shoulder,root))
  const swing=turn(sub(wrist,upper),sub(end,shoulder))
  check(degrees(swivel)<=6 && degrees(swing)<=8 && degrees(q)<=8,'肩、臂或手修正幅度超限')
  const move=v=>add(end,rotate(q,sub(v,wrist)))
  const joints={ [s+'UpperArm']:shoulder,[s+'Forearm']:add(shoulder,rotate(swing,sub(elbow,upper))),[s+'Hand']:end }
  const rotations={ [s+'Shoulder']:swivel,[s+'UpperArm']:swing,[s+'Forearm']:swing,[s+'Hand']:q }
  for (const [key,point] of Object.entries(current.joints)) {
    if (key.startsWith(s) && /^(Thumb|Index|Middle|Ring|Little)\d+$/.test(key.slice(s.length))) {
      joints[key]=move(vec(point))
      rotations[key]=q
    }
  }
  const fingers=Object.fromEntries(Object.entries(from.fingers??{}).map(([k,v])=>[k,v.map(p=>move(vec(p)))]))
  const hand={...from,palm:move(from.palm),wrist:end,rotation:composeWorld(q,from.rotation),fingers}
  if (from.pads) hand.pads=from.pads.map(p=>move(vec(p)))
  return {joints,rotations,hand,shoulderDeg:degrees(swivel),elbowTravel:dist(elbow,joints[s+'Forearm'])}
}

function solveFoot(before,current,s,w) {
  const [hip,knee,foot,toes]=chain(current,s,false)
  const [,,referenceFoot,referenceToes]=chain(before,s,false)
  const end=mix(foot,referenceFoot,w)
  const toe=add(end,mul(unit(mix(sub(toes,foot),sub(referenceToes,referenceFoot),w)),dist(foot,toes)))
  const joint=hinge(hip,knee,end,dist(hip,knee),dist(knee,foot))
  const a=turn(sub(knee,hip),sub(joint,hip)), b=turn(sub(foot,knee),sub(end,joint))
  const q=turn(sub(toes,foot),sub(toe,end))
  check(Math.max(degrees(a),degrees(b),degrees(q))<=8,'腿或脚修正幅度超限')
  return {joints:{[s+'Shin']:joint,[s+'Foot']:end,[s+'Toes']:toe},
    rotations:{[s+'Thigh']:a,[s+'Shin']:b,[s+'Foot']:q,[s+'Toes']:q}}
}

function collect(clip,actor) {
  check(Array.isArray(clip.frames) && clip.frames.length===clip.duration,'帧数不一致')
  return Array.from(clip.frames,(f,t)=>{
    check(f?.tick===t,'缺帧或顺序错误')
    const rows=f.actors.filter(a=>a.id===actor)
    check(rows.length===1,'演员不唯一或缺失')
    return rows[0]
  })
}

export function planSupport({reference,edited,actor,interval,mode,side,anchor,fade}) {
  check(typeof actor==='string' && actor.length>0,'缺少演员')
  check(['hand','foot','follow'].includes(mode) && ['left','right'].includes(side),'控制模式或侧别无效')
  check([reference.copy,edited.copy].every(x=>typeof x==='string' && /^[0-9a-f]{64}$/.test(x)),'缺少来源摘要')
  const {fps,duration}=reference
  check(Number.isFinite(fps) && fps>0 && fps===edited.fps && duration===edited.duration,'时间轴不一致')
  const [start,end]=interval
  check(interval.length===2 && Number.isInteger(start) && Number.isInteger(end) && start>=0 && end>=start && end<duration,'区间超出时间轴')
  fade??=Math.max(2,Math.round(fps/(mode==='foot'?3:6)))
  check(Number.isInteger(fade) && fade>=1,'无效过渡帧数')
  if (anchor!==undefined) check(mode==='hand' && vec(anchor),'固定掌心只用于指定手')
  const s=side==='left'?'Left':'Right', hand=mode!=='foot'
  const a=collect(reference,actor), b=collect(edited,actor)
  const point=x=>hand?vec(x.hands?.[side]?.palm):vec(x.joints?.[s+'Foot'])
  const spans=hand?[[start,end]]:stances(a,s,fps).map(([i,j])=>[Math.max(i,start),Math.min(j,end)]).filter(([i,j])=>i<=j)
  const issues=[]
  if (!spans.length) issues.push({reason:'区间内无可确认的落定阶段'})
  const frames=b.map((x,tick)=>{
    const y=a[tick], original=point(y), actual=point(x)
    const w=mode==='follow'?0:weight(tick,spans,fade)
    const target=mix(actual,anchor??original,w)
    const row={tick,weight:w,original,actual,target,solved:actual,patch:null}
    if (!w) return row
    const u=chain(x,s,hand),v=chain(y,s,hand)
    for (let j=1;j<4;j++) check(Math.abs(dist(u[j-1],u[j])-dist(v[j-1],v[j]))<.00005,'两段骨长不同')
    if(hand) for(const h of [x,y]) check(dist(h.joints[s+'Hand'],vec(h.hands[side].wrist))<.00001,'手腕与骨架不一致')
    if (dist(actual,target)<1e-6 && (hand?
       degrees(rotationBetween(x.hands[side].rotation,y.hands[side].rotation))<.0001:dist(u[3],v[3])<1e-6)) return row
    try {
      check(dist(actual,target)<=.03,'目标修正超过三厘米')
      const patch=hand?solveHand(y,x,s,side,w,anchor):solveFoot(y,x,s,w)
      const solved=hand?patch.hand.palm:patch.joints[s+'Foot']
      check(dist(target,solved)<1e-6,'目标残差超限')
      return {...row,solved,patch}
    } catch (error) {
      issues.push({tick,reason:error.message})
      return row
    }
  })
  return {schema:'cine/support-preview@1',reference:reference.copy,copy:edited.copy,fps,duration,actor,mode,side,
    interval:[start,end],anchor:anchor??null,fade,spans,issues,previewOnly:true,frames}
}

// 输入须由宿主从已核实的只读快照提供。重算整个候选，拒绝只改标签、时窗、方向或解算点。
export function confirmPreview(input,plan,consent) {
  const fresh=planSupport(input)
  check(consent==='preview' && !fresh.issues.length && JSON.stringify(plan)===JSON.stringify(fresh),'只允许确认完整且匹配的预览')
  const frames=structuredClone(input.edited.frames)
  for (const {tick,patch} of fresh.frames) {
    if (!patch) continue
    const actor=frames[tick].actors.find(x=>x.id===fresh.actor)
    Object.assign(actor.joints,patch.joints)
    if (patch.hand) actor.hands[fresh.side]=patch.hand
  }
  return {previewOnly:true,frames}
}
