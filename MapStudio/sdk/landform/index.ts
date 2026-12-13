import { Curve, dist, horizontal, localXZ, makeId, nodeSchema, polygonArea, rect, routeCurve,
  RoadGradeAlternative, Session, siteLandRoads, type Compiled, type Op, type Road,
  type XZ } from '../index.js'
import {corridor} from './corridor.js'
import {compileLandform} from './bridge.js'
export {compileLandform,bridgeStructure,bridgeSection,bridgeExtent} from './bridge.js'
import { GradeConflict } from '../profile-fit.js'
import { roadImpact } from '../road-impact.js'
import { alignments } from './alignments.js'
import { checkScope, earthwork, fixedObjects } from './impact.js'
import { verifyPassage } from './passages.js'
import { checkRibbon } from './ribbon-check.js'
import { Blocked, constraintsSchema, intentSchema, type Alignment, type Intent, type RouteResult,
  type Rules, type TerrainConstraints, type TerrainIntent, type TerrainRoute } from './types.js'
export * from './types.js'
export { verifyPassage } from './passages.js'

const titles={follow:'贴地走',grade:'顺坡整平',switchback:'缓坡折返',bridge:'架桥跨越'}
function compare(routes:TerrainRoute[],intent:Intent,c:Rules){
  if(!routes.length)return
  const targets=[
    {key:'short',badge:'路最短',value:(r:TerrainRoute)=>r.lengthM},
    {key:'gentle',badge:'坡最缓',value:(r:TerrainRoute)=>r.maxGrade},
    {key:'preserve',badge:'动土最少',value:(r:TerrainRoute)=>r.earth.cutM3+r.earth.fillM3},
    {key:'stroke',badge:'贴近笔迹',value:(r:TerrainRoute)=>r.deviationM+(r.heightErrorM??0)}
  ]
  const soft=c.soft
  const weights=[soft.distance,soft.grade,soft.earth,soft.ink]
  targets.forEach(({key,badge,value},i)=>{
    const best=Math.min(...routes.map(value)),worst=Math.max(...routes.map(value))
    const w=weights[i]??(key===intent.preference?5:1)
    for(const r of routes){
      if(value(r)-best<1e-6)r.badges.push(badge)
      r.score+=w*(value(r)-best)/Math.max(1e-6,worst-best)
    }
  })
  routes.sort((a,b)=>a.score-b.score||a.lengthM-b.lengthM)
  // Preserve the winner in each category, including both topology and metrics.
  const selected=new Set([routes[0]])
  for(const {badge} of targets)selected.add(routes.find(r=>r.badges.includes(badge))!)
  for(const kind of Object.keys(titles)){
    const r=routes.find(r=>r.kind===kind)
    if(r)selected.add(r)
  }
  for(const r of routes)if(selected.size<3)selected.add(r)
  routes.splice(0,routes.length,...routes.filter(r=>selected.has(r)))
}

function limits(r:TerrainRoute,c:Rules,width:number){
  const checks=[
    ['maxLengthM',r.lengthM,'步行距离','米'],['maxGrade',r.maxGrade,'最大坡度','%'],
    ['maxCutM',r.earth.cutM,'最大挖深','米'],['maxFillM',r.earth.fillM,'最大填高','米'],
    ['maxAreaM2',r.earth.areaM2,'动土范围','平方米'],['maxEarthM3',r.earth.cutM3+r.earth.fillM3,'挖填总量','立方米'],
    ['maxDeviationM',r.deviationM,'偏离笔迹','米'],['maxHeightErrorM',r.heightErrorM??0,'偏离笔迹高度','米']
  ] as const
  const violations:{key:string,value:number,message:string}[]=[]
  for(const [key,actual,label,unit] of checks){
    const bound=c[key]
    if(bound===undefined||actual<=bound+1e-6)continue
    const scale=key==='maxGrade'?100:1
    const value=Math.ceil((actual-1e-10)*scale*100)/100
    violations.push({key,value:value/scale,message:label+'上限为 '+Number((bound*scale).toFixed(3))+unit+'，该线至少需要 '+value+unit+'。'})
  }
  if(r.kind==='bridge'&&!c.allowBridge)violations.push({key:'allowBridge',value:1,message:'当前禁止架桥，跨越可保留河床。'})
  if(width<2*c.radius)violations.push({key:'width',value:2*c.radius,message:'路宽至少需要 '+2*c.radius+' 米。'})
  return violations
}
function evaluate(site:Compiled,session:Session,intent:Intent,rules:Rules,alignment:Alignment,
  area:XZ[],stroke:Curve,width:number,id:string,old?:Road):TerrainRoute{
  const {kind,points,curve,limit}=alignment
  const prev=old?.node
  const node=nodeSchema.parse({...prev,id,name:intent.name??prev?.name??titles[kind],
    body:{...old?.route,kind:'path',use:kind==='bridge'?'bridge':'road',
      width:width/(prev?.scale[0]??1),curve,points:prev?points.map(p=>localXZ(prev,p)):points,
      surface:old?.route.surface??(kind==='bridge'?'board':'gravel'),border:old?.route.border??kind==='bridge',
      gradeLimit:limit}})
  if(node.body.kind!=='path')throw Error('道路数据无效。')
  const draft:Road={node,route:node.body,width,curve:routeCurve(node,node.body)}
  checkScope(site,draft,area,rules,old)
  // The siting helper only accepts synthetic new land alignments. Fixed ends
  // turn it into a dry-surface test. Never translate a user's stroke or edit.
  if(!old&&(kind==='switchback'||kind==='grade'&&points.length===2&&intent.stroke.length>2)){
    const ids=new Set([id])
    siteLandRoads({...site.world,nodes:[...site.world.nodes,node]},ids,ids,0)
  }
  const ops:Op[]=[{op:old?'replace':'insert',node}]
  const preview=session.propose(ops,titles[kind])
  try{
    if(preview.diff.modified.some(key=>key!==id))
      throw new Blocked('dependent','改线会连带移动其他门前路，请先固定门口。')
    const next=compileLandform(preview.world),road=next.ground.roads.get(id)!
    if(dist(road.curve.at(1).point,stroke.points.at(-1)!)>1e-6)
      throw new Blocked('door','原路已连接门口，请将终点放在原门口。')
    fixedObjects(site,next,id)
    const trip=verifyPassage(next,id,rules)
    checkRibbon(next,road,rules)
    const impact=roadImpact(session.world,preview.world)
    const earth=earthwork(site,next,road,old)
    const report=impact?.reports.get(id)
    if(report&&!old){
      earth.cutM=Math.max(earth.cutM,report.maxCut,report.edgeCut)
      earth.fillM=Math.max(earth.fillM,report.maxFill,report.edgeFill)
    }
    let deviationM=0,heightErrorM:number|null=null
    for(const p of trip.points)deviationM=Math.max(deviationM,stroke.nearest(horizontal(p)).distance)
    for(const p of stroke.points)deviationM=Math.max(deviationM,road.curve.nearest(p).distance)
    for(const [i,p] of intent.stroke.entries()){
      const hit=road.curve.nearest(p.length===2?p:horizontal(p))
      deviationM=Math.max(deviationM,hit.distance)
      if(p.length===3){
        const dy=Math.abs(next.ground.roadHeight(road,hit.t)-p[1])
        heightErrorM=Math.max(heightErrorM??0,dy)
        if((!i||i===intent.stroke.length-1)&&dy>rules.step+1e-6)
          throw new Blocked('layer','笔迹端点与路面相差 '+dy.toFixed(2)+' 米，请在同层落笔。',p)
      }
    }
    return {roadId:id,kind,label:titles[kind],ops,badges:[],earth,...trip,deviationM,heightErrorM,score:0}
  }finally{ session.discard(preview.id) }
}

/** Evaluate detached proposals only. The host presents one set of ops at
 * its captured revision, and owns the only explicit approval/discard step. */
export function proposeTerrainRoutes(site:Compiled,raw:TerrainIntent,constraints:TerrainConstraints={}):RouteResult{
  const out:RouteResult={candidates:[],issues:[],adjustments:[]}
  function issue(e:unknown,kind?:Alignment['kind']){
    const {reason,message,at,blocker}=e instanceof Blocked?e:
      new Blocked('geometry',e instanceof Error?e.message:String(e))
    if(!out.issues.some(x=>x.message===message&&x.kind===kind))out.issues.push({reason,message,at,blocker,kind})
  }
  try{
    const intent=intentSchema.parse(raw),rules=constraintsSchema.parse(constraints)
    site=compileLandform(site)
    const area=intent.selection??rect([0,0],site.world.terrain.span)
    if(polygonArea(area)<.0001)throw new Blocked('scope','请重新圈出有面积的范围。')
    const ink=intent.stroke.map(p=>p.length===2?p:horizontal(p))
    if(dist(ink[0],ink.at(-1)!)<.01)throw new Blocked('stroke','请画出相隔至少 1 厘米的起点和终点。')
    const old=intent.replaceId?site.ground.roads.get(intent.replaceId):undefined
    if(intent.replaceId&&(!old||old.node.locked||!old.node.visible||!['road','bridge'].includes(old.route.use)||
      old.node.snap!=='surface'||old.node.position[1]||old.route.height||old.node.rotation[0]||old.node.rotation[2]))
      throw new Blocked('edit','只能改线可见、未锁定且零偏移的贴地路或桥。')
    const id=old?.node.id??makeId('way')
    const width=intent.width??old?.width??2.4
    const span=site.world.terrain.span
    const inkLength=ink.slice(1).reduce((d,p,i)=>d+dist(p,ink[i]),0)
    if(inkLength>span*8||width>span||2*rules.radius>span)
      throw new Blocked('budget','笔迹、角色或路宽超过当前地块的测量范围。')
    const stroke=new Curve(ink,0,.25)
    const session=new Session(site.world)
    const alternatives=new Map<string,{value:number,route:TerrainRoute,message:string}>()
    const seen=new Set<string>()
    function attempt(line:Alignment,trial=false){
      try{
        const r=evaluate(site,session,intent,rules,line,area,stroke,Math.max(width,2*rules.radius),id,old)
        const errors=limits(r,rules,width)
        if(line.limit!==undefined&&line.limit>rules.maxGrade+1e-6&&!errors.some(e=>e.key==='maxGrade'))
          errors.push({key:'maxGrade',value:line.limit,message:'整平参数至少需要 '+Number((line.limit*100).toFixed(2))+'%。'})
        if(errors.length){
          for(const e of errors){
            let at
            if(e.key==='maxGrade'){
              let peak=-1
              for(let i=1;i<r.points.length;i++){
                const p=r.points[i],q=r.points[i-1],length=dist(horizontal(p),horizontal(q))
                const grade=length>1e-9?Math.abs(p[1]-q[1])/length:0
                if(grade>peak){peak=grade;at=p}
              }
            }
            issue(new Blocked(e.key,e.message,at),line.kind)
          }
          if(errors.length===1){
            const {key,value,message}=errors[0]
            if(key==='maxGrade'&&value>1)return
            if(!alternatives.has(key)||alternatives.get(key)!.value>value)
              alternatives.set(key,{value,message,route:r})
          }
          return
        }
        const signature=JSON.stringify(r.points.map(q=>q.map(x=>Math.round(x*1000))))
        if(!seen.has(signature))out.candidates.push(r)
        seen.add(signature)
      }catch(e){
        issue(e,line.kind)
        // The profile solver exposes its minimum integer percentage. Try
        // that bound separately, then still check the full compiled result.
        if(!trial&&(e instanceof GradeConflict||e instanceof RoadGradeAlternative)&&e.percent)
          attempt({...line,limit:e.percent/100},true)
      }
    }
    // A replacement restores the old cut before fitting the new road. Search
    // on that same base, but compare each complete edit to the original.
    let base=site
    if(old){
      const hidden=session.propose([{op:'replace',node:{...old.node,visible:false}}],'测量改线前的基面')
      try{base=compileLandform(hidden.world)}finally{session.discard(hidden.id)}
    }
    const options=alignments(base,rules,stroke,area,Math.max(width,2*rules.radius),issue,ink)
    for(const line of options)attempt(line)
    compare(out.candidates,intent,rules)
    // If a narrow selection is the only problem, try the largest centimetre
    // width fitting each ungraded corridor. Never expand the user's polygon.
    if(!out.candidates.length&&out.issues.some(i=>i.reason==='scope')&&width>2*rules.radius){
      let best=2*rules.radius-.00001
      for(const line of options.filter(l=>l.kind==='follow')){
        const path=new Curve(line.points,line.curve,.85).points
        const fits=(w:number)=>{
          const {free}=corridor(base,rules,area,{width:w,graded:false,border:old?.route.border})
          return path.slice(1).every((p,i)=>free(path[i],p))
        }
        let low=Math.ceil(best*100), high=Math.floor(width*100)
        while(low<high){
          const middle=Math.ceil((low+high)/2)
          if(fits(middle/100))low=middle
          else high=middle-1
        }
        const value=low/100
        if(value<=best||value>=width||!fits(value))continue
        try{
          const route=evaluate(site,session,intent,rules,line,area,stroke,value,id,old)
          if(limits(route,rules,value).length)continue
          best=value
          alternatives.set('width',{value,route,message:'圈内这条线最多容纳 '+value+' 米宽的路。'})
        }catch(e){issue(e,line.kind)}
      }
    }
    if(!out.candidates.length)for(const [key,{value,message,route}] of alternatives){
      out.adjustments.push({message,preview:route,intent:key==='width'?{width:value}:{},
        constraints:key==='width'?{}:{[key]:key==='allowBridge'?true:value}})
    }
  }catch(e){issue(e)}
  return out
}
