/** Content and rules for regression tests, never imported by the SDK. */
import { blank, Session, rect, horizontal, rotate, type World, type NewNode, type NavigationInput,
  type Op, type Traversal, type Route, type XZ } from '../sdk/index.js'

export type Scenario={
  world:World
  data:NavigationInput
  rules:Traversal
  query:[string,string]
  compare?:[string,string,string[]]
}
function stage(title:string,id:string,nodes:NewNode[],span=80){
  const session=new Session(blank(title,247,id))
  const proposal=session.propose([{op:'terrain',values:{span}},...nodes.map(node=>({op:'insert' as const,node}))])
  return session.approve(proposal.id)
}
export const road=(id:string,points:XZ[],use:Route['use']='road',width=4,height=0,curve=0):NewNode=>
  ({id,name:id,body:{kind:'path',use,points,width,height,curve}})
export const box=(id:string,[x,z]:XZ,width:number,depth:number,y=0,height=2,yaw=0):NewNode=>
  ({id,name:id,position:[x,y,z],rotation:[0,yaw,0],snap:'absolute',body:{kind:'shape',width,depth,height}})
const at=(id:string,x:number,z:number,...tags:string[])=>({id,at:[x,z] as XZ,tags})
const on=(id:string,path:string,t:number,...tags:string[])=>({id,path,t,tags})
export function variant(s:Scenario,ops:Op[]):Scenario{
  const session=new Session(s.world)
  const draft=session.propose(ops)
  return {...s,world:session.approve(draft.id)}
}

export function banks(scale=1,yaw=0):Scenario{
  const nodes:NewNode[]=[
    road('stream',[[0,-40],[0,40]],'river',8),
    road('near',[[-12,0],[12,0]],'bridge',4),
    road('far',[[-12,12],[12,12]],'bridge',2),
    road('market',[[-24,0],[-12,0],[-12,12]]),
    road('trail',[[24,0],[12,0],[12,12]]),
    {id:'store',name:'杂货铺',position:[-19,0,5],body:{kind:'building',width:6,depth:5}},
    {id:'wood',name:'林场',body:{kind:'scatter',area:rect([22,6],20,24),assets:['pine','oak'],density:5}},
  ]
  // Apply similarity transform in content. Path attachments must keep following
  // the same spline stations after rotation and scale.
  for(const n of nodes){
    const [x,z]=rotate(horizontal(n.position??[0,0,0]),yaw)
    n.position=[x*scale,0,z*scale]
    n.rotation=[0,yaw,0]
    n.scale=[scale,scale,scale]
  }
  const world=stage('河湾集市与林场','banks',nodes,80*scale)
  const data={worldId:world.id,markers:[on('shop','market',0,'hub'),on('grove','trail',0,'resource')]}
  return {world,data,rules:{mode:'paths'},query:['shop','grove']}
}

export function lanes():Scenario{
  const world=stage('峡谷三线与野区','lanes',[
    road('main',[[-24,0],[24,0]]),
    road('north',[[-24,0],[-24,-14],[24,-14],[24,0]]),
    road('south',[[-24,0],[-24,14],[24,14],[24,0]]),
    road('streambed',[[0,-14],[0,14]],'road',2.6),
    road('left',[[-12,-14],[-12,14]],'road',2.8),
    road('right',[[12,-14],[12,14]],'road',2.8),
    box('rock',[-7,-7],4,4,0,3,27),box('gate',[7,7],4,4,0,3,27),
  ])
  const data={worldId:world.id,markers:[
    on('a','main',0,'base'),on('b','main',1,'base'),
    on('camp','streambed',.25,'resource'),on('crossing','streambed',.5,'objective'),
    on('west','left',.75,'resource'),on('east','right',.75,'resource'),
  ]}
  return {world,data,rules:{mode:'paths'},query:['a','camp'],compare:['a','b',['camp','crossing','west','east']]}
}

export function strategy(mode:'square'|'hex'):Scenario{
  const world=stage('北部采石场','quarry',[
    road('wall',[[0,-4],[0,4]],'wall',.4),
  ],32)
  const data={worldId:world.id,markers:[at('a',-8,0,'base'),at('b',8,0,'base'),
    at('clay',0,7,'resource'),at('ore',-4,0,'resource')],
    regions:[{id:'plot',tags:['parcel'],area:rect([0,7],7,4)}]}
  return {world,data,rules:{mode,spacing:2,window:[[-12,-10],[12,10]]},
    query:['a','b'],compare:['a','b',['clay','ore']]}
}

export function hall():Scenario{
  const world=stage('阶梯展厅','hall',[
    road('floor',[[-20,0],[-20,-8],[0,-8],[0,12]]),
    {id:'pad',name:'平台',body:{kind:'patch',mode:'level',amount:4,area:rect([-7.5,0],1,6),fade:0}},
    road('steps',[[-20,0],[-8,0]],'stairs',3),
    {...road('upper',[[-8,0],[8,0]],'road',4,4),snap:'absolute'},
    box('lintel',[0,6],6,1,2.1,.4),
  ])
  const data={worldId:world.id,markers:[at('entry',0,12,'start'),on('under','floor',.75),on('gallery','upper',.5,'goal')]}
  return {world,data,rules:{mode:'paths'},query:['entry','gallery']}
}

export function speedway():Scenario{
  const world=stage('山谷试车环线','loop',[
    road('track',[[-16,-12],[16,-12],[16,12],[-16,12],[-16,-12]],'road',6,0,.35),
  ])
  const data={worldId:world.id,markers:[on('a','track',0,'start'),on('b','track',.25,'checkpoint'),
    on('c','track',.5,'checkpoint'),on('d','track',.75,'checkpoint')]}
  return {world,data,rules:{mode:'paths',radius:1},query:['d','a']}
}

export function jump():Scenario{
  const world=stage('断开的栈道','gap',[
    {id:'pit',name:'断口',body:{kind:'patch',mode:'level',area:rect([0,0],3,30),amount:-4,fade:0}},
  ])
  const data={worldId:world.id,markers:[at('left',-2,0),at('right',2,0)],
    links:[{id:'leap',from:'left',to:'right',lift:1.2}]}
  return {world,data,rules:{mode:'links',maxJumpSpan:4.5,maxJumpLift:1.5},query:['left','right']}
}

export function vault():Scenario{
  const world=stage('双人解谜地库','vault',[box('column',[0,0],2,2),box('beam',[0,4],2,1,1.95,.6)])
  const data={worldId:world.id,markers:[at('entry',-5,0),at('switch',-5,4),at('gate',5,4),at('exit',5,0)],links:[
    {id:'walk',from:'entry',to:'switch',twoWay:true},
    {id:'lock',from:'switch',to:'gate',twoWay:true},
    {id:'return',from:'gate',to:'exit',twoWay:true},
    {id:'shortcut',from:'entry',to:'exit',twoWay:true},
  ]}
  return {world,data,rules:{mode:'links'},query:['entry','exit']}
}

export function upland():Scenario{
  const initial=stage('高地勘探区','upland',[
    road('ridgeway',[[-600,100],[-270,60],[0,0],[180,-105],[600,-30]],'road',7,0,.8),
  ],2048)
  const session=new Session(initial)
  const world=session.approve(session.propose([{op:'terrain',values:{form:'hills',relief:60}}]).id)
  const data={worldId:world.id,markers:[on('camp','ridgeway',0),on('summit','ridgeway',1)]}
  return {world,data,rules:{mode:'paths'},query:['camp','summit']}
}

export function samples():Record<string,Scenario>{
  const s=banks(),lanesCase=lanes(),sq=strategy('square'),hallCase=hall(),leap=jump(),puzzle=vault(),hills=upland()
  const noBridge=variant(s,[{op:'delete',id:'near'}])
  const blocked=variant(lanesCase,[{op:'insert',node:box('work',[-6,0],1,8,0,1,22)}])
  const changed=variant(lanesCase,[{op:'replace',node:road('main',[[-24,0],[-16,0],[-6,-5],[0,0],[24,0]])}])
  return {
    town:s,townLarge:banks(2,37),reroute:noBridge,
    disconnected:variant(noBridge,[{op:'delete',id:'far'}]),
    arena:lanesCase,asymmetry:blocked,redrawn:changed,
    square:sq,hex:strategy('hex'),
    development:variant(sq,[{op:'insert',node:{id:'depot',name:'货场',position:[0,0,7],body:{kind:'building',width:6,depth:4}}}]),
    convoy:{...sq,rules:{...sq.rules,radius:2.5}},
    highGallery:hallCase,highVehicle:{...hallCase,rules:{...hallCase.rules,height:2.3}},
    speedway:speedway(),leap,
    lowCeiling:variant(leap,[{op:'insert',node:box('ceiling',[0,0],2,3,2.5,.2)}]),
    vault:puzzle,closed:{...puzzle,rules:{...puzzle.rules,closedLinks:['lock']}},
    hills,limited:{...hills,rules:{...hills.rules,slope:3}},
  }
}
