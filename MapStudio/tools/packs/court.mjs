// Limestone masonry and glazed ceramic inlay. Local front +Z, units m.
const stone='brickwork:#fff1d4',ivory='plaster:#fff7e7',rim='tile:#fff4d9',shadow='ashlar:#dca87b'
const sea='#13797b',blue='#1d4564',amber='#daa352',cream='#fff0ca',ochre='#b74728'
const tau=Math.PI*2
const signs=[-1,1]
function cap(p,x,y,w,d){
  p.box(shadow,x,y+.055,0,w,.11,d)
  p.box(rim,x,y+.15,0,w+.052,.08,d+.055,0,0,0,.009)
  p.box(sea,x,y+.205,0,w+.018,.03,d+.025)
}
function band(p,y,w=3){
  p.box(blue,0,y,0,w,.18,.322)
  for(const s of signs)for(let i=0;i<Math.floor(w/.2);i++)
    p.box(i%2?cream:amber,-w/2+.1+i*.2,y,s*.165,.095,.095,.018,0,0,Math.PI/4)
}
function arch(p,x,y,r,t,n,d){
  const point=(a,R)=>[x+Math.cos(a)*R,y+Math.sin(a)*R]
  for(let i=0;i<n;i++){
    const a=i*Math.PI/n,b=(i+1)*Math.PI/n
    const keystone=i===(n-1)/2
    const R=r+t+(keystone?.065:0)
    p.prism(keystone?rim:i%2?stone:shadow,[point(a,r),point(a,R),point(b,R),point(b,r)],0,d+(keystone?.066:i%2?.022:0))
    for(const s of signs){
      const mid=(a+b)/2
      const [cx,cy]=point(mid,r+.48*t)
      p.box(i%2?sea:amber,cx,cy,s*(d/2+.015),t*.44,t*.44,.04,0,0,mid+Math.PI/4)
    }
  }
}
function pier(p,x,w,h,d){
  p.box(stone,x,h/2,0,w-.09,h-.2,d-.036)
  cap(p,x,0,w-.052,d)
  cap(p,x,h-.22,w-.052,d)
  for(const s of signs)p.box(sea,x,h/2,s*(d/2-.015),.045,h-.48,.024)
}
function column(p,x,h,r){
  const cyl=(m,y,end,r1,r2=r1)=>p.rod(m,[x,y,0],[x,end,0],r1,24,r2)
  cyl(rim,0,.15,r*1.46)
  cyl(shadow,.15,.28,r*1.32,r)
  cyl(stone,.28,h-.35,r,r*.88)
  for(let i=0;i<12;i++){
    const dx=r*.935*Math.sin(i*tau/12),dz=r*.935*Math.cos(i*tau/12)
    p.rod(rim,[x+dx,.3,dz],[x+dx*.89,h-.39,dz*.89],r*.133,8)
  }
  cyl(sea,.28,.34,r*1.1)
  cyl(sea,h-.41,h-.34,r)
  cyl(rim,h-.34,h-.115,r*.96,r*1.39)
  p.box(shadow,x,h-.06,0,r*2.85,.12,r*2.85,0,0,0,.013)
}
export function court(part){
  part('arc','日轮石拱门',['门洞','通行','archway'],p=>{
    for(const s of signs)pier(p,s*1.23,.54,1.65,.45)
    arch(p,0,1.65,.96,.31,17,.4)
    for(const s of signs){
      const pts=[[s*1.5,1.65],[s*1.5,3],[0,3]]
      for(let i=0;i<=16;i++){
        const a=Math.PI/2*(1-i/16)
        pts.push([s*1.245*Math.cos(a),1.65+1.245*Math.sin(a)])
      }
      p.prism(ivory,pts,0,.26)
    }
    p.box(stone,0,2.956,0,3,.088,.315)
  },{portal:[1.44,2.24],seam:'x'})
  part('wall','菱纹灰泥墙',['实墙','墙段','wall'],p=>{
    p.box(ivory,0,1.5,0,3,3,.25)
    cap(p,0,0,2.948,.292)
    for(const s of signs){
      for(let i=0;i<6;i++)p.box(stone,-1.25+i*.5,.48,s*.132,.493,.49,.032)
      for(let i=0;i<3;i++)p.box(rim,i-1,1.78,s*.131,.89,1.32,.018,0,0,0,.008)
      for(let i=0;i<3;i++)p.box(sea,i-1,1.78,s*.15,.55,.55,.04,0,0,Math.PI/4)
      for(let i=0;i<3;i++)p.box(cream,i-1,1.78,s*.174,.28,.28,.018,0,0,Math.PI/4)
    }
    band(p,.85)
    band(p,2.72)
    p.box(stone,0,2.921,0,3,.158,.35,0,0,0,.01)
  },{seam:'x'})
  part('twin','双拱花窗',['通风','窗','bifora window'],p=>{
    p.box(stone,0,.4,0,3,.8,.32)
    band(p,.6)
    p.box(rim,0,.825,0,3,.05,.456)
    for(const s of signs){
      p.box(ivory,s*1.34,1.85,0,.32,2.3,.3)
      arch(p,s*.64,1.98,.54,.18,11,.34)
      for(let i=-2;i<=2;i++){
        p.rod(sea,[s*.64+i*.17,.83,0],[s*.64+i*.17,1.98,0],.017)
        p.box(amber,s*.64+i*.17,1.37,0,.083,.083,.06,0,0,Math.PI/4)
      }
    }
    p.box(rim,0,1.415,0,.22,1.13,.36)
    p.box(shadow,0,2.852,0,3,.296,.31)
    p.box(sea,0,2.935,0,3,.046,.337)
  },{seam:'x'})
  part('corner','交错砌转角',['折墙','corner'],p=>{
    for(let i=0;i<10;i++){
      const y=.15+.3*i,a=i%2===0
      p.box(a?stone:shadow,a?0:-.176,y,.57,a?1.5:1.148,.3,.36)
      p.box(a?shadow:stone,.57,y,a?-.18:0,.36,.3,a?1.14:1.5)
      for(const s of [0,1])p.box(a?sea:amber,.57+s*.184,y,.754-s*.184,.09,.09,.022,0,s*Math.PI/2,Math.PI/4)
    }
  })
  part('column','莲瓣槽柱',['立柱','column'],p=>column(p,0,3,.226))
  part('floor','罗盘嵌花地坪',['地砖','平台','mosaic floor'],p=>{
    p.box(stone,0,.078,0,3,.156,3)
    p.box(rim,0,.165,0,3,.018,3)
    for(let i=0;i<4;i++){
      const s=i<2?1:-1,t=i%2
      p.box(blue,t?s*1.365:0,.174,t?0:s*1.365,t?.118:2.61,.012,t?2.85:.118)
    }
    for(let i=0;i<16;i++){
      const a=i*tau/16
      p.box(i%2?sea:blue,.74*Math.sin(a),.175,.74*Math.cos(a),.132,.01,i%2?.48:.83,0,a)
      p.box(amber,.325*Math.sin(a),.175,.325*Math.cos(a),.068,.01,.157,0,a)
    }
    p.rod(ochre,[0,.171,0],[0,.18,0],.194,16)
  },{seam:'xz',walk:[[0,.18,0],[1,.174,1]]})
  part('stair','扇边阔阶',['踏步','台阶','stairs'],p=>{
    for(let i=0;i<4;i++){
      const h=.18*(i+1),z=.51-i*.34
      p.box(stone,0,(h-.05)/2,z,3,h-.05,.34)
      p.box(rim,0,h-.025,z,3,.05,.34,0,0,0,.01)
      p.box(sea,0,h-.105,z+.17,2.96,.04,.01)
    }
  },{seam:'x',walk:Array.from({length:4},(_,i)=>[0,(i+1)*.18,.5075-i*.34])})
  part('rail','水滴石栏',['栏杆','balustrade'],p=>{
    p.box(stone,0,.09,0,3,.18,.32)
    for(let i=0;i<9;i++){
      const x=(i-4)*.333
      p.rod(rim,[x,.18,0],[x,.49,0],.068,12,.123)
      p.rod(rim,[x,.49,0],[x,.81,0],.123,12,.044)
      p.rod(sea,[x,.66,0],[x,.7,0],.091,12)
    }
    p.box(shadow,0,.84,0,3,.09,.282)
    p.box(rim,0,.946,0,3,.122,.322,0,0,0,.017)
  },{seam:'x'})
  part('awning','赭白遮阳篷',['布料','遮雨','awning'],p=>{
    for(let i=0;i<12;i++){
      const x=-1.375+i*.25,c=i%2?ochre:cream
      p.box(c,x,.406,0,.25,.028,1.52,.32)
      const edge=[[x-.125,.19],[x+.125,.19]]
      for(let k=0;k<=8;k++)edge.push([x+.125*Math.cos(Math.PI*k/8),.12-.12*Math.sin(Math.PI*k/8)])
      p.prism(c,edge,.718,.028)
    }
    for(const s of signs)p.beam(shadow,[s*1.35,.59,-.69],[s*1.35,.122,.703],.06,.079)
    p.box(stone,0,.63,-.717,3,.12,.113)
  },{seam:'x'})
  part('basin','八角涌泉池',['喷泉','水池','fountain'],p=>{
    p.rod(shadow,[0,0,0],[0,.25,0],1.22,8)
    p.rod(sea,[0,.25,0],[0,.324,0],1.14,8)
    for(let i=0;i<8;i++){
      const a=i*tau/8+Math.PI/8
      p.box(rim,1.06*Math.sin(a),.324,1.06*Math.cos(a),.91,.189,.176,0,a,0,.02)
    }
    p.rod(stone,[0,.31,0],[0,.86,0],.24,16,.117)
    p.rod(rim,[0,.795,0],[0,1,0],.148,24,.58)
    p.rod(sea,[0,1,0],[0,1.01,0],.52,24)
    p.rod(amber,[0,1,0],[0,1.22,0],.129,12,.037)
  })
  part('planter','卷沿陶花钵',['盆栽','绿植','succulent'],p=>{
    p.rod(shadow,[0,0,0],[0,.1,0],.28,20)
    p.rod(ochre,[0,.1,0],[0,.55,0],.208,20,.429)
    p.rod(amber,[0,.416,0],[0,.462,0],.39,20)
    p.rod(stone,[0,.55,0],[0,.626,0],.48,20)
    p.rod('#533025',[0,.626,0],[0,.632,0],.411,20)
    for(let i=0;i<35;i++){
      const a=i*2.4,r=.62-.014*i
      p.rod(['#276454','#548452','#95a84d'][i%3],[0,.61,0],[r*Math.sin(a),.78+i*.022,r*Math.cos(a)],.109,5,.006)
    }
  })
  part('obelisk','刻度日晷碑',['地标','石碑','obelisk'],p=>{
    for(let i=0;i<3;i++)p.box(i===1?shadow:rim,0,.077+i*.154,0,1.1-i*.17,.154,1.1-i*.17,0,0,0,.018)
    p.rod(stone,[0,.462,0],[0,2.46,0],.418,4,.26)
    p.rod(amber,[0,2.46,0],[0,2.87,0],.26,4,.006)
    for(let i=0;i<4;i++)for(let k=0;k<9;k++){
      const a=i*Math.PI/2+Math.PI/4,r=.293-k*.0112
      p.box(k===8?amber:sea,Math.sin(a)*r,.609+k*.199,Math.cos(a)*r,k%2?.153:.092,.041,.03,0,a)
    }
  })
}
