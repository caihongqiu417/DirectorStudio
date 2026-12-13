import type {Project} from '../../sdk/document.js'
import type {Point} from '../../sdk/model.js'
import type {Score, ScoreOptions} from './schema.js'
import {compileScore} from './compiler.js'

export type Audience='others'|'opponents'
// 仅依赖编排使用的数据。不要把笔刷渲染器的三维库带进随包源码。
type Layer={id:string;kind:'field'|'prop'|'stroke';spin:number;radius:number;outline:[number,number][]}
type Work={project:Project;contours:{format:'skillstudio/contours@1';layers:Layer[]}}

/** 从画面编辑器的节点 ID 生成局部图。公开调用者须先 readWork，避免无效/自交轮廓。 */
export function inkScore(work:Work,audience:Audience='opponents',tracks?:ScoreOptions['tracks']){
  const {project:p,contours}=work
  const g:Score={version:1,fps:p.fps,entry:'ink',nodes:[{op:'parallel',id:'ink'}],edges:[]}
  const add=(from:string,port:string,to:string)=>g.edges.push({from,port,to})
  for(const l of contours.layers){
    const {id}=l
    const skill=p.skills.find(s=>s.id===id)
    if(!skill)throw Error('笔迹找不到对应节点')
    add('ink','branch',id)
    if(l.kind!=='field'){
      g.nodes.push({op:'cue',id,channel:'vfx',name:l.kind,frames:4*p.fps,
        params:{source:id,spin:l.spin,radius:l.radius}})
      continue
    }
    const frames=Math.ceil(skill.release*p.fps-1e-8),test=id+'/inside'
    g.nodes.push({op:'cue',id,channel:'vfx',name:'field',frames,params:{source:id}},
      {op:'zone',id:test,name:id,center:{x:0,y:0,z:0},outline:l.outline,include:audience,
        excludeImmune:true,frames:1})
    add(id,'done',test)
    const edge=p.graph?.edges.find(e=>e.from===id&&p.graph?.behaviors?.[e.to]?.kind==='launch')
    if(!edge)continue
    const b=p.graph?.behaviors?.[edge.to]
    if(!b||b.kind!=='launch'||edge.when!=='contact'||!edge.passive||edge.wait!==0||b.distance!==0)
      throw Error('当前笔迹验证页只接触发时原地抬起的被动分支')
    g.nodes.push({op:'cue',id:edge.to,channel:'trajectory',name:b.kind,frames:Math.ceil(b.duration*p.fps),
      params:{source:id,height:b.height,duration:b.duration,release:skill.release}})
    add(test,'enter',edge.to)
  }
  // 工程演员坐标是当前招首发快照。不同蓄力长度的世界线请使用同一组绝对帧 tracks。
  const options:ScoreOptions={actors:p.actors.map(a=>({...a,velocity:{x:0,y:0,z:0}})),tracks}
  return {score:g,options}
}

/** 仅适配手绘验证页所读的 motion.pos.y，完整宿主应消费 trajectory，避免与 SDK 重复抬起。 */
export function compileInk(work:Work){
  const {score,options}=inkScore(work)
  const take=compileScore(score,options)
  if(!take.ok)throw Error(take.diagnostics.map(d=>d.message).join('，'))
  return [{sample(time:number){
    const {active}=take.sample(Math.floor(time*score.fps+1e-8))
    return {motion:work.project.actors.map(a=>{
      const pos:Point={...a.pos}
      for(const e of active)if(e.channel==='trajectory'&&e.target===a.id){
        const u=(time-Number(e.params!.release))/Number(e.params!.duration)
        if(u>=0&&u<1)pos.y=Math.max(pos.y,4*u*(1-u)*Number(e.params!.height))
      }
      return {target:a.id,pos}
    })}
  }}]
}
