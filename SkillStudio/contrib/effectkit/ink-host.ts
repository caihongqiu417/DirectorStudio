import {createSkill,emptyProject,pt,type Project} from '../../sdk/document.js'
import type {Runtime} from '../../sdk/runtime.js'
import {buildSequence} from '../../sdk/kit.js'
import type {FxInk} from './ink.js'

export function emptyStage(){
  const p=emptyProject(['astral','ember','ranger'])
  p.actors[0].pos=pt(-1.55,0)
  p.actors[1].pos=pt(.75,0)
  p.actors[2].pos=pt(2.2,.2)
  p.aim=pt(.8,0)
  return p
}

export function startInk(p:Project,rotate:boolean,launch:boolean):Project{
  if(p.skills.length)throw Error('请选中已有的节点进行修改')
  const s={...createSkill('回旋','pulse'),count:1,area:1.55,effect:'none' as const,showRange:true,
    pattern:'field' as const,target:'self' as const,shape:'ring' as const,release:rotate?.4:1.5,duration:2,
    sound:'off' as const,status:false,action:rotate?'sweep' as const:'gather' as const,
    ...(rotate?{prop:'blade' as const,spin:1,propScale:1}:{})}
  if(!launch)return {...p,skills:[s]}
  const up={...createSkill('轻抬','lift'),count:1,effect:'none' as const,sound:'off' as const}
  return {...p,skills:[s,up],graph:{edges:[{from:s.id,to:up.id,when:'contact',passive:true,wait:0}],
    positions:{},behaviors:{[up.id]:{kind:'launch',duration:.6,height:.46,distance:0}}}}
}

/** zone 由公共运行时直接读取。试片场与宿主走相同的接触、免疫、位移和时序路径。 */
export function inkSequence(engine:Runtime,p:Project,ink:FxInk){
  return buildSequence(engine,p.skills,ink.node,p.actors,(_,__,a)=>({origins:[a[0].pos],aim:p.aim}),
    p.graph?.edges,p.graph?.behaviors)
}
