/** Transfer checks separate from the geometric tests. The view and style
 * images do not fix depth or scale, so their checks are structural only. */
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {isDeepStrictEqual as equal} from 'node:util'
import {blank,type Board,type Compiled,type IntentContext,type NewNode} from '../sdk/index.js'
import {modes,root,seed,trial} from './model-lab.js'

async function reference(name:string,role:Board['role'],width:number,height:number,camera?:Board['camera']){
  const bytes=await readFile(join(root,name+'.jpg'))
  const hash=createHash('sha256').update(bytes).digest('hex')
  const board:Board={id:name,name,role,angle:'',width,height,pins:[],hash,camera}
  return {board,image:'data:image/jpeg;base64,'+bytes.toString('base64')}
}
const view=await reference('view','view',1440,860,{eye:[4,4,15],target:[0,3,-5],aspect:1.6,fov:49})
const concept=await reference('concept','style',800,610)
const nodes:NewNode[]=[
  {id:'gate',name:'入口',position:[0,0,0],body:{kind:'building',floors:1,wall:'brick'}},
  {id:'lock',name:'拱廊',locked:true,position:[11,0,0],body:{kind:'building',frame:'arch'}},
  {id:'tree',name:'树木',position:[-11,0,-4],body:{kind:'prop',asset:'oak'}},
]
type Input={id:string,request:string,refs:(typeof view)[],nodes?:NewNode[],context?:IntentContext,
  evaluate:(current:Compiled,source:Compiled)=>Record<string,boolean>}
function architecture(site:Compiled){
  const buildings=site.objects.filter(n=>n.body.kind==='building')
  // A second misclassified building must not satisfy the requested facade
  // on the main building. Treat largest floor footprint as the test subject.
  const area=(n:typeof buildings[number])=>n.body.kind==='building'?n.body.width*n.scale[0]*n.body.depth*n.scale[2]:0
  const main=buildings.sort((a,b)=>area(b)-area(a))[0]?.body
  return {
    one:buildings.length===1,
    masonry:main?.kind==='building'&&['stone','ashlar','brickwork'].includes(main.wall),
    classical:main?.kind==='building'&&['colonnade','arch'].includes(main.frame),
    storeys:main?.kind==='building'&&main.floors===2,
    timber:main?.kind==='building'&&main.frame==='timber',
    swept:main?.kind==='building'&&main.roof==='swept',
    bridge:site.objects.filter(n=>n.body.kind==='path'&&n.body.use==='bridge').length===1,
  }
}
const cases:Input[]=[
  {id:'industrial',refs:[],request:'空地上只放一台发电机和两个周转箱。发电机在西侧，周转箱在东侧，其余不改。',
    evaluate:({objects,world},source)=>{
      const machines=objects.filter(n=>n.body.kind==='prop'&&n.body.asset==='generator')
      const crates=objects.filter(n=>n.body.kind==='prop'&&n.body.asset==='boxes')
      return {count:objects.length===3,machine:machines.length===1&&machines[0].position[0]<0,
        crates:crates.length===2&&crates.every(n=>n.position[0]>0),
        unchanged:equal({...world,nodes:[]},source.world)}
    }},
  {id:'surface',refs:[],nodes,request:'只把三维笔迹选中的入口外墙换成白灰泥，保留所有其他属性和周围对象。',
    context:{selection:{ids:['gate'],stroke:{tool:'brush',radius:.2,points:[[0,0]],surface:{ids:['gate'],samples:[[0,1,0],[0,3,0]]}}}},
    evaluate:(current,source)=>{
      const expected=structuredClone(source.world)
      const wall=expected.nodes[0].body
      if(wall.kind==='building')wall.wall='plaster'
      const outside=(site:Compiled)=>site.objects.filter(n=>n.id!=='gate')
      return {exact:equal(expected,current.world),locked:equal(current.byId.get('lock'),source.byId.get('lock')),
        outside:equal(outside(current),outside(source))}
    }},
  {id:'lighting',refs:[],nodes,request:'仅将时间改成下午五点，雾气调整到 0.35，其他属性和物件都保持不变。',
    evaluate:(current,source)=>({
      exact:equal(current.world,{...source.world,sky:{...source.world.sky,hour:17,haze:.35}}),
      allPlaced:equal(current.objects,source.objects),
    })},
  {id:'style',refs:[concept],request:'风格图中的建筑用什么材质和结构？按其风格只建一栋展示馆，其他不变。',
    evaluate:site=>{const {one,masonry,classical}=architecture(site);return {one,masonry,classical,only:site.objects.length===1}}},
  {id:'perspective',refs:[view],request:'按机位图只建前景主楼和一座桥。保持画面里主楼的层数、结构和屋顶样式。',
    evaluate:site=>{const {one,storeys,timber,swept,bridge}=architecture(site);return {one,storeys,timber,swept,bridge,only:site.objects.length===2}}},
  {id:'mixed',refs:[view,concept],request:'按机位图只建前景主楼和一座桥。层数和物体位置参考机位图，建筑的墙面和结构只参考风格图。',
    evaluate:site=>{const {one,masonry,classical,storeys,bridge}=architecture(site);return {one,masonry,classical,storeys,bridge,only:site.objects.length===2}}},
]
if(process.env.ASSET_TRIALS==='1'){
  const samples:{name:string,id:string,width:number,height:number,hash:string}[]=JSON.parse(await readFile(join(root,'samples.json'),'utf8'))
  for(const item of samples){
    const ref=await reference(item.name,'asset',item.width,item.height)
    if(ref.board.hash!==item.hash)throw Error('资产图片与采集清单不匹配。')
    ref.board.name=ref.board.id='asset'
    cases.push({id:item.name,refs:[ref],request:'从模型库找出图片中同款物品，只在场地中央放置这一件物品。',
      evaluate:site=>{
        const n=site.objects[0]
        return {one:site.objects.length===1,same:n?.body.kind==='prop'&&n.body.asset===item.id,
          centered:!!n&&Math.hypot(n.position[0],n.position[2])<.1}
      }})
  }
}
for(const mode of modes){
  if(process.env.MODES&&!process.env.MODES.split(',').includes(mode))continue
  for(const entry of cases){
    if(process.env.CASES&&!process.env.CASES.split(',').includes(entry.id))continue
    // With no image the split steps disappear. Only two distinct planners remain.
    if(!entry.refs.length&&mode.startsWith('split'))continue
    const boards=mode==='text7'?[]:entry.refs.map(r=>r.board)
    const source={...blank('测试',seed,'map1'),boards,nodes:entry.nodes??[]}
    await trial({...entry,mode,source,context:entry.context??{selection:{ids:[]}}})
  }
}
