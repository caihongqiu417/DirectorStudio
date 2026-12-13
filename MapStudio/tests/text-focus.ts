/** Scoped prompt tests on the production SDK. Each proposal is discarded. */
import {trial} from './model-lab.js'
import {scenes} from './multiturn-cases.js'
import {blank,type Sky} from '../sdk/index.js'
import {isDeepStrictEqual} from 'node:util'

const source={...blank('风与水',35,'t1'),nodes:[{id:'stable',name:'旧建筑',locked:true,body:{kind:'building'}}]}
if(!process.env.LANES_ONLY)for(const {id,ambient,sky} of scenes)await trial({
  mode:'text7',id,source,request:ambient,context:{scope:'weather',selection:{ids:[]}},refs:[],goal:sky,
  evaluate:(next,before)=>({exact:isDeepStrictEqual(next.world,{...before.world,sky:{...before.world.sky,...sky}})})})
const weather:[string,string,(s:Sky)=>boolean][]=[
  ['damp','春天下午四点，刚下过雨。',s=>s.wet>0&&s.hour===16&&s.season==='spring'],
  ['dry','地上彻底干了，风停了，其他保持原样。',s=>!s.wet&&!s.wind],
  ['mist','秋天晚上八点，有薄雾。',s=>s.haze>0&&s.haze<.4&&s.hour===20&&s.season==='autumn'],
]
if(!process.env.LANES_ONLY)for(const [id,request,check] of weather)await trial({
  mode:'text7',id,source:id==='dry'?{...source,sky:{wet:.8,wind:.6}}:source,request,context:{scope:'weather',selection:{ids:[]}},refs:[],
  evaluate:(next,before)=>({requested:check(next.world.sky),intact:isDeepStrictEqual({...next.world,sky:before.world.sky},before.world)})})
const lanes:[string,number,string,0|1,number,number][]=[
  ['north',72,'在北半部铺一条从西向东的三米宽石板路。',0,1,-1],
  ['east',168,'从南往北修一条三米宽石板路，全程留在东侧。',1,-1,1],
  ['south',96,'南边铺一条三米宽的石板路，从东往西。',0,-1,1],
  ['west',120,'在西边铺一条三米宽石板路，从北到南。',1,1,-1],
]
for(const [id,span,request,axis,sign,side] of lanes)await trial({
  mode:'text7',id,source:{...source,terrain:{span}},request,context:{scope:'add',selection:{ids:[]}},refs:[],goal:{axis,sign,side},
  evaluate:site=>{
    const roads=[...site.ground.roads.values()]
    const points=roads[0]?.curve.points
    return {count:roads.length===1&&site.world.nodes.length===2,
      side:!!points&&points.every(p=>side*p[1-axis]>=1.5),
      travel:!!points&&points[0][axis]*sign<0&&points.at(-1)![axis]*sign>0,
      surface:roads[0]?.route.surface==='paving',width:roads[0]?.width===3}
  }})
