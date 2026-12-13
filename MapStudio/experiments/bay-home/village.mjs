/** Original content. X east, +Z toward the harbour, Y up. All lengths in metres. */
import {rng,rotate} from '../../sdk/geometry.ts'
import {library} from '../../sdk/library.ts'
export const day={hour:14.9,azimuth:-38,cloud:.14,haze:.145,exposure:.13,wind:.34,season:'spring',sun:1.08}
export const dusk={hour:18.22,azimuth:-62,cloud:.06,haze:.18,exposure:.535}
const view=(name,eye,target,fov)=>({name,view:{eye,target,fov,aspect:16/9}})
export const cameras=[
  view('01 · 听潮湾',[-23.8,13.6,37],[3,1.7,5.8],45),
  view('02 · 海风邮局',[-8.38,3.18,11.47],[-5.38,1.766,.89],46),
  view('03 · 等你来喝茶',[-3.57,1.62,6.32],[-3.17,.94,4.62],40),
  view('04 · 我的房间',[-6.1,1.89,.97],[-5.54,1.22,-3.04],72),
  view('05 · 看海的路',[-15,1.72,9.32],[3,1.29,8.5],60),
  view('06 · 后花园',[-1.3,3.71,-12.46],[-6,1.5,-3],54),
  view('07 · 从岛上回望',[22,9.6,24],[-5,1.2,3.5],49),
  view('08 · 在窗前回头',[-5.85,1.92,-4.23],[-6,1.66,2.44],65),
  view('09 · 小院里的下午茶',[-3.18,2.86,5.13],[-3.2,.82,4.6],49),
  view('10 · 沿岸散步',[8,2.1,9.41],[26,4.8,16],62),
]
export const routes={
  进门:[[-5.5,9],[-5.5,7.4],[-6.03,5.2],[-6,2],[-6,-2.8]],
  沿岸:[[-32,5],[-24,7],[-15,9],[-5.5,9],[4,8.2],[12,8.3],[19,10],[29,12.5],[36,11.8]],
  绕屋:[[-6,4],[-10.75,3.2],[-11.16,-3],[-11,-6.7],[-6,-7.65],[-.06,-6.5],[-.27,.7],[-.24,6.4],[.7,8.4]],
  码头:[[3.8,8.6],[3.8,12],[3.8,18.45]],
}
export function scenes(assets){
  const shelf=new Map([...library,...assets].map(a=>[a.id,a]))
  const rand=rng(731),ops=[],phases=[]
  let group=''
  function push(node){ops.push({op:'insert',node:{group,...node}})}
  function phase(label){phases.push({label,ops:ops.splice(0)})}
  function patch(id,name,mode,area,amount,fade,surface){push({id,name,body:{kind:'patch',mode,area,amount,fade,surface}})}
  function path(id,name,points,width,surface,more={}){
    push({id,name,body:{kind:'path',use:'road',surface,width,points,curve:.8,border:false,...more}})
  }
  function prop(id,asset,x,z,y=0,yaw=0,height,more={}){
    const a=shelf.get(asset)
    const {solid=a.solid??true,variant=0,...opts}=more
    push({id,name:a.name,position:[x,y,z],rotation:[0,yaw,0],body:{kind:'prop',asset,solid,variant,height},...opts})
  }
  function lamp(id,x,z,y,power=9,distance=6){
    push({id,name:'暖灯',position:[x,y,z],body:{kind:'light',power,distance,color:'#ffb655'}})
  }
  function deck(id,name,x,y,z,width,height,depth,surface='board'){
    push({id,name,snap:'absolute',position:[x,y,z],body:{kind:'shape',shape:'box',width,height,depth,surface,walkable:true}})
  }
  const rect=(x,z,u,v)=>[[x,z],[u,z],[u,v],[x,v]]
  ops.push({op:'info',values:{title:'听潮湾 · 等你来喝茶',cameras,story:'每天三点，岛上有人来收信。覆盆子派还完整，一杯茶留给刚下船的朋友。沿着灯塔走，看到两面条纹棚和升起的红旗就到我家了。'}},
    {op:'sky',values:day},{op:'terrain',values:{form:'shore',bearing:90,span:96,relief:23,frequency:1.12,water:-.68,cover:.25,ground:'meadow',high:'soil'}})
  group='海岸'
  const coast=[[-47,8],[-40,7],[-32,9],[-23,11],[-15,13],[-7,13],[4,12.5],[13,12.5],[19,14],[28,17],[36,16],[44,13],[47,13]]
  patch('strand','沿岸台地','level',[[-47,-22],[47,-23],...coast.slice().reverse()],0,4)
  patch('flat','街区整平','level',[[-42,-17],[42,-17],[42,13.4],[30,16.2],[18,13.1],[12,11.83],[4,11.83],[-17,12.6],[-34,8.6],[-42,8]],0,1.38)
  patch('shelf','海湾','level',[...coast.map(([x,z])=>[x,z-1.73]),[47,43],[-47,43]],-2.5,2.22)
  patch('beach','浅滩','paint',[...coast.map(([x,z])=>[x,z-2.52]),[47,26],[-47,26]],1,1.33,'sand')
  patch('isle','塔岛','level',[[20,19.5],[26,18],[30.5,21],[31,26],[25,28],[20,26],[18,23]],.76,2.51)
  path('walk','沿海散步道',routes.沿岸,2.37,'paving')
  path('high','后街',[[-29,5],[-22,-5],[-10,-7],[-1,-7.5],[13,-4],[28,3],[32,12]],1.79,'gravel')
  path('cross','书店小巷',[[.5,7.24],[.44,1.5],[-.36,-2.87],[-.25,-7.09]],1.49,'dirt')
  deck('jetty','木码头',3.8,-.14,14.48,2.32,.26,9.04)
  deck('landing','候船台',3.8,-.14,20.17,5.42,.26,2.34)
  phase('01-shore')
  group='街坊'
  function house(id,name,x,z,w,d,yaw,roof,tiles,frame,floors,wall,trim='wood',entry='front'){
    push({id,name,position:[x,0,z],rotation:[0,yaw,0],body:{kind:'building',roof,tiles,frame,wall,trim,entry,width:w,depth:d,
      floors,porch:.36,floorHeight:3.15,detail:.97,glow:.94,stepped:floors>1?.12:0}})
  }
  house('home','我的小屋',-6,-2,7.2,6.4,0,'gable','terracotta','timber',1,'plaster')
  house('shop','旧书店',5.86,.12,6.28,5.1,-6,'hip','roof','arch',2,'brickwork','plaster')
  house('bake','面包房',14.24,1.66,6.57,5.72,-12,'gable','terracotta','beam',1,'brick','board')
  house('inn','柳树旅馆',-17.04,-.68,7.25,6.23,14,'hip','roof','beam',2,'plaster')
  house('ferry','船匠家',-25.41,-1.83,5.34,5.37,19,'gable','terracotta','timber',1,'brickwork')
  house('lodge','瞭望屋',25.17,5.72,6.42,4.35,-9,'hip','terracotta','arch',2,'plaster','ashlar')
  house('hillside','老茶社',-9,-13,8.2,5.8,6,'hip','roof','arch',2,'brickwork')
  house('hillside2','玻璃花房',4.4,-11.76,6.21,4.5,-14,'gable','terracotta','glass',1,'plaster','board')
  path('gate','门前碎石小路',[[-5.5,7.85],[-5.5,7.12],[-6.06,5.36],[-6,3.79],[-6,2.57]],1.44,'gravel',{door:{building:'home',side:'front'}})
  for(const [id,x,z] of [['shop',5.14,7.13],['inn',-15.7,7.85],['bake',13.18,7.47],['ferry',-23.56,6.02],['lodge',24,10.73]])
    path('path_'+id,'入户石径',[[x,z],[x,z-.14]],1.62,'paving',{door:{building:id,side:'front'}})
  for(const [i,pts] of [[[-11.78,-5.3],[-11.78,6],[-10.3,7.12],[-6.66,7.12]],[[-4.32,7.12],[-.93,7.12],[-.93,-3.65]]].entries())
    path('fence'+i,'院子围栏',pts,.12,'board',{use:'fence',curve:.14})
  phase('02-lane')
  ops.push(...assets.map(asset=>({op:'asset',asset})))
  group='海上'
  prop('tower','beacon',24.43,22.33,0,-136)
  for(const [i,[x,z,y,yaw,height]] of [[-8,19.1,-1.49,-63,6.81],[8.23,18.7,-1.23,7,5.8],[-25,15.7,-1.12,67,4.5],[34,29,-1.38,75,6.74]].entries())
    prop('boat'+i,'skiff',x,z,y,yaw,height,{snap:'absolute'})
  for(const s of [-1,1]){
    for(const z of [11.54,14.72,18.43,20.97])
      prop('post'+s+'_'+Math.round(z),'mooring',3.8+s*(z>20?2.5:1.079),z,-1,0,undefined,{snap:'absolute'})
  }
  lamp('guidelight',-6.2,10.68,2.67,8,5.9)
  lamp('pierlight',1.16,10.13,2.67,9,6.4)
  lamp('endlight',20,12.34,2.67,8,6.2)
  prop('ring','buoy',2.99,14.72,.12,93,.55,{snap:'absolute',solid:false})
  for(const [i,[x,z]] of [[-23,8.96],[-14,10.71],[-6.2,10.68],[1.16,10.13],[10,10],[20,12.34],[27.54,14.43]].entries())
    prop('light'+i,'lampPost',x,z)
  for(const [i,[x,z]] of [[-19.3,10.21],[-2.14,10.34],[9.13,6.3],[20.3,8.45]].entries())
    prop('seat'+i,'bench',x,z,0,i===3?-11:0,1.07)
  for(const [i,a] of ['crate','barrel','bucket','crate','wood'].entries())
    prop('dock'+i,a,[1.7,2.51,5.76,5.75,5.49][i],[19.64,19.73,19.52,20.49,12][i],i===4?0:.12,13*i,[.64,.9,.58,.69,.88][i],i===4?{}:{snap:'absolute'})
  for(const [i,[x,z,yaw]] of [[-6,-2,0],[5.86,.12,-6],[14.24,1.66,-12],[-17.04,-.68,14]].entries()){
    const deep=[3.2,2.55,2.86,3.115][i]
    const place=(id,a,u,v,y,h)=>{
      const [dx,dz]=rotate([u,v],yaw)
      prop(id+i,a,x+dx,z+dz,y,yaw,h,{solid:false})
    }
    place('chimney','flue',-1.89,-.98,i%2?7.04:4)
    for(const k of [-1,1]){
      const offset=[2.4,2.09,2.19,2.41][i]*k
      place('awning'+k,i%2?'shade':'awning',offset,deep+.57,2.39)
      place('box'+k,'flowerbox',offset,deep+.291,.91)
    }
  }
  group='我的家'
  prop('letter','mail',-4.53,7.48,0,-15,1.36)
  prop('lifering','buoy',-7.19,1.49,1.55,0,.76,{solid:false})
  prop('plants','plant',-4.61,1.525,.35,0,.93)
  prop('plants2','plant',-7.46,1.51,.35,20,.73)
  for(const s of [-1,1]){
    push({id:'stake'+s,name:'挂旗杆',position:[-6+s*2.8,0,6.95],body:{kind:'shape',shape:'cylinder',width:.087,depth:.087,height:3.47,surface:'wood'}})
  }
  prop('pennant','flags',-6,6.95,2.27,0,undefined,{solid:false})
  prop('bed','throws',-3.69,-3.79,.35)
  prop('rug','runner',-6,-1.66,.35,0,undefined,{solid:false})
  prop('desk','desk',-8.71,-2.52,.35,90)
  prop('chair','stool',-7.74,-2.47,.35,37)
  prop('bookshelf','shelf',-7.41,-4.56,.35)
  for(const [j,level] of [.11,.4,.68,.98,1.30,1.69].entries()){
    const side=j%2?1:-1
    prop('tales'+j,'tales',-7.41+side*.301,-4.42,.35+level,0,.188+(.017*j% .056),{solid:false})
    if(j%2===0)prop('volume'+j,'tales',-7.41-side*.268,-4.42,.35+level,0,.193,{solid:false})
    else prop('souvenir'+j,j===1?'vase':j===3?'jar':'posy',-7.41-.27,-4.47,.35+level,13,.19,{solid:false})
  }
  prop('wardrobe','cabinet',-5.03,-4.699,.35)
  prop('pack','bag',-3.13,-1.55,.35,29)
  prop('read','armchair',-3.58,-.11,.35,-137)
  prop('fern','plant',-8.83,.39,.35,37,1.28)
  prop('ship','skiff',-.44,0,.78,62,.49,{rest:'desk',snap:'absolute'})
  prop('diary','note',.136,.05,.78,0,undefined,{rest:'desk',snap:'absolute'})
  prop('oil','lanternOil',.693,-.123,.78,-6,.36,{rest:'desk',snap:'absolute'})
  prop('chandelier','chandelier',-6,-1.66,2.64)
  lamp('inside',-6,-1.66,2.71,21,6)
  lamp('doorlight',-6,1.55,2.941,7,5)
  lamp('deskLight',-8.82,-3.21,1.36,2.43,3)
  prop('window','buoy',-6.03,-4.89,1.6,180,.85,{solid:false})
  group='邻里'
  for(const [i,[a,x,z,h,yaw]] of [
    ['sign',4.13,5.74,1.23,-21],['crate',2.73,4.17,.83,12],['stool',3.43,5.18,.49,13],
    ['barrel',7.88,4.26,.89,0],['basket',15.61,6.18,.361,0],['crate',14.8,6.24,.52,15],['wood',10.31,4.68,.92,0],
    ['plant',-13.75,4.7,1.16,0],['bench',-18.8,5.79,1,10],['sign',-17.66,5.9,1.3,38],
    ['bucket',-8.89,4.73,.473,0],['ladder',-10.03,-1.87,2.44,-90],['plant',-10.27,4.57,.981,13],
    ['chest',-24.77,3.9,.71,23],['wood',-25.82,4.15,.97,1],['bench',-14.23,6.21,.98,-17]
  ].entries())prop('local'+i,a,x,z,0,yaw,h,a==='ladder'?{rotation:[-16,yaw,0]}:{})
  phase('03-house')
  group='花园'
  for(const [i,[x,z,h,a]] of [
    [-9.37,5.37,5.27,'blossom'],[-1.66,-4.08,5.8,'poplar'],[-2.23,-8.91,7,'birch'],
    [-12.61,1.4,7.4,'poplar'],[-20.17,4.5,6.74,'willow'],[-22.27,-2.33,9,'poplar'],
    [1.98,4.3,4.86,'blossom'],[9.92,2.57,6.74,'poplar'],[17.84,6.59,5.76,'maple'],
    [20.47,3.76,7.46,'oak'],[30.27,9.11,8.3,'willow'],[-28.78,3.21,6.7,'birch'],
    [22.16,23.11,4.27,'pine'],[26.8,24.53,5.93,'pine'],[27.84,23.18,4.6,'pine']
  ].entries())prop('tree'+i,a,x,z,0,rand()*360,h,{variant:i%2})
  for(let i=0;i<53;i++){
    const x=-43+rand()*85,z=-16-rand()*19
    prop('forest'+i,['oak','cedar','pine','maple','poplar'][i%5],x,z,0,360*rand(),4+rand()*9,{variant:i%2})
  }
  for(let i=0;i<37;i++){
    const a=i*tau/37,x=24.54+5.24*Math.cos(a),z=23+4.17*Math.sin(a)
    prop('shoal'+i,'boulder',x,z,-.449,rand()*360,1.5+1.92*rand(),{snap:'absolute',position:[x,-1.42,z]})
  }
  for(let i=0;i<46;i++){
    const x=-31+rand()*64,z=x<-15?12.95+(x+15)*.21:x<13?12.4:12.4+(x-13)*.26
    if(Math.abs(x-3.8)<3.95)continue
    prop('stones'+i,'boulder',x,z+rand()*.94,-1.42,rand()*360,.8+rand()*1.18,{snap:'absolute'})
  }
  for(const [j,[x,z,u,v]] of [
    [-11.37,6.49,-6.86,6.33],[-7.61,5.85,-7.59,3.88],[-3.55,6.52,-1.46,6.46],[-1.49,5.62,-1.47,.05],
    [-9.99,-5.94,-2.27,-5.95],[-22.5,5.5,-17.98,6.73],[6.72,5.44,10.17,5.26],[16.73,7.65,22.65,9.13],
    [-29,8.08,-21.73,9.09],[-18,10.65,-12,10.98],[-10.22,10.91,-6.84,10.85],[6,10.21,12,10.46],[17,11.94,27,14.91],
    [-10.74,2.06,-10.74,-4.92],[10.02,-3.89,16.21,-2.51],[-10.06,-8.67,.9,-8.67]
  ].entries()){
    const count=Math.ceil(Math.hypot(u-x,v-z)*3.3)
    for(let i=0;i<count;i++){
      const t=i/count,a=i%5===0?'shrub':i%2?'oxeye':j%2?'salvia':'coreopsis'
      prop('border'+j+'_'+i,a,x+(u-x)*t+rand()*.42-.21,z+(v-z)*t+rand()*.54-.27,0,360*rand(),.32+rand()*.39,
        {variant:i%3,solid:false})
    }
  }
  for(const [j,[x,z,u,v]] of [[-10.81,6.07,-7.31,5.96],[-11.21,1.08,-11,-4.3],[7.04,5.09,10.21,4.57],[-28,3.4,-26.46,4.21],[17.03,6.9,21.51,8.59],[-10.91,-6.22,-2.31,-6.24],[-20.61,6.42,-18.81,6.68],[15,10.82,18.92,11.48]].entries()){
    for(let k=0;k<10;k++){
      const t=rand()
      prop('hedge'+j+'_'+k,k%3?'underbrush':'shrub',x*(1-t)+u*t,z*(1-t)+v*t,0,rand()*360,.43+.54*rand(),{variant:k%3,solid:false})
    }
  }
  phase('04-garden')
  group=''
  prop('tea','teatable',-3.22,4.61,0,-9)
  for(const s of [-1,1])prop('guest'+s,'stool',-3.22+s*1.086,4.61+s*.173,0,16*s)
  for(const [id,a,x,z,yaw,h] of [
    ['tart','pie',.031,.02,0],['host','cup',-.417,.245,152],['visitor','cup',.453,-.065,-32],
    ['vessel','jar',-.33,-.343,-8,.265],['flowers','posy',.169,-.385,8],['letter2','note',.335,.352,-12],
    ['lampTea','lanternOil',-.109,.424,23,.3]
  ])prop(id,a,x,z,.8,yaw,h,{rest:'tea',snap:'absolute'})
  phase('05-tea')
  return phases
}
const tau=2*Math.PI
