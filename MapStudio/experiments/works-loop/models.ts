import {Fabricator as F,type Kit} from './kit.js'
import type {XYZ} from '../../sdk/model.js'
const dark='182c36',rim='*445868',zinc='*85928e',white='ebdfc0',rust='b74a26',sun='ffa826'
const light='!fff6c3',ink='11212a',glass='315362',blue='217476',steel='*b6c1b8'
const sides=[-1,1],pi=Math.PI
function railing(f:F,a:XYZ,b:XYZ,height=1,c=sun){
  const n=Math.ceil(Math.hypot(a[0]-b[0],a[2]-b[2])/1.45)
  for(let i=0;i<=n;i++){
    const x=a[0]+(b[0]-a[0])*i/n,z=a[2]+(b[2]-a[2])*i/n
    f.beam(c,[x,a[1],z],[x,a[1]+height,z],.06)
  }
  for(const k of [.47,1])f.beam(c,[a[0],a[1]+height*k,a[2]],[b[0],b[1]+height*k,b[2]],.052)
}
// Painted, raised numerals on both sides. Dimensions in local metres.
function numeral(f:F,x:number,z:number,side:number,digit:number){
  const segments=[[-.33,.59,.08,.59],[.32,.59,.08,.59],[-.33,-.06,.08,.59],[.32,-.06,.08,.59],[0,.94,.72,.09],[0,.27,.72,.09],[0,-.39,.72,.09]]
  for(const k of [[0,1,2,3,4,6],[1,3],[4,1,5,2,6]][digit]){
    const [h,v,w,d]=segments[k]
    f.box(white,[x,4.18+v,z-side*h],[.045,d,w])
  }
}
function hall(toner:string,number:number,high:boolean){
  const f=new F(),h=high?7.65:6.65
  for(const a of sides){
    const x=a*3.3
    f.box('867e6d',[x,.22,0],[3.2,.44,7.86])
    f.box(toner,[x,2.22,0],[3.2,3.56,7.76])
    f.box(dark,[x,3.98,0],[3.25,.18,7.94])
    f.box(white,[x,4.95,0],[3.2,1.78,7.78])
    f.box(toner,[x,(h+5.84)/2,0],[3.2,h-5.84,7.78])
    for(let k=0;k<39;k++){
      const z=-3.8+.2*k
      for(const [y,dy,c] of [[2.24,3.4,toner],[4.94,1.71,white],[(5.84+h)/2,h-5.84,toner]] as const)
        f.box(c,[a*4.92,y,z],[.065,dy,.045])
    }
    for(const z of [-3.86,-1.96,0,1.96,3.86]){
      f.box(rim,[a*4.94,h/2,z],[.12,h,.135])
      f.box(dark,[a*4.94,.49,z],[.12,.98,.21])
    }
    for(let i=0;i<3;i++){
      const z=a*(-2.86+1.91*i)
      f.box(dark,[4.968*a,4.95,z],[.05,1.42,1.78])
      for(let j=-1;j<2;j++)for(const k of sides)
        f.box((i+j+k===1&&number===2)?'d99c4e':glass,[4.99*a,4.95+k*.298,z+j*.536],[.02,.535,.49])
      f.box(rim,[4.95*a,4.165,z],[.10,.095,1.81])
    }
    f.box(toner,[4.97*a,4.97,2.92*a],[.04,2.13,1.83])
    numeral(f,4.977*a,a*3.31,a,0);numeral(f,4.977*a,a*2.49,a,number)
    for(let i=0;i<6;i++)f.box(rim,[4.97*a,1.01+i*.14,-2.9*a],[.06,.085,1.24])
    for(const z of sides){
      for(let i=0;i<13;i++)f.box(toner,[a*(1.81+i*.244),2.24,3.9*z],[.05,3.48,.062])
      for(const dx of [1.79,4.78])f.box(dark,[a*dx,2.18,3.93*z],[.18,4.36,.108])
      f.box(sun,[a*1.82,1.57,3.99*z],[.215,3.14,.016])
      for(let y=.44;y<3;y+=.51)f.box(dark,[a*1.82,y,3.999*z],[.22,.24,.002])
      f.box(dark,[a*3.16,4.97,3.93*z],[2.43,1.27,.07])
      for(let k=-2;k<=2;k++)f.box(glass,[a*(3.16+k*.46),4.97,z*3.979],[.405,1.1,.025])
      f.box(white,[a*3.26,2.27,3.95*z],[.87,.64,.078])
      f.box(ink,[a*3.26,2.28,3.998*z],[.72,.24,.004])
    }
  }
  f.box(rim,[0,4.14,0],[3.45,.28,7.93])
  f.box(toner,[0,(h+4.28)/2,0],[3.42,h-4.28,7.77])
  for(const z of sides){
    f.box(dark,[0,4.34,z*3.94],[3.93,.62,.082])
    f.box(sun,[0,4.2,z*3.99],[3.68,.11,.02])
    f.box(light,[0,4.48,z*3.99],[1.79,.105,.02])
    for(const a of sides)f.beam(white,[a*.31,5.34,3.96*z],[0,5.34+(number===1?.38:-.38),3.96*z],.125)
  }
  f.box(rim,[0,h,0],[10,.19,8])
  // Raised roof monitor, flashing, cap vents and ladder.
  f.box(dark,[0,h+.62,0],[3.7,1.08,7.55])
  for(const a of sides){
    for(let i=-4;i<=4;i++)f.box(i%4?'45626a':'deaa67',[a*1.87,h+.63,i*.805],[.07,.68,.736])
    f.box(toner,[a*1.94,h+1,0],[.16,.18,7.66])
    f.box(steel,[a*1.0,h+1.29,0],[2.06,.16,7.8],[0,0,-a*.146])
    for(let j=-4;j<=4;j++)f.box(zinc,[a*3.44,h+.115,j*.9],[3.04,.051,.046])
    for(const z of [-2.55,2.55]){
      f.drum(dark,[3.56*a,h+.23,z],.55,.26)
      f.drum(zinc,[3.56*a,h+.57,z],.36,.65)
      f.drum(dark,[3.56*a,h+.83,z],.435,.24)
      f.drum(steel,[3.56*a,h+1,z],.55,.156,.38)
    }
  }
  railing(f,[-4.86,h+.085,-3.84],[4.86,h+.085,-3.84],.83)
  return f
}
function stack(){
  const f=new F()
  f.drum('928471',[0,.43,0],1.46,.86)
  f.drum(rim,[0,1.43,0],1.19,1.34)
  for(let i=0;i<9;i++){
    const y=2.1+i*1.51
    f.drum(i<4?rust:i%2?rust:white,[0,y+.755,0],1.03-i*.044,1.51,.986-i*.044)
    f.drum(dark,[0,y,0],1.065-i*.044,.08)
  }
  f.drum(ink,[0,15.69,0],.69,.33)
  f.drum(zinc,[0,15.84,0],.75,.085)
  f.drum(ink,[0,15.9,0],.63,.05)
  for(const y of [5.1,11.16,14.2]){
    f.drum(rim,[0,y,0],1.39,.15)
    for(let i=0;i<10;i++){
      const a=i*pi/5,b=a+pi/5,p=(t:number,u:number):XYZ=>[1.31*Math.cos(t),y+u,1.31*Math.sin(t)]
      f.beam(sun,p(a,0),p(a,.79),.05);f.beam(sun,p(a,.79),p(b,.79),.05)
    }
  }
  for(const a of sides)f.beam(zinc,[a*.24,.4,1.29],[a*.24,15,1.29],.06)
  for(let i=0;i<44;i++)f.beam(zinc,[-.24,.5+i*.33,1.29],[.24,.5+i*.33,1.29],.037)
  return f
}
function silo(){
  const f=new F()
  f.drum('867e6d',[0,.22,0],2.3,.44)
  for(const a of sides)for(const b of sides)f.box(rim,[1.45*a,1.7,1.45*b],[.28,3.4,.28])
  f.drum(rim,[0,2.51,0],.52,2,2.16)
  f.drum(white,[0,5.98,0],2.13,5)
  f.drum(blue,[0,6.52,0],2.145,1.15)
  for(const k of [3.5,4.7,5.79,7.2,8.45])f.drum(zinc,[0,k,0],2.19,.092)
  f.drum(rim,[0,8.92,0],2.28,.83,.51)
  f.drum(zinc,[0,9.5,0],.52,.38)
  for(const a of sides)f.beam(sun,[a*.26,.4,2.22],[a*.26,8.6,2.22],.071)
  for(let i=0;i<25;i++)f.beam(zinc,[-.26,.5+i*.33,2.22],[.26,.5+i*.33,2.22],.044)
  return f
}
function deck(){
  // Local +Z follows flow. Top carrying plane at y=.6. Repeat length 2m.
  const f=new F()
  f.box(dark,[0,.208,0],[1.8,.213,2])
  f.box(ink,[0,.536,0],[1.74,.128,2])
  for(let i=0;i<8;i++){
    const z=-.875+i*.25
    f.beam(zinc,[-1.08,.355,z],[1.08,.355,z],.151)
    f.box('36434a',[0,.591,z],[1.72,.018,.026])
  }
  for(const a of sides){
    f.box(rim,[a*.98,.315,0],[.18,.63,2])
    f.box(sun,[a*.98,.663,0],[.24,.12,2])
    f.box(dark,[a*1.079,.41,0],[.042,.117,2])
    for(const z of [-.86,.86]){
      f.box(steel,[a*1.07,.383,z],[.06,.56,.101])
      f.box(white,[a*1.07,.57,z],[.06,.127,.21])
    }
    f.beam('bda560',[a*.38,.587,-.17],[0,.587,.12],.043)
  }
  return f
}
function joint(){
  const f=new F()
  f.box(dark,[0,.253,0],[2.6,.506,2.6])
  f.drum(rim,[0,.515,0],1.297,.109,1.297,48)
  f.drum(ink,[0,.568,0],1.133,.064,1.133,48)
  for(let i=0;i<16;i++){
    const a=i*pi/8
    f.box(sun,[1.21*Math.cos(a),.579,1.21*Math.sin(a)],[.11,.028,.21],[0,-a,0])
  }
  for(const a of sides)for(const b of sides)f.box(sun,[a*1.136,.468,b*1.136],[.32,.264,.32])
  return f
}
function pier(){
  const f=new F()
  for(const a of sides){
    f.box('857f73',[.82*a,.118,0],[.54,.236,.71])
    f.box(rim,[.82*a,.976,0],[.24,1.71,.324])
    f.box(sun,[.82*a,.33,0],[.28,.18,.36])
    f.beam(zinc,[.82*a,.364,0],[-.82*a,1.823,0],.12,.12)
  }
  f.box(rim,[0,1.915,0],[2.2,.17,.54])
  return f
}
function load(){
  const f=new F()
  f.box(rust,[0,.432,0],[1.07,.727,.82])
  for(const y of [.058,.79])f.box(sun,[0,y,0],[1.1,.116,.85])
  for(const a of sides){
    f.box(dark,[.35*a,.425,0],[.075,.85,.858])
    f.box(white,[0,.45,.418*a],[.37,.25,.019])
    f.box(ink,[0,.48,.428*a],[.28,.061,.008])
    f.box(sun,[.536*a,.42,0],[.025,.62,.713])
    for(const z of [-.21,0,.21])f.box(rust,[.549*a,.42,z],[.011,.52,.058])
  }
  return f
}
function lamp(){
  const f=new F()
  f.drum(dark,[0,.27,0],.28,.54)
  f.drum(zinc,[0,2.8,0],.095,5.15,.069)
  for(const i of sides){
    f.beam(zinc,[0,5.28,0],[i*.89,5.57,0],.094)
    f.box(dark,[i*.86,5.59,0],[.6,.13,.39])
    f.box(light,[i*.86,5.5,0],[.49,.06,.31])
  }
  return f
}
function ducts(){
  const f=new F()
  for(const a of sides){
    f.box(rim,[0,.18,a*2.22],[1.72,.36,.32])
    for(const x of [-.54,0,.54]){
      f.beam(x?zinc:rust,[x,.61,a*2.4],[x,.61,0],.48)
      f.beam(rim,[x,.61,a*2.36],[x,.61,a*2.46],.536)
      f.beam(ink,[x,.61,a*2.45],[x,.61,a*2.468],.393)
    }
  }
  return f
}
function guard(){
  const f=new F()
  f.box(rim,[0,.047,0],[2,.094,.21])
  railing(f,[-.94,.09,0],[.94,.09,0],.97)
  return f
}
export async function workshopKit():Promise<Kit>{
  const kit:Kit=new Map()
  for(const [code,label,f,gate] of [
    ['dispatch','焙烧车间',hall(rust,1,false),true],['receive','精筛工坊',hall(blue,2,true),true],
    ['silo','分级料仓',silo()],['stack','检修烟囱',stack()],['belt','输送带',deck()],['turn','转台',joint()],
    ['trestle','钢支架',pier()],['parcel','周转箱',load()],['lamp','双头灯',lamp()],['duct','备料管组',ducts()],['guard','护栏',guard()]
  ] as const)kit.set(code,await f.build(code,label,gate?[3.4,4]:undefined))
  return kit
}
