import {actorAt,createSkill,emptyProject,patternDefaults,pt,type Project} from '../../sdk/document.js'
import type {Skill} from '../../sdk/model.js'

export type Pattern=NonNullable<Skill['pattern']>
export type Design='tide'|'silk'
export const blank=():Project=>({...emptyProject(),actors:[
  actorAt(1,'astral',0,-1.15,0),actorAt(7,'ember',1,1.25,.12)
]})

export function composition(design:Design,pattern:Pattern):Project{
  const wave=design==='tide',field=pattern==='field',flight=pattern==='flight'
  const p=blank()
  const x=flight?2.52:field?1.02:1.18
  p.actors[0].pos=pt(flight?-x:field?-.42:-1.02,0)
  p.actors[1].pos=pt(x,field?.88:.09)
  p.aim=pt(Math.round((x+.44)*100)/100,.07)
  const base=createSkill(wave?'月相潮汐':'金红绫光',design+'-'+pattern)
  const s:Skill={
    ...base,...patternDefaults(base,pattern),pattern,prop:'none',
    release:.8,recovery:.87,action:flight?'cast':field?'gather':'sweep',
    hand:field?'center':'right',shape:wave?'ring':'wing',
    size:wave||pattern==='sweep'?.52:.47,glow:1.2,sound:wave?'wind':'pulse',trail:.55,density:1.13,count:1,speed:5.35,
    bend:.41,lift:.65,path:flight?'arc':'line',area:flight?1.24:field?2.32:2.57,
    color:wave?'#1cd9e5':'#ed172e',accent:wave?'#d7fcff':'#ffbd38',
    look:wave?{burst:'wave',charge:'#69f7eb',impact:'#25b7ff',trail:'#1063d9'}:
      {burst:'bloom',charge:'#ff5317',impact:'#ff5417',trail:'#c41148'},
    effect:wave||pattern==='sweep'?'slow':'root',duration:1.25,
    cameraKeys:[
      {at:0,eye:{x:-1.2,y:2.7,z:flight?6.8:5.7},focus:{x:flight?-1.2:-.6,y:1,z:0}},
      {at:.77,eye:{x:.24,y:3.3,z:flight?6.8:5.25},focus:{x:flight?-.52:0,y:1,z:0}},
      {at:flight?1.69:1.24,eye:{x:flight?1.3:2,y:field?5.1:2.8,z:flight?5.2:5.6},focus:{x:flight?1.14:.16,y:1.03,z:.16}},
      {at:flight?3.3:2.7,eye:{x:1.72,y:3.46,z:flight?7.7:6.5},focus:{x:0,y:1,z:0}}
    ]
  }
  return {...p,skills:[s]}
}

export function swapped(project:Project):Project {
  const p=structuredClone(project)
  for(const actor of p.actors)actor.pos=pt(-actor.pos.x,-actor.pos.z)
  p.aim=pt(-p.aim.x,-p.aim.z)
  return p
}

/** Auxiliary cast is a local self cue. It never adds a contact on the other actor. */
export function layered(project:Project):Project{
  const p=structuredClone(project)
  if(p.skills.length!==1||p.graph||p.skills[0].link)throw Error('请先选一个独立主题')
  const main=p.skills[0]
  const under:Skill={...main,id:'echo',name:'脚下余韵',pattern:'field',target:'self',effect:'haste',
    release:.25,area:.91,charge:false,impact:false,status:false,tail:false,glow:.25,
    duration:.54,size:.16,sound:'off',count:1}
  main.link={next:under.id,when:'release',wait:0,passive:true}
  p.skills.push(under)
  return p
}

export function miss(project:Project):Project{
  const p=swapped(project)
  const target=p.actors[1]
  if(!target)throw Error('缺少第二位演员')
  const s=p.skills[0]
  if(s.pattern==='sweep'||s.pattern==='field'){
    const c=p.actors[0].pos
    const forward=Math.atan2(p.aim.x-c.x,p.aim.z-c.z)
    const d=s.area+target.radius+.62
    target.pos=pt(c.x+d*Math.sin(forward+.26),c.z+d*Math.cos(forward+.26))
  }else{
    // Aim at a world-space mark so the projectile does not retarget the new position.
    s.target='ground'
    target.pos=pt(target.pos.x,target.pos.z+2.66)
  }
  return p
}
