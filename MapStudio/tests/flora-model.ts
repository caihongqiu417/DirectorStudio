import {isDeepStrictEqual as same} from 'node:util'
import {Session,blank,interpret,compile,readWorld,type Stroke,type IntentContext} from '../sdk/index.js'
import {outline} from '../sdk/selection.js'
import {trial} from './model-lab.js'

const base=blank('试种',701)
base.terrain.span=64
const loop:Stroke={tool:'loop',points:[[-24,-1],[-20,-18],[-2,-12],[1,2]],radius:2}
const brush:Stroke={tool:'brush',points:[[6,5],[8,15],[21,17]],radius:3}
const tests:[string,string,Stroke,string[],IntentContext['scope']?,number?,number?][]=[
  ['free','在圈里种一片红色的虞美人。',loop,['poppy']],
  ['ink','沿这笔涂过的地方种银白的芒草。',brush,['silvergrass'],'plant'],
  ['color','把金黄菊和蓝紫鼠尾草混在一起，种密一点，疏密设为90%。',loop,['coreopsis','salvia'],'plant',.9],
  ['scatter','这里要一片白雏菊，每片大小4米，疏密60%。',brush,['oxeye'],'add',.6,4],
  ['mixed','把白雏菊和绯红虞美人混种在一起，每片大小五米。',loop,['oxeye','poppy'],'plant',undefined,5],
]
for(const [id,request,stroke,assets,scope,abundance,clump] of tests){
  if(process.env.CASES&&!process.env.CASES.split(',').includes(id))continue
  const context={scope,selection:{ids:[],stroke}}
  await trial({id,mode:'text7',source:base,request,context,refs:[],goal:{assets,abundance,clump},evaluate:site=>{
    const b=site.world.nodes[0]?.body
    const pass=site.objects.length>0&&b?.kind==='scatter'&&!!b.grove&&same([...b.assets].sort(),[...assets].sort())&&
      b.grove.abundance===(abundance??.82)&&b.grove.clump===(clump??3)&&same(b.area,outline(stroke))&&
      site.world.nodes.length===1&&same({...site.world,nodes:[]},base)
    return {pass,count:site.objects.length}
  }})
}
const s=new Session(base)
s.approve(s.propose(interpret(compile(base),{summary:'一层',actions:[{action:'plant',name:'草坡',assets:['poppy','oxeye']}]},{selection:{ids:[],stroke:loop}})).id)
const edit:[string,string,number,number][]=[
  ['thin','把这片花种稀一点，疏密调到35%。',.35,3],
  ['size','每片大小调到六米，其他不动。',.82,6],
  ['both','每片大小改成2米，疏密改成70%。',.7,2],
]
for(const [id,request,abundance,clump] of edit){
  if(process.env.CASES&&!process.env.CASES.split(',').includes(id))continue
  const expected=structuredClone(s.world),b=expected.nodes[0].body
  if(b.kind!=='scatter')throw Error()
  b.grove={abundance,clump}
  await trial({id,mode:'text7',source:s.world,request,context:{scope:'selected',selection:{ids:[expected.nodes[0].id]}},refs:[],goal:b.grove,
    evaluate:site=>({pass:same(readWorld(expected),site.world),count:site.objects.length})})
}
