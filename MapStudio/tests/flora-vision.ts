/** A vision task at a fixed ground stroke. The reference file names and
 * expected catalogue ids are known only to the evaluator. No world upload. */
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {blank,outline,type Stroke} from '../sdk/index.js'
import {isDeepStrictEqual as same} from 'node:util'
import {trial,root,type Mode} from './model-lab.js'

const rows=[
  ['a','flora-spring1/close.png','poppy','一片绯红虞美人'],
  ['b','flora-look/plume.jpg','silvergrass','一片银白芒草'],
  ['c','flora-ridge1/close.png','poppy','一片绯红虞美人'],
]
const source=blank('试种',52,'trial')
source.terrain.span=44
for(const mode of ['text7','joint2','split7'] as Mode[])for(const [id,path,asset,description] of rows){
  if(process.env.CASES&&!process.env.CASES.split(',').includes(id))continue
  const image='data:image/'+(path.endsWith('png')?'png':'jpeg')+';base64,'+(await readFile(join(root,path))).toString('base64')
  const right=id==='c'?1:-1
  const stroke:Stroke={tool:'loop',points:[[right*3,-9],[right*16,-7],[right*15,9],[right*2,8]],radius:2}
  const refs=mode==='text7'?[]:[{board:{id:'q',role:'asset' as const,name:'参考',angle:''},image}]
  const request='在圈内种'+(mode==='text7'?description:'和参考图前景主体同品种、同颜色的一片花草')+'，只选一种。'
  await trial({mode,id,source,request,refs,context:{selection:{ids:[],stroke},scope:'plant'},goal:{path,asset},evaluate:result=>{
    const [n]=result.world.nodes
    const choice=n?.body.kind==='scatter'?n.body.assets:[]
    const location=n?.body.kind==='scatter'&&same(n.body.area,outline(stroke))
    const match=same(choice,[asset])
    return {pass:result.world.nodes.length===1&&match&&location&&result.objects.length>0,choice,location,match,count:result.objects.length}
  }})
}
