import type {Instructions,Action} from './instructions.js'
import type {XZ} from './model.js'
import {dist} from './geometry.js'
import type {Op} from './session.js'

/** Check a text planner's proposed new road endpoints in world units, before
 * showing a candidate. Never snap a measured point, redraw or imported line.
 * Width accounts for the footprint of the road, not a particular avatar. */
export function checkEntrances(ops:Op[],span:number){
  const resize=ops.find(op=>op.op==='terrain'&&op.values.span!==undefined)
  const half=(resize?.op==='terrain'?resize.values.span??span:span)/2
  for(const op of ops){
    if(op.op!=='insert')continue
    const b=op.node.body
    if(b.kind!=='path'||b.use!=='road'||b.width===undefined)continue
    for(const [x,z] of [b.points[0],b.points[b.points.length-1]]){
      if(Math.max(Math.abs(x),Math.abs(z))+b.width/2>half+1e-6)
        throw Error('「'+op.node.name+'」端点的路面伸出了地图。请用中文方位写路的起终点，给路宽留空间。多条路连接相同两地时用一个 connections。')
    }
  }
}

type Line=Extract<Action,{action:'path'}>
export type SimplePlan=Omit<Instructions,'actions'>&{
  actions:Exclude<Action,{action:'connections'|'parallel'|'straight'}>[]
  crossings:ReadonlySet<number>
}

/** A single compass bearing specifies travel, the orthogonal one locates
 * the strip. Centre its width in the requested half of the ground plane. */
function straight(item:Extract<Action,{action:'straight'}>,span:number):Line{
  const {name,width,from,side,surface,gradePercent}=item
  const vertical=from==='北'||from==='南'
  if(side!=='中心'&&vertical===(side==='北'||side==='南'))
    throw Error('道路所在的一侧应与行进方向垂直。南北走向选东西侧，东西走向选南北侧。')
  if(width>=span||side!=='中心'&&width>span/2)
    throw Error('直路在指定区域放不下，请缩窄路面或扩大地图。')
  const margin=50*width/span
  const start=from==='北'||from==='西'?margin:100-margin
  const center=side==='中心'?50:side==='西'||side==='北'?25:75
  const point=(along:number):XZ=>vertical?[center,along]:[along,center]
  return {action:'path',use:'road',name,width,surface,gradePercent,points:[point(start),point(100-start)]}
}

/** Shared endpoints and spacing belong to a single authoring intent. Resolve
 * them before assigning IDs. Each resulting path remains editable on its own. */
export function expandRoutes(plan:Instructions,span:number,hasInk:boolean):SimplePlan{
  const actions:SimplePlan['actions']=[]
  const crossings=new Set<number>()
  for(const item of plan.actions){
    if(item.action==='straight'){
      if(hasInk)throw Error('请沿已有笔迹画路，或清除笔迹后再铺直路。')
      // This is an explicit full crossing. Never move it to the opposite
      // half or quietly shorten it to clear an obstacle.
      crossings.add(actions.length)
      actions.push(straight(item,span))
      continue
    }
    if(item.action!=='connections'&&item.action!=='parallel'){
      actions.push(item)
      continue
    }
    if(hasInk)throw Error('一条笔迹只能对应一条路径。')
    const {name,width,surface,gradePercent}=item
    const insert=(points:Line['points'],index:number)=>{
      actions.push({action:'path',name:name+' '+(index+1),use:'road',width,surface,gradePercent,points})
    }
    if(item.action==='connections'){
      for(const [i,via] of item.via.entries())insert([item.from,via,item.to],i)
    }else{
      const {count,axis}=item
      const spacing=item.spacing??span/count
      if(spacing<width||spacing*(count-1)+width>span)
        throw Error('并排的道路无法放下。请缩小路宽，或调整间距和道路数量。')
      // Preserve the start edge of older, undirected instructions. Reversing
      // travel changes endpoint order only, never the order of the roads.
      const vertical=axis==='南北'||axis==='南到北'||axis==='北到南'
      const reverse=axis==='南北'||axis==='南到北'||axis==='东到西'
      const edge=50*width/span
      const [start,end]=reverse?[100-edge,edge]:[edge,100-edge]
      for(let i=0;i<count;i++){
        const v=50+100*(i-(count-1)/2)*spacing/span
        insert(vertical?[[v,start],[v,end]]:[[start,v],[end,v]],i)
      }
    }
  }
  if(actions.length>128)throw Error('路径展开后操作过多，请分两次制作。')
  return {...plan,actions,crossings}
}

/** Reject coincident road runs within a generated proposal. Different uses,
 * alternate elevations and intersections are legitimate and remain distinct. */
export function roadAudit(){
  const runs=new Set<string>()
  return (path:Line,points:XZ[])=>{
    if(path.use!=='road')return
    const ordered=points.filter((p,i)=>!i||dist(points[i-1],p)>1e-5)
    for(let i=1;i+1<ordered.length;i++){
      const [a,b,c]=ordered.slice(i-1,i+2)
      const x=b[0]-a[0],z=b[1]-a[1],u=c[0]-b[0],v=c[1]-b[1]
      if(x*u+z*v<0&&Math.abs(x*v-z*u)<1e-8*Math.hypot(x,z)*Math.hypot(u,v))
        throw Error('道路在同一直线上折返了。请按前进方向排列控制点，环路需围出面积。')
    }
    const key=(p:XZ[])=>JSON.stringify([path.height??0,p])
    if(runs.has(key(ordered))||runs.has(key([...ordered].reverse())))
      throw Error('多条道路完全重合。请选「并排铺路」或「同起点和终点」，再说说每条路经过哪里。')
    runs.add(key(ordered))
  }
}
