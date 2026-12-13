import {createSkill,isLocalPattern,modify,patternDefaults,projectSchema,skillSchema,type Changes,type Project} from './document.js'
import type {Form,Skill} from './model.js'
import {formLibrary} from '../vfx/generator.js'

export type BlockSlot='action'|'shape'|'path'|'impact'|'status'

const actions=['cast','gather','leap','sweep'] as const
const shapes=['wing','orb','ring','crystal'] as const
const paths=['line','arc','home','return','orbit'] as const
const impacts=['wave','bloom','spiral','shards','none'] as const
const statuses=['freeze','slow','root','haste','silence','none'] as const
const forms=new Map<string,Form>([0,1,5,6].map(i=>['form'+i,formLibrary[i].form]))

function has<T extends string>(options:readonly T[],key:string):key is T{
  return options.some(v=>v===key)
}

export function createBlockSkill(name:string):Skill{
  const result=skillSchema.safeParse({...createSkill(name),shape:'orb',count:1,path:'line',
    target:'enemy',effect:'none',impact:false})
  if(!result.success)throw Error('技能名称需要 1 至 42 个字符')
  return result.data
}

/** 读取实际生效的选项。精调过的自由造型不按外观近似猜测原模板。 */
export function blockValue(skill:Skill,slot:BlockSlot):string{
  switch(slot){
    case 'action':return !skill.animation&&has(actions,skill.action)?skill.action:'custom'
    case 'shape':{
      if(!skill.body)return 'custom'
      if(has(shapes,skill.shape))return skill.shape
      if(skill.shape==='custom'&&skill.form){
        for(const [key,form] of forms){
          if((Object.keys(form) as (keyof Form)[]).every(k=>skill.form![k]===form[k]))return key
        }
      }
      return 'custom'
    }
    case 'path':
      if(skill.pattern==='sweep'||skill.pattern==='field')return skill.pattern
      return has(paths,skill.path)?skill.path:'custom'
    case 'impact':{
      if(!skill.impact)return 'none'
      const burst=skill.look?.burst??'bloom'
      return has(impacts,burst)?burst:'custom'
    }
    // status 控制图形可见性，隐藏图形不会解除已配置的控制效果。
    case 'status':return has(statuses,skill.effect)?skill.effect:'custom'
    default:return 'custom'
  }
}

function patch(skill:Skill,slot:BlockSlot,key:string):Changes{
  switch(slot){
    case 'action':
      if(has(actions,key))return skill.animation?{action:key,animation:undefined}:{action:key}
      break
    case 'shape':{
      const form=forms.get(key)
      if(form)return {shape:'custom',form:{...form},body:true}
      if(has(shapes,key))return skill.form?{shape:key,body:true,form:undefined}:{shape:key,body:true}
      break
    }
    case 'path':{
      if(key==='sweep'||key==='field')return patternDefaults(skill,key)
      if(!has(paths,key))break
      const flight:Changes=skill.pattern?{...patternDefaults(skill,'flight'),pattern:undefined}:{}
      // 环绕自己和螺旋飞向敌人共用同一轨迹类型，目标决定实际运动。
      if(key==='orbit')return {...flight,path:key,target:skill.effect==='none'||skill.effect==='haste'?'self':'enemy'}
      if(skill.target==='self'&&skill.effect==='haste')throw Error('请先移除自身加速，再切换飞行路线')
      return {...flight,path:key,target:skill.target==='self'||isLocalPattern(skill)?'enemy':skill.target}
    }
    case 'impact':
      if(!has(impacts,key))break
      if(key==='none')return {impact:false}
      return {impact:true,look:{...skill.look,burst:key}}
    case 'status':
      if(!has(statuses,key))break
      if(key==='none')return {effect:'none'}
      if(isLocalPattern(skill))return {effect:key,status:true,target:'self',path:'line'}
      // 自身目标只在环绕时保留飞行体。把目标、轨迹和效果放在同一笔编辑中。
      if(key==='haste')return {effect:key,status:true,target:'self',path:'orbit'}
      return {effect:key,status:true,target:'enemy'}
  }
  throw Error('未知的技能积木')
}

/** 由 modify 统一检查所有受影响的锁，调用者可把结果送入 Session.propose。 */
export function applyBlock(p:Project,id:string,slot:BlockSlot,key:string):Project{
  const skill=p.skills.find(s=>s.id===id)
  if(!skill)throw Error('没有选中的技能')
  const edited=modify(p,id,patch(skill,slot,key))
  const result=projectSchema.safeParse(edited)
  if(!result.success){
    const issue=result.error.issues[0]
    throw Error(issue.code==='custom'?issue.message:'请检查工程参数')
  }
  return result.data
}
