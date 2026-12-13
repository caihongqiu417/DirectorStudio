import type { Form } from '../sdk/model.js'

// 素材目录只存结构参数。名称属于内容，参与检索的是几何和运动描述。
export const formLibrary: {name:string; form:Form}[]=[
  {name:'莲心',form:{symmetry:'radial',blade:'petal',core:'facet',count:7,layers:2,width:.39,curve:.38,sweep:.12,spin:.9,flutter:.6}},
  {name:'风羽',form:{symmetry:'pair',blade:'feather',core:'facet',count:6,layers:2,width:.21,curve:.25,sweep:.36,spin:0,flutter:1.9}},
  {name:'星轨',form:{symmetry:'radial',blade:'plate',core:'sphere',count:3,layers:1,width:.25,curve:.13,sweep:.37,spin:2.1,flutter:0}},
  {name:'雪针',form:{symmetry:'radial',blade:'spike',core:'sphere',count:6,layers:2,width:.12,curve:.1,sweep:0,spin:.85,flutter:0}},
  {name:'流萤',form:{symmetry:'pair',blade:'petal',core:'facet',count:2,layers:1,width:.54,curve:.1,sweep:.1,spin:0,flutter:4.2}},
  {name:'金纺',form:{symmetry:'spiral',blade:'plate',core:'empty',count:5,layers:2,width:.24,curve:.55,sweep:.78,spin:3.6,flutter:0}},
  {name:'千瓣',form:{symmetry:'spiral',blade:'petal',core:'sphere',count:9,layers:3,width:.28,curve:.68,sweep:.4,spin:-.71,flutter:.37}},
  {name:'霜翎',form:{symmetry:'pair',blade:'spike',core:'empty',count:5,layers:2,width:.115,curve:.12,sweep:.49,spin:0,flutter:.72}},
]

const limits={count:[1,12],layers:[1,4],width:[.05,.6],curve:[-1,1],sweep:[-1,1],spin:[-6,6],flutter:[0,6]} as const
const continuous=Object.keys(limits) as (keyof typeof limits)[]
const categorical=['symmetry','blade','core'] as const

/** 容差是已提供数值参数的最大归一化误差。离散几何类别必须一致。 */
export function findForm(query:Partial<Form>, tolerance=0):Form|undefined{
  if(!Object.values(query).some(v=>v!==undefined))return
  let nearest:Form|undefined, best=Infinity
  for(const {form} of formLibrary){
    if(categorical.some(k=>query[k]!==undefined&&query[k]!==form[k]))continue
    let score=0
    for(const key of continuous){
      const value=query[key]
      if(value===undefined)continue
      const [lo,hi]=limits[key]
      const error=Math.abs(value-form[key])/(hi-lo)
      if(error>tolerance){score=Infinity;break}
      score+=error*error
    }
    if(score<best){nearest=form;best=score}
  }
  return nearest?{...nearest}:undefined
}

/** 先选结构相符的现成素材，未匹配时依据结构约束组合新形体。绝不让生成器覆盖指定的合法参数。 */
export function createForm(query:Partial<Form>={}):Form{
  const match=findForm(query)
  if(match)return match
  const symmetry=query.symmetry??'radial'
  const blade=query.blade??'petal'
  const core=query.core??'facet'
  const pair=symmetry==='pair'
  const requested=Number.isFinite(query.count)?query.count!:(pair?5:7)
  const count=Math.round(Math.min(12,Math.max(1,requested)))
  const baseline:Form={
    symmetry,blade,core,count,layers:2,
    width:Math.min(.59,(pair?1.15:2.7)/count),
    curve:blade==='plate'?.1:.38, sweep:pair?.28:.12,
    spin:pair?0:.9, flutter:blade==='plate'?0:pair?2:.6,
  }
  for(const key of continuous){
    const value=query[key]
    if(value===undefined||!Number.isFinite(value))continue
    const [lo,hi]=limits[key]
    const bounded=Math.min(hi,Math.max(lo,value))
    baseline[key]=key==='count'||key==='layers'?Math.round(bounded):bounded
  }
  return baseline
}
