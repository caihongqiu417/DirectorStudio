import { blank, Session, navigationSchema, type NewNode, type Op, type World, type XYZ, type XZ, type NavigationInput } from '../../sdk/index.js'

export type Plan = {
  id:string, title:string, story:string, seed:number,
  terrain:Partial<World['terrain']>, sky:Partial<World['sky']>,
  stages:{label:string, nodes:NewNode[]}[], cameras:World['cameras'],
  markers:NonNullable<NavigationInput['markers']>
}

/** Scale in the horizontal plane. Body height and walker stay in metres.
 * Paths and painted contours retain their local control points. Region
 * density is per 100 square metres, so change it with area to keep counts.
 * Only for fresh authoring. Existing projects go through Session ops. */
export function compose(plan:Plan, k=1) {
  if(!Number.isFinite(k)||k<=0)throw Error('比例必须大于零')
  const session=new Session(blank(plan.title,plan.seed,plan.id))
  const xz=([x,z]:XZ):XZ=>[x*k,z*k]
  const xyz=([x,y,z]:XYZ):XYZ=>[x*k,y,z*k]
  function place(n:NewNode):Op{
    if(n.anchor||n.rest)throw Error('编排清单需要独立坐标，挂接和支撑关系请在编排后设置。')
    const b=n.body
    const body=b.kind==='scatter'?{...b,density:(b.density??3)/(k*k),spacing:(b.spacing??1.8)*k}:
      b.kind==='patch'?{...b,fade:(b.fade??1.8)*k}:b
    return {op:'insert',node:{...n,body,position:xyz(n.position??[0,0,0]),scale:xyz(n.scale??[1,1,1])}}
  }
  const init:Op[]=[
    {op:'info',values:{story:plan.story,cameras:plan.cameras.map(({name,view})=>({name,
      view:{...view,eye:xyz(view.eye),target:xyz(view.target),...(view.ortho?{ortho:view.ortho*k}:{})}}))}},
    {op:'terrain',values:{...plan.terrain,span:(plan.terrain.span??120)*k}},
    {op:'sky',values:plan.sky}
  ]
  const steps=plan.stages.map(({label,nodes},i)=>({label,ops:[...(i?[]:init),...nodes.map(place)]}))
  const markers=plan.markers.map(m=>'at'in m?{...m,at:xz(m.at)}:m)
  const navigation=navigationSchema.parse({worldId:plan.id,markers})
  return {session,steps,navigation}
}

/** Propose removing an actual crossing. Keep the confirmed state alive
 * on screen until the host explicitly approves or discards this id. */
export function disconnect(session:Session,id:string) {
  const node=session.world.nodes.find(n=>n.id===id)
  if(node?.body.kind!=='path'||!node.visible)throw Error('需要一条可见路径。')
  return session.propose([{op:'delete',id}],'封闭'+node.name)
}
