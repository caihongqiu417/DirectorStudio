import type { Asset,RestSurface,PropBounds, Surface, World } from './model.js'
import { scanTops } from './top-measurements.js'
import { scanBounds } from './prop-measurements.js'

export const surfaces: Record<Surface,string> = {
  meadow:'绿草地', soil:'林地', dirt:'土径', rock:'岩壁', slate:'覆苔岩', gravel:'砂砾',
  sand:'沙地', moss:'苔石路', paving:'石板', stone:'山石墙', ashlar:'旧砌石', plaster:'白灰泥',
  vermillion:'斑驳朱墙', wood:'木板', board:'风化木', roof:'青瓦', terracotta:'陶瓦',
  brick:'红砖', metal:'金属板', rust:'锈铁', cement:'混凝土', asphalt:'沥青', tile:'大理石',
  bark:'树皮', brickwork:'砂岩砖', concrete:'工业地坪', mud:'湿泥', bronze:'黄铜', glass:'玻璃', canvas:'帆布',
}

export type Category = '树木'|'林下'|'山石'|'器物'|'家具'|'照明'|'城建'|'工业'|'自有'
export type Wildflower={form:'cup'|'daisy'|'spike'|'plume',pigment:string}
export interface Item {
  /** Procedural, opaque petals and foliage. Pigment is authored in sRGB. */
  wildflower?:Wildflower
  id:string
  name:string
  category:Category
  height:number
  /** Nominal placement and spacing radius. A measured static obstacle uses
   * the matching bounds entry instead of a circle around the pivot. */
  radius:number
  solid:boolean
  source:'scan'|'procedural'|'project'
  /** One entry per complete placeable variant, using original glTF node
   * indices. A missing list preserves the full assembly and all hardware. */
  variants?:readonly (readonly number[])[]
  /** One local unit-height box per variant, or a single complete assembly. */
  bounds?:readonly PropBounds[]
  /** Centred clear width and height in the complete model's unit-height frame. */
  portal?:Asset['portal']
  tops?:readonly (readonly RestSurface[])[]
  /** Authored load-bearing plane in source-scene metres, e.g. where a
   * dangling cable goes below the feet. Height is measured above this plane. */
  supportY?:number
}

// Dimensions are the intended at-rest sizes, in metres. Models are normalised once
// on import, so a path clearance can be resolved before the renderer loads a GLB.
const item = (category:Category,solid=true,source:Item['source']='scan') =>
  (id:string,name:string,height:number,radius:number,variants?:Item['variants']):Item=>
    ({id,name,category,height,radius,solid,source,...(variants?{variants}:{}),
      ...(source==='scan'?{bounds:scanBounds[id],tops:scanTops[id]}:{})})
const singles=(count:number)=>Array.from({length:count},(_,i)=>[i])
const tree=item('树木',true,'procedural'), greens=item('林下',false), rock=item('山石'),
  object=item('器物'), furniture=item('家具'), light=item('照明',false),
  urban=item('城建'), industrial=item('工业')
const flower=(id:string,name:string,height:number,form:Wildflower['form'],pigment:string):Item=>({
  ...item('林下',false,'procedural')(id,name,height,.45*height),wildflower:{form,pigment},
})
export const library:Item[]=[
  tree('pine','针叶松',10,.32),tree('cedar','冷杉',14,.36),tree('oak','阔叶橡树',8,.4),
  tree('birch','白桦',8.5,.27),tree('maple','枫树',7.2,.31),tree('willow','柳树',7.5,.32),
  tree('blossom','花树',5.6,.25), tree('poplar','白杨',10,.24),
  greens('underbrush','阔叶灌丛',1.1,.55,singles(4)),greens('fern','蕨类',.62,1.03,singles(4)),greens('shrub','低矮灌木',.35,.35,singles(11)),
  greens('flower','金盏花丛',.35,1.14,singles(8)),greens('weed','野草',.52,.75,singles(6)),greens('lilac','蓝紫花丛',.42,.95,singles(3)),
  flower('poppy','绯红虞美人',.68,'cup','#ff2314'),
  flower('oxeye','白雏菊',.62,'daisy','#fff7de'),
  flower('coreopsis','金黄菊',.72,'daisy','#ffbd08'),
  flower('salvia','蓝紫鼠尾草',.81,'spike','#8060fa'),
  flower('silvergrass','银白芒草',1.28,'plume','#fff4d7'),
  rock('cliff','层岩',4.5,2),rock('rocks','青苔石群',.78,1.2,singles(7)),rock('boulder','巨石',1.9,1.05),rock('log','枯木',1.2,.9),
  rock('stump','树桩',.8,.5),rock('roots','盘根',1.5,.85),
  // The source includes a separate row of spare fittings after the three complete sconces.
  light('lantern','木灯笼',.56,.25),light('lanternOil','油灯',.42,.14),light('chandelier','吊灯',.78,.4),light('lamp','工业壁灯',.65,.52,singles(3)),
  object('bowl','木碗',.1,.15),object('vessel','陶罐',.62,.28),object('vase','瓷瓶',.46,.2),object('jar','水壶',.3,.12),
  object('basket','藤筐',.42,.29),object('chest','旧箱',.68,.52),object('barrel','酒桶',1,.39),object('crate','木箱',.73,.48),
  // Two 0.92 m barrels. Nodes 2–18 are loose staves in the original kit.
  object('bucket','水桶',.5,.28),object('ladder','木梯',2.3,.36),object('wood','木桶',.92,.39,singles(2)),
  object('books','书册',.28,.1,singles(20)),
  object('bag','旅行箱',.52,.33,[[0,1,2,3],[4,5,6,7]]),object('plant','盆栽',.95,.35),
  furniture('teatable','茶桌',.8,.6),furniture('stool','木凳',.51,.28),furniture('chair','圈椅',.98,.43),
  furniture('cabinet','木柜',1.95,.85),furniture('screen','屏风',1.95,.82),furniture('shelf','书柜',2.1,.68),
  furniture('armchair','扶手椅',1.05,.52),furniture('sofa','沙发',.96,1.09),furniture('desk','办公桌',.78,1.05),
  urban('statue','石雕像',2.4,.62),urban('skiff','帆船',6,3.1),urban('bench','长椅',.92,.9),urban('sign','黑板招牌',1.25,.4),
  // Body, three caps and chain belong together in both finishes.
  urban('hydrant','消防栓',.85,.2,[[0,1,2,3,4],[5,6,7,8,9]]),urban('barrier','隔离墩',.84,.86),
  {...urban('condenser','空调外机',.608,.41,singles(2)),supportY:0},
  industrial('switchbox','配电箱',.68,.32),industrial('rack','货架',1.81,.7),industrial('generator','发电机',.84,.48),
  industrial('boxes','周转箱',.44,.41),industrial('fan','吊扇',.42,.65),industrial('pipes','管线组件',1.8,.41,[[1],[2],[0]]),
]
export function catalog(world: Pick<World,'assets'>):Map<string,Item> {
  const all=new Map(library.map(i=>[i.id,i]))
  for(const {id,name,height,radius,bounds,portal,tops} of world.assets) {
    if(all.has(id)) throw Error('资产编号重复 '+id)
    all.set(id,{id,name,height,radius,category:'自有',solid:true,source:'project',
      ...(bounds?{bounds:[bounds]}:{}),...(portal?{portal}:{}),...(tops?{tops:[tops]}:{})})
  }
  return all
}
