import {graphRoot} from './board.js'
import {modify,type Project} from './document.js'
import type {Skill} from './model.js'

type Expression=NonNullable<Skill['expression']>
type Scale='weight'|'amplitude'
type Adjust=(before:number)=>number
type Change=Partial<Record<Scale,Adjust>>&{shade?:Expression['shade'],step?:Expression['step'],stride?:Adjust}
const defaults:Expression={weight:1,amplitude:1,shade:'light'}
const scale=(by:number):Adjust=>before=>Math.min(1.8,Math.max(.4,Math.round((before+by)*100)/100))

const strength='(?:打击力度|打击感|冲击力|冲击感|力度|力量感|力道|重量感|分量|发力)'
const swing='(?:(?:动作|挥动|挥舞|挥击|挥砍|挥剑|挥刀|摆动|攻击|出手|施法)(?:的)?)?幅度'
const qualifier='(?:再|更|也|都|统一|一起|十分|特别|非常|很|比较|有点|稍微|尽量|要|变得|调得|调|变|放|用|往)*'
const ending='(?:一点点|些许|一?[点些]儿?)?(?:了|吧)?的?'
const shade='(?:深色(?:系)?|暗色(?:系)?|墨黑色?|墨色|暗黑色?|黑紫色?|紫黑色?|黑色|深紫色|暗紫色|亮色(?:系)?|浅色(?:系)?|明亮色?)'

/** 只抽取动作表现的修饰。保留“重击”“范围大点”“剑更大”等原本有其它含义的词。 */
function extract(text:string){
  const change:Change={}
  let rest=text.trim().replace(/\s+/g,'')
    .replace(/(?:不要|别)(?:再)?(?:迈步|跨步|抬脚|上步)(?:了)?/g,'留在原地')
    .replace(/[。!！]+$/,'')
    .replace(/[,，;；]?(?:其他|其余|其它)(?:部分|技能|动作|参数)?(?:都|保持)?(?:不变|别动|不要动)$/,'')
  if(!rest||/[?？]|不要|取消|不改|别改|不想|不需要|背景|场景|地面颜色|衣服|肤色/.test(rest))return
  function amount(key:Scale,noun:string){
    const number=new RegExp(noun+'(?:改成|改为|调成|调到|设为|设置为|变成|到|为|是|[:：=])?([0-9]+(?:\\.[0-9]+)?)倍?','g')
    rest=rest.replace(number,(_,raw)=>{
      const n=Number(raw)
      change[key]=()=>{
        if(n<.4||n>1.8)throw Error('力度和动作幅度可以设置为 0.4 至 1.8 倍')
        return n
      }
      return ''
    }).replace(new RegExp('(?:恢复|还原)(?:默认|原来)?的?'+noun+'|'+noun+'(?:恢复|还原)(?:到)?(?:默认|原来)','g'),()=>{
      change[key]=()=>1
      return ''
    })
  }
  function adjust(key:Scale,prefix:string,more:string,less:string){
    const re=new RegExp(prefix+qualifier+'('+more+'|'+less+')'+ending,'g')
    const increase=new RegExp('^(?:'+more+')$')
    rest=rest.replace(re,(_,word)=>{
      change[key]=scale(increase.test(word)?.2:-.2)
      return ''
    })
  }
  amount('weight',strength)
  amount('amplitude',swing)
  rest=rest.replace(/(?:步法)?(?:改成|换成|换|改用|用|让|恢复)?(?:(左|右)脚(?:先)?(?:迈出|向前|踏出|迈|上步|在前)(?:一步)?|(?:留在原地|原地出手|原地不动|站在原地|原地打|自动换步))(?:吧)?/g,(word,side)=>{
    change.step=side?side==='左'?'left':'right':word.includes('自动')?'auto':'stay'
    return ''
  }).replace(/步幅(?:改为|改成|调到|调成|设为|到|为)?([0-9]+(?:\.[0-9]+)?)倍?/g,(_,n)=>{
    change.stride=()=>{
      if(+n<.4||+n>1.1)throw Error('步幅可以设置为 0.4 至 1.1 倍')
      return +n
    }
    return ''
  }).replace(/(?:步幅|步子|这一步|迈得)(?:再|更)?(大|小|远|近)(?:一?[些点])?/g,(_,word)=>{
    change.stride=n=>Math.max(.4,Math.min(1.1,Math.round((n+(/[小近]/.test(word)?-.2:.2))*10)/10))
    return ''
  })
  adjust('amplitude','(?:'+swing+'|动作|挥(?:动|舞|击|剑|刀|砍)?(?:得|的)?)',
    '舒展|放开|打开|展开|夸张|加大|拉大|增大|放大|更大|大|开|宽|提高|太小|不够大',
    '收敛|收住|收紧|收小|收|减小|缩小|小|降低|太大')
  adjust('weight',strength,'增强|加强|加大|提高|增大|强烈|强|大|足|狠|重|猛|太轻|不够强|不够重',
    '减弱|减小|减轻|减低|降低|弱|小|轻|柔和|太重')
  adjust('weight','(?:打击|打|砍|劈|敲|斩|出手|下手)(?:得|的|起来)?',
    '有力量|有力|狠|猛|沉|重(?!击)|太轻|不够重','轻|柔和|太重')
  rest=rest.replace(/(?:再|更|很|特别|非常)?(有力量感|有打击感|有冲击力|有力|用力|狠|猛|重|轻)(?:一?[点些]儿?|一些)(?:了|吧)?的?|(?:再|更)(有力量感|有打击感|有冲击力|有力|狠|猛|重(?!击)|轻)/g,(_,a,b)=>{
    change.weight=scale((a??b)==='轻'?-.2:.2)
    return ''
  })
  const tint=new RegExp('(?:特效|光效|配色|色调|颜色)?(?:都|统一|一起|也|再)*(?:换回|改回|恢复[到成为]?|还原[到成为]?|改成|改为|改用|换为|换成|切换到|调成|变成|使用|用|带有|带|要)?('+shade+')(?:的?(?:特效|光效|配色|色调|风格))?(?:了|吧)?的?','g')
  rest=rest.replace(tint,(_,word)=>{
    change.shade=/亮|浅/.test(word)?'light':'ink'
    return ''
  })
  if(!Object.keys(change).length)return
  rest=rest.replace(/^[,，、。;；]+|[,，、。;；]+$/g,'').replace(/[,，、。;；]{2,}/g,'，')
  function apply(s:Skill):Skill{
    const old=s.expression??defaults
    const expression:Expression={
      ...old,
      weight:change.weight?.(old.weight)??old.weight,
      amplitude:change.amplitude?.(old.amplitude)??old.amplitude,
      shade:change.shade??old.shade,
    }
    if(s.melee&&!s.animation&&!s.spin){
      if(change.step)expression.step=change.step
      if(change.stride)expression.stride=change.stride(old.stride??1)
    }else if(!change.weight&&!change.amplitude&&!change.shade)return s
    return {...s,expression}
  }
  return {text:rest,apply}
}

/** 创建时先识别剩余动作，再将修饰应用到新动作。不要对纯位移、计时等行为节点套用。 */
export function splitImpact(text:string):{text:string,apply:(s:Skill)=>Skill}|undefined{
  const parts=extract(text)
  if(!parts)return
  const core=parts.text.replace(/[,，、;；](?:这(?:一)?套|整套|整串|所有招|全部技能)(?:连招|动作)?(?:都|一起)?$/,'')
  if(!core||/^(?:这一下|这下|这一招|这招|这套|这一套|整套|整串|所有招|全部技能|这一段)$/.test(core))return
  return {text:core,apply:parts.apply}
}

function scope(text:string){
  let t=text.normalize('NFKC').replace(/[,、;。]/g,'')
    .replace(/^(?:请|帮我|我想要?|给我|只|把|将|让|给|改一下)+/,'')
    .replace(/(?:的|都|一起|统一|也|再)+$/,'')
    .replace(/普通攻击|[平普][aA]/g,'普攻').replace(/终极技能|终极技/g,'大招')
  const all=t.match(/^(?:所有|全部|每一?|全)(?:的)?/)
  const group=t.match(/^(?:这(?:一|整)?|整|整个|当前的?|本)(?:套|串|组|条|段连招|连招|连段)(?:的)?/)
  if(all||group)t=t.slice((all??group)![0].length)
  const number=t.match(/^(?:第([一二两三四五六七八九十\d]+)|最后一?)(下|段|招|击)(?:的)?/)
  if(number)t=t.slice(number[0].length)
  t=t.replace(/^(?:当前|选中|这|这个)(?:的|一)?(?:个|下|招|段|击)?(?:的)?/,'')
  if(!/^(?:普攻|强化普攻|技能|普通技能|大招|动作|招|招式|招数|段|下|连招|连段|攻击|特效)?$/.test(t))return
  const role=t==='普攻'||t==='强化普攻'?'basic':t==='大招'?'ultimate':
    !all&&!group&&!number&&/^(普通)?技能$/.test(t)?'skill':undefined
  const digits=number?.[1]?.replace('两','二').replace(/[一二三四五六七八九]/g,d=>String('一二三四五六七八九'.indexOf(d)+1))
    .replace(/(\d)?十(\d)?/,(_,a,b)=>(a??'1')+(b??'0'))
  return {all:!!all,group:!!group,role,ordinal:number?{index:digits?Number(digits)-1:undefined,node:number[2]==='段'}:undefined}
}

/** 只追改明确的选区。新建、关联、装配以及其他字段的修改交给原有创作入口。 */
export function impactEdit(p:Project,text:string,selection?:string):{project:Project,selectedId:string,whole?:boolean}|undefined{
  if(!p.skills.length)return
  const parts=extract(text)
  if(!parts)return
  const request=scope(parts.text)
  if(!request)return
  const {all,group,role,ordinal}=request
  const focus=selection||p.previewEntry
  if(focus&&!p.skills.some(s=>s.id===focus))throw Error('选中的动作已不存在，请重新选择')
  const behaviors=p.graph?.behaviors
  let targets=p.skills.filter(s=>!behaviors||!Object.hasOwn(behaviors,s.id))
  if(group){
    const roots=new Set(targets.map(s=>graphRoot(p,s.id)))
    if(!focus&&roots.size>1)throw Error('有多套动作，请先选中想改的连招')
    if(focus){
      const root=graphRoot(p,focus)
      targets=targets.filter(s=>graphRoot(p,s.id)===root)
    }
  }
  if(ordinal){
    const list=ordinal.node?p.skills:targets
    const target=ordinal.index===undefined?list.at(-1):list[ordinal.index]
    if(!target)throw Error('找不到指定的动作')
    targets=targets.filter(s=>s.id===target.id)
  }
  if(role){
    const bound=new Set(p.slots?.filter(s=>s.role===role).map(s=>s.entry))
    const assigned=targets.filter(s=>bound.has(s.id))
    const basic=targets.filter(s=>s.melee?.kind==='basic'||s.melee?.kind==='empowered')
    // 编排副本没有原槽位绑定。明确选中的副本优先，不能把追改写回来源工程的同名招式。
    const picked=!group&&!all&&targets.find(s=>s.id===focus)
    const inPreview=picked&&p.previewEntry&&graphRoot(p,picked.id)===graphRoot(p,p.previewEntry)
    if(picked&&(inPreview||bound.has(picked.id)||basic.includes(picked)&&role==='basic'||!bound.size))
      targets=[picked]
    else targets=assigned.length?assigned:role==='basic'?basic:[]
  }
  if(!targets.length)return
  if(!all&&!group&&!ordinal){
    const selected=targets.find(s=>s.id===focus)
    if(focus&&!selected&&!role)return
    if(!selected&&targets.length>1)throw Error('有多段动作符合，请先选中要改的那一段')
    if(selected)targets=[selected]
  }
  // modify 逐段校验锁定。中途拒绝时丢弃整份候选，原工程不变。
  let project=p
  for(const s of targets){
    const updated=parts.apply(s)
    if(updated!==s)project=modify(project,s.id,{expression:updated.expression})
  }
  if(project===p)return
  return {project,selectedId:focus&&(group||all||targets.some(s=>s.id===focus))?focus:targets[0].id,
    ...(group||all?{whole:true}:{})}
}
