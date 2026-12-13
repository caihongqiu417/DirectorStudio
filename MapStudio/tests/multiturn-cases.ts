/** Content and acceptance criteria for a local test. Only request text and the
 * current in-editor selection are sent to the unmodified production planner. */
import type {Compiled,Node,Sky,Terrain} from '../sdk/index.js'

type Checks=Record<string,boolean>
type Expected={dx?:number,dz?:number,body?:Record<string,number|string>}
type Scene={
  id:string,kind:string,request:string,terrain:Partial<Terrain>,objects:string[],
  check:(site:Compiled)=>Checks,target:(site:Compiled)=>Node|undefined,
  local:string,expected:Expected,ambient:string,sky:Partial<Sky>,
}
export const typeOf=(n:Node)=>n.body.kind==='prop'?n.body.asset:n.body.kind==='path'?n.body.use:n.body.kind==='shape'?n.body.shape:n.body.kind
const objects=(s:Compiled,k:string)=>s.objects.filter(n=>typeOf(n)===k)
const first=(k:string)=>(s:Compiled)=>objects(s,k)[0]
const location=(s:Compiled,k:string,axis:0|2=0)=>first(k)(s)?.position[axis]??NaN
const center=(s:Compiled,k:string,max:number)=>Math.hypot(location(s,k),location(s,k,2))<=max
const routes=(s:Compiled)=>[...s.ground.roads.values()].filter(r=>r.route.use==='road')
const houses=(s:Compiled)=>objects(s,'building')
const building=(s:Compiled)=>houses(s).map(n=>n.body).filter(b=>b.kind==='building')
const midpoint=(s:Compiled)=>routes(s).sort((a,b)=>a.curve.at(.5).point[0]-b.curve.at(.5).point[0])
export const scenes:Scene[]=[
  {id:'village',kind:'网游聚落',
    request:'我想做个山谷里的新手村。地图边长一百四十米，山谷高差二十四米。先在西边搭一栋两层木驿站，东边种一棵松树，到这儿就好。',
    terrain:{span:140,form:'valley',relief:24},objects:['building','pine'],
    check:s=>({west:location(s,'building')<0,east:location(s,'pine')>0,storeys:building(s)[0]?.floors===2,frame:building(s)[0]?.frame==='timber'}),
    target:first('building'),local:'这间驿站再加一层，屋顶做成飞檐，别碰旁边的树。',expected:{body:{floors:3,roof:'swept'}},
    ambient:'把时间调到傍晚六点，季节换成秋天，别的先别动。',sky:{hour:18,season:'autumn'}},
  {id:'lanes',kind:'MOBA',
    request:'做个三路对线的白模。边长160米的大平地上，西、中、东各铺一条南北贯通的石板路。每条宽六米，左右两条到中路一样远。先不加别的。',
    terrain:{span:160,form:'plane',relief:0},objects:['road','road','road'],
    check:s=>{
      const paths=midpoint(s),x=paths.map(p=>p.curve.at(.5).point[0])
      return {three:paths.length===3,lanes:x[0]<-8&&Math.abs(x[1])<=4&&x[2]>8,mirror:Math.abs(x[0]+x[2]-2*x[1])<=3,
        spans:paths.length===3&&paths.every(r=>Math.abs(r.curve.at(1).point[1]-r.curve.at(0).point[1])>=120),
        paving:paths.length===3&&paths.every(r=>r.width===6&&r.route.surface==='paving')}
    },
    target:s=>midpoint(s)[1]?.node,local:'选中的中路挤了点，只把这一路拓到八米，走向和两条边路都不变。',expected:{body:{width:8}},
    ambient:'只改一下视野氛围，正午十二点，雾量降到 0.08。',sky:{hour:12,haze:.08}},
  {id:'supply',kind:'SLG',
    request:'给策略地图留两个补给点，先起一块边长120米、高差18米的丘陵。在西北角和东南角各建一座单层砖仓，两边到地图中心一样远。其他格子先空着。',
    terrain:{span:120,form:'hills',relief:18},objects:['building','building'],
    check:s=>{
      const [a,b]=houses(s).sort((a,b)=>a.position[0]-b.position[0]).map(n=>n.position)
      return {nw:!!a&&a[0]<-15&&a[2]<-15,se:!!b&&b[0]>15&&b[2]>15,
        balance:!!b&&Math.abs(Math.hypot(a[0],a[2])-Math.hypot(b[0],b[2]))<=3,
        storeys:building(s).length===2&&building(s).every(n=>n.floors===1&&n.wall==='brick')}
    },
    target:s=>houses(s).sort((a,b)=>b.position[0]-a.position[0])[0],local:'就改我点的这个仓库，外墙换白灰泥，西北那座照旧。',expected:{body:{wall:'plaster'}},
    ambient:'季节切到冬季，时间定在早上九点。地形和补给点别动。',sky:{hour:9,season:'winter'}},
  {id:'coast',kind:'开放世界',
    request:'给探索区做个靠海的地块。边长三百米，海拔起伏四十五米，右边是海，海面按零米算。西边陆地上只要一块巨石和一棵白桦。',
    terrain:{span:300,form:'shore',relief:45,water:0},objects:['boulder','birch'],
    check:s=>({west:location(s,'boulder')<0&&location(s,'birch')<0,
      dry:s.objects.length===2&&s.objects.every(n=>n.position[1]>=0),sea:s.ground.height([135,0])<0}),
    target:first('birch'),local:'眼前这棵白桦调成十三米高，其他不变。',expected:{body:{height:13}},
    ambient:'海边来点风，风力调到0.7，云量调到0.4，只动这两项。',sky:{wind:.7,cloud:.4}},
  {id:'street',kind:'城建',
    request:'想试一条东西向的街道。180米见方的平地，正中铺十米宽的沥青路，南北两侧各起一栋三层楼。先别摆绿化和路灯。',
    terrain:{span:180,form:'plane',relief:0},objects:['road','building','building'],
    check:s=>{
      const p=routes(s)[0]
      return {street:p?.width===10&&p.route.surface==='asphalt',heading:!!p&&Math.abs(p.curve.at(0).point[0]-p.curve.at(1).point[0])>90&&Math.abs(p.curve.at(.5).point[1])<5,
        blocks:houses(s).some(n=>n.position[2]<-5)&&houses(s).some(n=>n.position[2]>5),
        floors:building(s).length===2&&building(s).every(b=>b.floors===3)}
    },
    target:s=>houses(s).sort((a,b)=>a.position[2]-b.position[2])[0],local:'北侧这栋楼改成五层平顶楼，只改层数和屋顶。',expected:{body:{floors:5,roof:'flat'}},
    ambient:'想看看下班时的街道。仅把时钟拨到下午五点半。',sky:{hour:17.5}},
  {id:'puzzle',kind:'解谜',
    request:'搭一个推箱子谜题的场地。32米见方的平地，正中间立一座高四米的石拱门，在门西边放一只木箱，就这两件。',
    terrain:{span:32,form:'plane',relief:0},objects:['arch','crate'],
    check:s=>{
      const b=first('arch')(s)?.body
      return {center:center(s,'arch',1),stone:b?.kind==='shape'&&b.height===4&&['stone','ashlar','rock'].includes(b.surface),west:location(s,'crate')<location(s,'arch')}
    },
    target:first('crate'),local:'把选中的木箱往东挪一米半，门和其他属性保持原样。',expected:{dx:1.5},
    ambient:'先只看灯光变化。改成晚上八点，曝光比默认高一档。',sky:{hour:20,exposure:1}},
  {id:'bend',kind:'竞速',
    request:'练车场先做一个弯。240米见方的平地，一条九米宽的沥青赛道从西边开进来，经中心拐向北边。东南角放一个隔离墩，别放别的。',
    terrain:{span:240,form:'plane',relief:0},objects:['road','barrier'],
    check:s=>{
      const p=routes(s)[0]
      return {west:!!p&&p.curve.at(0).point[0]<-50,north:!!p&&p.curve.at(1).point[1]<-50,
        center:!!p&&p.curve.nearest([0,0]).distance<12,track:p?.width===9&&p.route.surface==='asphalt',
        se:location(s,'barrier')>0&&location(s,'barrier',2)>0}
    },
    target:first('road'),local:'赛道再宽一点，改成十二米就行，方向、拐点和其他东西都别改。',expected:{body:{width:12}},
    ambient:'我想测湿地驾驶，只把湿度提到 0.8。',sky:{wet:.8}},
  {id:'room',kind:'室内',
    request:'先排茶室里的家具。24米见方的平地，茶桌放正中，左边一张木凳，右边一个木柜，不要墙也不要别的装饰。',
    terrain:{span:24,form:'plane',relief:0},objects:['teatable','stool','cabinet'],
    check:s=>({center:center(s,'teatable',.5),left:location(s,'stool')<0,right:location(s,'cabinet')>0}),
    target:first('cabinet'),local:'右边这个柜子有点高，改成一米六。桌凳都留在原位。',expected:{body:{height:1.6}},
    ambient:'只调时间，改到早晨七点半。',sky:{hour:7.5}},
  {id:'yard',kind:'工业场地',
    request:'我在布置维修区，先做块边长七十二米的水泥平地。左手边摆一台发电机，右手边放一个货架。余下地方空着。',
    terrain:{span:72,form:'plane',relief:0},objects:['generator','rack'],
    check:s=>({cement:['cement','concrete'].includes(s.world.terrain.ground),left:location(s,'generator')<0,right:location(s,'rack')>0}),
    target:first('rack'),local:'就把靠右的这个货架往北平移两米，别碰发电机。',expected:{dz:-2},
    ambient:'现在改成下午三点，云量 0.6，其余和刚才一样。',sky:{hour:15,cloud:.6}},
]
