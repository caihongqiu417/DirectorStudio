import { bounds, clamp, deg, nodeSchema, polygonArea, rotate, v3, walker,
  type Compiled, type Node, type Surface, type XZ } from '../index.js'
import { add, check, divisions, place, spans, strip, type Recipe, type Feedback, type Span } from './profile.js'
import {prismOf,type Prism,type Contact} from './prism.js'

// 在生成 world 节点时只序列化约定的精度，避免不同 JS 数学库把三角函数末位写成编辑差异。
// 节点位置与角度保留十位小数，构件尺寸保留八位。局部求解期间不舍入，不累计误差
const poseUnit=(v:number)=>Number(v.toFixed(10))+0
const sizeUnit=(v:number)=>Number(v.toFixed(8))+0

export type Member=Contact&{edge:string,role:string,level:number}
export type Passage={edge:string,point:XZ,normal:XZ,width:number,height:number,sill:number}
export type Solution={
  nodes:Node[], children:Record<string,Member>, feedback:Feedback[], passages:Passage[],prisms:Prism[],
  length:number, grade:number
}

/** 把每个子件变换到自己的底面中心。沿线方向为局部 +X，厚度方向为 +Z。
 * 坡板输入的是上表面的水平投影，先反算真实斜长，再沿法线退到实体底部 */
export function solve(site:Compiled,recipe:Recipe):Solution{
  const {parameters:p,sketch:s,id}=recipe
  const {thickness:t,levels,height:h,kind}=p
  const deck=kind==='deck'||kind==='corridor'
  const cap=Math.min(.18,t*.55),skin=Math.min(.045,t*.25)
  const half=deck?p.width/2:t/2
  const margin=p.roof?(deck?t*.7:t*.36):0
  const outer=half+margin
  check(!p.rise||deck&&!s.closed,'只有首尾分开的走道可以设高差。')
  check(!p.openings.length||kind==='wall','请在墙段上留口。')
  check(kind!=='solid'||s.closed,'拉出实体前，请先把轮廓围起来。')
  check(!deck||p.width-2*t>2*walker.radius,'两侧立柱之间太窄，请加宽走道或减小厚度。')
  check(!deck||h>=walker.height+cap,'顶棚过低，请提高层高。')
  const segments=spans(recipe,kind==='solid'?.001:outer)
  const nodes:Node[]=[],children:Record<string,Member>={},feedback:Feedback[]=[],passages:Passage[]=[]
  const prisms:Prism[]=[]
  let length=0,run=0
  const parts=segments.map(r=>{
    // 坡度变化处留水平接头，斜切边两侧的高程完全相同，弯道不会撕开
    const a=p.rise?Math.abs(r.start)*outer:0,b=p.rise?Math.abs(r.end)*outer:0
    length+=r.length;run+=r.length-a-b
    return {r,a,b}
  })
  const grade=p.rise/run
  check(Math.abs(grade)<=.45,'扣除转角平台后坡度超过 45%，请拉长走道或减小高差。')
  const base=s.origin[1]+p.lift
  const worldHalf=site.world.terrain.span/2
  function emit(token:string,role:string,area:XZ[],bottom:number,height:number,mat:Surface,
                yaw=0,slope=0,edge='',level=0,walkable=false,overhead=false){
    check(nodes.length<4500,'这次拼的零件过多，请分几段画。')
    check(area.map(p=>place(s,p)).every(([x,z])=>Math.abs(x)<=worldHalf&&Math.abs(z)<=worldHalf),'有一部分越过地图边界，请向内移动。',edge)
    const key=token+'_'+level, child=id+'_'+key
    check(!Object.hasOwn(children,key),'零件编号重复。')
    const angle=Math.atan(slope),cos=Math.cos(angle),sin=Math.sin(angle)
    const center=area[0]
    const local=area.map(v=>rotate(add(v,center,-1),-yaw))
    const {center:offset,width,depth}=bounds(local)
    const pivot=add(center,rotate([offset[0]+height*sin,offset[1]],yaw))
    const contour=local.map(([x,z]):XZ=>[(x-offset[0])/cos,z-offset[1]])
    const rectangle=contour.length===4&&Math.abs(polygonArea(contour)-width*depth/cos)<1e-8
    const body={kind:'shape',shape:rectangle?'box':'extrusion',width:sizeUnit(width/cos),depth:sizeUnit(depth),height:sizeUnit(height),
      ...(rectangle?{}:{area:contour.map(p=>p.map(sizeUnit))}),surface:p.finishes[key]??mat}
    const node=nodeSchema.parse({id:child,group:'拼造型 '+id,name:role+' · '+(level+1),
      position:v3(place(s,pivot),bottom+height*(1-cos)).map(poseUnit),
      rotation:[0,poseUnit(yaw+s.yaw),poseUnit(angle/deg)],snap:'absolute',body})
    children[key]={id:child,edge,role,level,walkable,overhead}
    nodes.push(node)
    prisms.push(prismOf(node,children[key]))
  }
  const topBand=(r:Span,y:number,level:number,token:string,slope=0,a=0,b=r.length)=>{
    const band=(k:string,name:string,d:number,dy:number,height:number,mat:Surface)=>
      emit(token+k,name,strip(r,a,b,d),y+dy,height,mat,r.yaw,slope,r.edge,level,false,true)
    band('_beam','檐梁',half+margin*.45,0,cap*.55,p.trim)
    band('_roof','屋面',outer,cap*.55,cap,p.tiles)
  }
  if(kind==='solid'){
    const area=segments.map(r=>r.a)
    for(let i=0;i<levels;i++)emit('mass','实体',area,base+i*h,h,p.surface,0,0,'',i)
    if(p.roof)emit('lid','屋面',area,base+h*levels,cap,p.tiles)
  }
  const byEdge=new Map(p.openings.map(o=>[o.edge,o]))
  check(byEdge.size===p.openings.length,'一条边只能开一个洞。需要多个门时，请多画一个转角。')
  // 曲线的采样密度只决定轮廓精度，不能让每个采样点都长一对立柱。
  // 在每个圆角的实际弧长上均分支撑，选取最近的板件接头，内侧过短的跨也不堆柱
  const joints=new Set<Span>()
  for(let i=0;i<segments.length;){
    const edge=segments[i].edge
    joints.add(segments[i++])
    const first=i
    let arc=0
    while(i<segments.length&&segments[i].edge===edge)arc+=segments[i++].length
    if(!arc)continue
    const pitch=arc/divisions(arc,p.bay)
    let u=0,next=0
    for(const r of segments.slice(first,i)){
      if(u+r.length/2>=next&&arc-u>pitch/2){
        joints.add(r)
        next+=pitch
      }
      u+=r.length
    }
  }
  let distance=0
  for(const {r,a,b} of parts){
    if(kind==='solid')break
    const {edge,token,length:L}=r
    const at=(x:number,z=0)=>add(add(r.a,r.axis,x),r.normal,z)
    if(!deck){
      const opening=token===edge?byEdge.get(edge):undefined
      let left=0,right=0
      if(opening){
        const {width,height}=opening
        check(width>walker.radius*2+.02&&height>walker.height+.02,'开口太小，请给行人留出宽度和头顶空间。',edge)
        check(h-height>=.08,'门楣剩不到 8 厘米，请提高墙或降低门。',edge)
        const reserve=Math.max(.12,t*.5)
        const lo=reserve+half*Math.abs(r.start)+width/2
        const hi=L-reserve-half*Math.abs(r.end)-width/2
        check(hi>=lo,'这段墙太短，门边没有地方接转角。请换一段或缩窄门。',edge)
        const requested=(opening.t-r.from)/(r.to-r.from)*L
        const u=clamp(requested,lo,hi)
        if(Math.abs(u-requested)>.001)feedback.push({kind:'warning',edge,text:'已将门向内移动 '+Math.abs(u-requested).toFixed(2)+' 米，避开墙角。'})
        left=u-width/2;right=u+width/2
        passages.push({edge,point:place(s,at(u)),normal:rotate(r.normal,s.yaw),width,height,sill:base})
        byEdge.delete(edge)
      }
      for(let level=0;level<levels;level++){
        const y=base+level*h
        const wall=(side:string,start:number,end:number)=>{
          const n=divisions(end-start,p.bay)
          const band=Math.min(h*.09,t*.52)
          for(let i=0;i<n;i++){
            const lo=i?start+(end-start)*i/n:start,hi=i+1===n?end:start+(end-start)*(i+1)/n
            const area=strip(r,lo,hi,half),key=token+'_'+side+i
            emit(key,'墙板',area,y+band,h-band,p.surface,r.yaw,0,edge,level)
            emit(key+'_foot',level?'腰线':'墙脚',area,y,band,p.trim,r.yaw,0,edge,level)
          }
        }
        if(opening&&!level){
          // 门框从两翼中扣出，保留门内标称宽度，正背两面都能看到完整边框
          const jamb=Math.min(.16,t*.42,(left-half*Math.abs(r.start))*.45,(L-right-half*Math.abs(r.end))*.45)
          wall('l',0,left-jamb);wall('r',right+jamb,L)
          emit(token+'_j0','门框',strip(r,left-jamb,left,half),y,h,p.trim,r.yaw,0,edge)
          emit(token+'_j1','门框',strip(r,right,right+jamb,half),y,h,p.trim,r.yaw,0,edge)
          emit(token+'_lintel','门楣',strip(r,left,right,half),y+opening.height,h-opening.height,p.trim,r.yaw,0,edge)
        }else wall('w',0,L)
        if(level===levels-1&&p.roof)topBand(r,y+h,level,token)
      }
      continue
    }
    const count=divisions(L-a-b,p.bay)
    const span=(L-a-b)/count
    const y=base+distance*grade
    const floorAt=(u:number)=>y+grade*clamp(u-a,0,L-a-b)
    const step=h+t
    const postWidth=Math.min(t,.32)
    const post=(u:number,k:string,cut:number)=>{
      for(const side of [-1,1]){
        const d=side*(half-postWidth/2)
        const center=at(u+cut*d,d)
        const square=(w:number)=>strip({...r,a:add(center,r.axis,-w/2),length:w,start:0,end:0},0,w,w/2)
        const ground=site.ground.height(place(s,center))
        const low=floorAt(u)-t
        if(low-ground>.01)emit(token+'_support'+k+'_'+side,'桥脚',square(postWidth),ground,low-ground,p.trim,r.yaw,0,edge)
        for(let level=0;level<levels;level++){
          const full=kind==='corridor'||level<levels-1||p.roof
          emit(token+'_post'+k+'_'+side,'立柱',square(postWidth),floorAt(u)+step*level,
            full?h:1.04,p.trim,r.yaw,0,edge,level)
        }
      }
    }
    if(joints.has(r))post(0,'0',r.start)
    for(let i=1;i<count;i++)if(span>postWidth*2)post(a+span*i,String(i),0)
    if(!s.closed&&r===segments.at(-1))post(L,'tail',0)
    const section=(start:number,end:number,slope:number,suffix:string)=>{
      const first=floorAt(start),last=floorAt(end)
      const y=(first+last)/2
      const cos=Math.cos(Math.atan(slope))
      for(let level=0;level<levels;level++){
        const bottom=y+level*step
        const tile=token+'_'+suffix
        // 承重底板连续。仅把上层面材沿纵向缩短，留出可见的分缝
        const inset=Math.min(p.gap/2,(end-start)/6)
        const lo=start===0?0:start+inset,hi=end===L?L:end-inset
        const body=(name:string,role:string,f:number,g:number,dy:number,H:number,mat:Surface)=>
          emit(tile+name,role,strip(r,f,g,half),bottom+dy-H*cos+slope*((f+g-start-end)/2),
            H*cos,mat,r.yaw,slope,edge,level,true)
        body('_base','底板',start,end,-skin,t-skin,p.trim)
        body('_top','铺板',lo,hi,0,skin,p.surface)
        if(level===levels-1&&p.roof)topBand(r,bottom+h,level,tile,slope,start,end)
        if(kind==='deck')for(const side of [-1,1]){
          const d=side*(half-postWidth/2),w=postWidth*.38
          const railArea=[start,end,end,start].map((u,i)=>{
            const z=d+(i<2?-w:w)
            return at(u+(u===0?r.start*z:u===L?-r.end*z:0),z)
          })
          emit(tile+'_rail'+side,'扶栏',railArea,bottom+.94,.09,p.trim,r.yaw,slope,edge,level)
        }
      }
    }
    if(a>.005)section(0,a,0,'head')
    for(let i=0;i<count;i++)section(i? a+i*span:a>.005?a:0,i===count-1?(b>.005?L-b:L):a+(i+1)*span,grade,'m'+i)
    if(b>.005)section(L-b,L,0,'tail')
    distance+=L-a-b
  }
  check(!byEdge.size,'留口所在的边已不存在，请重新选择。')
  check(Object.keys(p.finishes).every(k=>Object.hasOwn(children,k)),'改动会移除单独换过材质的零件，请先还原该件材质。')
  feedback.push({kind:'info',text:'沿线 '+length.toFixed(2)+' 米 · '+nodes.length+' 件'+
    (p.rise?' · 实际坡度 '+(grade*100).toFixed(1)+'%':'')})
  for(const door of passages)feedback.push({kind:'info',edge:door.edge,text:'门洞净宽 '+door.width+' 米，净高 '+door.height+' 米'})
  return {nodes,children,feedback,passages,prisms,length,grade}
}
