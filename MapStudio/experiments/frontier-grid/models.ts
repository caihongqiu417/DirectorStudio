import {MeshData,type Part} from './mesh.js'
import {colors as c} from './content.js'
import {rng} from '../../sdk/geometry.js'
import type {XYZ} from '../../sdk/model.js'

// 全部坐标用格心间距的倍数表示，编译实例时再换算成米
const pi=Math.PI
const roof=0xa44126, shadow=0x3b3b47, oak=0x875334
const mix=(a:number,b:number,t:number)=>[16,8,0].reduce((v,k)=>v+(Math.round(((a>>k)&255)*(1-t)+((b>>k)&255)*t)<<k),0)
export const seaLevel=.03, landLevel=.205
function ocean(m:MeshData){
 const rand=rng('swells')
 const n=40,s=2.25
 for(let i=-n/2;i<n/2;i++)for(let j=-n/2;j<n/2;j++){
  const a:XYZ=[i*s,seaLevel,j*s],b:XYZ=[i*s,seaLevel,(j+1)*s],d:XYZ=[(i+1)*s,seaLevel,j*s],e:XYZ=[d[0],seaLevel,b[2]]
  const water=(p:XYZ)=>mix(0x207b99,0x18385c,Math.min(1,Math.hypot((p[0]+4)*.78,p[2]-5)/23))
  const col=water(a)
  m.tri(a,b,d,col,.986+rand()*.018,undefined,[col,water(b),water(d)])
  m.tri(b,e,d,col,1+rand()*.021,undefined,[water(b),water(e),water(d)])
  if(Math.abs(i)>14||Math.abs(j)>12||rand()<.16)continue
  const x=a[0]+s*rand(),z=a[2]+s*rand()
  for(let k=0;k<3;k++){
   const u=x+rand()*.25,v=z+rand()*.23,y=seaLevel+.006
   m.tri([u,y,v],[u+.07,y,v+rand()*.032+.009],[u+rand()*.32+.06,y,v],mix(0xa7cfcc,col,rand()*.72))
  }
 }
}
function tile(m:MeshData,sides:number,tone:number){
 const R=.5/Math.cos(pi/sides)
 m.drum(0,.01,0,R*.99,R*.996,.071,c.sand,sides,pi/sides,0,0,[],false)
 m.drum(0,.081,0,R*.996,R*.991,.059,c.cliff,sides,pi/sides,0,0,[],false)
 m.drum(0,.14,0,R*.991,R*.993,.044,mix(tone,c.cliff,.4),sides,pi/sides,0,0,[],false)
 m.drum(0,.184,0,R*.993,R*.955,landLevel-.184,tone,sides)
}
// 面向本地 +X 的湿沙带，交界处在格子的内切圆上
function beach(m:MeshData,sides:number){
 const slope=Math.tan(pi/sides)
 for(const [k,w,t,s] of [[0,.073,0x88dbbe,0x67c9b9],[.073,.05,0x47baad,0x45b5aa],[.123,.067,0x3caba5,0x349eab],[.19,.046,0x2e92a5,0x25889c]]){
  const x=.5+k,y=seaLevel+.005,d=(.5-k)*slope,e=(.5-k-w)*slope
  m.tri([x,y,-d],[x,y,d],[x+w,y,e],t,1,undefined,[t,t,s])
  m.tri([x,y,-d],[x+w,y,e],[x+w,y,-e],t,1,undefined,[t,s,s])
 }
 for(const [x,z,d] of [[.55,.09,.17],[.58,-.14,.09],[.62,.02,.055]]){
  m.box(x,seaLevel+.011,z,.018,.006,d,c.foam,.09)
 }
}
function peak(m:MeshData,seed:number){
 const R=rng(seed),n=7
 const rocks=(x:number,z:number,w:number,h:number)=>{
  const dx=(R()-.5)*w*.74,dz=(R()-.5)*w*.75,rot=R()*2
  const r=Array.from({length:n},()=>.77+R()*.41)
  const ring=(i:number,t:number):XYZ=>{
    const a=rot+i*2*pi/n
    return [x+dx*t+Math.cos(a)*r[i]*w*(1-t*.99),h*t,z+dz*t+Math.sin(a)*r[i]*w*(1-t*.99)]
  }
  const snow=Array.from({length:n},()=>h>.6?.55+R()*.32:.97)
  for(let i=0;i<n;i++){
   const j=(i+1)%n
   const v=ring(i,0),u=ring(j,0),a=ring(i,snow[i]),b=ring(j,snow[j]),tip:XYZ=[x+dx,h,z+dz]
   m.tri(v,a,b,mix(c.stone,c.ice,R()*.24),1,[.45,1,1])
   m.tri(v,b,u,mix(c.slate,c.stone,.55+R()*.36),1,[.65,1,.65])
   m.tri(a,tip,b,c.ice,1,[.84,1,.95])
  }
 }
 rocks(-.07,-.04,.46,1.03+R()*.34)
 rocks(.23,.12,.3,.46+R()*.39)
 rocks(-.22,.24,.27,.31+R()*.23)
 for(let k=0;k<5;k++)m.gem(R()*.62-.31,.032,.28+R()*.1,.12,.11,.1,c.slate,k)
}
function pine(m:MeshData,v:number){
 m.drum(0,0,0,.029,.015,.34,oak,6)
 for(let i=0;i<3;i++){
  m.drum(0,.108+i*.159,0,.183-i*.028,.009,.331-i*.014,
   [0x16594b,0x227653,0x389053,0x5f9b49][i+v],7,i*.55)
 }
}
function orchard(m:MeshData,v:number){
 m.drum(0,0,0,.031,.017,.29,oak,6)
 for(const [x,y,z,d,j] of [[0,.24,0,.2,0],[-.082,.34,.03,.147,1],[.039,.401,-.01,.16,2],[.067,.29,.089,.14,1]]){
  m.gem(x,y,z,d*.96,d*1.25,d,[0xb64219,0xed7623,0xffb227,0xffdb42][j+v],j)
 }
}
function house(m:MeshData,accent:number){
 m.box(0,.115,0,.27,.21,.23,c.wall)
 m.box(0,.03,0,.3,.06,.25,c.cliff)
 for(const s of [-1,1]){
  m.box(0,.254,s*.079,.33,.06,.203,accent,0,0,s*.57)
  m.box(-.067,.102,.117*s,.06,.134,.016,oak)
  m.box(.059,.13,.118*s,.055,.062,.013,0x404856)
  m.box(.059,.13,.127*s,.01,.062,.008,c.cloud)
  m.box(s*.121,.116,0,.019,.2,.238,oak)
  const x=s*.135
  m.tri([x,.19,s*.115],[x,.302,0],[x,.19,-s*.115],c.wall)
  m.box(x,.123,0,.015,.061,.082,c.slate)
 }
 m.box(.082,.296,-.053,.045,.139,.05,c.cliff)
 m.box(.082,.367,-.053,.054,.024,.06,roof)
}
function flag(m:MeshData,accent:number,h:number){
 m.drum(0,h,0,.012,.011,.32,oak,6)
 m.gem(0,h+.324,0,.028,.028,.028,c.wheat)
 for(let i=0;i<5;i++)m.box(.029+i*.054,h+.217-i*.003,Math.sin(i*1.4)*.026,.061,.158-i*.014,.016,accent,-.54*Math.cos(i*1.4))
}
function fort(m:MeshData,accent:number){
 m.drum(0,.001,0,.47,.432,.086,c.cliff,10)
 for(const s of [-1,1]){
  m.box(s*.3,.185,0,.074,.26,.54,c.wall)
  m.box(0,.185,s*.26,.58,.26,.076,c.wall)
  for(let j=-2;j<=2;j++){
   m.box(s*.3,.34,.094*j,.084,.061,.049,c.wall)
   m.box(.094*j,.34,s*.26,.049,.061,.084,c.wall)
  }
  m.box(0,.165,s*.3,.138,.184,.03,oak)
  m.gem(0,.248,s*.299,.081,.073,.024,oak)
  for(const p of [-1,1]){
   const x=.295*p,z=.26*s
   m.drum(x,.054,z,.111,.102,.34,c.wall,8)
   m.drum(x,.35,z,.116,.126,.065,oak,8)
   m.drum(x,.409,z,.15,.01,.26,accent,8)
   m.gem(x,.67,z,.025,.038,.025,c.wheat)
   m.box(x,.264,z+s*.095,.035,.087,.023,shadow)
  }
 }
 m.box(0,.35,0,.316,.66,.306,c.wall)
 m.box(0,.646,0,.36,.08,.35,oak)
 for(const s of [-1,1])for(const p of [-1,1]){
  m.box(s*.06,.52,p*.152,.039,.12,.023,c.slate)
  m.box(s*.156,.52,p*.06,.023,.12,.039,c.slate)
 }
 m.drum(0,.68,0,.304,.038,.347,accent,4)
 flag(m,accent,1.006)
}
function mill(m:MeshData){
 m.drum(0,0,0,.146,.103,.444,c.cloud,10)
 m.drum(0,.417,0,.164,.01,.184,roof,10)
 m.box(0,.089,.139,.071,.157,.029,oak)
 for(let k=0;k<4;k++){
  const a=pi*k/2+.62
  m.box(Math.cos(a)*.145,.387+Math.sin(a)*.145,.172,.3,.02,.02,oak,0,a)
  m.box(Math.cos(a)*.204,.387+Math.sin(a)*.204,.186,.196,.069,.014,c.wall,0,a)
 }
 m.gem(0,.387,.193,.053,.053,.04,oak)
}
function field(m:MeshData){
 m.box(0,.021,0,.72,.042,.61,oak)
 for(let i=-3;i<=3;i++){
  m.box(.097*i,.052,0,.077,.057,.58,i%2?c.wheat:0xf5951c)
  for(const z of [-.26,.258])m.box(.097*i,.092,z,.04,.084,.047,0xffdd62)
 }
}
function lode(m:MeshData){
 m.drum(0,0,0,.422,.316,.097,c.slate,7)
 const r=rng('amethyst')
 for(let i=0;i<12;i++){
  const x=Math.cos(i*2.4)*.28,z=Math.sin(i*2.4)*.28
  m.gem(x,.093,z,.136,r()*.163+.058,.13,c.stone,i)
 }
 for(const [x,z,h] of [[0,-.09,.68],[.165,.068,.414],[-.134,.12,.309]]){
  m.drum(x,.02,z,.089,.125,h*.74,0x14c3c8,5,0,x*.5,z*.5)
  m.drum(x*1.5,.02+h*.74,z*1.5,.125,0,h*.26,0x86ffff,5,0,x*.25,z*.25)
 }
}
function bridge(m:MeshData){
 for(const s of [-1,1]){
  m.box(0,-.035,.123*s,1.05,.064,.034,oak)
  m.box(0,.131,.145*s,1.036,.028,.032,oak)
  for(let i=-2;i<=2;i++){
   m.box(i*.23,-.013,.145*s,.044,.338,.04,oak)
   m.box(i*.23,.17,.145*s,.049,.035,.047,c.wall)
  }
 }
 for(let i=-7;i<=7;i++)m.box(i*.069,.01,0,.066,.046,.342,i%2?0xc98347:0xe4b368)
}
function boat(m:MeshData){
 m.drum(0,-.01,0,.176,.236,.11,oak,8)
 m.drum(0,.1,0,.217,.216,.018,0xfec571,8)
 m.drum(0,.1,0,.015,.011,.609,oak,6)
 for(const s of [-1,1]){
  m.tri([.017,.67,0],[.017,.148,0],[s*.247,.168,.032],c.cloud)
  m.tri([.017,.67,0],[s*.247,.168,.032],[.017,.148,0],c.cloud)
 }
 m.box(.092,.669,0,.166,.076,.012,c.scarlet)
}
export async function makeKit(){
 const parts=new Map<string,Promise<Part>>()
 function add(key:string,name:string,model:(m:MeshData)=>void){
  const m=new MeshData()
  model(m);parts.set(key,m.part(name))
 }
 add('sea','潮水',ocean)
 for(const n of [4,6]){
  for(const [key,tone] of Object.entries({meadow:c.meadow,moss:c.grass,woods:c.forest,fall:c.grove,rock:c.stone,ochre:0xc49143})){
   add(key+n,'台地 · '+(n===6?'六角':'方格'),m=>tile(m,n,tone))
  }
  add('beach'+n,'浅滩',m=>beach(m,n))
 }
 for(const v of [0,1]){
  add('pine'+v,'云杉',m=>pine(m,v))
  add('tree'+v,'栾树',m=>orchard(m,v))
  add('pennant'+v,'桥旗',m=>flag(m,v?c.teal:c.scarlet,0))
  add('fort'+v,'城堡',m=>fort(m,v?c.teal:c.scarlet))
  add('house'+v,'农舍',m=>house(m,v?c.copper:roof))
 }
 for(const v of [0,1,2])add('peak'+v,'冰峰',m=>peak(m,701+v))
 add('mill','风车',mill);add('field','麦田',field);add('mine','星砂',lode)
 add('bridge','木桥',bridge);add('boat','风帆',boat)
 add('boulder','山石',m=>m.gem(0,.06,0,.17,.2,.132,c.slate,.47))
 add('marker','路标',m=>{
  m.box(0,.138,0,.031,.275,.034,oak)
  m.box(0,.23,0,.175,.068,.034,c.scarlet)
  m.drum(0,.276,0,.044,.013,.062,c.wheat,6)
 })
 add('spoke','驿路',m=>{
  m.box(.29,.008,0,.424,.016,.182,c.road)
  for(const s of [-1,1])for(let j=0;j<3;j++)m.box(.15+j*.136,.012,s*.105,.122,.024,.029,0xe8ce93)
 })
 add('hub','路口',m=>m.drum(0,0,0,.14,.134,.02,c.road,12))
 add('tuft','石花',m=>{
  for(let k=0;k<5;k++)m.gem(.13*Math.sin(7*k),.022,.107*Math.cos(7*k),.041,.052,.039,k%2?0xfef3b5:0x719740,k)
 })
 return new Map(await Promise.all([...parts].map(async ([key,job])=>[key,await job] as const)))
}
