import {contains,horizontal,outline,worldXZ,dist,type Compiled,type Op,type Selection,type Sky} from '../index.js'
import {bright,destruction,mood,sky,terrain,parse} from './language.js'

const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b)
const properties:Record<string,RegExp>={
  width:/宽/,height:/高|矮/,depth:/深/,floors:/层数|\d层|加层/,floorHeight:/层高/,
  roof:/顶/,tiles:/瓦/,wall:/外墙|墙面|材质/,surface:/材质|表面|路面/,position:/位置|移动|平移|挪|移|往|向[东西南北左右前后]|偏|搬|推|原位/,
  rotation:/旋转|转|朝向/,scale:/大小|尺寸|缩|放大/,tint:/色/,name:/名字|名称|改名/,
  density:/密度|疏密/,asset:/模型|资产|换成|替换/,entry:/门/,power:/功率|亮度/,points:/走向|路线|路径|重画|弯|绕/,
  gradeLimit:/坡度|整平/,visible:/隐藏|显示/,anchor:/关联|跟随/,rest:/支撑|跟随/,glow:/窗光/,trim:/装饰|梁柱/,
  haze:/雾/,hour:/时间|时刻|点钟|白天|夜|晚|早|午|黄昏|凌晨|\d点/,season:/季|春|夏|秋|冬/,
  cloud:/云/,wind:/风/,sun:/太阳|日光/,wet:/湿|雨|干/,exposure:/曝光|亮度/,warmth:/冷|暖|色温/,azimuth:/方位/,
}
export function fieldWords(text:string){
  return Object.keys(properties).filter(k=>properties[k].test(text))
}
type Policy={
  selection:Selection
  targets:string[]
  keep:string[]
  words:ReturnType<typeof parse>
  mode:'add'|'edit'|'sky'|'general'
  scoped?:boolean
  start?:{location?:string,weather:string[]}
}

/** Never trust a summary, a target name or even the action list as proof
 * of locality. Reconciliation and instancing can move unrelated objects. */
export function audit(before:Compiled,after:Compiled,ops:Op[],policy:Policy){
  const {selection,targets,words,mode,keep}=policy
  const {command,original}=words
  const allowed=new Set(targets),protectedIds=new Set(keep)
  const fail=(reason:string):never=>{throw Error(reason)}
  const deny=words.bans.concat(words.keep).join('，')
  const forbid=fieldWords(deny)
  const mentioned=fieldWords(command)
  function checkFields(a:object,b:object,exact:boolean){
    for(const key of new Set([...Object.keys(a),...Object.keys(b)])){
      if(same(Reflect.get(b,key),Reflect.get(a,key))||key==='body')continue
      if(forbid.includes(key)&&(!mentioned.includes(key)||words.keep.some(k=>properties[key].test(k))))
        fail('这会动到要求保留的属性。')
      if(key==='visible'&&!mentioned.includes(key))fail('这会改变物件的可见性。')
      if(exact&&mentioned.length&&!mentioned.includes(key))fail('这次还会多改一项属性。')
    }
  }
  const old=new Map(before.world.nodes.map(n=>[n.id,n]))
  const next=new Map(after.world.nodes.map(n=>[n.id,n]))
  const promoting=new Set(targets.flatMap(id=>{
    const n=before.byId.get(id)
    return n?.sample!==undefined?[n.sourceId]:[]
  }))
  const promoted=ops.filter(op=>op.op==='insert')
  if(mode==='edit'&&promoted.length){
    const samples=targets.filter(id=>before.byId.get(id)?.sample!==undefined)
    if(promoted.length!==samples.length||promoted.some(op=>op.node.body.kind!=='prop'))
      fail('这次还会多放物件。')
    // At extraction the interpreter first inserts a copy and then edits it.
    // Check the very same property limits as for an authored object.
    for(const op of promoted){
      const n=next.get(op.node.id)
      if(!n)continue
      checkFields(op.node,n,true)
      checkFields(op.node.body,n.body,true)
    }
  }
  for(const op of ops){
    if(op.op==='sky'){
      if(mode!=='sky'&&(mode!=='general'||!sky.test(command)&&!mood.test(command)&&!policy.scoped&&!policy.start?.weather.length))
        fail('这次还会改动全局光照。')
      checkFields(before.world.sky,after.world.sky,/仅|只/.test(command)&&!mood.test(command))
      if(bright.test(original)){
        const a=before.world.sky,b=after.world.sky
        const preserve:(keyof Sky)[]=['hour','sun','exposure','cloud']
        if(preserve.some(k=>a[k]!==b[k]))fail('无法同时保持时刻、日照、曝光和云量。')
      }
    }else if(op.op==='terrain'){
      if(mode!=='general'||!policy.scoped&&!terrain.test(command)&&!policy.start?.location||terrain.test(deny))
        fail('这会改动整张地图的地形。')
    }else if(op.op==='insert'){
      if(mode==='sky'||mode==='edit'&&!promoting.size)fail('这次还会多放物件。')
      const b=op.node.body
      const assets=b.kind==='prop'?[b.asset]:b.kind==='scatter'?b.assets:[]
      const block=words.bans.join('，')
      if((b.kind==='patch'&&mode!=='general')||b.kind==='path'&&/路|路径/.test(block)||
        b.kind==='building'&&/楼|建筑|屋|房/.test(block)||b.kind==='light'&&/灯|光源/.test(block)||
        assets.some(id=>{
          const item=before.library.get(id)
          return !!item&&(block.includes(item.name)||block.includes(item.category)||
            item.category==='树木'&&block.includes('树')||item.category==='林下'&&/植物|植被|绿化/.test(block))
        }))fail('这会增加不需要的内容。')
      if(selection.stroke&&!selection.stroke.surface){
        const s=selection.stroke,n=after.byId.get(op.node.id)??next.get(op.node.id)!
        const body=n.body
        if(body.kind==='path'){
          if(!same(body.points,s.points))fail('这条路偏离了笔迹。')
        }else if('area' in body&&body.area){
          const ink=outline(s)
          if(body.area.length!==ink.length||body.area.some((p,i)=>dist(worldXZ(n,p),ink[i])>1e-5))
            fail('范围与笔迹不一致。')
          for(const v of after.objects)if(v.sourceId===n.id&&v.sample!==undefined&&!contains(s,horizontal(v.position)))
            fail('有物件落在笔迹外。')
        }else if(!contains(s,horizontal(n.position)))fail('有物件落在笔迹外。')
      }
    }else if(op.op==='delete'){
      if(!destruction.test(command)||mode==='add'||mode==='sky')fail('这会删除没有要求移除的物件。')
    }else if(op.op==='lock'){
      if(!op.value||!/锁/.test(command))fail('请单独确认锁定状态的改动。')
    }else if(op.op!=='replace')fail('这会改动工程信息或引用资料。')
  }
  for(const [id,n] of old){
    const now=next.get(id)
    if(same(n,now))continue
    if(protectedIds.has(id)||mode==='sky'||mode==='add'||(!allowed.has(id)&&!promoting.has(id)))
      fail('这会连带修改「'+n.name+'」。')
    if(!now)continue
    if(promoting.has(id)&&!allowed.has(id)&&n.body.kind==='scatter'){
      if(now.body.kind!=='scatter'||!same({...n,body:{...n.body,excluded:now.body.excluded}},now))
        fail('这会改动整片散布。')
      continue
    }
    const exact=(/只|仅/.test(command)||mentioned.length===1)&&!destruction.test(command)
    checkFields(n,now,exact)
    checkFields(n.body,now.body,exact)
    if(selection.stroke&&!selection.stroke.surface&&
      !['path','scatter','patch'].includes(now.body.kind)&&
      !contains(selection.stroke,horizontal((after.byId.get(id)??now).position)))fail('物件会移出选区。')
  }
  for(const v of before.objects){
    if(!protectedIds.has(v.id)&&!protectedIds.has(v.sourceId)&&
      (allowed.has(v.id)||allowed.has(v.sourceId)||policy.scoped&&mode==='general'&&!v.locked))continue
    const placed=after.byId.get(v.id)
    if(!same(v,placed))fail('这会连带移动或替换「'+v.name+'」。')
  }
  // Losing a neighbour is not the only indirect change. Reject new samples
  // outside the set of selected authors too.
  for(const v of after.objects)if(v.sample!==undefined&&old.has(v.sourceId)&&
    !allowed.has(v.sourceId)&&!before.byId.has(v.id))fail('附近的散布也会发生变化。')
}
