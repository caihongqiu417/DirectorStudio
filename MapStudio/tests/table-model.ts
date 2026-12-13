import {trial} from './model-lab.js'
import {blank,nodeSchema} from '../sdk/index.js'
import {isDeepStrictEqual as same} from 'node:util'

const cases:[string,string,string,[string,number][],boolean?][]=[
  ['left','desk','左边放一盏油灯，右边放一只木碗。',[['lanternOil',-1],['bowl',1]]],
  ['right','desk','右边放一盏油灯，左边放一只木碗。',[['lanternOil',1],['bowl',-1]]],
  ['pair','teatable','放两只木碗和一把水壶。',[['bowl',0],['bowl',0],['jar',0]]],
  ['baggage','bench','长椅上放一本书册。',[['books',0]]],
  ['evening','teatable','在选中的桌子上摆一只木碗和一盏油灯。',[['bowl',0],['lanternOil',0]],true],
  ['caption','desk','在桌上放一个瓷瓶，靠右边。',[['vase',1]],true],
  ['stack','desk','左边一本书册，右边一把水壶，中间一盏油灯。',[['books',-1],['jar',1],['lanternOil',0]]],
]
for(const [id,asset,request,expected,free] of cases){
  if(process.env.CASES&&!process.env.CASES.split(',').includes(id))continue
  const source=blank('屋内',701)
  source.nodes=['other','chosen'].map((key,i)=>nodeSchema.parse({id:key,name:'行李处',body:{kind:'prop',asset},rotation:[0,127,0],position:[i*6,0,-1]}))
  const context={selection:{ids:['chosen']},scope:free?undefined:'arrange' as const}
  await trial({id,mode:'text7',source,request,context,refs:[],goal:expected,evaluate:(site,old)=>{
    const placed=site.world.nodes.slice(2)
    const unchanged=same({...site.world,nodes:site.world.nodes.slice(0,2)},old.world)
    const found=placed.filter(n=>n.body.kind==='prop'&&n.rest==='chosen')
    const left=[...found]
    for(const [name,side] of expected){
      const index=left.findIndex(n=>n.body.kind==='prop'&&n.body.asset===name&&(!side||side*n.position[0]>0))
      if(index!==-1)left.splice(index,1)
    }
    const correct=found.length-left.length
    return {pass:correct===expected.length&&correct===placed.length&&unchanged,correct,missing:expected.length-correct,extra:placed.length-correct,unchanged}
  }})
}
