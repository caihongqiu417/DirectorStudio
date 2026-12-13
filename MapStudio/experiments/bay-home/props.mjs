import * as T from 'three'
import {model} from './mesh.mjs'
import {rng} from '../../sdk/geometry.ts'
const cream='#fff2d0',white='#fffcef',blue='#176776',dark='#153042',red='#ce3932',pine='#166554',
  brass='#f6b042',oak='#9f5332',honey='#ce8746',ink='#342031'
const tau=Math.PI*2,rand=rng(784)
export function collection(){
  const list=[]
  function item(key,label,paint){
    const m=model()
    paint(m)
    list.push(m.finish(key,label))
  }
  item('cup','蓝边珐琅杯 · 红茶',({cone,ring})=>{
    cone(cream,0,.044,0,.042,.049,.088,28)
    ring(blue,0,.089,0,.048,.004)
    ring(blue,0,.015,0,.043,.003)
    cone('#782317',0,.089,0,.044,.044,.002,28)
    ring(blue,.048,.049,0,.027,.006,0)
  })
  item('pie','覆盆子派与白瓷盘',({cone,ring,ball})=>{
    cone(cream,0,.009,0,.147,.181,.018,36)
    ring(blue,0,.018,0,.177,.0035)
    cone('#da6e25',0,.042,0,.122,.137,.05,30)
    for(let i=0;i<38;i++)ball('#ffa741',.126*Math.cos(i*tau/38),.069,.126*Math.sin(i*tau/38),.016,.015,.016)
    for(let i=0;i<50;i++){
      const a=i*2.4,r=.111*Math.sqrt(i/50)
      ball(i%4?'#b01937':'#d5282b',r*Math.cos(a),.087-r*.12,r*Math.sin(a),.018)
    }
    for(let i=-1;i<=1;i++)ball('#518239',.018*i,.108,.007,.011,.006,.031,0,40*i)
  })
  item('note','写到一半的信',({box,beam})=>{
    box(blue,0,.005,0,.24,.01,.18)
    box(cream,0,.014,0,.229,.013,.17)
    box(honey,0,.02,0,.004,.002,.17)
    for(let i=0;i<8;i++)box('#673d22',-.058,.021,(-6+i)*.011,.048+rand()*.043,.001,.002)
    beam(red,[.039,.026,.078],[.077,.026,-.049],.005)
    beam(oak,[.077,.026,-.049],[.079,.026,-.062],.002)
  })
  item('posy','海蓝陶壶与向日葵',({ball,cone,ring,beam})=>{
    // The rounded body used to meet the table at a single vertex. Keep
    // the same sole height and give the ceramic a flat 88 mm foot.
    cone(blue,0,.007,0,.044,.038,.030,28)
    ball(blue,0,.097,0,.079,.089,.079)
    cone(blue,0,.15,0,.041,.042,.117)
    ring(cream,0,.202,0,.042,.005)
    ring(brass,0,.092,0,.078,.004)
    ring(blue,-.076,.138,0,.041,.009,0)
    for(let i=0;i<5;i++){
      const x=[-.09,.006,.091,-.039,.049][i],z=[.014,-.003,.022,.054,.047][i],y=[.331,.423,.37,.30,.279][i]
      beam(pine,[x*.17,.196,z*.12],[x,y,z],.004)
      ball('#478530',x*.82,.25,z*.72,.042,.018,.019,x*540)
      for(let j=0;j<10;j++){
        const a=j*tau/10
        ball(i<3?'#ffb211':cream,x+.037*Math.cos(a),y+.037*Math.sin(a),z,.029,.013,.009,j*36)
      }
      ball('#662815',x,y,z+.005,.027,.027,.013)
    }
  })
  item('throws','床铺 · 织毯和两只靠枕',({box,ball})=>{
    box(oak,0,.26,0,1.44,.18,2.14)
    for(const i of [-1,1])for(const j of [-1,1])box(honey,i*.65,.09,j*.99,.11,.18,.11)
    box(oak,0,.65,-1.04,1.5,.74,.1)
    box(cream,0,.466,0,1.42,.235,2)
    for(const i of [-1,1])ball(white,i*.34,.62,-.646,.331,.107,.25,0,i*5,14)
    for(let i=0;i<16;i++)box([blue,blue,cream,blue][i%4],0,.557,.95-.08*i,1.484,.126,.08)
    box(red,0,.618,.648,1.51,.035,.29)
  })
  item('runner','手织菱格地毯',({box})=>{
    box('#8a2f1b',0,.005,0,2.3,.01,1.67)
    for(const i of [-1,1]){
      box(cream,0,.011,.763*i,2.19,.004,.041)
      box(cream,1.08*i,.011,0,.043,.004,1.53)
      for(let j=0;j<33;j++)box(cream,1.17*i,.003,.05*j-.8,.074,.006,.022)
    }
    for(const i of [-1,0,1]){
      for(const [j,c] of [cream,blue,brass].entries())box(c,.622*i,.014+j*.003,0,.426-.124*j,.003,.426-.124*j,0,45)
      for(const j of [-1,1])box(brass,.622*i,.014,.51*j,.156,.003,.156,0,45)
    }
  })
  item('tales','旅行日记与航海志',({box})=>{
    for(let i=0;i<9;i++){
      const x=(i-4)*.052,h=.158+.07*rand(),z=rand()*.03
      box([blue,red,pine,honey,oak][i%5],x,h/2,z,.049,h,.161)
      box(cream,x,h-.051,z+.081,.035,.032,.003)
      for(const y of [.019,.029])box(brass,x,y,z+.081,.045,.005,.003)
    }
  })
  item('mail','蓝信箱 · 红旗朝上',({box,cone})=>{
    box(oak,0,.55,0,.118,1.1,.123)
    box(blue,0,1.178,0,.413,.311,.43)
    cone(blue,0,1.34,0,.206,.206,.436,16,0,0,90)
    box(cream,0,1.232,.22,.326,.154,.019)
    box(ink,0,1.242,.234,.238,.035,.018)
    box(brass,.218,1.411,0,.026,.47,.036)
    box(red,.219,1.611,.08,.029,.115,.19)
  })
  item('flue','红砖烟囱与陶罐烟道',({box,cone})=>{
    box('#b55b40',0,1,0,.594,2,.6)
    for(let i=0;i<8;i++)box('#873d27',0,.63+.17*i,0,.602,.029,.61)
    box(cream,0,2,0,.751,.162,.752)
    for(const x of [-.176,.176]){
      cone(red,x,2.252,0,.151,.113,.37)
      cone(oak,x,2.42,0,.139,.14,.091)
      cone(ink,x,2.47,0,.10,.1,.008)
    }
  })
  for(const [id,c,name] of [['awning',red,'珊瑚红'],['shade',blue,'海松蓝']])
    item(id,name+'条纹雨棚',({box,beam,ball})=>{
      for(let j=-4;j<=4;j++){
        const color=j%2?cream:c
        box(color,.218*j,.47,0,.218,.055,1.08,0,0,24)
        box(color,.218*j,.183,.486,.218,.171,.045)
        ball(color,.218*j,.102,.486,.109,.095,.023)
      }
      for(const j of [-.924,.924])beam(oak,[j,.021,-.47],[j,.22,.45],.027)
    })
  item('flowerbox','船板窗盒 · 天竺葵',({box,ball,cone})=>{
    box(oak,0,.14,0,1.55,.28,.32)
    box(honey,0,.251,0,1.61,.056,.361)
    box(ink,0,.282,0,1.5,.015,.29)
    for(const s of [-1,1])box(blue,s*.54,.14,0,.071,.29,.34)
    for(let i=0;i<35;i++){
      const x=rand()*1.45-.725,z=rand()*.281-.14
      ball(i%2?'#658733':pine,x,.328,z,.133,.086,.079,rand()*180)
      const y=.39+rand()*.09
      cone(pine,x,.382,z,.009,.007,.16,5)
      for(let j=0;j<5;j++)ball([red,'#ff5c4e','#ffb423',cream][i%4],
        x+.042*Math.sin(tau*j/5),y+.042*Math.cos(tau*j/5),z+.011,.033,.037,.035)
      ball(brass,x,y,z+.018,.027)
    }
  })
  item('buoy','救生圈与缆绳',({ring,box})=>{
    ring(cream,0,0,0,.35,.014,0)
    ring(red,0,0,0,.258,.079,0)
    for(let i=0;i<4;i++){
      ring(cream,0,0,0,.258,.082,0,0,29,i*90-14)
      box(cream,.328*Math.cos(i*tau/4),.328*Math.sin(i*tau/4),0,.046,.046,.04)
    }
  })
  item('flags','麻绳三角旗',({beam,cone,add})=>{
    const at=i=>[i*.4,.012*i*i,0]
    for(let i=-7;i<7;i++){
      beam('#765128',at(i),at(i+1),.012)
      const shape=new T.Shape()
      shape.moveTo(i*.4+.016,at(i)[1])
      shape.lineTo(i*.4+.38,at(i+1)[1])
      shape.lineTo(i*.4+.157,at(i+.5)[1]-.493)
      add(new T.ExtrudeGeometry(shape,{depth:.012,bevelEnabled:false}),[red,brass,blue,cream][(i+8)%4])
    }
  })
  item('mooring','缆桩',({cone,ring})=>{
    cone(oak,0,.82,0,.155,.139,1.64,12)
    cone(cream,0,1.62,0,.152,.151,.133,12)
    for(let i=0;i<4;i++)ring('#efa95c',0,1.27+i*.06,0,.151,.032)
    ring('#32232b',0,.953,0,.152,.026)
  })
  item('lampPost','松绿船灯',({cone,ring})=>{
    cone(dark,0,.21,0,.17,.088,.42)
    cone(pine,0,1.4,0,.073,.056,2.16)
    for(const y of [.41,2.34])ring(brass,0,y,0,.083,.024)
    cone(dark,0,2.45,0,.092,.232,.11,6)
    cone('#ffd388',0,2.685,0,.165,.22,.38,6)
    for(let i=0;i<6;i++)cone(dark,.19*Math.sin(i*tau/6),2.68,.19*Math.cos(i*tau/6),.019,.019,.398,6)
    cone(pine,0,2.97,0,.329,.04,.242,6)
    cone(brass,0,3.12,0,.053,.016,.145)
  })
  item('beacon','引航塔 · 环廊和彩釉顶',({cone,box,ring,ball})=>{
    cone('#777769',0,.41,0,2.35,2.11,.82,32)
    for(let j=0;j<5;j++)cone(j%2?red:cream,0,1.62+1.6*j,0,1.88-.12*j,1.76-.12*j,1.6,32)
    box(blue,0,1.94,1.787,1.041,2.17,.23)
    box(cream,0,3.13,1.86,1.48,.159,.51)
    for(let j=0;j<3;j++)for(let i=0;i<4;i++){
      const r=1.619-.127*j
      box(dark,r*Math.sin(i*tau/4),4.56+1.63*j,r*Math.cos(i*tau/4),.42,.709,.177,0,i*90)
    }
    cone(dark,0,8.97,0,1.436,1.966,.306,32)
    for(let j=0;j<18;j++)cone(dark,1.818*Math.sin(j*tau/18),9.57,1.818*Math.cos(j*tau/18),.033,.033,.942)
    for(const y of [9.48,10.02])ring(dark,0,y,0,1.818,.034)
    cone('#ffc861',0,10.1,0,1.096,1.096,2.01,12)
    for(let j=0;j<12;j++)cone(blue,1.1*Math.sin(j*tau/12),10.12,1.1*Math.cos(j*tau/12),.056,.056,2.13)
    cone(red,0,11.72,0,1.497,.106,1.33,24)
    cone(dark,0,12.77,0,.068,.04,1.01)
    ball(brass,0,13.29,0,.146)
  })
  return list
}
