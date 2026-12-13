import { TorusGeometry } from 'three'

// Original geometry. Lengths in metres. +Z looks out of the building.
// Three-metre bays meet on X, with the top and bottom chords flush to the grid.
const paint='#227880', enamel='#70bbb8', ink='#213540', caution='#ffb02e'
const cream='#ffefd1', zinc='#aeb8b7', black='#192226', iron='metal:#a4c7da'
const plate='cement:#86cbd6', side=[-1,1]
const edge=(p,m,x,y,z,w,h,d,r=.008)=>p.box(m,x,y,z,w,h,d,0,0,0,r)

function bolts(p,x,y,z,r=.019) {
  for(const s of side) p.rod(zinc,[x,y,s*(z-.003)],[x,y,s*(z+.009)],r,6)
}

// The warning bars are solid parallelograms so their slope survives perspective.
function hazard(p,x,y,z,w,h,n){
  const pitch=w/n
  for(const s of side) {
    p.box(caution,x,y,s*z,w,h,.012)
    for(let i=0;i<n;i++){
      const a=x-w/2+i*pitch, b=y-h/2+.005, t=y+h/2-.005
      p.prism(ink,[[a+.03*pitch,b],[a+.51*pitch,b],[a+.97*pitch,t],[a+.49*pitch,t]],s*(z+.007),.004)
    }
  }
}

function jambs(p){
  for(const x of [-1.44,1.44]){
    p.box(iron,x,1.5,0,.12,3,.19)
    for(const s of side)edge(p,paint,x,1.5,s*.103,.102,2.98,.022,.004)
    for(const y of [.08,.29,1,2,2.71,2.92]) bolts(p,x,y,.114)
  }
  p.box(paint,0,2.91,0,2.76,.18,.17)
  for(const s of side)p.box(enamel,0,2.87,s*.091,2.76,.025,.018)
}

function gusset(p,x,y,z,sx,sy,r){
  for(const s of side){
    p.prism(paint,[[x,y],[x+sx*r,y],[x,y+sy*r]],s*z,.022)
  }
  for(const q of [.22,.57])bolts(p,x+sx*r*q,y+sy*r*.19,z+.011,.014)
}

export function foundry(part){
  part('wall','压筋钢板墙',['工业','墙段','金属','ribbed wall'],p=>{
    jambs(p)
    p.box(plate,0,1.49,0,2.76,2.66,.102)
    p.box(ink,0,.08,0,2.76,.16,.18)
    for(const s of side){
      for(let i=-6;i<=6;i++){
        const x=i*.21
        edge(p,paint,x,1.531,s*.063,.092,2.54,.033)
        p.box(enamel,x-.023,1.531,s*.08,.011,2.42,.005)
      }
      // Two distinct toe guards and bolted mid-rail.
      p.box(iron,0,.367,s*.089,2.73,.34,.025)
      p.box(caution,0,.512,s*.103,2.72,.026,.006)
      edge(p,ink,0,1.19,s*.088,2.75,.13,.031)
      p.box(paint,0,1.19,s*.105,2.7,.1,.008)
      for(const x of [-1.09,1.09]){
        p.box(cream,x,2.47,s*.092,.33,.112,.025)
        for(const delta of [-.09,-.05,.052,.09])
          p.box(ink,x+delta,2.47,s*.106,.021,.072,.004)
      }
    }
    for(let i=-3;i<=3;i++){
      bolts(p,i*.42,.28,.101)
      bolts(p,i*.42,1.19,.109)
    }
  },{seam:'x'})

  part('portal','斜纹检修门洞',['工业','入口','通行','警示','service gate'],p=>{
    jambs(p)
    for(const s of side){
      p.box(plate,s*1.22,1.41,0,.32,2.82,.13)
      p.box(iron,s*1.005,1.41,0,.11,2.82,.21)
      for(const t of side){
        edge(p,caution,s*1.005,1.16,t*.112,.094,2.28,.022,.004)
        edge(p,paint,s*1.22,1.125,t*.078,.284,2.17,.04)
        for(const y of [.18,.26,.34,1.97,2.05,2.13])p.box(ink,s*1.22,y,t*.099,.19,.038,.009)
        // Reader with switch and small indicator on each side.
        edge(p,ink,s*1.22,1.11,t*.112,.178,.312,.048)
        edge(p,enamel,s*1.22,1.177,t*.138,.123,.075,.011,.003)
        p.rod(caution,[s*1.22,1.039,t*.132],[s*1.22,1.039,t*.148],.035)
      }
      gusset(p,s*1.33,2.77,.111,-s,-1,.44)
    }
    p.box(iron,0,2.56,0,1.9,.52,.186)
    hazard(p,0,2.4,.098,1.89,.18,12)
    for(const s of side){
      edge(p,ink,0,2.665,s*.102,1.34,.169,.034)
      for(const x of [-.42,0,.42])edge(p,cream,x,2.665,s*.121,.38,.082,.018)
    }
  },{seam:'x',portal:[1.9,2.3]})

  part('window','横推通风窗墙',['工业','开窗','通风','vent window'],p=>{
    jambs(p)
    for(const s of side){
      p.box(plate,s*1.29,1.68,0,.18,1.52,.14)
      p.box(enamel,s*1.155,1.68,0,.09,1.52,.164)
      for(const y of [1,1.18,2.18,2.36])bolts(p,s*1.155,y,.082,.016)
    }
    p.box(plate,0,.46,0,2.76,.92,.133)
    p.box(iron,0,2.63,0,2.76,.38,.133)
    for(const y of [.915,2.445])edge(p,paint,0,y,0,2.752,.102,.26)
    for(const x of [-.555,0,.555])p.box(ink,x,1.68,0,.046,1.432,.109)
    p.box(paint,0,2.039,0,2.22,.051,.118)
    for(const s of side){
      edge(p,enamel,0,.8,s*.082,2.53,.038,.04)
      for(const x of [-.918,0,.918]){
        edge(p,paint,x,.427,s*.077,.858,.54,.032)
        for(let i=0;i<5;i++){
          const y=.27+i*.08
          p.box(ink,x,y,s*.094,.668,.045,.007)
          p.box(enamel,x,y+.013,s*.104,.685,.016,.035,s*.5)
        }
      }
      for(let i=-7;i<=7;i++)p.box(paint,i*.166,2.658,s*.073,.062,.27,.025)
    }
  },{seam:'x'})

  part('post','铆接转角柱',['工业','立柱','转角','corner post'],p=>{
    p.box(iron,0,1.5,0,.212,2.98,.212)
    for(const y of [.054,2.946])edge(p,ink,0,y,0,.3,.108,.3)
    for(const y of [.21,2.79]){
      p.box(paint,0,y,0,.26,.204,.26)
      p.box(caution,0,y,0,.269,.051,.269)
      for(const x of [-.083,.083])for(const h of [y-.06,y+.06]){
        bolts(p,x,h,.13,.018)
        for(const s of side)p.rod(zinc,[s*.127,h,x],[s*.139,h,x],.018,6)
      }
    }
    for(const s of side){
      edge(p,paint,s*.113,1.5,0,.029,2.356,.119)
      edge(p,paint,0,1.5,s*.113,.119,2.356,.029)
      for(const y of [.46,2.54])for(const q of [-1,0,1]){
        p.box(cream,s*.129,y+q*.056,0,.005,.031,.104)
        p.box(cream,0,y+q*.056,s*.129,.104,.031,.005)
      }
    }
  })

  part('truss','三角腹杆钢梁',['工业','桁架','横梁','steel truss'],p=>{
    for(const y of [.04,.5]){
      p.box(iron,0,y,0,3,.08,.2)
      for(const s of side)p.box(enamel,0,y,s*.103,2.99,.05,.012)
    }
    for(const s of side)p.box(paint,s*1.46,.27,0,.08,.38,.17)
    for(let i=0;i<8;i++){
      const x=-1.44+i*.36
      p.beam(caution,[x,i%2?.48:.06,0],[x+.36,i%2?.06:.48,0],.056,.126)
    }
    for(let i=-4;i<=4;i++){
      const x=i*.36,y=i%2?.442:.098
      for(const s of side)p.box(paint,x,y,s*.122,.114,.167,.046)
      bolts(p,x,y-.048,.145,.016)
      bolts(p,x,y+.048,.145,.016)
    }
  },{seam:'x'})

  part('roof','双槽排水屋面',['工业','平顶','屋顶','drain roof'],p=>{
    p.box(plate,0,.174,0,3,.148,3)
    for(const x of [-1.43,0,1.43]){
      p.box(iron,x,.05,0,.1,.1,3)
      p.box(ink,x,.037,0,.14,.036,2.99)
    }
    for(const x of [-1.2,0,1.2])p.box(paint,x,.282,0,x===0?1.48:.6,.068,3)
    for(const x of [-.82,.82]){
      p.box(iron,x,.252,0,.16,.01,3)
      for(const s of side)p.box(zinc,x+s*.08,.284,0,.018,.072,2.997)
      for(let i=-9;i<=9;i++)p.box(ink,x,.277,i*.15,.154,.043,.042)
    }
    for(const x of [-1.24,-.6,0,.6,1.24])p.box(enamel,x,.317,0,.035,.006,3)
    for(const s of side){
      for(const x of [-.715,.715])p.box(paint,x,.061,s*1.404,1.336,.081,.107)
    }
  },{seam:'xz'})

  part('deck','工字肋栈道板',['工业','地板','栈道','walkway deck'],p=>{
    p.box(iron,0,.116,0,3,.086,3)
    for(const x of [-1.28,0,1.28]){
      p.box(ink,x,.037,0,.13,.074,3)
      p.box(paint,x,.04,0,.167,.033,2.99)
    }
    for(let i=-3;i<=3;i++){
      const x=i*.4
      edge(p,plate,x,.1645,0,.396,.029,2.997,.004)
      for(const z of [-1.33,1.33])for(const dx of [-.143,.143])
        p.rod(ink,[x+dx,.173,z],[x+dx,.18,z],.023,6)
    }
    for(const s of side){
      p.box(caution,s*1.451,.166,0,.098,.026,3)
      for(let i=-7;i<=7;i++)p.box(ink,s*1.451,.167,i*.207,.066,.026,.087,0,.23)
    }
  },{seam:'xz',walk:[[0,.179,0],[-1.2,.179,1.44],[1.2,.179,-1.44]]})

  const steps=Array.from({length:6},(_,i)=>[0,.18*(i+1),.75-.3*i])
  part('stair','六级防滑短梯',['工业','楼梯','台阶','stairs'],p=>{
    for(const s of side){
      p.beam(iron,[s*.753,.068,.78],[s*.753,.984,-.767],.1,.137)
      p.box(ink,s*.753,.023,.751,.242,.046,.292)
      p.box(paint,s*.753,.98,-.838,.172,.175,.124)
    }
    for(const [,h,z] of steps){
      edge(p,plate,0,h-.037,z,1.8,.07,.292,.006)
      for(const s of side){
        p.box(paint,s*.837,h-.041,z,.094,.076,.282)
        p.rod(zinc,[s*.878,h-.04,z],[s*.9,h-.04,z],.022,6)
      }
      p.box(caution,0,h-.031,z+.127,1.79,.062,.046)
      for(const d of [-.08,0,.08])p.box(iron,0,h-.002,z+d,1.556,.004,.024)
    }
  },{walk:steps})

  part('rail','双层防坠扶栏',['工业','栏杆','护栏','guardrail'],p=>{
    p.rod(caution,[-1.5,1.02,0],[1.5,1.02,0],.03,16)
    p.rod(zinc,[-1.5,.563,0],[1.5,.563,0],.021)
    for(const x of [-1.41,0,1.41]){
      edge(p,ink,x,.022,0,.176,.044,.12)
      p.rod(iron,[x,.04,0],[x,1.02,0],.031)
      p.rod(paint,[x,.04,0],[x,.227,0],.044)
      for(const y of [.563,.963])p.rod(caution,[x,y-.034,0],[x,y+.034,0],.039)
    }
    for(const x of [-.705,.705])p.box(paint,x,.146,0,1.36,.12,.036)
    hazard(p,0,.563,.026,.54,.1,5)
  },{seam:'x'})

  part('reel','绕线滚筒',['工业','电缆','线轴','cable reel'],p=>{
    const axis=(m,a,b,r)=>p.rod(m,[a,.52,0],[b,.52,0],r,32)
    axis(black,-.393,.393,.312)
    for(let i=-7;i<=7;i++){
      const coil=new TorusGeometry(.316,.025,6,28)
      p.mesh(ink,coil.rotateY(Math.PI/2).translate(i*.051,.52,0))
    }
    for(const s of side){
      axis(paint,.383*s,.435*s,.435)
      axis(iron,.433*s,.453*s,.35)
      axis(caution,.452*s,.476*s,.149)
      axis(ink,.475*s,.55*s,.076)
      for(let i=0;i<8;i++){
        const t=i*Math.PI/4,y=.52+Math.cos(t)*.294,z=Math.sin(t)*.294
        p.rod(zinc,[s*.45,y,z],[s*.465,y,z],.022,6)
      }
      p.box(iron,s*.492,.035,0,.106,.07,.97)
      for(const end of side)p.beam(enamel,[s*.493,.044,end*.377],[s*.493,.52,0],.065,.071)
    }
  })

  part('bench','虎钳检修桌',['工业','工作台','工具','workbench'],p=>{
    for(const x of [-.78,.78])for(const z of [-.308,.308]){
      p.box(ink,x,.031,z,.128,.062,.119)
      p.box(paint,x,.46,z,.082,.84,.087)
    }
    p.box(iron,0,.208,0,1.509,.068,.662)
    edge(p,'board:#fff2dd',0,.88,0,1.8,.104,.812)
    for(const x of [-.37,.37]){
      edge(p,paint,x,.699,0,.727,.251,.62)
      edge(p,enamel,x,.699,.316,.689,.224,.032)
      edge(p,ink,x,.731,.346,.271,.043,.06)
      p.box(cream,x,.64,.334,.133,.057,.008)
    }
    // Vice with sliding jaw, spindle and cross handle.
    edge(p,ink,-.61,.962,.24,.287,.06,.241)
    edge(p,caution,-.61,1.011,.244,.205,.086,.28)
    for(const z of [.152,.323]){
      edge(p,caution,-.61,1.076,z,.19,.107,.061)
      p.box(iron,-.61,1.115,z,.203,.039,.066)
    }
    p.rod(iron,[-.61,1.012,.357],[-.61,1.012,.455],.028)
    p.rod(zinc,[-.704,.966,.436],[-.516,1.058,.436],.011)
    // A loose mallet on the other end of the top.
    p.box(iron,.33,.983,0,.183,.102,.082,0,.32)
    p.beam(caution,[.33,.959,0],[.433,.959,.311],.046,.054)
  })

  part('hoist','悬臂起重架',['工业','吊机','滑轮','起重','jib hoist'],p=>{
    p.box(iron,0,.063,0,.746,.126,.746)
    for(const x of [-.293,.293])for(const z of [-.293,.293])
      p.rod(zinc,[x,.115,z],[x,.166,z],.043,6)
    p.rod(paint,[0,.119,0],[0,.537,0],.24,16)
    p.rod(iron,[0,.53,0],[0,2.78,0],.138,16)
    for(const y of [.62,1.99,2.68])p.rod(caution,[0,y-.071,0],[0,y+.071,0],.168,16)
    p.beam(paint,[.047,1.973,0],[1.168,2.588,0],.109,.134)
    edge(p,caution,.894,2.647,0,2.186,.206,.24)
    p.box(iron,.894,2.774,0,2.187,.052,.272)
    hazard(p,1.498,2.651,.122,.85,.154,7)
    for(const s of side){
      p.box(paint,1.796,2.449,s*.09,.285,.253,.046)
      p.rod(zinc,[1.796,2.392,s*.1],[1.796,2.392,s*.137],.043,8)
      p.rod(ink,[1.796+s*.075,2.392,0],[1.796+s*.075,1.247,0],.014)
    }
    p.rod(iron,[1.796,2.392,-.064],[1.796,2.392,.064],.115,20)
    edge(p,caution,1.796,1.225,0,.218,.208,.152,.026)
    bolts(p,1.796,1.225,.076,.035)
    p.rod(ink,[1.796,1.14,0],[1.796,1.014,0],.022)
    p.mesh(iron,new TorusGeometry(.085,.022,8,24).translate(1.796,.947,0))
  })
}
