export interface MixSettings {
  masterDb:number
  musicDb:number
  sfxDb:number
  /** 最大让位量为正数 dB，空列表表示所有音效均可触发。 */
  duckDb:number
  ducking:boolean
  duckKinds?:readonly string[]
  /** master、music、sfx 或单个事件种类。 */
  muted:readonly string[]
  solo?:string
  gainsDb:Readonly<Record<string,number>>
  /** 仅对整部作品的首尾淡入淡出。循环素材可保留 0。 */
  fadeMs?:number
}

export const defaultMix:MixSettings=Object.freeze({
  masterDb:0,musicDb:-9,sfxDb:0,duckDb:8,ducking:true,
  muted:Object.freeze([]),gainsDb:Object.freeze({})
})

const subjects:[string,RegExp][]=[
  ['contact',/命中|击中|撞击|碰撞|接触|contact|impact/],
  ['release',/出手|发射|释放|release/],['charge',/蓄力|起势|聚气|charge/],
  ['flight',/飞行|飞过|拖尾|flight/],['miss',/落空|空挥|打空|miss/],
  ['shield',/护盾|盾牌|shield/],['field',/法阵|场地声|field/],
  ['dash',/位移|突进|闪现|冲刺|dash/],['shatter',/碎裂|破碎|shatter/],['step',/脚步|step/],
  ['music',/音乐|伴奏|配乐|背景乐|bgm|music/],
  ['sfx',/音效|效果音|技能声|sfx/],['master',/总音量|全部|整体|全局|所有声音|master/]
]
const down=/小一?点|轻一?些|小一?些|轻一?点|低一?点|更轻|更低|减弱|调小|调低|降低|减小|压低|减半|降|减|quieter|softer/
const up=/大一?点|响一?些|响一?点|大一?些|更响|加大|调大|调高|提高|增大|增强|突出|加强|增加|升高|louder/
const on=/取消静音|解除静音|打开|开启|恢复|加回|开起来|unmute|\bon\b/
const off=/关闭|关掉|静音|去掉|移除|不要|停掉|关了|关上|关$|mute|\boff\b/
const busKey=(target:string)=>target==='music'?'musicDb':target==='sfx'?'sfxDb':
  target==='master'?'masterDb':undefined

/** 只返回候选，不改写输入。无法辨认的子句留给宿主显示。 */
export function planMix(text:string,base:Partial<MixSettings>={}){
  const cfg:MixSettings={...defaultMix,...base}
  const muted=new Set(cfg.muted),gains={...cfg.gainsDb}
  if(cfg.duckKinds)cfg.duckKinds=[...cfg.duckKinds]
  const unresolved:string[]=[]
  for(const raw of text.normalize('NFKC').split(/[,。;!\n]|然后|再把|但是?|不过|同时/)){
    const s=raw.trim().toLowerCase()
    if(!s)continue
    if(/不动|不改|不变|保持|别动|不要改|(?:不要|别|不用)(?:把|将)?[^,。;!]{0,12}(?:静音|关|移除|去掉|调|降低|增强)/.test(s))continue
    if(/取消独听|取消独奏|退出独听|恢复全部|全部打开/.test(s)){
      delete cfg.solo
      if(/全部/.test(s))muted.clear()
      continue
    }
    const found=subjects.filter(([,re])=>re.test(s)).map(([key])=>key)
    const target=found[0]??(/^(静音|取消静音|解除静音)$/.test(s)?'master':undefined)
    const value=s.match(/([+-]?\s*\d+(?:\.\d+)?)\s*(db|分贝|%)/)
    const n=value?Number(value[1].replace(/\s/g,'')):undefined
    const relative=!/到|至|设为|改为|为/.test(s)
    if(/让位|避让|闪避|侧链|duck|自动压低|自动降低/.test(s)||
      (found.includes('music')&&target!=='music'&&/时|瞬间/.test(s)&&down.test(s))){
      if(off.test(s)&&!on.test(s)||/别让位|取消让位|不让位/.test(s)){cfg.ducking=false;continue}
      const kinds=found.filter(key=>!busKey(key))
      const depth=n===undefined?cfg.duckDb+(/更多|更强|多一?点/.test(s)?2:/更少|更弱|少一?点/.test(s)?-2:0):
        value![2]==='%'&&n>=0&&n<100?-20*Math.log10(1-n/100):Math.abs(n)
      if(!Number.isFinite(depth)||depth<0||depth>36){unresolved.push(raw.trim());continue}
      cfg.duckDb=depth
      cfg.ducking=true
      if(kinds.length||/所有|全部/.test(s))cfg.duckKinds=kinds
      continue
    }
    if(!target){unresolved.push(raw.trim());continue}
    if(/只听|独听|独奏|只留|只保留|solo/.test(s)){
      if(target==='master'){unresolved.push(raw.trim());continue}
      cfg.solo=target
      muted.delete(target)
      muted.delete('master')
      if(target!=='music')muted.delete('sfx')
      continue
    }
    if(on.test(s)){muted.delete(target);continue}
    if(off.test(s)){muted.add(target);continue}
    const key=busKey(target),prev=key?cfg[key]:gains[target]??0
    let db:number
    if(n!==undefined){
      if(value![2]==='%'){
        if(n<0||n>100){unresolved.push(raw.trim());continue}
        const factor=relative&&down.test(s)?1-n/100:relative&&up.test(s)?1+n/100:n/100
        if(!factor){muted.add(target);continue}
        db=(relative&&(up.test(s)||down.test(s))?prev:0)+20*Math.log10(factor)
      }else db=relative&&down.test(s)?prev-Math.abs(n):relative&&up.test(s)?prev+Math.abs(n):n
    }else if(/减半|一半/.test(s))db=prev-20*Math.log10(2)
    else if(down.test(s))db=prev-3
    else if(up.test(s))db=prev+3
    else {unresolved.push(raw.trim());continue}
    if(!Number.isFinite(db)||db< -96||db>24){unresolved.push(raw.trim());continue}
    if(key)cfg[key]=db
    else gains[target]=db
  }
  return {mix:{...cfg,muted:[...muted],gainsDb:gains},unresolved}
}

export function designMix(text:string,base?:Partial<MixSettings>):MixSettings{
  return planMix(text,base).mix
}
