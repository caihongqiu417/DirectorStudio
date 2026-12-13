import { dist, type World, type XZ } from '../../sdk/index.js'
import { z } from 'zod'
import { playRulesSchema, type PlayReport, type PlayRules } from '../../sdk/playability/index.js'

export type Pins=[XZ?,XZ?,XZ?]
export type ViewMode='pass'|'rear'|'share'
export type Options={radius:number,spacing:number,margin:number,maxRelative:number,alongRoads?:boolean}
export type Result={rules:PlayRules,report:PlayReport}

/** Only restore a measurement created by this two-point panel. Regenerate
 * rules from its inputs so unsupported settings cannot silently disappear.
 * The old report is never used for display or repair. */
export function restoreProbe(world:World,source:unknown){
  const {rules,options}=z.object({rules:playRulesSchema,options:z.strictObject({
    radius:z.number().positive(),spacing:z.number().positive(),margin:z.number().positive(),
    maxRelative:z.number().min(0).max(2),alongRoads:z.boolean().optional(),
  })}).parse(source)
  if(rules.data.worldId!==world.id)throw Error('这份测量属于另一个工程。')
  const pins=rules.data.markers.map(m=>{
    if(!('at' in m))throw Error('请载入本面板下载的两点测量。')
    return m.at
  }) as Pins
  if(JSON.stringify(playRulesSchema.parse(twoPoints(world,pins,options)))!==JSON.stringify(rules))
    throw Error('检查项或搜索范围已变化，请重新选点。')
  return {pins,options}
}
export function twoPoints(world:World,pins:Pins,opt:Options):PlayRules{
  const [a,b,c]=pins
  if(!a||!b||dist(a,b)<.001)throw Error('请在图上选两个不同的位置。')
  const {radius,spacing,margin,maxRelative}=opt
  if(!(radius>0&&spacing>0&&margin>0))throw Error('请把人物半径、格距和外扩距离设为正数。')
  const points=c?[a,b,c]:[a,b]
  const edge=world.terrain.span/2
  const corner=(s:number):XZ=>[0,1].map(i=>s*Math.min(edge,Math.max(...points.map(p=>s*p[i]))+margin)) as XZ
  const markers=points.map((at,i)=>({id:'ABC'[i],at}))
  const routes:PlayRules['routes']=[
    {id:'AB',from:'A',to:'B',direct:true,rear:{radius:Math.max(2*spacing,4*radius)}},
    {id:'BA',from:'B',to:'A',direct:true},
  ]
  if(c)routes.push({id:'AC',from:'A',to:'C'},{id:'BC',from:'B',to:'C'})
  return {
    data:{worldId:world.id,markers},
    traversal:opt.alongRoads?{mode:'paths',radius,resolution:.125}:
      {mode:'square',radius,spacing,window:[corner(-1),corner(1)]},
    routes,resources:c?[{id:'access',left:'A',right:'B',targets:['C'],maxRelative}]:[],
  }
}
