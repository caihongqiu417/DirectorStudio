import type {Compiled,Node,View,XZ} from '../index.js'

const units='零一二三四五六七八九'
function numeral(s:string){
  const [t,o]=s.replaceAll('两','二').split('十')
  return o===undefined?units.indexOf(t):(t?units.indexOf(t):1)*10+(o?units.indexOf(o):0)
}
export function normalize(s:string){
  return s.normalize('NFKC').replace(/\s+/g,'')
    .replace(/[零一二三四五六七八九两]?十[一二三四五六七八九]?|[零一二三四五六七八九两](?=(?:米|层|度|倍|档|个|条|种|版|套|号|案|棵|点钟))/g,n=>String(numeral(n)))
    .replace(/(\d+)米半/g,(_,n)=>Number(n)+.5+'米').replace(/半米/g,'0.5米')
    .replace(/([左右东西南北前后])边儿/g,'$1边').replace(/挪动|挪挪|诺(?=[一两点\d左右])|移冻/g,'挪')
}
export const pointing=/这[一个件座栋只棵条盏块边里处儿]?|那[一个件座栋只棵条盏块边里处儿]?|它|选[中好]|点的|刚才|上次|先前|原来/
export const change=/挪|移动?|平移|搬|推|转|改|换|调|缩|放大|加宽|加高|升高|降低|变[大宽小高矮]|高[度点些]|宽[度点些]|矮[点些]|大[点些]|小[点些]|重画|染|删|去掉|移除|拿掉|清掉|清空|去除|复制|解锁|锁住|隐藏/
export const destruction=/删|去掉|移除|拿掉|清掉|清空|去除|不要了/
export const add=/加|添|摆|放|种|建|造|铺|来|搭|修|做|画|弄|立|补|布置|点缀/
export const empty=/空[旷荡落白了的]?|单调|光秃|荒凉|贫乏|丰富|点缀|装饰|生机|绿意|绿化|草木|植被|生气/
// Only close ordinary omissions here. If the player supplied a subject,
// material or landmark, let the provider use the catalogue and references.
function residue(s:string){
  return s.replace(/这里|那里|这儿|那儿|那个|这个|这块|这片|这一带|这边|那边|刚才|附近|区域|画面|地方|感觉|有点|有些|一点|一些|一下|稍微|有些|给我|帮我|试试|可以|想要|不妨|随便|就好|[啊吗呢哇啦了吧的得些点很也又再挺太真好更先就下在给想要我了，,]/g,'')
}
export function unspecifiedFill(s:string){
  const rest=residue(s).replace(/单调|光秃秃?|荒凉|贫乏|丰富|点缀|装饰|生机|绿意|绿化|草木|植被|生气|东西|景物|布置|空[旷荡落白]*|[加添摆放种来做弄补]/g,'')
  return !rest&&(empty.test(s)||add.test(s))
}
export function unspecifiedPath(s:string){
  return route.test(s)&&!residue(s).replace(/走法|方案|路线|小径|通道|步道|道路|小路|路|(?:1|2)种|1?条|沿这笔|笔迹|[按沿着加添来画做修铺建条宽度]|[\d.]+米/g,'')
}
export const spread=/挤|密[集了啦]|太密|疏[松散朗开]|稀[疏点一]|松[一点些散开]|拉开|分[开散]|散开|留白|间距|开阔/
export const mood=/吓|惊悚|恐怖|阴[森冷郁沉]|诡|瘆|渗人|害怕|幽[暗深]|可怕|压抑|神秘|紧张|不安|阴凉/
export const bright=/别.{0,4}[暗黑]|不要.{0,4}[暗黑]|不[能要许想太可变]?[暗黑]|看得清|明亮|亮度.{0,3}(?:保|不)|保.{0,4}(?:亮度|光线)/
export const sky=/雾|云|风[力速]|光照|曝光|太阳|阳光|天空|天气|季节|黄昏|早晨|傍晚|白天|黑夜|夜[晚里]|时[钟刻间]|湿[度润]|色温|氛围|气氛|亮度/
export const terrain=/地形|地面|地势|地貌|海拔|水位|起伏|山谷|山脊|海岸|平地|丘陵/
export const route=/路|小径|步道|通道|路线/
export const bend=/绕|迂回|弯[曲弯一加点些]?|曲折/
const protect=/保留|保持|留着|留下|照旧|原样|原位|不动|别动|别碰|不碰|别改|不改|不变|别变|别移|不要动|不要改|不要碰|保护|不删除|不删|留住|别删/
const negative=/别(?!的|处)|不许|不要|不用|禁止|不能|不想|不准|不加|不放|不改|不动|不删|无需|不需要/
export function parse(raw:string){
  const original=normalize(raw)
  const ordinal=original.match(/第(\d+)(?:种|版|个方案|套|案|个草案)/)
  const choice=ordinal?Number(ordinal[1])-1:undefined
  // A correction invalidates only the rejected phrase. Keep earlier limits.
  const text=original.replace(ordinal?.[0]??'','').replace(/(?:不是|并非)[^,，。;；]*?(?:[,，]?(?:而是|是))/g,'')
    .replace(/(?:往|向|朝)[东西南北左右前后][^,。;]*,(?:不对|说错了|改口|改成|改往)(?=,|往|向|朝)/g,'')
    .replace(/(?:还是|算了|改口|说错了|重新来|回到|就要|沿用|换回|刚才的)(?=[,，。;；!！]|$)/g,'')
  const clauses=text.replace(/(但是|不过|而是|改为|但|只改|只把|只动|只要)/g,',$1')
    .split(/[,，。!?！？;；]/).map(s=>s.replace(/^(?:但[是]?|不过|而是)/,'')).filter(Boolean)
  const keep:string[]=[],bans:string[]=[],tasks:string[]=[]
  for(const part of clauses){
    // "动 A 别动 B" has no punctuation. Split on the prohibitive, retaining
    // both the positive action and its negative complement.
    const i=part.search(negative)
    if(i>0&&change.test(part.slice(0,i))&&!protect.test(part.slice(0,i))){
      tasks.push(part.slice(0,i))
      const end=part.slice(i)
      bans.push(end)
      if(protect.test(end))keep.push(end)
    }else if(negative.test(part)&&!/(?:别|不要|不要再|不用|不能).{0,4}(?:挤|密)/.test(part)){
      bans.push(part)
      if(protect.test(part))keep.push(part)
    }else if(protect.test(part)&&!spread.test(part))keep.push(part)
    else tasks.push(part)
  }
  const command=tasks.filter(s=>!['不对','改主意了','说错了'].includes(s)).join('，')
  const discard=choice===undefined&&/^(?:算了,?)?(?:算了|算啦|不要了|撤回|取消|放弃|先不改了|不改了|先不做了|作废|丢掉|不要|停)(?:这[个次版张]|刚才的)?(?:草稿|草案|方案|预览|改动|修改)?[吧啦了。!！]*$/.test(original)
  return {original,choice,keep,bans,command,discard}
}

export function nameHits(text:string,nodes:Node[]){
  // Names come from the document, including imported items. Prefer a longer
  // contained name. A duplicate name is never a licence to edit all copies.
  const matches=nodes.filter(n=>text.includes(normalize(n.name))&&normalize(n.name).length)
  const names=[...new Set(matches.map(n=>n.name))].sort((a,b)=>b.length-a.length)
  const found=new Set<string>()
  let rest=text
  for(const name of names)if(rest.includes(normalize(name))){
    rest=rest.replaceAll(normalize(name),'')
    found.add(name)
  }
  return matches.filter(n=>found.has(n.name)).map(n=>n.id)
}

export function axes(view?:View){
  const dx=view?view.target[0]-view.eye[0]:0,dz=view?view.target[2]-view.eye[2]:0
  const len=Math.hypot(dx,dz)
  const forward:XZ=len<1e-5||view?.ortho?[0,-1]:[dx/len,dz/len]
  const right:XZ=[-forward[1],forward[0]]
  return {forward,right}
}
export function direction(word:string,view?:View):XZ{
  const {right,forward}=axes(view)
  const options:Record<string,XZ>={东:[1,0],西:[-1,0],南:[0,1],北:[0,-1],
    左:[-right[0],-right[1]],右:right,前:forward,后:[-forward[0],-forward[1]]}
  return options[word]
}
export function sideOf(text:string){
  return text.match(/(?:最|靠|画面|镜头|屏幕|选|改|^)([左右])(?:边|侧|面|手|方|的|那|这|$)/)?.[1]
}
export function extreme(site:Compiled,ids:string[],side:string,view?:View){
  const dir=direction(side,view)
  const points=ids.flatMap(id=>{
    const n=site.byId.get(id)
    if(!n)return []
    const p=site.ground.roads.get(id)?.curve.at(.5).point??[n.position[0],n.position[2]]
    return [{id,d:p[0]*dir[0]+p[1]*dir[1]}]
  }).sort((a,b)=>b.d-a.d)
  // Sub-centimetre ties are visually ambiguous.
  if(points.length&&(!points[1]||points[0].d-points[1].d>.01))return [points[0].id]
  return []
}
