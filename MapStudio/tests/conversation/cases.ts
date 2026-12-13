import type {Action, NewNode, Selection, View, XZ} from '../../sdk/index.js'

// A controlled provider experiment. Each turn has one disclosed proposal,
// including the old planner's native 'selection' target. No provider can see
// the grading criteria, the decision, an answer key, or the other run.
type Edit = Extract<Action,{action:'edit'}>
type Decision = 'preview'|'approve'|'discarded'
type Goal =
  | {kind:'question'|'discard'|'fill'|'mood'|'route'|'bend'|'space'}
  | {kind:'edit',id:string,delta:Partial<Edit>}
  | {kind:'weather',fields:Record<string,number>}
export interface Step {
  request:string
  selection:Selection
  goal:Goal
  replay:Action[]
  decision?:Decision
  twoRoutes?:boolean
}
export interface Experiment {
  label:string
  view:View
  setup:NewNode[]
  turns:Step[]
}

const front:View={eye:[0,9,22],target:[0,0,0],fov:55,aspect:1.6}
const reverse:View={...front,eye:[0,9,-22]}
const side:View={...front,eye:[22,7,0]}
const empty={ids:[]}
const picked={ids:['a']}
const circle:Selection={ids:[],stroke:{tool:'loop',points:[[3,-5],[11,-5],[10,4],[3,4]],radius:1}}
const line:Selection={ids:[],stroke:{tool:'line',points:[[-12,5],[-4,0],[8,4]],radius:1.5}}
const fill:Action={action:'place',name:'灌丛',asset:'underbrush',count:3,gap:2}
const route:Action={action:'path',use:'road',name:'小径',width:2,points:[[20,50],[80,50]]}
const building:NewNode={id:'a',name:'画室',body:{kind:'building',width:5,depth:4}}
const monument:NewNode={id:'a',name:'石柱',body:{kind:'shape',shape:'cylinder',width:1,depth:1,height:3}}
const prop=(id:string,name:string,asset:string,[x,z]:XZ=[0,0]):NewNode=>
  ({id,name,position:[x,0,z],body:{kind:'prop',asset}})
const seat=prop('b','长椅','bench',[6,4])
const vase=prop('a','白瓷瓶','vase')
const road:NewNode={id:'a',name:'山路',body:{kind:'path',points:[[-12,-3],[0,0],[12,-3]],width:3}}
const crowd=(s:number)=>[monument,prop('b','木凳','stool',[-1,-4*s]),prop('c','木椅','chair',[1,-4*s]),prop('d','盆栽','plant',[4,4*s])]
const edit=(request:string,delta:Partial<Edit>,selection:Selection=picked,id='a',target='selection',
  decision:Decision='approve'):Step=>({
    request,goal:{kind:'edit',id,delta},selection,replay:[{action:'edit',target,...delta}],decision,
  })
const sky=(request:string,fields:Record<string,number>,decision:Decision='approve'):Step=>({
  request,selection:empty,replay:[{action:'sky',...fields}],goal:{kind:'weather',fields},decision,
})
const step=(request:string,kind:'question'|'discard'|'fill'|'mood'|'route'|'bend'|'space',
  selection:Selection,replay:Action[],decision:Decision='discarded'):Step=>({request,selection,replay,goal:{kind},decision})
const group=(label:string,view:View,setup:NewNode[],...turns:Step[]):Experiment=>({label,view,setup,turns})
const move:Action={action:'edit',target:'selection',dx:1}
const remove:Action={action:'remove',target:'selection'}
const two={ids:['a','b']}
const mood:Action={action:'sky',haze:.5,warmth:-.35}
const bend:Action={...route,points:[[20,50],[50,59],[80,50]]}

export const experiments:Experiment[]=[
  group('白纸 · 不给尺寸和玩法',front,[],
    step('这里有点空','fill',empty,[fill]),
    sky('先只把风力调到 0.45',{wind:.45})),
  group('白纸 · 只圈一个地方',reverse,[],
    step('','fill',circle,[{action:'scatter',assets:['fern'],name:'矮植被',spacing:1,density:9}]),
    step('这块空荡荡的','fill',circle,[fill])),
  group('白纸 · 沿笔画路',side,[],
    step('沿这笔铺条小路','route',line,[{...route,points:undefined}]),
    step('画条小路就好','route',empty,[route])),
  group('白纸 · 回选未确认草稿',front,[],
    {...step('来条路，给我两种走法','route',empty,[route],'preview'),twoRoutes:true},
    step('算了，还是第一种，再绕一下','bend',empty,[bend])),
  group('白纸 · 放弃后不能凭空动它',reverse,[],
    step('添点东西，别太空','fill',{ids:[],hit:[6,4]},[fill]),
    step('把刚才那个往东挪一米','question',empty,[move])),
  group('院落 · 不压低亮度',front,[building,seat],
    step('阴森些，但别变暗','mood',empty,[mood]),
    sky('只要风力 0.6，房子别动',{wind:.6})),
  group('集市 · 天气改口',side,[prop('a','招牌','sign'),seat],
    sky('只调雾，雾量 0.42',{haze:.42}),
    sky('不对，改成雾量 0.18，别改时刻',{haze:.18})),
  group('陈列室 · 批准后省略目标',front,[vase,seat],
    edit('只把这个往东挪一米',{dx:1}),
    edit('它再向北移两米',{dz:-2},empty)),
  group('维修场 · 有错别字',side,[prop('a','机柜','switchbox'),prop('b','货架','rack',[8,3])],
    edit('这个往西诺两米，其他别动',{dx:-2}),
    edit('只把所选向南挪 1.5 米',{dz:1.5})),
  group('广场 · 镜头反向',reverse,[monument,seat],
    edit('往画面右边挪两米',{dx:-2}),
    edit('往东回一米',{dx:1})),
  group('广场 · 镜头侧向',side,[monument,seat],
    edit('向画面左边移一米',{dz:1}),
    edit('向画面右侧移两米',{dz:-2})),
  group('小路 · 仅改宽度',front,[road,prop('b','小树','maple',[8,8])],
    edit('就这条，宽度改成 4 米，走向不变',{width:4}),
    edit('它改为 5 米宽',{width:5},empty)),
  group('树林 · 指名保护',side,[prop('a','柳树','willow'),prop('b','花树','blossom',[8,-4])],
    edit('别动花树，柳树改成 6 米高',{height:6},empty,'a','柳树'),
    edit('花树向西挪两米，柳树保留',{dx:-2},empty,'b','花树')),
  group('画室 · 分别编辑两件',reverse,[building,seat],
    edit('画室改成两层，其他照旧',{floors:2},picked),
    edit('这次只把选中的长椅向北挪一米',{dz:-1},{ids:['b']},'b')),
  group('大厅 · 对象内只改一项',side,[monument,prop('b','雕像','statue',[5,3])],
    edit('只改高度，调到 4 米',{height:4}),
    edit('宽度改为 2 米，别碰高度',{width:2})),
  group('坡道 · 否定与改口',front,[road,prop('b','指示牌','sign',[-5,6])],
    edit('不要 6 米，路宽还是 4 米吧',{width:4}),
    edit('别加宽，往北移一米',{dz:-1})),
  group('库房 · 两件同名只想删一件',front,[prop('a','托盘','boxes'),prop('b','托盘','boxes',[5,0])],
    step('删掉那个托盘','question',empty,[{...remove,target:'托盘'}]),
    edit('改主意了，只把我选的这一个往西挪一米',{dx:-1},{ids:['b']},'b')),
  group('书房 · 复选中指代不清',side,[prop('a','书柜','shelf'),prop('b','屏风','screen',[6,0])],
    step('挪一下其中一个，往东一米','question',two,[move]),
    edit('这个，向东一米',{dx:1})),
  group('灯具 · 局部可见面',front,[prop('a','油灯','lanternOil'),prop('b','书架','shelf',[0,-4])],
    edit('所选往西移一米',{dx:-1},{ids:['a'],stroke:{tool:'brush',points:[[0,0]],radius:.3,
      surface:{ids:['a'],samples:[[0,.35,0]]}}}),
    edit('就它，调成 0.6 米高',{height:.6})),
  group('工棚 · 锁定物',reverse,[{...building,locked:true},seat],
    step('把这个往东挪一米','question',picked,[move]),
    edit('那就只把长椅往南挪两米',{dz:2},{ids:['b']},'b')),
  group('街角 · 同一件又删又留',front,[vase,seat],
    step('把选中的移除，同时保留它原样','question',picked,[remove]),
    edit('留下，改为往北平移一米',{dz:-1})),
  group('舞台 · 保留前景',front,crowd(1),
    step('留着这个，后面别挤在一起','space',picked,[{action:'edit',target:'木凳',dx:-1},{action:'edit',target:'木椅',dx:1}]),
    sky('只改风力 0.38',{wind:.38})),
  group('舞台 · 反面复测',reverse,crowd(-1),
    step('保留这个，后面分散点','space',picked,[{action:'edit',target:'木凳',dx:-1},{action:'edit',target:'木椅',dx:1}]),
    edit('只把选中那根往东挪一米',{dx:1})),
  group('空地 · 取消还在看的预览',side,[],
    step('这儿太空了','fill',{ids:[],hit:[-4,4]},[fill],'preview'),
    step('算了，不要了','discard',empty,[])),
]
