// Only this file and models.ts specify the sample's art direction and siting.
import type {NewNode,World,XYZ,XZ,View} from '../../sdk/model.js'
import type {Op} from '../../sdk/session.js'
import type {Graph,Rules,Station} from './flow.js'
export const rules:Rules={width:2.2,turn:1.3,under:.69,lip:.25,cargo:[1.11,.85,.87],speed:3.8,spacing:5.6,maxGrade:.45,minGap:.12}
export const templates:Station[]=[
  {id:'wl_west',model:'dispatch',name:'焙烧车间',at:[-16,0,6],width:10,height:8.2,depth:8,yaw:90,port:{role:'out',deck:1.8,width:3.4,height:4}},
  {id:'wl_east',model:'receive',name:'精筛工坊',at:[15,3.6,-7],width:10,height:9.2,depth:8,yaw:-90,port:{role:'in',deck:1.8,width:3.4,height:4}}
]
export function vacant():Graph{return {version:'transport/1',stations:[],links:[]}}
export function example():Graph{
  const g=vacant()
  g.stations=structuredClone(templates)
  g.links=[{id:'wl_run',from:templates[0].id,to:templates[1].id,via:[[-2,1.8,6],[-2,5.4,-7]]}]
  return g
}
export const stockTime=8.17,stockCount=6
export const views:{name:string,view:View}[]=[
  ['双台全景',[11,23.5,40],[-.7,3.3,0],39],
  ['反看接带',[-10,23,-37],[0,3,-1],42],
  ['爬坡段',[5,5,11],[-1,3,-5],49],
  ['出货口',[-6,3.25,11],[-14,2.6,5.2],53],
  ['收货口',[5,6.38,-4.4],[12,5.85,-7],46],
  ['林场远景',[14,21,38],[0,3.2,0],40],
] .map(([name,eye,target,fov])=>({name:String(name),view:{eye:eye as XYZ,target:target as XYZ,fov:Number(fov),aspect:16/9}}))
const rect=(x:number,z:number,w:number,d:number):XZ[]=>[[x,z],[x+w,z],[x+w,z+d],[x,z+d]]
export function location(world:World):Op[]{
  if(world.nodes.length)throw Error('示例地貌仅供空场使用。已有作品请直接放设施。')
  const nodes:NewNode[]=[],ops:Op[]=[
    {op:'info',values:{title:'岚沟矿场 · 交班前',seed:735,story:'冷杉林间的焙烧车间，把最后一批精矿送上山腰的筛分台。先看双台全景，沿着黄边输送带找到青色的收货口。',cameras:views}},
    {op:'sky',values:{hour:15.62,season:'autumn',haze:.16,cloud:.16,wet:.09,azimuth:-38,exposure:-.16,warmth:.14,wind:.12}},
    {op:'terrain',values:{profile:'weathered',span:126,form:'basin',relief:33,frequency:1.36,ground:'meadow',high:'slate',steep:'rock',cover:.44}}
  ]
  function patch(name:string,mode:'paint'|'level'|'clear',area:XZ[],amount:number,fade:number,surface:'gravel'|'mud'|'dirt'|'concrete'='gravel'){
    nodes.push({id:'wl_grade'+nodes.length,name,group:'整地',body:{kind:'patch',area,mode,amount,fade,surface}})
  }
  patch('谷底平场','level',rect(-36,-25,70,50),0,7)
  const high:XZ[]=[[3,-25],[32,-24],[34,-5],[26,4],[21,5.5],[9,5.5],[4,2],[3,-10]]
  patch('上料台地','level',high,3.6,3.4)
  const apron:XZ[]=[[-27,-9],[-20,-11],[-10,-9],[-5,-3],[-6,1],[6,3],[8,-16],[22,-18],[26,-5],[24,1],[11,4],[3,5],[1,13],[-24,15],[-28,8]]
  patch('砾石铺场','paint',apron,1,2)
  patch('压实空地','clear',apron,1,0)
  patch('下站地坪','paint',rect(-23,-1,14,14),1,.55,'concrete')
  patch('上站地坪','paint',rect(8,-14,14,14),1,.58,'concrete')
  patch('转料场','paint',rect(-8,-11,12,21),1,3.2,'dirt')
  const road=(name:string,points:XZ[],width:number,surface:'gravel'|'dirt'|'asphalt')=>nodes.push({
    id:'wl_road'+nodes.length,name,group:'便道',body:{kind:'path',use:'road',points,width,surface,border:false,curve:.84}})
  road('检修车道',[[-44,20],[-30,14],[-19,14],[-7,13],[1,10],[2.9,2],[3,-9],[1,-16],[-7,-34]],2.55,'gravel')
  road('上站路',[[11,-36],[16,-21],[22,-15],[23,-6],[21,-2]],3,'dirt')
  road('换班小径',[[-9,12],[-8,9],[-10,2],[-15,-2],[-17,-14],[-26,-23]],1.37,'dirt')
  function prop(model:string,name:string,x:number,z:number,yaw=0,h?:number,y=0,solid=true){
    nodes.push({id:'wl_set'+nodes.length,name,group:model.startsWith('wl_')?'设备':'场地',position:[x,y,z],rotation:[0,yaw,0],
      body:{kind:'prop',asset:model,solid,...(h?{height:h}:{})}})
  }
  prop('wl_stack','主烟囱',-18,-2.05);prop('wl_stack','副烟囱',-14.2,-2.58,25,12.3)
  prop('wl_silo','回收仓',-21,-6);prop('wl_silo','一级料仓',11,-14.75);prop('wl_silo','二级料仓',16,-14.45)
  for(const [x,z] of [[-22,10.85],[-6,1.7],[7.4,-1.85],[21,-11.6],[5,11.5],[-11.2,-2.1]])prop('wl_lamp','检修灯',x,z)
  prop('wl_duct','备用料管',-22.5,5,-1);prop('wl_duct','旧管堆',-7.6,-4,69);prop('wl_duct','管材架',15,-.57,90)
  for(const [x,z] of [[-19,12.05],[-10.4,-.58],[10.8,-.76],[20.25,-4.3]]){
    prop('generator','柴油机',x,z,-13,1.08)
    prop('boxes','零件箱',x+1,z+.17,12,.74)
  }
  for(const [x,z,yaw] of [[-7.8,10,20],[-4.6,10,8],[7.7,-11,90],[7.75,-6.3,90],[10.45,1,0],[18.4,1,0],[-23,10.9,12]])
    prop('barrier','防撞墩',x,z,yaw,.8)
  for(const [x,z] of [[-14,11.99],[-22.6,-.3],[19.7,-11.3],[8.9,-12.9]]){
    prop('wl_parcel','待运箱',x,z,9);prop('wl_parcel','待运箱',x+1.3,z+.1,-2)
    prop('wl_parcel','叠放箱',x,z,3,undefined,.85)
  }
  for(const [x,z,h,r] of [[-27,-8,7,84],[-22,-14,8,135],[-12,-18,7,13],[3,-24,10,100],[21,-21,7,143],[30,-9,8,215],[30,5,8,308],[20,7,3.6,48],[-27,5,4,35],[-25,18,6,170]])
    prop('cliff','露岩',x,z,r,h,-h*.29)
  for(const [x,z,h] of [[-8,-9,8],[-10,-10,10],[6,-17,9],[22,5,9],[24,3,12],[-24,0,11],[-24,2,9],[-17,-11,12],[-21,17,8],[23,12,7],[-3,-16,7]])
    prop('pine','长松',x,z,x*37,h)
  function scatter(name:string,area:XZ[],assets:string[],density:number,spacing:number,minScale:number,maxScale:number){
    nodes.push({id:'wl_wood'+nodes.length,name,group:'山林',body:{kind:'scatter',area,assets,density,spacing,minScale,maxScale,maxSlope:56,seed:3*nodes.length+5}})
  }
  for(const area of [rect(-53,-42,106,25),rect(25,-17,21,45),rect(-47,-17,20,47),rect(-40,19,20,18),rect(24,19,20,18)]){
    scatter('山腰混交林',area,['pine','cedar','pine','birch'],4.25,3.6,.56,1.21)
  }
  for(const area of [rect(-24,-19,29,8),rect(5,4,23,15),rect(-26,15,30,7),rect(-5,-10,4,10)]){
    scatter('砾坡植被',area,['silvergrass','shrub','rocks','underbrush'],13,1.08,.68,1.6)
  }
  for(let j=0;j<8;j++){
    const x=8.45+j*2
    const wall=(name:string,at:XYZ,width:number,height:number,depth:number,surface:'cement'|'metal'|'concrete')=>
      nodes.push({name,id:'wl_retain'+nodes.length,group:'挡土墙',position:at,snap:'absolute',body:{kind:'shape',shape:'box',surface,width,height,depth}})
    wall('挡土板',[x,-.18,2.56],2,3.77,.52,'cement')
    wall('压顶',[x,3.59,2.56],2,.15,.68,'concrete')
    wall('钢肋',[x-.89,-.08,2.86],.195,3.74,.22,'metal')
    prop('wl_guard','护栏',x,2.58,0,undefined,0,false)
    nodes[nodes.length-1].snap='absolute';nodes[nodes.length-1].position![1]=3.74
  }
  return [...ops,...nodes.map(node=>({op:'insert',node} as Op))]
}
