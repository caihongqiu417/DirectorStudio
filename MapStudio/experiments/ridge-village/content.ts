import {Recipe,camera,ellipse} from './recipe.js'
import type {XZ,Surface,Building,Route,Asset} from '../../sdk/model.js'

export const cameras=[
  camera('山道 · 入村',[1,1.73,33],[0,3.7,12],56),
  camera('回身 · 南坡',[-1.5,1.75,-3],[0,3,19],61),
  camera('茶铺 · 近看',[-1.6,1.72,9.5],[-7,1.47,14.1],58),
  camera('全村 · 俯视',[8,65,30],[0,0,-5],56),
  camera('北望 · 山脊',[-14,26,57],[4,12,-11],44),
  camera('云台 · 远塔',[2,2.1,-19],[28,21,-56],55),
  camera('檐下 · 向里',[0,1.75,14],[0,1.95,-4],64),
  camera('背面 · 回看',[30,26,-43],[-1,2,7],45),
  camera('松林 · 山门',[-.8,3.2,37],[.3,5.2,7],44),
  camera('风谷 · 暮色',[7,17.6,57],[0,12,-5],42),
  camera('微风 · 驿道',[-2.2,1.91,30],[.35,3.56,12],60),
  camera('朱门 · 近景',[2.8,6.1,41],[.25,7.35,-7],45),
  camera('石径 · 枫影',[-2,12.5,52],[2,10,-10],45),
  camera('林上 · 全村',[14,24,63],[-2,13,-7],40),
  camera('廊外 · 归路',[1.21,2.06,-5],[.04,3.25,23],49),
  camera('双峰 · 晚照',[1,9.6,47],[1,9,-9],46)
]
export const seed=7512
export const mainRoad='road_south'
export function village(items:Asset[]){
  const r=new Recipe()
  r.stage('山谷与台地',[
    {op:'info',values:{title:'雁回岭 · 秋驿',story:'过岭的信使在红门下换马。往北穿过驿厅，可沿风口曲径登上报时塔。茶铺的木箱还没拆，门外已为晚归的客人挂起灯。',cameras}},
    {op:'terrain',values:{form:'basin',span:320,relief:60,frequency:1.04,ground:'meadow',high:'slate',steep:'rock'}},
    {op:'sky',values:{season:'autumn',wind:.82,hour:12,cloud:.15,haze:.14}},
  ])
  const brush=(id:string,name:string,x:number,z:number,w:number,d:number,amount:number,fade:number,mode:'level'|'raise'|'paint'='raise',yaw=0,surface:Surface='soil',noise=.065)=>
    r.node(id,name,{kind:'patch',area:ellipse(w,d,noise,28),mode,amount,fade,surface},x,z,yaw)
  brush('floor','驿站缓坡',0,6,56,85,0,24,'level')
  brush('west','西山',-67,-8,52,83,18,44,'raise',-9)
  brush('east','东坡',68,3,49,74,11,41)
  brush('shelf','塔基山脊',31,-62,46,47,14,32,'level',-8)
  brush('spur','西崖台地',-27,-16,18,26,4.1,13,'level',25)
  brush('bank','南坡观景台',-18,51,21,25,5.8,18)
  brush('across','北隘',-36,-94,51,48,20,40)
  brush('spire','青崖',-57,-107,42,42,14,37)
  brush('ridge','东岭',83,-109,42,63,20,37)
  const item=(id:string,name:string,asset:string,x:number,z:number,h:number,yaw=0,y=0,solid=true,tint='#ffffff')=>
    r.node(id,name,{kind:'prop',asset,height:h,solid},x,z,yaw,y,{tint})
  const crags:number[][]=[


    [-48,-17,11,0,-8],[-39,-29,9,128,-6],[-40,-35,11,19,-7],
    [40,-49,11,37,-6],[35,-47,9,106,-5],[25,-51,11,16,-7],
    [20,-48,7,12,-4],[48,16,16,211,-6],[46,25,12,190,-5],
  ]
  crags.forEach(([x,z,h,yaw,sink],i)=>item('cliff'+i,'山壁 '+(i+1),'cliff',x,z,h,yaw,sink))
  r.stage('岭路与院落')
  function route(id:string,name:string,points:XZ[],width:number,surface:Surface,use:Route['use']='road',border=false){
    r.node(id,name,{kind:'path',points,width,curve:.83,surface,use,border,height:use==='road'?({'moss':.024,'paving':.008,'gravel':.012,'dirt':0} as Partial<Record<Surface,number>>)[surface]??0:0})
  }
  route(mainRoad,'迎风道',[[36,108],[30,93],[3,73],[-4,59],[2,43],[0,25],[0,9],[0,-9],[0,-23],[-6,-38],[-20,-52],[-28,-71]],3.75,'moss')
  route('road_east','登塔道',[[0,-18],[11,-24],[27,-26],[42,-36],[52,-49],[48,-63],[36,-69],[28,-67],[28,-61.5]],2.3,'dirt')
  route('road_market','茶市横街',[[-33,17],[-19,13],[-13,9],[-6,6.8],[0,6],[10,5.35],[21,8],[37,0],[51,-6]],2.45,'gravel')
  route('road_west','上阁石径',[[-19,13],[-23,10],[-23,3],[-22,-6]],2.1,'paving')
  route('road_return','北院回路',[[-23,3],[-29,-6],[-32,-18],[-25,-28],[-9,-26],[0,-23]],1.95,'dirt')
  brush('court','门前踏地',-.3,7,9,9,1,3,'paint',0,'gravel')
  brush('postyard','北院',0,-17,10,8,1,3,'paint',0,'soil')
  brush('tread','垭口',-.1,25,6,6,1,2.2,'paint',0,'dirt')
  brush('moss','茶房菜圃',-13,21,10,6,1,1.8,'paint',11,'soil')
  const house=(id:string,name:string,x:number,z:number,yaw:number,width:number,depth:number,floors:number,extra:Partial<Building>={})=>
    r.node(id,name,{kind:'building',width,depth,floors,entry:'front',roof:'swept',frame:'timber',floorHeight:3.25,porch:.6,detail:.86,stepped:.09,glow:.37,...extra},x,z,yaw)
  house('pass','穿堂驿厅',0,-9,0,11,6,2,{entry:'through',floorHeight:3.65,stepped:.32,wall:'vermillion'})
  house('inn','南客舍',-10,15,81,10,6,2,{stepped:.18})
  house('tea','茶房',-11,1,102,8,6,1,{wall:'wood',roof:'hip'})
  house('home','药铺',10,13,-82,8.3,6,1,{roof:'gable',tiles:'terracotta'})
  house('parcel','信局',12,-1,-75,9,7,2,{wall:'plaster',stepped:.23})
  house('bell','西崖钟阁',-22,-13,8,9,9,4,{stepped:.49,wall:'vermillion',glow:.55})
  house('relay','北峰报时塔',28,-55,180,11.2,10.8,7,{stepped:.65,wall:'vermillion',glow:.52,detail:.36,floorHeight:3.85})
  house('herb','晒药坊',22,16,-34,10,5,1,{roof:'hip',wall:'board'})
  house('barn','西仓',-21,21,163,8,6,1,{roof:'gable',wall:'board'})
  house('parlor','下茶亭',-33,9,142,7,5,1,{roof:'hip'})
  house('pines','杉舍',-10,-18,48,6,5,1,{tiles:'terracotta',roof:'hip'})
  house('well','水房',10,-14,-44,5,5,1,{roof:'gable',wall:'board'})
  house('retreat','东院',26,-6,-34,12,7,2,{roof:'hip',wall:'plaster'})
  house('hut','院后小屋',22,-16,-11,7,5,1,{roof:'gable',tiles:'terracotta'})
  house('overlook','东坡望亭',42,5,-25,7,7,2,{wall:'wood',stepped:.38})
  route('fence_inn','菜圃围栏',[[-16,18.8],[-14,25],[-6,25],[-5.3,21]],.15,'board','fence')
  route('fence_east','东篱',[[6,22],[10,24],[18,23],[19,20]],.14,'wood','fence')
  route('wall_east','药坊照壁',[[14,-7],[17,-8],[23,-11],[28,-11]],.35,'plaster','wall')
  route('wall_west','钟阁挡墙',[[-15,-18],[-15,-12],[-17,-5],[-19,-5]],.45,'ashlar','wall')
  route('fence_low','坡边木栏',[[-6.5,47],[-5,38],[-5.9,31],[-8,29]],.15,'board','fence')
  route('fence_south','栈道边栏',[[5,29],[5.4,35],[7,41],[7.6,45]],.16,'wood','fence')
  r.stage('驿门与灯火',items.map(asset=>({op:'asset',asset})))
  const part=(id:string,name:string,x:number,z:number,y:number,width:number,height:number,depth:number,surface:Surface,shape:'box'|'cylinder'|'ring'|'sphere'='box',tint='#ffffff')=>
    r.node(id,name,{kind:'shape',shape,width,height,depth,surface},x,z,0,y,{tint})
  const gateZ=23
  for(const s of [-1,1]){
    const p=s<0?'left':'right',x=s*2.96,z=gateZ
    part(p+'base','柱础',x,z,-.12,1.1,.54,1.1,'stone')
    part(p+'foot','石鼓',x,z,.42,.91,.5,.91,'ashlar','cylinder')
    part(p+'post','朱漆门柱',x,z,.89,.59,5.55,.59,'vermillion','cylinder')
    for(const [i,y] of [.91,1.18,3.83,4.26,5.12,6.27].entries())
      part(p+'band'+i,'铜箍',x,z,y,.63,.13,.63,'bronze','cylinder')
    part(p+'cross','穿枋',x,z,4.77,.38,.32,2.28,'wood')
    part(p+'brace','承斗',x,z,5.1,.95,.44,.87,'vermillion')
    part(p+'bracket','横拱',x,z,5.48,1.57,.24,1.22,'wood')
    part(p+'plate','承枋',x,z,5.68,2.37,.22,1.47,'vermillion')
    for(const dir of [-1,1]){
      const k=p+(dir>0?'south':'north')
      part(k+'hook','挂绳',x,z+dir*.88,4.47,.04,.34,.04,'bronze','cylinder')
      part(k+'l','绢灯',x,z+dir*.88,3.55,.78,.95,.78,'canvas','sphere','#f35131')
      part(k+'low','灯托',x,z+dir*.88,3.55,.4,.09,.4,'bronze','cylinder')
      part(k+'cap','灯盖',x,z+dir*.88,4.42,.4,.09,.4,'bronze','cylinder')
      part(k+'thread','流苏',x,z+dir*.88,3.21,.075,.35,.075,'canvas','cylinder','#e14728')
    }
  }
  part('low','门楣',0,gateZ,4.08,8.18,.37,.32,'vermillion')
  part('high','横梁',0,gateZ,5.82,9.24,.54,.53,'wood')
  item('tile','重脊青瓦顶','tile_cap',0,gateZ,2,0,5.94,false)
  for(const s of [-1,1]){
    item('banner'+(s>0?'R':'L'),'门前红幡','silk',4*s,gateZ-.63,3.8,s*5,2.11,false)
    part('peg'+(s>0?'R':'L'),'挂幡挑杆',s*4,gateZ-.37,5.81,.14,.12,.98,'bronze')
    part('rod'+(s>0?'R':'L'),'挂幡横杆',s*4,gateZ-.72,5.84,1.59,.097,.097,'bronze')
    item('post'+(s>0?'R':'L'),'堂前幡','silk',s*4.5,-5.51,2.91,0,.67,false)
  }
  part('sign','风驿匾',0,gateZ,4.26,1.65,1.78,.38,'board','box','#84675d')
  for(const dir of [-1,1]){
    const suffix=dir>0?'front':'back'
    part('crest'+suffix,'归雁纹 · 外环',0,gateZ+dir*.205,4.51,1.18,1.18,.23,'bronze','ring')
    part('sun'+suffix,'归雁纹 · 日',0,gateZ+dir*.205,4.85,.51,.51,.15,'bronze','sphere')
  }
  item('tea1','迎客茶桌','teatable',-4.4,12,.76,12)
  r.node('pot','白瓷茶盅',{kind:'prop',asset:'jar',height:.28},-.21,-.04,34,.8,{rest:'tea1',snap:'absolute'})
  r.node('cup','客人的茶碗',{kind:'prop',asset:'bowl',height:.073},.26,-.24,13,.8,{rest:'tea1',snap:'absolute'})
  r.node('cup2','店主的茶碗',{kind:'prop',asset:'bowl',height:.073},.18,.31,68,.8,{rest:'tea1',snap:'absolute'})
  item('stool1','朝山木凳','stool',-4.6,10.83,.51,8)
  item('stool2','门前木凳','stool',-4.64,13.22,.51,-5)
  brush('worn','茶棚踏地',-4.4,13.4,3.1,4,1,1,'paint',5,'dirt')
  r.node('clear','茶棚净空',{kind:'patch',mode:'clear',area:ellipse(1.9,2.7),fade:0},-4.4,12.2)
  item('vessel','储水罐','vessel',-4.96,16.72,.9,-23)
  item('basket','茶篓','basket',-4.28,17.98,.52,17)
  item('barrel','封好的货桶','barrel',4.37,16.47,.98,-35)
  item('case','卸货箱','crate',4.56,17.51,.61,8)
  item('bucket','空桶','bucket',4.92,15.47,.51)
  item('baggage','驿站行李','chest',-2.65,-9,.64,-89,.35)
  item('tea_inside','茶铺内桌','teatable',-11,1,.84,0,.35)
  item('case2','封签箱','crate',2.8,-10,.86,0,.35)
  item('innCrate','货架旁的木箱','crate',-10,16.74,.72,0,.35)
  r.node('light','驿厅暖灯',{kind:'light',power:35,distance:6,color:'#ffb464'},0,-9,0,3.35)
  r.stage('秋林与风草',[{op:'terrain',values:{cover:.68}}])
  const treeData:[string,number,number,number][]=[
    ['maple',-7.4,27.5,9.27],['maple',-10,30,7],['birch',7.5,25.2,9],['cedar',10,23,13],
    ['pine',-14,27,14],['maple',6,9.1,6.1],['birch',-6.6,5,8],['cedar',-6.4,-5,12],['maple',-7,-9,7.2],
    ['cedar',17,-9,14],['maple',-17,7,8],['birch',-20,1,9],['pine',-9,40,14],['birch',-11,41,11],
    ['maple',11,33,10],['pine',-14,-23,13],['pine',17,-20,13],['birch',14,21,10],['maple',21,1,7],
    ['pine',-30,-14,13],['pine',-27,-6,8],['birch',-31,-18,11],['maple',-4.9,-30,10],
    ['pine',32,-45,10],['cedar',20,-56,15],['cedar',38,-57,11],['pine',23,-65,12],
  ]
  treeData.forEach(([a,x,z,h],i)=>item('tree'+i,'路树 '+(i+1),a,x,z,h,i*137%360))
  const rocks=[[-5.8,30,1.22],[8,23,1.14],[-7,31,1.77],[5.14,8.5,.8],[-14,-5,4.5]]
  rocks.forEach(([x,z,h],i)=>item('rock'+i,'坡石 '+(i+1),'boulder',x,z,h,i*48,-h*.25))
  const scatter=(id:string,name:string,assets:string[],x:number,z:number,a:number,b:number,density:number,spacing:number,minScale:number,maxScale:number,seed:number,clump=0,yaw=0)=>
    r.node(id,name,{kind:'scatter',area:ellipse(a,b,.11),assets,density,spacing,minScale,maxScale,seed,maxSlope:34,...(clump?{grove:{clump,abundance:.93}}:{})},x,z,yaw)
  scatter('grove1','西坡针叶林',['pine','cedar'],-49,3,27,65,.43,9,.7,1.57,611)
  scatter('grove2','东坡针叶林',['pine','cedar'],49,8,26,59,.44,8,.7,1.4,615)
  scatter('grove3','塔下林',['pine','cedar'],-2,-46,28,13,.61,7,.82,1.32,111)
  scatter('grove4','山道桦林',['birch','poplar','maple'],-17,38,8,33,1.14,4,.66,1.17,433)
  scatter('grove5','下坡杂树林',['birch','oak','maple'],22,41,14,27,.88,5,.64,1.17,426)
  scatter('grove6','西崖晚枫',['maple','oak','birch'],-25,-20,16,15,1.4,4,.73,1.24,332)
  scatter('grove7','东巷晚枫',['maple','birch'],24,6,14,24,1.2,5,.86,1.2,23)
  scatter('grove8','南坡松林',['pine','cedar'],20,80,36,23,.35,9,.72,1.4,21)
  scatter('grove9','北岭松林',['pine'],7,-83,63,16,.31,8,.92,1.55,93)
  scatter('plumes','门前银芒',['silvergrass'],0,31,10,9,225,.44,.52,1.04,531)
  scatter('bloom','道边黄菊',['oxeye','coreopsis'],-3.2,15,2,13,470,.25,.5,.91,142,2)
  scatter('petals','道边野花',['oxeye','poppy'],3.5,14,2.2,11,426,.22,.44,.92,34,1.5)
  scatter('south','垭口草甸',['silvergrass','oxeye'],2,40,12,8,132,.54,.64,1.28,999,3)
  scatter('orchard','圃边银芒',['silvergrass'],-17,20,8,7,50,.54,.64,1.26,344,2)
  const firs=['fir_d','fir_h']
  scatter('trees_w','山背雪松',firs,-62,-11,35,82,3.7,3.1,.62,1.57,527,13)
  scatter('trees_e','东脊混交林',firs,58,-1,31,83,4.8,3.1,.68,1.29,16,14)
  scatter('trees_n','北坡林海',firs,-1,-82,95,42,4.7,3.1,.77,1.51,381,17)
  scatter('trees_t','塔前矮松',firs,25,-39,25,17,5.3,2.85,.37,.76,698,9)
  scatter('trees_s','南山林场',firs,1,98,77,42,4,3.6,.78,1.29,335,12)
  scatter('trees_l','西驿矮松',['cedar','maple'],-19,-3,10,29,3,3.82,.39,.78,448)
  scatter('trees_m','院后矮松',['cedar','birch'],22,6,12,35,3,3.85,.42,.76,414)
  scatter('trees_v','侧峰松林',firs,-13,-42,36,18,3.8,3.15,.58,1.11,421)
  scatter('weeds','过道花草',['coreopsis','oxeye','poppy'],0,21,9,15,124,.35,.33,.81,814)
  scatter('white','霜色芒草',['silvergrass'],0,20,10,12,43,.51,.51,1.04,552)
  brush('turf','北坡腐殖土',23,-37,22,12,1,8,'paint',14,'soil',.13)
  brush('shade','林下苔色',-6,-44,26,13,1,7,'paint',-12,'slate',.13)
  scatter('ridge_belt','山线复层松林',firs,-1,-108,111,29,4,3.17,.48,.99,182)
  scatter('far_belt','山脚松林',firs,-37,-64,29,61,4,3.5,.54,.96,321)
  scatter('clump','塔下芒草',['silvergrass'],19,-32,19,11,46,.58,.44,1.21,444,3)
  r.stage('斜阳与薄雾',[{op:'sky',values:{hour:16.67,azimuth:-49,cloud:.13,haze:.19,exposure:.21,warmth:.13,sun:1.12,wet:.12}}])
  return r.stages
}
