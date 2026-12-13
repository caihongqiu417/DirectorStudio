import {compile,restImpact,type Compiled,Ground,type World,type Proposal,type Sky} from '../sdk/index.js'
import {catalog,surfaces} from '../sdk/library.js'
import {opening} from '../sdk/structure.js'
import {roadImpact} from '../sdk/road-impact.js'

const seasons={spring:'春',summer:'夏',autumn:'秋',winter:'冬'}
const light:Record<keyof Sky,string>={hour:'时间',season:'季节',azimuth:'太阳方位',haze:'雾',cloud:'云',wind:'风',wet:'湿度',exposure:'曝光',sun:'日光',warmth:'冷暖'}
const show=(sky:Sky,k:keyof Sky)=>{
  if(k==='season')return seasons[sky.season]
  const v=sky[k]
  if(k==='hour'){
    const minutes=Math.round(60*v)
    return Math.floor(minutes/60)+':'+String(minutes%60).padStart(2,'0')
  }
  if(k==='azimuth')return v+'°'
  return ['haze','cloud','wind','wet'].includes(k)?Math.round(v*100)+'%':String(v)
}

// A proposal is immutable. Compare mode can swap the renderer back to the
// original scene, so retain the measured proposal, not the active viewport.
const clearances=new WeakMap<World,Map<string,number>>()
function streetMargin(world:World,id:string,active?:Ground){
  let margins=clearances.get(world)
  if(!margins){
    margins=new Map()
    clearances.set(world,margins)
  }
  if(!margins.has(id)){
    const ground=active?.world===world?active:new Ground(world)
    const deck=ground.roads.get(id)!
    margins.set(id,ground.streetMargin(deck))
  }
  return margins.get(id)!
}

/** Report the result the player can approve, never the model's estimates. */
const populations=new WeakMap<World,Map<string,number>>()
export function population(world:World,site?:Compiled){
  let counts=populations.get(world)
  if(!counts){
    counts=new Map()
    const compiled=site?.world===world?site:compile(world)
    for(const n of compiled.objects)if(n.sample!==undefined)counts.set(n.sourceId,(counts.get(n.sourceId)??0)+1)
    populations.set(world,counts)
  }
  return counts
}
function countPlants(world:World,id:string,site?:Compiled){
  return population(world,site).get(id)??0
}
export function reviewFacts(original:World,{world,diff}:Proposal,active?:Ground,site?:Compiled){
  const facts:string[]=[]
  if(diff.fields.includes('terrain')){
    const ground=world.terrain
    if(!!ground.gradeEntries!==!!original.terrain.gradeEntries)
      facts.push((ground.gradeEntries?'整平所有建筑的门前和台阶':'恢复只整平墙内地面')+'，请检查周围物件的高度')
    facts.push('地图边长 '+ground.span+' 米，地形高差设置 '+ground.relief+' 米')
  }
  if(diff.fields.includes('sky')){
    for(const key of Object.keys(light) as (keyof Sky)[]){
      if(original.sky[key]!==world.sky[key])facts.push(light[key]+' '+show(original.sky,key)+' → '+show(world.sky,key))
    }
  }
  const added=new Set(diff.added),modified=new Set(diff.modified)
  const old=new Map(original.nodes.map(n=>[n.id,n]))
  const names=new Map(world.nodes.map(n=>[n.id,n.name]))
  const attached=new Map<string,string[]>()
  for(const n of world.nodes){
    const was=old.get(n.id)?.rest
    if(n.rest&&n.rest!==was){
      const items=attached.get(n.rest)??[]
      items.push(n.name)
      attached.set(n.rest,items)
    }else if(!n.rest&&was)facts.push(n.name+' 不再跟随 '+old.get(was)?.name)
  }
  for(const [id,items] of attached)facts.push(names.get(id)+' 上放 '+items.join('、')+'，会一起移动')
  const followed=restImpact(original,world).filter(id=>!modified.has(id))
  if(followed.length)facts.push('一起变化的 '+followed.length+' 件物品包括 '+followed.slice(0,5).map(id=>names.get(id)).join('、'))
  const impact=roadImpact(original,world)
  if(impact){
    for(const [id,r] of impact.reports){
      const road=world.nodes.find(n=>n.id===id)?.body
      if(road?.kind!=='path'||road.gradeLimit===undefined)continue
      const dig=Math.max(r.maxCut,r.edgeCut),fill=Math.max(r.maxFill,r.edgeFill)
      facts.push(names.get(id)+' 整平后最陡约 '+(100*r.peakGrade).toFixed(1)+'%，上限 '+Number((road.gradeLimit*100).toFixed(3))+'%')
      if(Math.max(dig,fill)>=.005)facts.push('沿路最多挖低约 '+dig.toFixed(2)+' 米，填高约 '+fill.toFixed(2)+' 米')
      if(r.maxSideSlope>1)facts.push('路边有陡坡，请从侧面查看')
    }
    for(const id of impact.disabled){
      const n=world.nodes.find(n=>n.id===id)
      if(n?.body.kind==='path')facts.push(n.name+' 不再整平周围地面')
    }
    if(impact.shifted.length){
      const peak=impact.shifted.reduce((a,b)=>Math.abs(a.dy)>Math.abs(b.dy)?a:b)
      facts.push(impact.shifted.length+' 件物品随地面升降，变化最大的是「'+peak.name+'」，'+
        (peak.dy<0?'降低':'升高')+Math.abs(peak.dy).toFixed(2)+' 米')
    }
    if(impact.vegetation)facts.push('散布区域内有 '+impact.vegetation+' 件物品的数量或高度发生变化')
  }
  const newRoads=world.nodes.filter(n=>added.has(n.id)&&n.body.kind==='path'&&n.body.use==='road')
  if(newRoads.length)facts.push('新增道路 '+newRoads.length+' 条')
  const resized=original.terrain.span!==world.terrain.span
  for(const n of world.nodes){
    if(n.visible&&n.body.kind==='path'&&n.body.use==='road'&&(resized||modified.has(n.id)||added.has(n.id))){
      const gap=streetMargin(world,n.id,active)
      if(gap<-.00001)facts.unshift(n.name+' 的路边超出地图 '+(-gap).toFixed(2)+' 米，可收窄或往里移')
    }
    const b=n.body
    if(!modified.has(n.id)&&!added.has(n.id)){
      // Another edit may take up space or expose new ground. The layer's
      // source parameters stay unchanged, but the proposed view can differ.
      if(b.kind==='scatter'&&b.grove&&n.visible){
        const before=countPlants(original,n.id,site),after=countPlants(world,n.id,site)
        if(after!==before)facts.push(n.name+' 随周围变化 '+before+' → '+after+' 丛')
      }
      continue
    }
    if(b.kind==='scatter'&&b.grove&&n.visible){
      const count=countPlants(world,n.id,site)
      const before=modified.has(n.id)?countPlants(original,n.id,site)+' → ':''
      facts.push(n.name+' '+before+count+' 丛，疏密 '+Number((100*b.grove.abundance).toFixed(2))+'%，每片约 '+b.grove.clump+' 米')
      const library=site?.world===world?site.library:catalog(world)
      const names=b.assets.map(id=>library.get(id)?.name??id)
      if(!names.every(name=>n.name.includes(name)))facts.push('品种 '+names.join('、'))
      if(!count&&b.grove.abundance>0)facts.push('这次没有种下花草。试着扩大范围或换到平缓的空地。')
    }
    if(b.kind==='path'&&b.door)facts.push(n.name+' → '+names.get(b.door.building)+(b.door.side==='front'?'正门':'后门'))
    if(b.kind==='building'){
      const previous=old.get(n.id)?.body
      const details:string[]=[]
      if(previous?.kind==='building'){
        if(previous.wall!==b.wall)details.push('外墙 '+surfaces[previous.wall]+' → '+surfaces[b.wall])
        if(previous.tiles!==b.tiles)details.push('屋面 '+surfaces[previous.tiles]+' → '+surfaces[b.tiles])
        if(previous.trim!==b.trim)details.push('梁柱 '+surfaces[previous.trim]+' → '+surfaces[b.trim])
        if(previous.floorHeight!==b.floorHeight)details.push('层高 '+previous.floorHeight+' → '+b.floorHeight+' 米')
      }else{
        if(!n.anchor){
          const [x,,z]=n.position
          const side=(x<0?'西':x>0?'东':'')+(z<0?'北':z>0?'南':'')
          details.push(side?side+'侧':'中央')
        }
        details.push(surfaces[b.wall]+'外墙')
      }
      if(b.frame==='portal'){
        const changed=previous?.kind!=='building'||previous.frame!==b.frame
        if(changed)details.push('宽门高窗')
        if(b.entry!=='closed'&&(changed||previous.entry!==b.entry||previous.width!==b.width||
          previous.floorHeight!==b.floorHeight||old.get(n.id)?.scale.some((v,i)=>v!==n.scale[i]))){
          const portal=opening(b)
          details.push('门宽 '+(portal.clear*n.scale[0]).toFixed(2)+' 米，高 '+(portal.clearance*n.scale[1]).toFixed(2)+' 米')
        }
      }
      if(previous?.kind!=='building'||previous.floors!==b.floors)details.push(b.floors+' 层')
      if(previous?.kind!=='building'||previous.entry!==b.entry)
        details.push(({through:'前后门相通',front:'只开正门',closed:'没有开门'})[b.entry])
      if(details.length)facts.push(n.name+' '+details.join('，'))
    }
    if(b.kind==='path'&&modified.has(n.id)){
      const before=old.get(n.id)?.body
      if(before?.kind==='path'&&before.door&&!b.door)facts.push(n.name+' 不再跟随门口')
      if(before?.kind==='path'&&before.width!==b.width)facts.push(n.name+' 宽 '+before.width+' → '+b.width+' 米')
    }
  }
  return facts
}
