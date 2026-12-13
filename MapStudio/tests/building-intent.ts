/** Empty plots and one existing shoreline. No example is imported by the SDK. */
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {isDeepStrictEqual as same} from 'node:util'
import {strFromU8,unzipSync} from 'fflate'
import {blank,readWorld,type World} from '../sdk/index.js'
import {opening,landing} from '../sdk/structure.js'
import {trial,root} from './model-lab.js'

const source=process.env.PORT_RECORD||join(root,'..','site-pass5')
const bytes=await readFile(join(source,'port','ground.zaojing'))
const coast=readWorld(JSON.parse(strFromU8(unzipSync(bytes)['world.json'])))
const saved=JSON.parse(await readFile(join(source,'report.json'),'utf8'))
const port=saved.find((r:{id:string})=>r.id==='port').turns.find((t:{scope:string})=>t.scope==='add').prompt
assert.ok(port)
const plain={...blank('空地',35,'sample'),terrain:{...blank().terrain,span:144}}
type Case={id:string,request:string,source?:World,count:number,frame?:string,wall?:string,roof?:string,
  route?:[axis:0|1,sign:number,side:number],ordinary?:boolean,half?:number}
const cases:Case[]=[
  {id:'port',source:coast,request:port,count:2,frame:'portal',roof:'flat',route:[1,1,-1]},
  {id:'east',request:'在东侧从南向北铺一条沥青路，路边盖两座平顶仓库。',count:2,frame:'portal',roof:'flat',route:[1,-1,1]},
  {id:'exhibit',request:'场地西侧建一座能让整辆大巴开进去的展厅。中间留空，没有柱子。',count:1,frame:'portal',half:-1},
  {id:'wood',request:'在北侧从西到东铺一条碎石路，沿路建两座木构红砖墙的平顶仓库。',count:2,frame:'timber',wall:'brick',roof:'flat',route:[0,1,-1]},
  {id:'tea',request:'东边盖一座安静的小茶舍，客人在里面坐着喝茶。',count:1,ordinary:true,half:1},
  {id:'glass',request:'场地正中只建一栋玻璃结构的温室，外墙也用玻璃。',count:1,frame:'glass',wall:'glass'},
  {id:'road',request:'在南侧从东向西铺一条石板路。不要盖房。',count:0,route:[0,-1,1]},
]
// Older logs scored geometry and building finish only. Read the saved road
// itself, not the model's summary or the human-readable name of the node.
const expectedSurface:Record<string,string>={port:'asphalt',east:'asphalt',wood:'gravel',road:'paving'}
for(const c of cases){
  if(process.env.CASES&&!process.env.CASES.split(',').includes(c.id))continue
  const {id,request,source,...goal}=c
  await trial({mode:'text7',id,request,source:source??plain,context:{scope:'add',selection:{ids:[]}},refs:[],goal,
    evaluate:(after,before)=>{
      const roads=[...after.ground.roads.values()]
      const blocks=after.objects.flatMap(n=>n.body.kind==='building'?[{node:n,b:n.body}]:[])
      const checks:Record<string,boolean>={
        count:blocks.length===goal.count&&roads.length===Number(!!goal.route)&&after.objects.length===blocks.length+roads.length,
        rest:same({...after.world,nodes:[]},before.world),
      }
      if(goal.frame)checks.frame=blocks.every(({b})=>b.frame===goal.frame)
      if(goal.ordinary)checks.ordinary=blocks.every(({b})=>b.frame!=='portal')
      if(goal.wall)checks.wall=blocks.every(({b})=>b.wall===goal.wall)
      if(goal.roof)checks.roof=blocks.every(({b})=>b.roof===goal.roof)
      if(goal.half)checks.half=blocks.every(({node})=>node.position[0]*goal.half!>0)
      if(goal.route){
        const [axis,sign,side]=goal.route
        const p=roads[0]?.curve.points
        checks.direction=!!p&&p[0][axis]*sign<0&&p.at(-1)![axis]*sign>0
        checks.side=!!p&&p.every(v=>v[1-axis]*side>0)
        checks.anchored=blocks.every(({node})=>!!roads[0]&&node.anchor?.path===roads[0].node.id)
        checks.roadSurface=roads.length===1&&roads[0].route.surface===expectedSurface[c.id]
      }
      if(goal.frame==='portal'){
        checks.envelope=blocks.every(({b})=>b.floorHeight>=4.8&&b.width>=7&&b.trim==='metal')
        checks.access=blocks.every(({b})=>b.entry!=='closed')
      }
      // This test uses an assumed 12 m long guest. The pass condition refers
      // only to static fit, not vehicle dynamics or approach curvature.
      if(c.id==='exhibit')checks.length=blocks.every(({b,node})=>b.depth*node.scale[2]>12)
      const actual=blocks.map(({node:n,b})=>({id:n.id,position:n.position,frame:b.frame,wall:b.wall,
        trim:b.trim,tiles:b.tiles,width:b.width,depth:b.depth,floorHeight:b.floorHeight,entry:b.entry,
        clear:b.entry==='closed'?null:[opening(b).clear*n.scale[0],(opening(b).head-landing-.065)*n.scale[1]]}))
      return {pass:Object.values(checks).every(Boolean),checks,actual}
    }})
}
