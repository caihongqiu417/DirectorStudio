import {walker,type Compiled,type XZ} from '../index.js'
import {prismOf,sectionsAt,type Contact,type Interval} from './prism.js'
import type {Solution} from './solve.js'

/** 现有 Ground 只接收道路和建筑台阶。在宿主加入通用截面接口之前，
 * 用派生对象向原 walk 提供同样的地面查询，保留地形、水、边界和其它物件 */
export function walkingSite(site:Compiled,groups:Pick<Solution,'prisms'>[],loose:Contact[]=[],radius:number=walker.radius):Compiled{
  const prisms=groups.flatMap(g=>g.prisms).filter(s=>site.byId.has(s.id))
  for(const contact of loose){
    const n=site.byId.get(contact.id)
    if(n)prisms.push(prismOf(n,contact))
  }
  const ids=new Set(prisms.map(s=>s.id))
  const ground=Object.create(site.ground) as Compiled['ground']
  ground.walkSpace=(p:XZ,previous=Infinity,step=.5,contact)=>{
    const result=site.ground.walkSpace(p,previous,step,contact)
    const solids:Interval[]=[]
    for(const prism of prisms){
      const margin=prism.walkable||prism.overhead?0:radius
      for(const hit of sectionsAt(prism,p,margin)){
        if(!prism.walkable||hit.high>previous+step)solids.push(hit)
        else if(hit.high>result.floor){
          result.floor=hit.high;result.support=Infinity
          if(contact){contact.owner=prism;contact.level=undefined}
        }
      }
    }
    for(const hit of solids)if(hit.high>result.floor)result.ceiling=Math.min(result.ceiling,hit.low)
    return result
  }
  return {...site,ground,obstacles:site.obstacles.filter(o=>!ids.has(o.id))}
}
