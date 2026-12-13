/** Authored examples only. Positions and eye heights are in metres, FOV in
 * vertical degrees. A player's saved project retains all the named shots. */
import type {NewNode,Op,Sky,Terrain,View,XYZ} from '../../sdk/index.js'

export interface Study {
  id:string
  title:string
  ops:Op[]
  view:View
  end:View
  extra:Record<string,View>
}

export const weather:Record<string,Partial<Sky>>={
  clear:{hour:14.6,azimuth:-55,cloud:.09,haze:.21,wet:.04,warmth:.04},
  mist:{hour:8.3,azimuth:58,cloud:.86,haze:.88,wet:.72,warmth:-.2},
  sunset:{hour:17.45,azimuth:178,cloud:.18,haze:.44,wet:.12,warmth:.3},
}

const shot=(eye:XYZ,target:XYZ,fov=47):View=>({eye,target,fov,aspect:16/9})
const prop=(id:string,name:string,asset:string,x:number,z:number,yaw:number,height:number,y=0):NewNode=>
  ({id,name,position:[x,y,z],rotation:[0,yaw,0],body:{kind:'prop',asset,height}})

function study(id:string,title:string,story:string,seed:number,terrain:Partial<Terrain>,sky:Partial<Sky>,
  view:View,end:View,extra:Record<string,View>,nodes:NewNode[]):Study{
  const names:Record<string,string>={shade:'树下看长椅',inside:'从机库往外看',ground:'低头看花',backlit:'拱下的夕阳'}
  const cameras=[{name:'初见',view},{name:'走近回头',view:end},
    ...Object.entries(extra).map(([key,view])=>({name:names[key],view}))]
  return {id,title,view,end,extra,ops:[
    {op:'info',values:{title,story,seed,cameras}},
    {op:'terrain',values:terrain},
    {op:'sky',values:sky},
    ...nodes.map((node):Op=>({op:'insert',node})),
  ]}
}

export const scenes:Study[]=[
  study('grove','林间候客','林路尽头是收信的小楼。箱子还在长椅旁，送信的人去了哪里？',721,
    {span:46,form:'valley',relief:7,cover:.38},
    {season:'summer',hour:14.3,azimuth:-55,haze:.31,cloud:.15,wind:.33},
    shot([.55,1.86,11],[-.6,2.4,-5]),
    shot([.05,1.69,3.6],[2.75,1.09,6.1],57),
    {shade:shot([-.85,1.65,4.1],[2.65,1.18,6.15],52)},[
      {id:'lane',name:'磨旧的苔石路',body:{kind:'path',surface:'moss',width:2.35,border:false,
        points:[[1.3,21],[.45,10],[.05,4],[.62,.45],[-.4,-3.2],[-2,-5.9]]}},
      {id:'post',name:'收信楼',position:[-2,0,-10.7],body:{kind:'building',width:6.4,depth:6,
        entry:'front',wall:'vermillion',roof:'swept',porch:.8,floors:2,stepped:.24,detail:.78}},
      prop('west','路口阔叶树','oak',-3.1,9.55,56,9.3),
      prop('east','椅后阔叶树','oak',4,6.42,121,7.1),
      prop('fork','弯道老树','oak',-3.65,1.6,203,7.65),
      prop('sapling','幼树','birch',3.9,-1.7,73,5.8),
      prop('far','山脚白桦','birch',7.6,-6.1,12,10.5),
      prop('hill','楼后树梢','birch',-8.5,-13.4,-42,9.2),
      prop('seat','树下长椅','bench',2.78,6.25,-83,1.08),
      prop('case','遗落的行李','bag',2.44,5.23,-58,.58),
      prop('shadefern','椅脚蕨丛','fern',2.58,7.56,27,.63),
      prop('roots','弯道盘根','roots',-3.26,2.18,28,.86),
      prop('rock','路边青石','rocks',-1.88,6.8,15,.59),
      prop('fern','石后新蕨','fern',-2.38,6.22,75,.75),
    ]),
  study('hall','最后一班货','黄黑防撞条间留出一条通道。机库的箱子还没搬完，门外只剩发电机。',219,
    {span:44,form:'plane',ground:'concrete',high:'gravel',cover:0},
    {hour:9.3,azimuth:28,cloud:.42,haze:.51,wet:.36},
    shot([3.3,2.25,11.55],[-.35,2.55,-5.2],44),
    shot([.2,1.72,2.25],[5.5,1.08,5.08],55),
    {inside:shot([.48,1.97,-6.5],[-.75,2.2,10],53)},[
      {id:'shed',name:'双门机库',position:[0,0,-6],body:{kind:'building',entry:'through',frame:'portal',
        width:12,depth:10,floorHeight:5.6,roof:'flat',trim:'metal',wall:'rust',tiles:'cement',detail:.9}},
      {id:'road',name:'卸货道',body:{kind:'path',width:5.3,border:false,surface:'asphalt',points:[[0,.36],[0,9],[-.2,20]]}},
      {id:'office',name:'远处值班室',position:[-7.1,0,15.7],rotation:[0,155,0],
        body:{kind:'building',width:6.3,depth:5.4,wall:'brick',trim:'metal',frame:'beam',roof:'flat'}},
      {id:'strip',name:'庭院土带',body:{kind:'patch',area:[[3,9],[12,9],[15,20],[2,20]],mode:'paint',surface:'soil'}},
      prop('tree','院中枫树','maple',5.7,13.7,-22,8.8),
      prop('rack','靠墙货架','rack',-4.6,-3.3,92,2.3,.35),
      prop('boxes','门内周转箱','boxes',-2.2,-2.5,-8,.88,.35),
      prop('crate','待搬木箱','crate',3.28,-3.23,12,.92,.35),
      prop('drum','库内油桶','barrel',3.9,-2.1,32,1,.35),
      prop('generator','临时发电机','generator',4.52,4.98,-22,1.26),
      prop('barrier','检修围挡','barrier',5.28,6.63,-11,.83),
      prop('hydrant','消防栓','hydrant',-3.69,3.7,52,.9),
      prop('spare','备用围挡','barrier',-4.07,7.9,16,.78),
    ]),
  study('field','花田的缺口','木栏在这里缺了两节。放下的藤筐旁，红花一直长到路边。',673,
    {span:42,form:'basin',relief:4.7,ground:'meadow',cover:.72},
    {season:'autumn',hour:15.2,azimuth:-64,haze:.41,wind:.42},
    shot([-.63,1.73,8.4],[1.22,1.74,-7],43),
    shot([.37,1.58,1.5],[-3.38,1.24,3.1],52),
    {ground:shot([-.38,.69,4.38],[-2.2,.34,2.4],49)},[
      {id:'trail',name:'田间小径',body:{kind:'path',width:1.46,border:false,surface:'dirt',
        points:[[-1.1,18],[-.7,9],[.3,1.8],[.1,-2.2],[-2.8,-9.1],[-6,-18.4]]}},
      {id:'rail',name:'长木栏',body:{kind:'path',use:'fence',surface:'board',width:.13,points:[[-14,-7],[-6,-1.8],[-1.6,-.38]]}},
      {id:'endpost',name:'断栏',body:{kind:'path',use:'fence',surface:'board',width:.13,points:[[2.72,.52],[5.14,1.21]]}},
      {id:'flowers',name:'路西红花',body:{kind:'scatter',area:[[-7,1],[-1.07,1.1],[-1.6,5.6],[-5,7]],
        assets:['poppy'],density:290,spacing:.22,minScale:.64,maxScale:1.32,seed:46}},
      {id:'plumes',name:'低处白芒',body:{kind:'scatter',area:[[2,-6],[12,-8],[11,-1],[1.88,-.8]],
        assets:['silvergrass'],density:106,spacing:.32,minScale:.54,maxScale:1.12,seed:21}},
      prop('basket','落下的藤筐','basket',-1.95,.48,24,.5),
      prop('oak','孤树','oak',5.55,-6.75,72,8.28),
      prop('stones','背风石','boulder',6.53,-4.68,34,1.34),
      prop('far','山坡上的树','birch',-11.9,-15.5,144,6.2),
      prop('companion','小树','birch',-9.5,-13.56,-83,3.74),
    ]),
  study('yard','沙中旧庭','石拱还立着，柱廊已塌去一半。雕像脚下留着一盏旧油灯。',1029,
    {span:54,form:'dunes',relief:4.6,frequency:.66,ground:'sand',high:'gravel',cover:0},
    {hour:16.9,azimuth:154,haze:.49,cloud:.11,warmth:.2},
    shot([-3.65,2.32,12.2],[.43,3.04,-3.7],45),
    shot([-.5,1.74,3.52],[-5.1,1.85,6.12],53),
    {backlit:shot([0,1.62,8.6],[.49,3.84,-5.4],48)},[
      {id:'flat',name:'整平内庭',body:{kind:'patch',mode:'level',amount:0,
        area:[[-15,18],[-15,-12],[14,-12],[14,18]],fade:4}},
      {id:'floor',name:'残存的铺石',body:{kind:'patch',mode:'paint',surface:'paving',fade:1.42,
        area:[[-2.76,12],[-2.4,2],[-5,-1],[-4,-7.7],[4,-8],[3.7,-2],[1.56,2.1],[2.22,7.9]]}},
      {id:'gate',name:'迎光石拱',position:[.4,0,-5.4],body:{kind:'shape',shape:'arch',width:7,height:8.3,depth:1.24,surface:'brickwork'}},
      {id:'ruin',name:'西侧残垣',position:[-7.36,0,-3.2],rotation:[0,12,0],
        body:{kind:'building',width:5.63,depth:7.6,frame:'ruin',roof:'open',floorHeight:4.82,wall:'brickwork',trim:'ashlar'}},
      {id:'east',name:'东侧柱廊',position:[8.5,0,.16],
        body:{kind:'building',width:5.4,depth:12.65,frame:'colonnade',roof:'terrace',floorHeight:4.3,trim:'ashlar',tiles:'brickwork'}},
      prop('statue','守门石像','statue',-5.23,6.27,68,3.45),
      prop('lamp','熄灭的灯','lanternOil',-3.58,5.69,35,.48),
      prop('rubble','东门碎石','rocks',3.51,-3.88,19,.96),
      prop('jar','墙边陶罐','vessel',3.75,3.41,-75,.96),
      prop('water','小水壶','jar',3.07,3.97,32,.45),
    ]),
]
