import {nodeSchema,routeCurve,worldXZ,type Node,type Op,type Provider} from '../sdk/index.js'

/** Keep a compact record of arrangement only. A generated title, new IDs,
 * decoration text or a different action order do not make a new layout. */
export function layout(ops:Op[],span:number){
  const added:Node[]=[]
  for(const op of ops){
    if(op.op==='insert')added.push(nodeSchema.parse(op.node))
    else if(op.op!=='info')return
  }
  if(!added.length)return
  const pct=(v:number)=>Math.round(1000*(v/span+.5))/10
  const positions=added.map(n=>{
    const b=n.body
    const coords=b.kind==='path'?b.points:'area' in b&&b.area?b.area:[[0,0] as [number,number]]
    const points=coords.map(p=>worldXZ(n,p).map(pct))
    const kind=b.kind==='path'?b.use:b.kind
    const attachment=n.anchor?[n.anchor.t,n.anchor.side]:n.rest?'on':undefined
    return {kind,points,yaw:n.rotation[1],attachment}
  })
  const key=positions.map(v=>JSON.stringify(v)).sort().join('|')
  const sketch=positions.slice(0,10).map(({kind,points,yaw})=>[kind,points.filter((_,i)=>
    !i||i===points.length-1||i%Math.ceil(points.length/6)===0),yaw])
  const n=added[0],body=n.body
  let measure=''
  if(added.length===1&&body.kind==='path'){
    const curve=routeCurve(n,body)
    const a=curve.at(0).point,b=curve.at(1).point
    const axis=Math.abs(a[0]-b[0])>Math.abs(a[1]-b[1])?'东西向':'南北向'
    measure=(Math.hypot(b[0]-a[0],b[1]-a[1])<.01?'环形':axis)+' · '+curve.length.toFixed(1)+' 米'
  }
  return {key,sketch,measure}
}
export type Layout=NonNullable<ReturnType<typeof layout>>

/** Add context to the planner alone. The SDK still reads the player's
 * original words, references, locks and intent on every attempt. */
export function explore(provider:Provider,earlier:Layout[]):Provider{
  const brief=[
    '用户要对比不同空间布局。按同一原话从已确认场景重新构思一版，保持指定的对象、数量、尺寸、位置、起终点及所有限制。',
    '只改变没有指定的部分，选择明显不同的位置、朝向、疏密或路线走向。不要把旧方案也做进去。不要改已有物件或全局环境。',
    '已试布局（类型、XZ百分数点列、旋转角），仅供避重 '+JSON.stringify(earlier.map(o=>o.sketch))
  ].join('\n')
  const focus=earlier.at(-1)!.measure
  const direction=focus?'已有路线是'+focus+'。如果两端未指定，选择另一走向的两个相对方位，中途经过中心，起终点在地图相对两侧。points 用中文方位词数组，避免沿边走。':''
  return (task,signal)=>provider({...task,messages:task.messages.map((m,i)=>
    i===1&&m.role==='user'&&typeof m.content==='string'?{...m,content:m.content+'\n'+brief+'\n'+direction}:m)},signal)
}
