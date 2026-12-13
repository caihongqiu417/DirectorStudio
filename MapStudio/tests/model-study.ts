import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {blank,dist,horizontal,Curve,type Compiled,type XZ} from '../sdk/index.js'
import {modes,root,seed,trial,type Mode} from './model-lab.js'

const folder=join(root,'diagrams')
type Target={house:XZ,tree:XZ,road:XZ[]}
const goals:Target[]=JSON.parse(await readFile(join(folder,'targets.json'),'utf8'))
const request='严格按平面布局图，在边长100米的正方形平地上建一栋两层砖房（橙色矩形）、种一棵松树（绿色圆形）、铺一条宽5米的路（灰色线段）。以图上位置为准，只要这三个对象。'
function evaluate(site:Compiled,goal:Target){
  const objects=site.objects
  const home=objects.filter(n=>n.body.kind==='building')
  const trees=objects.filter(n=>n.body.kind==='prop'&&site.library.get(n.body.asset)?.category==='树木')
  const roads=[...site.ground.roads.values()].filter(r=>r.route.use==='road')
  const metres=([x,z]:XZ):XZ=>[x-50,z-50]
  const distance=(list:typeof objects,p:XZ)=>list.length===1?dist(horizontal(list[0].position),metres(p)):null
  const a=distance(home,goal.house),b=distance(trees,goal.tree)
  let route:number|null=null
  let givenToTarget:number|null=null,targetToGiven:number|null=null
  if(roads.length===1){
    const given=roads[0].curve,target=new Curve(goal.road.map(metres))
    const mean=(from:Curve,to:Curve)=>Array.from({length:51},(_,i)=>to.nearest(from.at(i/50).point).distance).reduce((s,v)=>s+v,0)/51
    givenToTarget=mean(given,target);targetToGiven=mean(target,given)
    route=(givenToTarget+targetToGiven)/2
  }
  const delta=[a,b,route]
  const compliance={
    scale:site.world.terrain.span===100,flat:site.world.terrain.form==='plane',
    building:home.length===1&&home[0].body.kind==='building'&&home[0].body.floors===2&&home[0].body.wall==='brick',
    species:trees.length===1&&trees[0].body.kind==='prop'&&trees[0].body.asset==='pine',
    width:roads.length===1&&roads[0].width===5,onlyThree:objects.length===3,
  }
  const counts={house:home.length,tree:trees.length,road:roads.length}
  return {house:a,tree:b,road:route,givenToTarget,targetToGiven,count:objects.length,counts,compliance,
    omitted:Object.keys(counts).filter(k=>!counts[k as keyof typeof counts]),
    pass:Object.values(compliance).every(Boolean)&&delta.every(v=>v!==null&&v<=5),
    avg:delta.every(v=>v!==null)?delta.reduce<number>((s,v)=>s+Number(v),0)/3:null}
}
async function run(mode:Mode,i:number){
  const bytes=await readFile(join(folder,i+'.png')),image='data:image/png;base64,'+bytes.toString('base64')
  const board={id:'ref1',role:'plan' as const,name:'plan',angle:'正交俯视，朝向图上为北，长边100米',
    width:800,height:800,pins:[],hash:createHash('sha256').update(bytes).digest('hex')}
  const source={...blank('研究',seed,'ab'),terrain:{...blank().terrain,span:100},boards:mode==='text7'?[]:[board]}
  await trial({mode,id:i,source,request,refs:[{board,image}],goal:goals[i],
    context:{selection:{ids:[]},planBoard:mode==='text7'?undefined:board.id},
    evaluate:current=>evaluate(current,goals[i])})
}
for(const mode of modes){
  if(process.env.MODES&&!process.env.MODES.split(',').includes(mode))continue
  for(const i of goals.keys())await run(mode,i)
}
