/** All distances in metres. Hand-authored contents, no scene names in the planner. */
import { circle,rect,type NewNode,type Surface,type XZ,type XYZ } from '../../sdk/index.js'
import type { Plan } from './plan.js'
const view=(name:string,eye:XYZ,target:XYZ,fov=44)=>({name,view:{eye,target,fov,aspect:16/9}})
const road=(id:string,name:string,points:XZ[],width:number,surface:Surface='paving',use:'road'|'bridge'|'river'|'wall'='road',curve=.65):NewNode=>
  ({id,name,group:'水陆交通',body:{kind:'path',points,use,width,curve,border:use==='bridge',surface}})
const patch=(id:string,name:string,area:XZ[],mode:'paint'|'level'|'raise',amount:number,fade:number,surface:Surface='soil'):NewNode=>
  ({id,name,group:'山势与地表',body:{kind:'patch',area,mode,amount,fade,surface}})
const prop=(id:string,name:string,asset:string,x:number,z:number,height:number,yaw=0,y=0,group='山林'):NewNode=>
  ({id,name,group,position:[x,y,z],rotation:[0,yaw,0],body:{kind:'prop',asset,height,solid:asset!=='lantern'}})
const grove=(id:string,name:string,area:XZ[],assets:string[],density:number,spacing:number,minScale:number,maxScale:number,seed:number):NewNode=>
  ({id,name,group:'山林',body:{kind:'scatter',area,assets,density,spacing,minScale,maxScale,seed}})
const tower=(id:string,name:string,x:number,z:number,yaw:number,w:number,floors:number,wall:Surface,tiles:Surface,group='沿河'):NewNode=>({
  id,name,group,position:[x,0,z],rotation:[0,yaw,0],body:{kind:'building',width:w,depth:w,roof:'swept',wall,tiles,trim:'wood',
  detail:.92,glow:.9,porch:.55,floors,stepped:floors>1?.49:0,floorHeight:2.85}})
const piece=(id:string,name:string,x:number,y:number,z:number,width:number,height:number,depth:number,surface:Surface,
  shape:'box'|'cone'|'cylinder'|'ring',group:string,yaw=0,tint='#ffffff'):NewNode=>({
  id,name,group,position:[x,y,z],rotation:[0,yaw,0],body:{kind:'shape',width,height,depth,shape,surface},tint})

const bed:NewNode[]=[
  patch('terrace','两岸旧河阶',rect([0,0],146,111),'level',.16,21),
  road('stream','白沙溪',[[-36,-72],[-19,-55],[-3,-45],[1,-34],[0,-24],[1,-13],[0,0],[-1,13],[0,24],[-1,34],[3,45],[19,55],[36,72]],10,'slate','river'),
  road('cross','鸣金桥',[[-8,0],[8,0]],5.5,'wood','bridge'),
  road('passN','松影桥',[[-8,-24],[8,-24]],3.8,'board','bridge'),
  road('passS','芒花桥',[[-8,24],[8,24]],3.8,'board','bridge')
]
bed.splice(1,0,patch('riverbed','旧河滩',[[-51,-80],[-42,-56],[-20,-35],[-10,-12],[-8,34],[3,61],[26,80],[56,80],[34,45],[12,26],[11,-31],[-3,-64],[-15,-80]],'level',.16,11))
const built:NewNode[]=[],wild:NewNode[]=[],detail:NewNode[]=[]
const markers:Plan['markers']=[]
for(const s of [-1,1]){
  const home=s<0?'west':'east',side=s<0?'西':'东',group=s<0?'西岸 · 丹楼':'东岸 · 青楼'
  const wall=s<0?'vermillion':'plaster',tiles=s<0?'terracotta':'roof'
  const dye=s<0?'#f24318':'#229cb8'
  const k=home+'_'
  wild.push(grove(k+'rim',side+'岭松风',rect([62*s,0],14,76),['cedar','pine','oak','maple'],8.1,2.7,.86,1.56,s+136))
  for(const [i,z] of [-24,-17,-12,4,9,19,25].entries()){
    wild.push(prop(k+'hill'+i,side+'山屏','cliff',(58.9+Math.sin(i))*s,z,9+3*Math.sin(i*1.62),6*i+42,-4.2))
  }
  // High lintels and posts share one absolute datum over the flat street.
  const gate=32*s
  const beams:NewNode[]=[]
  for(const sign of [-1,1]){
    const post=k+'guard'+(sign+1),z=3.63*sign
    beams.push(piece(post,side+'牌楼石座',gate,.05,z,.95,.86,.95,'ashlar','box',group),
      piece(post+'shaft',side+'牌楼立柱',gate,.88,z,.47,5.54,.47,'vermillion','cylinder',group),
      piece(post+'ring',side+'柱箍',gate,1.17,z,.52,.19,.52,'bronze','cylinder',group),
      piece(post+'high',side+'托梁',gate,5.35,z,1.4,.43,.78,'wood','box',group),
      prop(post+'light',side+'挑灯','lantern',gate,3*sign,.9,0,3.91,group))
  }
  beams.push(piece(k+'low',side+'门楣',gate,4.81,0,.32,.32,8.52,'wood','box',group),
    piece(k+'high',side+'通梁',gate,5.77,0,.63,.42,10.4,'vermillion','box',group),
    piece(k+'crest',side+'檐口',gate,6.13,0,1.18,.33,10.75,'roof','box',group),
    piece(k+'band',side+'檐边',gate,6.44,0,.39,.14,10.25,'bronze','box',group),
    piece(k+'seal',side+'匾额',gate,4.58,0,.78,1.56,1.35,'wood','box',group),
    piece(k+'coin',side+'市徽',gate-.42*s,4.84,0,1,1,.28,'bronze','ring',group,90))
  built.push(...beams.map(n=>({...n,snap:'absolute' as const})))
  bed.push(road(k+'mid',side+'岸正街',[[43*s,0],[32*s,0],[15*s,0],[8*s,0]],5.6),
    patch(k+'square',side+'岸塔前广场',circle([44*s,0],9),'paint',0,2.5,'moss'))
  markers.push({id:home,at:[43*s,0],tags:['出发',group]})
  built.push(tower(k+'house',group+'主塔',50*s,0,-90*s,8.1,5,wall,tiles,group))
  for(const t of [-1,1]){
    const h=k+(t<0?'n':'s'),label=side+(t<0?'北':'南')
    const mg=label+' · 转运站'
    bed.push({...road(h+'upper',label+'巡山路',[[39*s,0],[36*s,10*t],[30*s,19*t],[23*s,24*t],[14*s,24*t],[8*s,24*t]],3.85,t<0?'moss':'gravel'),position:[0,.02,0]},
      {...road(h+'cut',label+'采药小径',[[25*s,0],[22*s,6*t],[17*s,12*t],[14*s,18*t],[14*s,24*t]],2.55,'dirt'),position:[0,-.02,0]},
      patch(h+'hill',label+'岗地',circle([26*s,12*t],8.5),'raise',2.1,7),
      patch(h+'yard',mg,circle([17*s,12*t],4.45),'paint',1,1.45,'gravel'))
    markers.push({id:h,at:[17*s,12*t],tags:['补给',mg]})
    built.push(tower(h+'annex',label+'角楼',46*s,9.3*t,-90*s,4.8,2,wall,tiles,group),
      road(h+'wall',label+'院墙',[[48*s,11*t],[52*s,11*t],[55*s,7*t],[55*s,0]],.65,'ashlar','wall',.18),
      tower(h+'watch',label+'桥头灯楼',11.8*s,6.1*t,-90*s,3.65,2,wall,'roof'),
      tower(h+'post',label+'山亭',17*s,29*t,t<0?0:180,4.75,1,wall,tiles))
    // The mouth of each store faces the road. Crates stand off the route.
    detail.push(prop(h+'chest',label+'药箱','chest',19.05*s,13.25*t,.86,-s*62,0,mg),
      prop(h+'jar',label+'陶缸','vessel',18.1*s,14.24*t,1,40,0,mg),
      prop(h+'cask',label+'木桶','barrel',19.85*s,12*t,1.05,11,0,mg),
      prop(h+'basket',label+'藤篮','basket',20*s,14.35*t,.6,15,0,mg),
      piece(h+'orb',label+'铜钱路标',19.8*s,2.65,12.8*t,1.12,1.12,1,'bronze','ring',mg,-s*52),
      piece(h+'pole',label+'挑幡杆',19.8*s,0,12.8*t,.135,1.26,.135,'wood','cylinder',mg),
      piece(h+'flag',label+'药铺幌子',19.8*s,1.25,12.8*t,.93,1.43,.05,'canvas','box',mg,-s*52,'#f2b334'),piece(h+'head',label+'牌头',19.8*s,2.61,12.8*t,1.22,.095,.14,'wood','box',mg,-s*52),piece(h+'seal',label+'药铺铜印',19.8*s,1.68,12.8*t,.66,.66,.56,'bronze','ring',mg,-s*52))
    // Twin timber standards with bronze collars and individually editable cloth.
    for(const [prefix,x,z,H] of [['gate',41,4.8,6.9],['dock',8.65,3.25,4.45]] as const){
      const id=h+prefix,px=x*s,pz=z*t
      detail.push(piece(id+'foot',label+'旗座',px,-.08,pz,.74,.66,.74,'ashlar','box',group),
        piece(id+'mast',label+'旗杆',px,0,pz,.16,H,.16,'wood','cylinder',group),
        piece(id+'cap',label+'铜顶',px,H-.25,pz,.34,.59,.34,'bronze','cone',group),
        piece(id+'bar',label+'横杆',px,H-.66,pz+t*.74,1.98,.078,.085,'bronze','box',group,90),
        piece(id+'silk',label+'界旗',px,H-3.1,pz+t*.85,1.21,2.43,.055,'canvas','box',group,90,dye),
        piece(id+'badge',label+'渡口铜环',px,H-2.02,pz+t*.85,.77,.77,.63,'bronze','ring',group,90),
        piece(id+'gold',label+'金边',px,H-2.92,pz+t*.85,1.22,.105,.065,'bronze','box',group,90),
        prop(id+'lamp',label+'吊灯','lantern',px,pz-t*.3,.62,0,H-1.31,group))
    }
    for(let i=0;i<11;i++){
      const z=4+i*1.52+.44*Math.sin(i*2.47+s),x=5.18*s-t*Math.sin(z/24*Math.PI),hh=.36+.52*Math.abs(Math.sin(i*7+t))
      wild.push(prop(h+'shore'+i,label+'滩石','boulder',x,z*t,hh,99*i,-hh*.52))
    }
    wild.push(prop(h+'crag',label+'岗顶层岩','cliff',27*s,11*t,5.7,40*s*t,-1),
      prop(h+'spur',label+'岩脊','cliff',31*s,8*t,4.5,65*s*t,-.8),
      prop(h+'shield',label+'林间断石','cliff',12*s,12.5*t,3.5,-10*s*t,-.6),
      prop(h+'creek',label+'溪滩石','boulder',5.4*s,9*t,1.72,113,-.59),
      prop(h+'stone',label+'石矶','cliff',7.4*s,17*t,3.48,26*s,-1.16),
      prop(h+'bank',label+'桥边石','boulder',6.8*s,4.12*t,1.43,28*t,-.5),
      prop(h+'maple',label+'老枫','maple',17.8*s,6.5*t,8.7,44*s),
      prop(h+'pine',label+'迎客松','pine',9.44*s,18.3*t,9.85,11*t),
      grove(h+'bush',label+'岩隙',circle([26*s,11*t],9),['pine','maple','pine'],5.2,2.6,.68,1.08,87+t),
      grove(h+'flower',label+'溪岸花坡',rect([9*s,13*t],7,18),t<0?['silvergrass','oxeye']:['coreopsis','silvergrass'],41,.88,.56,1.41,58+t))
  }
}
for(const t of [-1,1]){
  const name=t<0?'北':'南',id=t<0?'n':'s'
  markers.push({id:id+'point',path:t<0?'passN':'passS',t:.5,tags:['争夺',name+'桥']})
  wild.push(grove(id+'wood',name+'岭层林',rect([0,48*t],124,37),t<0?['cedar','pine','oak','maple']:['maple','pine','oak'],6.85,2.87,.69,1.35,203+t))
  for(const s of [-1,1]){
    for(let i=0;i<6;i++){
      const x=s*(10+i*8.5),z=t*(40+Math.sin(i*1.35+s)*3.2)
      wild.push(prop(id+'rubble'+(s+1)+i,name+'岭石坡','boulder',x-1.31*s,z-3*t,4.1+Math.cos(i*14),32*i,-1.88))
      wild.push(prop(id+'peak'+(s+1)+i,name+'岭远崖','cliff',x,z,10.5+3.62*Math.sin(i*4.5+t),18*i-35,-4.43))
    }
  }
}
wild.push(grove('knoll','岔路旁草丛',rect([0,0],83,56),['underbrush','fern','shrub'],8.8,1.32,.68,1.48,123),
  grove('border','野菊与芒草',rect([0,0],90,50),['coreopsis','oxeye','silvergrass'],17,.72,.43,1.06,55),
  grove('woodland','山脚疏林',rect([0,0],108,60),['pine','oak','maple','pine'],3.65,3.7,.65,1.12,359))
export const valley:Plan={
  id:'copper_stream',title:'鸣金渡 · 两岸秋市',seed:3981,
  story:'白沙溪涨水，药商们沿三座桥抢运最后一批秋货。西岸红旗丹楼，东岸青旗白楼。走正街抢中桥，或由岩岗背后穿过四座悬铜钱的药站，北上松影桥、南下芒花桥。',
  sky:{hour:15.03,haze:.029,cloud:.25,season:'autumn',wind:.27,wet:.19,azimuth:-26,exposure:.04,warmth:.13},
  terrain:{span:160,form:'basin',relief:29,cover:.47,steep:'slate',high:'slate',ground:'meadow'},
  stages:[{label:'河阶和三处渡口',nodes:bed},{label:'塔楼与院落',nodes:built},{label:'转运站和旗幡',nodes:detail},{label:'山林与岸石',nodes:wild}],
  markers,cameras:[view('两岸全景',[4,78,86],[0,2,0],37),view('北坡回望',[-27,46,-73],[2,2.5,0],48),
    view('白沙溪',[1.4,11.2,26],[-3,3.2,-4],52),view('过桥看青楼',[-11,2,0],[20,4,0],64),
    view('桥头回望',[15,4.7,2.2],[-14,3,0],52),view('药站',[12,2.5,16],[20,1.7,12.9],52),
    view('正街俯瞰',[0,112,.001],[0,0,0],36),view('双塔临水',[-27,24,43],[6,3.3,-4],48),view('渡口秋市',[2.8,10.7,23.5],[-2,3.3,-5],56)]
}

const wharf:NewNode[]=[],supplies:NewNode[]=[]
const stops:Plan['markers']=[{id:'a',at:[0,-17]},{id:'b',at:[0,17]}]
for(const t of [-1,1]){
  const id=t<0?'n':'s',side=t<0?'北':'南'
  // Concrete crown sits 2 cm above the gravel apron, in both mesh and step query.
  wharf.push({...road(id+'entry',side+'出发道',[[0,t*17],[0,t*5]],3.4,'concrete'),position:[0,.02,0]},
    {id:id+'base',name:side+'储运所',group:'仓库',position:[0,0,t*22],rotation:[0,t<0?0:180,0],
      body:{kind:'building',frame:'portal',wall:'cement',trim:'rust',tiles:'metal',width:10,depth:6,roof:'flat',floors:2,detail:.9}})
  const x=t*10
  wharf.push(road(id+'around',t<0?'西绕行道':'东绕行道',[[0,-13],[x,-8],[x,0],[x,8],[0,13]],2.7,'gravel', 'road',.22),
    {id:id+'shelter',name:'挡风间',position:[t*5.55,0,0],body:{kind:'building',frame:'beam',wall:'brick',trim:'cement',roof:'flat',width:4.5,depth:9,tiles:'rust',detail:.83}})
  stops.push({id:id+'cell',at:[x,0],tags:['补给']})
  supplies.push(prop(id+'gen',side+'备用电','generator',x+t*2,0,1.23,t*90,0,'机电'),
    prop(id+'rack',side+'周转架','rack',x+t*2,2.1,2.3,t*90,0,'机电'),prop(id+'box',side+'周转箱','boxes',x+t*2,-1.3,.88,15,0,'机电'),
    prop(id+'breaker',side+'消火栓','hydrant',t*2.4,t*8,1,89,0,'机电'),
    grove(id+'shrubs','岸坡野草',rect([t*19,0],10,37),['shrub','silvergrass'],22,1,.7,1.5,8+t))
  const plant=side+'料场'
  for(const [j,z] of [-5.6,4.45].entries()){
    const h=6.3+1.12*j,prefix=id+'bin'+j,px=t*(16.7+j)
    supplies.push(piece(prefix+'base',side+'筒仓承台',px,-.12,z,4.4,.6,4.4,'concrete','cylinder',plant),
      piece(prefix,side+'砂料仓',px,.48,z,3.75,h,3.75,'metal','cylinder',plant,0,t<0?'#8599ad':'#eab18b'),
      piece(prefix+'rim',side+'警示带',px,h-.49,z,3.84,.61,3.84,'canvas','cylinder',plant,0,'#e79532'),
      piece(prefix+'top',side+'筒仓帽',px,h+.48,z,4.02,1.4,4.02,'rust','cone',plant),
      prop(prefix+'pipe',side+'引流管','pipes',px-2.17*t,z,4.7,0,0,plant))
  }
  for(let i=0;i<6;i++){
    const h=2.75+Math.cos(i)*.85
    supplies.push(prop(id+'mine'+i,'砂岩堆','boulder',t*(22+Math.sin(i)*1.1),i*6.6-17,h,89*i,-h*.35),
      prop(id+'div'+i,'场边路墩','barrier',t*(3.15+i*1.77),t*14.1,.72,-5,0,plant))
  }
  for(const [i,z] of [-12,11].entries()){
    const cx=t*14.8
    supplies.push(piece(id+'store'+i,side+'周转库',cx,0,z,5.4,2.47,3.1,'metal','box',plant,0,i?'#e9b55a':'#53818d'),
      piece(id+'lid'+i,side+'挡雨檐',cx,2.47,z,5.62,.19,3.32,'rust','box',plant),
      prop(id+'spare'+i,side+'备件箱','boxes',cx-3.7*t,z,1.25,32,0,plant))
  }
}
export const depot:Plan={
  id:'dry_yard',seed:719,title:'风口货场 · 换班',story:'停运的砂矿只剩两台可用的发电机。往中间穿过高架便道，或沿砖房外墙抄到机台背后。',
  sky:{hour:9.43,haze:.042,cloud:.22,season:'summer',azimuth:52},terrain:{span:58,form:'dunes',relief:8,ground:'sand',cover:.09},
  stages:[{label:'挖出排水沟',nodes:[patch('flat','货场基面',rect([0,0],55,57),'level',.2,4),
    patch('ditch','旧泄洪沟',rect([0,0],7.5,8),'raise',-3,.7),
    road('deck','检修栈桥',[[0,-5],[0,5]],3.4,'metal','bridge')]},{label:'库房和货道',nodes:wharf},{label:'两台发电机',nodes:supplies}],
  markers:stops,cameras:[view('全场',[43,38,8],[0,0,0],44),view('反向',[-35,22,10],[0,0,0],49),
    view('仓库',[1,2,-13],[0,2,8],68),view('机组',[8.82,2.2,5],[11.8,1,0],58),view('货场鸟瞰',[27,28,-19],[0,1,0],53)]}
