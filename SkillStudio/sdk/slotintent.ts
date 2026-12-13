export type SlotRole = 'basic' | 'skill' | 'ultimate'
export type SlotIntent =
  | {type:'set'; items:{role:SlotRole; text:string}[]}
  | {type:'combo'; roles:SlotRole[]}

// 入口只携带类别。右侧的动作、蓝图名和条件交回创作入口解释。
const aliases:Record<string,SlotRole> = {
  普通攻击:'basic', 普攻:'basic', 平A:'basic', 普A:'basic',
  普通技能:'skill', 小技能:'skill', 技能:'skill',
  终极技能:'ultimate', 终极技:'ultimate', 大招:'ultimate'
}
const names = Object.keys(aliases).join('|')
const roleToken = new RegExp('^('+names+')')
const spokenNames = names.replaceAll('A','[AaＡａ]')
const assignment = new RegExp([
  /(?:^|(?<![，,、；;。\s])[，,、；;。\s]+)/.source,
  /(?:(?:然后|再|最后)\s*)?只?(?:(?:把|将|让|给)\s*)?(?:我的|角色的)?/.source,
  '('+spokenNames+')',
  /[ \t]*(?:(?:栏位|槽位|栏|位)[ \t]*)?(?:(?:就|也|再)[ \t]*)?/.source,
  /(设置成|设置为|绑定到|绑定为|绑定|换成|改成|改为|换为|设成|设为|改用|换用|使用|用|装上|配上|[:：=＝])/.source
].join(''),'g')
const reversed = new RegExp('^(?:把|将|用)\\s*([^，,、；;。\\n]+?)\\s*(?:设为|设置为|设成|绑定为|当作|作为|当)\\s*('+spokenNames+')$')
const otherSlot = new RegExp('[，,、；;。\\n]\\s*(?:先|再|把|然后)?(?:'+spokenNames+')(?:$|别|不要|不变|不动|(?:再|接|然后)(?:'+spokenNames+'))')
const joiner = /^(?:[,、;。+→]|->|接下来|紧接着|接着|然后|之后|随后|最后|再|后|衔接|接)+/
const countToken=/^(1[0-6]|[1-9一二两三四五六七八九十])(?:下|次)/
const numerals:Record<string,number>={一:1,二:2,两:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9,十:10}

function combo(source:string):SlotRole[]|undefined {
  let rest = source.replace(/^(?:连招|连段|组合技|技能组合)(?:顺序)?[:是]?/,'')
    .replace(/^先/,'').replace(/^(?:使用|用|放|打|开)/,'')
  const roles:SlotRole[] = []
  let mentions=0
  while(rest){
    const before=rest.match(countToken)
    if(before)rest=rest.slice(before[0].length)
    const match = rest.match(roleToken)
    if(!match)return
    mentions++
    rest = rest.slice(match[0].length)
    const after=rest.match(countToken)
    if(before&&after)return
    if(after)rest=rest.slice(after[0].length)
    const quantity=(before??after)?.[1]??'1'
    const count=numerals[quantity]??Number(quantity)
    for(let i=0;i<count;i++)roles.push(aliases[match[1]])
    const separator = rest.match(joiner)
    if(separator){
      rest = rest.slice(separator[0].length).replace(/^(?:使用|用|放|打|开)/,'')
      if(!rest)return
    }
  }
  // “两下普攻”仍由原动作编辑器处理。明确写了第二个入口才编排整棵子图。
  if(mentions>=2)return roles
}

function roleOf(token:string):SlotRole{
  return aliases[token.normalize('NFKC').toUpperCase()]
}

function isDetail(body:string){
  const first=body.split(/[，,、；;。\n]/,1)[0].trim()
  return /^(?:(?:这个|那个)?颜色|[深浅冰天]?[红绿蓝白金黄黑紫青橙粉]色|#[\da-f]{6}|[零一二两三四五六七八九十半\d.]+(?:秒|帧|米)(?:出手|冷却|蓄力|释放)?)$/i.test(first)
}

function settings(text:string):SlotIntent|undefined {
  // 引号内的标点与入口名属于原文。等长遮住后，仍然可以按原下标截取动作。
  const masked=text.replace(/「[^」]*」|“[^”]*”|"[^"]*"/g,s=>'_'.repeat(s.length))
  const heads=[...masked.matchAll(assignment)]
  if(heads[0]?.index!==0){
    const inverse=text.match(reversed)
    if(!inverse||!inverse[1].trim())return
    return {type:'set',items:[{role:roleOf(inverse[2]),text:inverse[1].trim()}]}
  }
  const items:{role:SlotRole;text:string}[]=[]
  for(const [i,head] of heads.entries()){
    const start=head.index+head[0].length
    const body=text.slice(start,heads[i+1]?.index).trim()
    if(!body||/^[，,、；;。]|^(?:什么|哪个|哪一|不用|不要|别改)/.test(body)||isDetail(body))return
    if(otherSlot.test(masked.slice(start,heads[i+1]?.index).trim()))return
    // “技能用完了”“普攻用起来太慢”是在评价上一轮预览。
    if(head[2]==='使用'&&/^(?:前|后|中|时)(?:[，,]|会|能|才|自动|生成|再|有|出现|产生|立即|就|让|放)/.test(body))return
    if((head[2]==='用'||head[2]==='使用')&&/^(?:完|起来|的时候|时(?:太|很|有|多|长|短|间|[\d，,])|了|尽|光了|掉|不了|得|多久|来|于)/.test(body))return
    items.push({role:roleOf(head[1]),text:body})
  }
  return {type:'set',items}
}

/** 只识别完整的装配或入口顺序。其他输入沿用原来的创作与追改流程。 */
export function parseSlots(text:string):SlotIntent|undefined {
  const source=text.trim().replace(/[。！!]+$/,'').trim()
    .replace(/^(?:(?:请|帮我|给我|我想要?|麻烦|给角色|给这个角色)\s*)+/,'')
    .replace(/^(?:配一套(?:技能)?|装配|配招|技能栏配置|技能栏(?=\s*[：:,，]))\s*[：:,，]?\s*/,'')
    .replace(/[，,；;。]\s*(?:其余|其他|其它)(?:的|位置|技能|部分)?(?:都|保持)?(?:不变|别动|不动|不要动)$/,'')
  if(!source||/[?？]|(?:吗|么|呢)$/.test(source))return
  const roles=combo(source.normalize('NFKC').replace(/\s+/g,'').toUpperCase())
  if(roles)return {type:'combo',roles}
  return settings(source)
}
