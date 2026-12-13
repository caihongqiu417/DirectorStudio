import {bounds,clamp,contains,dist,horizontal,interpret,localXZ,mid,outline,worldXZ,
  type Action,type Compiled,type IntentContext,type Op,type View,type XZ} from '../index.js'
import {axes,direction} from './language.js'
import type {Reading} from './types.js'

export type Draft={summary:string,make:()=>Op[],model?:string}
export function plan(site:Compiled,context:IntentContext,summary:string,...actions:Action[]):Draft{
  return {summary,make:()=>interpret(site,{summary,actions},context)}
}
function offset(p:XZ,v:XZ,s:number):XZ{return [p[0]+v[0]*s,p[1]+v[1]*s]}
const projection=(p:XZ,origin:XZ,d:XZ)=>(p[0]-origin[0])*d[0]+(p[1]-origin[1])*d[1]

/** Resolve relative coordinates in metres first. Percentages only appear
 * at the interpreter boundary, never in comparisons or saved transforms. */
export function focus(site:Compiled,ctx:IntentContext,view?:View):XZ{
  const {stroke,hit,ids}=ctx.selection
  if(stroke&&!stroke.surface)return bounds(outline(stroke)).center
  if(hit)return hit
  const n=site.byId.get(ids[0])
  if(n)return site.ground.roads.get(n.id)?.curve.at(.5).point??horizontal(n.position)
  return view?horizontal(view.target):[0,0] // centre of the SDK's square
}

export function looseLayout(site:Compiled,ctx:IntentContext,view:View|undefined,reading:Reading){
  const origin=focus(site,ctx,view),{right,forward}=axes(view),{stroke}=ctx.selection
  const span=site.world.terrain.span
  const pct=([x,z]:XZ):XZ=>[100*(x/span+.5),100*(z/span+.5)]
  const area=stroke?bounds(outline(stroke)):undefined
  // Rank actual dimensions by available room. Retain a low, non-blocking
  // option and only use canopy where its natural height fits the clearing.
  const reach=area?Math.min(area.width,area.depth)/2:clamp(span*.085,2,10)
  const pool=[...site.library.values()].filter(i=>!i.solid&&i.category==='林下'&&i.radius<reach*.45)
    .sort((a,b)=>Math.abs(a.height-reach*.2)-Math.abs(b.height-reach*.2))
  const tree=!stroke&&!reading.preserve.rules.some(r=>/树|高|挡|遮/.test(r))?
    [...site.library.values()].filter(i=>i.category==='树木'&&i.height<=reach&&i.radius<reach*.2)
      .sort((a,b)=>Math.abs(a.height-reach*.75)-Math.abs(b.height-reach*.75))[0]:undefined
  if(!pool.length)return []
  const groups:XZ[][]=[[],[]]
  if(stroke){
    // Sample INSIDE the polygon, including concave shapes with exterior
    // centroids. Choose different distributions from the same valid sites.
    const sites:XZ[]=[]
    const a=area!
    const step=Math.max(.1,Math.max(a.width,a.depth)/30)
    for(let x=a.left+step/2;x<a.right;x+=step)for(let z=a.top+step/2;z<a.bottom;z+=step)
      if(contains(stroke,[x,z]))sites.push([x,z])
    for(const [k,dir] of [right,forward].entries()){
      for(const sign of [-1,1]){
        const at=offset(origin,dir,sign*reach*.5)
        const p=sites.filter(q=>groups[k].every(t=>dist(q,t)>pool[0].radius*2))
          .sort((p,q)=>dist(p,at)-dist(q,at))[0]
        if(p)groups[k].push(p)
      }
    }
  }else {
    // Two flanks with a broad gap vs one receding diagonal group.
    for(const side of [-1,1])for(const depth of [-.25,.25])
      groups[0].push(offset(offset(origin,right,side*reach*.55),forward,reach*depth))
    for(const t of [-.6,0,.6])groups[1].push(offset(offset(origin,right,reach*(.5+t*.4)),forward,t*reach))
  }
  reading.missing.push('摆什么、摆多少')
  reading.assumptions.push('先用植物填空，每株都能单独选中或换掉。')
  if(!stroke&&!ctx.selection.hit&&!ctx.selection.ids.length)reading.assumptions.push(view?'从镜头对准的位置开始。':'从地图中心开始。')
  // A hit would collapse every distinct point onto the same pivot. Input
  // scope stays in the final audit, including actual post-layout positions.
  const context={...ctx,selection:{ids:[]}}
  return groups.flatMap((points,k)=>{
    if(!points.length)return []
    const actions:Action[]=points.map((p,i)=>{
      const item=tree&&!k&&i%2?tree:pool[(tree&&!k?i/2:i)%Math.min(2,pool.length)]
      return {action:'place',name:item.name,asset:item.id,at:pct(p)}
    })
    const label=stroke?['在圈内左右分布','在圈内前后错开'][k]:[tree?'两边高低搭配，中间留空':'分在两边，中间留空','矮植靠一侧，斜着排开'][k]
    return [plan(site,context,label+' · '+points.length+' 株',...actions)]
  })
}

export function paths(site:Compiled,ctx:IntentContext,view:View|undefined,command:string,reading:Reading){
  const {stroke}=ctx.selection
  const width=Number(command.match(/(\d+(?:\.\d+)?)米/)?.[1]??2.4)
  if(!command.includes('米')){
    reading.missing.push('路宽')
    reading.assumptions.push('暂定路宽 '+width+' 米，可以说“改成 3 米宽”。')
  }
  const path:Action={action:'path',name:'步道',use:'road',width}
  if(stroke)return [plan(site,ctx,'沿笔迹铺路',path)]
  const span=site.world.terrain.span,o=focus(site,ctx,view),{forward,right}=axes(view)
  const len=Math.min(span*.32,Math.max(0,span/2-width/2-Math.max(Math.abs(o[0]),Math.abs(o[1])))*.85)
  if(len<width)return []
  reading.missing.push('起点、终点')
  reading.assumptions.push('路从近处通到远处，画一条线就能指定走向。')
  return [-1,1].map(sign=>{
    const points=[offset(o,forward,-len),offset(o,right,sign*len*.42),offset(o,forward,len)]
      .map(([x,z]):XZ=>[100*(x/span+.5),100*(z/span+.5)])
    return plan(site,ctx,sign<0?'从左侧绕过中心':'从右侧绕过中心',{...path,points})
  })
}

/** Preserve the authored transform, original end points and door binding.
 * Redraw via the normal interpreter, then express just the resulting line
 * back in the original local frame. */
export function curveMore(site:Compiled,ctx:IntentContext,id:string,reading:Reading){
  const n=site.world.nodes.find(x=>x.id===id)
  if(!n||n.body.kind!=='path'||n.body.use!=='road'||n.body.points.length===1024)return []
  const b=n.body,pts=b.points.slice()
  let i=1
  for(let k=2;k<pts.length;k++)if(dist(pts[k-1],pts[k])>dist(pts[i-1],pts[i]))i=k
  const a=pts[i-1],c=pts[i],m=mid(a,c)
  const perpendicular:XZ=[a[1]-c[1],c[0]-a[0]]
  // Keep an existing bow on its side of the chord. The offset scales with
  // segment length so a second edit refines rather than replaces the path.
  const sign=projection(m,mid(pts[0],pts.at(-1)!),perpendicular)<0?-1:1
  pts.splice(i,0,offset(m,perpendicular,sign*.18))
  reading.preserve.rules.push('保留原路两端、宽度和材质')
  reading.assumptions.push('在最长一段加弯，偏移约为这一段的 18%。')
  return [{summary:'给「'+n.name+'」多加一道弯',make(){
    if(ctx.scope&&ctx.scope!=='selected')throw Error('当前范围不允许改路。')
    // The selected scope supports 'edit' only, never smuggle in 'redraw'.
    if(ctx.scope==='selected')throw Error('只改所选的模式不允许重画路线。')
    const line=pts.map(p=>worldXZ(n,p))
    const ops=interpret(site,{summary:'增加弯道',actions:[{action:'redraw',target:'selection'}]},
      {selection:{ids:[id],stroke:{tool:'line',radius:b.width/2,points:line}}})
    return ops.map(op=>{
      if(op.op!=='replace'||op.node.id!==id||op.node.body.kind!=='path')return op
      const points=b.points.slice()
      points.splice(i,0,localXZ(n,op.node.body.points[i]))
      return {op:'replace' as const,node:{...n,body:{...b,points}}}
    })
  }}]
}

export function behind(site:Compiled,anchor:string,view:View|undefined){
  const n=site.byId.get(anchor)
  if(!n)return []
  const o=site.ground.roads.get(anchor)?.curve.at(.5).point??horizontal(n.position)
  const {forward,right}=axes(view)
  const extent=site.world.terrain.span*.4
  return site.objects.filter(v=>{
    if(v.id===anchor||v.locked||v.anchor||v.rest||v.sample!==undefined||
      !['building','shape','prop','light'].includes(v.body.kind))return false
    const p=horizontal(v.position),depth=projection(p,o,forward)
    return depth>.01&&depth<extent&&Math.abs(projection(p,o,right))<extent*.65
  }).map(n=>n.id)
}
export function separateObjects(site:Compiled,ids:string[],ctx:IntentContext,view:View|undefined,reading:Reading){
  const {right,forward}=axes(view)
  const positions=ids.map(id=>site.byId.get(id)).flatMap(n=>n?[horizontal(n.position)]:[])
  if(!positions.length||positions.length!==ids.length||positions.length>128)return []
  const centre=bounds(positions).center
  const spacing=clamp(site.world.terrain.span*.016,.5,3)
  reading.assumptions.push('先把间隔拉开约 '+spacing.toFixed(1)+' 米，不删除物件。')
  const axis=positions.length===1?forward:right
  const order=positions.map((p,i)=>({i,d:projection(p,centre,axis)})).sort((a,b)=>a.d-b.d)
  const summary='拉开'+ids.length+' 件物品的间距'
  return [{summary:ids.length===1?'往远处挪一点':summary,make:()=>order.flatMap(({i},k)=>{
    const shift=positions.length===1?spacing:(k-(positions.length-1)*.5)*spacing
    if(!shift)return []
    return interpret(site,{summary,actions:[{action:'edit',target:'selection',dx:axis[0]*shift,dz:axis[1]*shift}]},
      {...ctx,selection:{...ctx.selection,ids:[ids[i]]}})
  })}]
}

export function motion(command:string,view:View|undefined,reading:Reading){
  const move=command.match(/(?:往|向|朝|偏|挪到|移到|挪|移|推)(?:镜头|屏幕|画面)?([东西南北左右前后])/)
  if(!move)return
  const magnitude=command.match(/(\d+(?:\.\d+)?)米/)
  const m=Number(magnitude?.[1]??1)
  if(!magnitude){reading.missing.push('移动距离');reading.assumptions.push('先挪 1 米。')}
  const d=direction(move[1],view)
  if('左右前后'.includes(move[1]))reading.assumptions.push(view?'方向按当前镜头。':'方向按上北下南。')
  return {summary:'向'+move[1]+'挪 '+m+' 米',action:{action:'edit',target:'selection',dx:d[0]*m,dz:d[1]*m} as Action}
}
