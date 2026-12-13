import {graphOf,graphRoot,reviseGraph} from './board.js'
import {createBlockSkill} from './blocks.js'
import {fields,modify,projectSchema,type Project} from './document.js'
import type {Skill} from './model.js'

type Answer={project:Project,selectedId:string,question?:string}

function create(p:Project,spin:boolean):Answer{
  if(p.skills.length+(spin?1:2)>16)throw Error('本工程最多 16 段')
  const base=createBlockSkill(spin?'回旋流光':'蓄力重击')
  const skill:Skill={...base,pattern:'field',target:'self',shape:'ring',area:5,impact:true,
    ...(spin?{
      action:'sweep' as const,prop:'blade' as const,spin:1,propScale:1,
      release:.4,duration:2,count:1,sound:'wind' as const
    }:{
      action:'gather' as const,charge:true,showRange:true,release:1.5,power:1.25,
      color:'#ffba61',accent:'#fff0b3',sound:'pulse' as const
    })}
  const graph=graphOf(p)
  const draft={...p,skills:[...p.skills,skill],graph}
  if(spin)return {project:reviseGraph(draft,graph.edges,graph.positions),selectedId:skill.id}
  // 只有真实的范围接触才会触发击飞，作用对象由运行时逐个判定。
  const launch=createBlockSkill('击飞')
  launch.sound='off'
  draft.skills.push(launch)
  draft.graph={...graph,behaviors:{...graph.behaviors,
    [launch.id]:{kind:'launch',duration:.65,distance:0,height:1.1}}}
  const project=reviseGraph(draft,[...graph.edges,
    {from:skill.id,to:launch.id,when:'contact',wait:0,passive:true}],graph.positions)
  return {project,selectedId:skill.id}
}

const spinning=/转圈|转着圈|转起来|旋转|旋风斩|回旋斩|转个圈/
const charging=/蓄力|蓄势|聚力|蓄气|攒力|读条/
const launching=/击飞|打飞|震飞|弹飞|挑飞|浮空|震起|击到空中/
const area=/范围|周围|身边|半径|圈内|圈里/
const lower=/低一?点|低一?些|矮一?点|太高|过高|降低|高度小|别飞那么高/
const fewer=/少[几一]个|少点人|人(?:数)?太多|太多人|少飞几|少击飞|目标太多/
const smaller=/小一?点|小一?些|缩小|缩一?点|太大|减小|收窄/
const shorter=/太长|太慢|太久|好久|短一?点|短一?些|缩短|快一?点|快一?些|更快|加快/
const faster=/加快|加速|快一?点|快一?些|更快|快些|太慢|提速|提高.*速度|速度.*提高/
const bigger=/大一?点|大一?些|更大|变大|放大|加大|太小|长一?点|长一?些|更长/

/** 按编辑器中的参数步长取整，追改时不重置其余手调字段。 */
function scaled(field:'spin'|'release'|'propScale'|'area',value:number,ratio:number){
  const [min,max,step]=fields[field].limits!
  const next=Math.round(value*ratio/step)*step
  const result=Number(Math.min(max,Math.max(min,next)).toFixed(4))
  if(value===result)throw Error(fields[field].label+'已到可调整的限度')
  return result
}

/** hitCount 是这次预览实际被击飞的不同角色数，不是接触条数或场上总人数。 */
export function followup(p:Project,text:string,id?:string,hitCount?:number):Answer|undefined{
  const t=text.normalize('NFKC').replace(/\s+/g,'')
  if(!t||/取消|移除|去掉|不要|不想|别改|不再/.test(t))return
  const spin=spinning.test(t),charge=charging.test(t),launch=launching.test(t)
  const make=/要一[个招种]|来一[个招种]|做一[个招种]|新建|生成|设计|做个/.test(t)
  if(charge&&launch&&area.test(t)&&(make||/显示|提示|看见|标出|圈出|看到/.test(t)))return create(p,false)
  if(spin&&(make||!p.skills.length&&!faster.test(t)&&!bigger.test(t))&&!/弹道|飞行|粒子|拖尾|法阵|光环/.test(t))
    return create(p,true)

  const blade=/剑|光刃|刀刃|手里的刀/.test(t)&&bigger.test(t)
  const speed=faster.test(t)&&!charge&&!/移动|跑步|走路|弹道|飞行|拖尾|播放|镜头|自己加速|加速状态/.test(t)
  const windup=charge&&shorter.test(t)
  const shrink=area.test(t)&&smaller.test(t)||fewer.test(t)
  const low=lower.test(t)&&(launch||/高度|飞得|飞的/.test(t)||/^(?:再|就|让它|要)?(?:低|矮)一?(?:点|些)/.test(t))
  const excess=launch&&/太多|过多|有点多|太猛|太夸张/.test(t)||/^(?:这个)?太多了?[。!？]?$/.test(t)
  if(!p.skills.length||!(blade||speed||windup||shrink||low||excess))return
  if(id&&!p.skills.some(s=>s.id===id))throw Error('选中的技能已不存在')
  const graph=graphOf(p),root=id&&graphRoot(p,id)
  const family=p.skills.filter(s=>!root||graphRoot(p,s.id)===root)
  const parent=new Map(graph.edges.map(e=>[e.to,e.from]))
  // 从击飞或中间等待节点向前找实际施法者，避免改到另一条技能链。
  function source(k:string){
    while(graph.behaviors?.[k]&&parent.has(k))k=parent.get(k)!
    return k
  }
  const focus=id&&source(id)
  const choices=family.filter(s=>blade||speed?
    !!s.spin&&s.pattern==='field'&&(!blade||s.prop==='blade'):
    windup?s.pattern==='field'&&s.charge&&(s.showRange||s.action==='gather'):
    graph.behaviors?.[s.id]?.kind==='launch')
  if(!choices.length)return
  const local=choices.filter(s=>source(s.id)===focus)
  const target=choices.find(s=>s.id===id)??(local.length===1?local[0]:choices.length===1?choices[0]:undefined)
  if(!target)return {project:p,selectedId:id||choices[0].id,question:'有好几段都符合，想改哪一段？请先点选它。'}
  const owner=family.find(s=>s.id===source(target.id))!
  const selectedId=owner.id
  const ask=(question:string):Answer=>({project:p,selectedId:id||selectedId,question})
  if(blade)return {project:modify(p,selectedId,{propScale:scaled('propScale',owner.propScale??1,1.35)}),selectedId}
  if(speed){
    // 原时窗内多转一整圈，前后收势仍对准原来的方向。
    const rotations=owner.spin!*owner.duration
    return {project:modify(p,selectedId,{spin:scaled('spin',owner.spin!,1+1/rotations)}),selectedId}
  }
  if(windup)return {project:modify(p,selectedId,{release:scaled('release',owner.release,.7)}),selectedId}

  const move=graph.behaviors?.[target.id]
  if(move?.kind!=='launch')return
  const canShrink=owner.pattern==='field'&&owner.area>.2
  const canLower=move.height>.15
  // 宿主尚未提供上一次试放时，只判断场上是否可能同时影响多人。
  const multiple=hitCount===undefined?p.actors.filter(a=>!a.immune&&a.team!==p.actors[0].team).length>1:hitCount>1
  if(excess&&!low&&!shrink){
    if(hitCount===0)return ask('上次没有人被击飞。你想让下次击飞的高度低一点吗？')
    if(canShrink&&canLower&&multiple)
      return ask('是想让人飞得低一点，还是把范围缩小一点、少击飞几个人？')
  }
  if(shrink||!low&&!canLower&&multiple){
    if(!canShrink)return
    return {project:modify(p,selectedId,{area:scaled('area',owner.area,.8)}),selectedId}
  }
  if(!canLower)return ask('击飞已经很低了。你是想缩小范围吗？')
  if(p.locks.some(l=>l.id===target.id&&l.part==='casting'))throw Error('击飞的释放规则已锁定')
  const height=Math.max(.15,Math.round(move.height*.65*20)/20)
  const project=projectSchema.parse({...p,graph:{...graph,
    behaviors:{...graph.behaviors,[target.id]:{...move,height}}}})
  return {project,selectedId}
}
