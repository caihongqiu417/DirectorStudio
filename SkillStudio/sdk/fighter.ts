import {behaviorNames,type Behavior} from './behavior.js'
import {createBlockSkill} from './blocks.js'
import {graphOf,reviseGraph} from './board.js'
import {fields,modify,type Changes,type Project} from './document.js'
import type {Skill} from './model.js'

type Kind=NonNullable<Skill['melee']>['kind']
type Draft={project:Project,selectedId:string}
const travelDefaults={
  through:{name:'穿身',distance:6.8},
  return:{name:'回到起点',distance:8}
}
type Travel=keyof typeof travelDefaults
type Step={land?:boolean}&(
  {kind:Kind,launch:boolean}|{kind:'dash',distance:number,travel?:Travel,launch?:never}
)
const names:Record<Kind,string>={basic:'普攻',heavy:'重击',rising:'上挑',empowered:'强化普攻',sweep:'横扫'}
const kinds:Record<string,Kind>={普攻:'basic',重击:'heavy',上挑:'rising',强化普攻:'empowered',横扫:'sweep',技能:'sweep'}
const round=(v:number)=>Math.round(v*1000)/1000
const afterLanding=/^(?:等(?:对手|敌人|他)?)?落地(?:后)?/

function preset(kind:Kind,index=0){
  const next=index%2===1
  const pose={
    basic:    {release:next?.3:.35,chain:next?.44:.49,recovery:.4,area:1.65,power:next?.95:.85,color:'#71e9ff',accent:'#d3fcff'},
    heavy:    {release:.55,chain:.8,recovery:.6,area:1.9,power:1.35,color:'#ff9e53',accent:'#ffedb3'},
    rising:   {release:.4,chain:.6,recovery:.55,area:1.85,power:1.15,color:'#8fafff',accent:'#eff3ff'},
    empowered:{release:.4,chain:.64,recovery:.55,area:1.95,power:1.3,color:'#ffc85a',accent:'#fff8ca'},
    sweep:    {release:.45,chain:.7,recovery:.6,area:2.55,power:1.1,color:'#78e9bf',accent:'#efffd7'},
  }[kind]
  const {chain,...timing}=pose
  const strong=kind==='heavy'||kind==='empowered'
  return {name:names[kind],...timing,melee:{kind,chain},action:'sweep',hand:'right',
    pattern:'sweep',prop:'blade',target:'self',charge:strong,impact:true,cooldown:0,
    duration:strong?.6:.4,trail:strong?.3:.2,glow:strong?1.15:.9,sound:strong?'pulse':'wind'} as const
}

/** 出手、允许接招和收势均以秒计。普攻按连打顺序变换节拍，始终由同一只手持刃。 */
export function createStrike(kind:Kind,index=0):Skill{
  return {...createBlockSkill(names[kind]),...preset(kind,index)}
}

function normalize(text:string){
  return text.normalize('NFKC').replace(/\s+/g,'').replace(/[。!！]+$/,'')
    .replace(/[,。;]?(?:其余|其他)(?:部分|段落|段)?(?:都|保持)?(?:不变|别动|不要动)$/,'')
    .replace(/普通攻击|普通平砍|平砍|平[aA]|普[aA]/g,'普攻')
    .replace(/(?:穿过|越过|穿越)(?:对手|敌人|目标|对方)|绕到(?:对手|敌人|目标|对方)(?:的)?身后/g,'穿身')
    .replace(/(?:回到|返回|回)(?:原地|起点|原位|初始位置)/g,'回位')
    .replace(/上挑斩/g,'上挑').replace(/上?挑飞/g,'上挑击飞').replace(/衔接/g,'后接')
    .replace(/两/g,'二').replace(/半米/g,'0.5米')
    .replace(/[零一二三四五六七八九十]+(?:点[零一二三四五六七八九]+)?(?=米|下|次|连|个|段|招|击|步|套)/g,s=>
      s.replace(/[零一二三四五六七八九]/g,c=>String('零一二三四五六七八九'.indexOf(c)))
        .replace(/(\d)?十(\d)?/,(_,a,b)=>(a??'1')+(b??'0')).replace('点','.'))
    .replace(/^(?:请|帮我|我想要?|给我|来|做|生成|设计|新建|要|把|将|让|只|1套|1个|个)+/,'')
    .replace(/^在(?=第|最后)/,'')
}

// 追改只碰明确指出的这一段。升级保留接招时机、手调范围和自定造型。
function tune(p:Project,s:Skill,text:string):Draft|undefined{
  if(!s.melee)return
  const t=text.replace(/^(?:这1?下|这1?招|这1?段|当前|选中|普攻|重击|上挑|横扫|的|再|攻击|出手|打得)*/,'')
  let values:Changes
  if(/^(?:改|换|变|升级|改成|改为|换成|变成|升级为)?强化(?:版|普攻)?$/.test(t)){
    const old=preset(s.melee.kind),strong=preset('empowered')
    values={melee:{...s.melee,kind:'empowered'}}
    for(const key of ['name','color','accent','glow','charge','sound','power'] as const){
      if(s[key]===old[key]||key==='power'&&s.melee.kind==='basic'&&s.power===preset('basic',1).power)
        Object.assign(values,{[key]:strong[key]})
    }
  }else if(/^(?:速度|动作|节奏|攻速|出招|打)?再?(?:加快|加速|提速|更快|快一?[点些]|太慢了?|调快)(?:一?[点些])?$/.test(t)){
    const release=Math.max(fields.release.limits![0],round(s.release*.8))
    const recovery=Math.max(fields.recovery.limits![0],round(s.recovery*.8))
    // 缩短起势和收势，尽量保留出手后到允许接招的间距。
    const chain=Math.max(release,round(release+Math.min(s.melee.chain-s.release,recovery-.03)))
    values={release,recovery,melee:{...s.melee,chain}}
  }else{
    const range=t.match(/^(?:把|改)?(?:攻击|打击|接触)?(?:范围|距离|半径)(?:改|调|调到|改为|改成|改到|设为|设置为|变成|再)?(\d+(?:\.\d+)?米?|[大小远近]一?[点些]|更[大小]|(?:扩大|缩小|放大|加大|变小|变大)(?:一?[点些])?)$/)
    if(!range)return
    const amount=range[1],area=/^\d/.test(amount)?parseFloat(amount):round(s.area*(/小|近/.test(amount)?.8:1.2))
    if(area<=0||area>fields.area.limits![1])throw Error('近战范围需要大于 0 米且不超过 8 米')
    values={area}
  }
  return {project:modify(p,s.id,values),selectedId:s.id}
}

/** 只接受能完整读成连招的句子。带有其他效果或造型要求时，交还给常规创作入口。 */
function steps(input:string,afterLaunch=false):Step[]|undefined{
  let t=input.replace(/^(?:连招|连击|连段|技能组合|组合技|[:：])+/,'')
    .replace(/(强化普攻|普攻|重击|横扫|上挑)(\d+)(?:下|次|连)/g,'$2下$1')
  const result:Step[]=[]
  let land=afterLaunch
  while(t){
    t=t.replace(/^(?:[,、。;，+→]|先|然后|之后|接着|再|后|接|补|打|最后|紧接着|连|来|放|用|使出|1下)+/,'')
    const landed=t.match(afterLanding)
    if(landed){
      if(!result.at(-1)?.launch)return
      land=true;t=t.slice(landed[0].length);continue
    }
    const dash=t.match(/^(穿身|回位|(?:突进|冲刺|冲)(?:到|至|向)?(?:对手|敌人|目标|对方)?(?:的)?(?:身边|面前|跟前|身前|旁边)?)(?:(?:上限|最多)?(\d+(?:\.\d+)?)米)?/)
    if(dash){
      const travel=dash[1]==='穿身'?'through':dash[1]==='回位'?'return':undefined
      const distance=dash[2]?Number(dash[2]):travel?travelDefaults[travel].distance:5
      if(distance<=0||distance>24)throw Error('请检查突进距离')
      result.push({kind:'dash',distance,travel,land})
      t=t.slice(dash[0].length)
    }else{
      const hit=t.match(/^(?:(\d+)(?:下|次|段|连|个))?(强化普攻|普攻|重击|上挑|横扫|技能)(?:1?下)?([,，]?(?:命中后?|并|带)?击飞)?/)
      if(!hit)return
      const count=Number(hit[1]??1)
      if(count<1||count+result.length>16)throw Error('本工程最多 16 段')
      for(let i=0;i<count;i++)result.push({kind:kinds[hit[2]],launch:!!hit[3],land:!i&&land})
      t=t.slice(hit[0].length)
    }
    land=false
  }
  if(!land&&result.some(n=>n.kind!=='dash'||n.travel))return result
}

/** 创建独立候选，不移动演员。普通 finish 可在接招点切换，击飞由真实命中被动触发。 */
export function fighterEdit(p:Project,text:string,id?:string):Draft|undefined{
  let t=normalize(text)
  if(!t||/不要|取消|删掉|去掉|移除|不再|不想|别改/.test(t))return
  const ordinal=t.match(/^(?:第(\d+)|最后1?)(段|步|招|个节点|下|次|击)(?:的)?/)
  const list=ordinal&&/下|次|击/.test(ordinal[2])?p.skills.filter(s=>s.melee):p.skills
  let selected=ordinal?list[ordinal[1]?Number(ordinal[1])-1:list.length-1]:
    id?p.skills.find(s=>s.id===id):p.skills.at(-1)
  if(ordinal)t=t.slice(ordinal[0].length)
  if(selected?.melee&&(ordinal||id||p.skills.length===1)){
    const edit=tune(p,selected,t)
    if(edit)return edit
  }
  // 职业只提供上下文，不隐含任何出手、位移或接招顺序。
  const role=t.match(/^(?:(?:近战|远程|战士|法师|刺客|射手|坦克|辅助|剑士|弓手|职业|角色)(?:型|的)?)+(?:技能组合|组合技|技能|连招|连击|连段)*[,、:]*/)
  if(role){
    t=t.slice(role[0].length)
    if(!t)throw Error('请描述角色要做的具体动作，例如「穿过对手，横扫，回到原地」')
  }
  const weave=/^(?:普攻(?:中|间)?穿插技能|技能(?:中|间)?穿插普攻)$/.test(t)
  if(weave)t='普攻接横扫再接普攻'
  if(!/普攻|上挑|重击|横扫|穿身|回位/.test(t))return
  if((ordinal||id)&&!selected)throw Error('找不到指定的节点')
  const landed=t.match(afterLanding)
  if(landed)t=t.slice(landed[0].length)
  const prefix=t.match(/^(?:在|给)?(?:已有|当前|选中的?|这招|这个|该)?(?:技能|招式)?(?:释放|结束|收势)?(?:之后|后面|后|接着|再接|再补|追加|补|接|加上|加|插入)(?:再|接|加|补|上(?!挑)|打|插入|1次|1个|1下)*/)
  const append=!!(prefix||landed)&&!!selected
  if(prefix&&(append||!/^技能后/.test(t)))t=t.slice(prefix[0].length)
  const plan=steps(t,!!landed)
  if(!plan)return
  const graph=graphOf(p),edges=[...graph.edges],behaviors={...graph.behaviors},skills=[...p.skills]
  if(landed){
    const edge=edges.find(e=>e.when==='contact'&&behaviors[e.to]?.kind==='launch'&&(e.from===selected?.id||e.to===selected?.id))
    selected=skills.find(s=>s.id===edge?.to)
    if(!selected||!skills.some(s=>s.id===edge?.from&&s.melee))throw Error('请先选中带击飞的近战动作')
  }
  const total=plan.reduce((n,s)=>n+1+Number(!!s.launch),0)
  if(skills.length+total>16)throw Error('本工程最多 16 段')
  // 在已有主线中间插入时保留后续连段，其他分支仍由原节点触发。
  const tail=append?edges.filter(e=>e.from===selected!.id&&e.when==='finish'&&!e.passive):[]
  if(tail.length>1)throw Error('这一段有多条后续连线，请先选定一条连招')
  const continuation=tail[0]
  if(continuation)edges.splice(edges.indexOf(continuation),1)
  function behavior(move:Behavior,name=behaviorNames[move.kind]){
    const node=createBlockSkill(name)
    node.sound='off';node.color='#81eed2'
    behaviors[node.id]=move
    return node
  }
  let previous=append?selected:undefined,basic=previous?.melee?.kind==='basic'?1:0
  let lastLaunch=landed?selected:undefined
  for(const [i,step] of plan.entries()){
    let node:Skill
    if(step.kind==='dash'){
      const {distance,travel}=step
      node=travel
        ?behavior({kind:'dash',distance,height:0,duration:.35,travel},travelDefaults[travel].name)
        :behavior({kind:'dash',distance,height:0,duration:.4})
    }else node=createStrike(step.kind,step.kind==='basic'?basic++:0)
    skills.push(node)
    // 直接等击飞结束，保留 20 毫秒的落地余量。挥空时没有击飞，后续也不会触发。
    const from=step.land?lastLaunch:previous
    if(from)edges.push({from:from.id,to:node.id,when:'finish',passive:false,
      wait:step.land?.02:i===0&&continuation?continuation.wait:0})
    lastLaunch=undefined
    if(step.launch){
      lastLaunch=behavior({kind:'launch',distance:0,height:1.2,duration:.68})
      skills.push(lastLaunch)
      edges.push({from:node.id,to:lastLaunch.id,when:'contact',passive:true,wait:0})
    }
    previous=node
  }
  if(continuation)edges.push({...continuation,from:previous!.id,wait:landed?continuation.wait:0})
  const updated={...graph,...Object.keys(behaviors).length>0&&{behaviors}}
  const project=reviseGraph({...p,skills,graph:updated},edges,graph.positions)
  return {project,selectedId:skills[p.skills.length].id}
}
