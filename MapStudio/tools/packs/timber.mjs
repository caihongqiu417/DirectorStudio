import { BoxGeometry } from 'three'

// 水榭。开间三米，正面 +Z。墙两面都做压条，门中间留空至地坪。
const walnut = 'wood:#b07356', cedar = 'wood:#ffc990', pine = 'wood:#fff4dd'
const lacquer = 'vermillion:#ff7962', ink = 'board:#726263', paper = 'plaster:#fff7dc'
const blue = '#15525a', teal = '#258188', gold = '#e9ac50', flax = '#ffdfaa'
const tile = 'roof:#76979f', clay = '#ba4834'
const pair = [-1, 1]
// 从椽底到满铺望板的垂直距离。山花与望板共用这个落面。
const rafterHeight = .052

function frame(p) {
  p.box(walnut,0,2.83,0,3,.34,.22)
  for(const s of pair){
    p.box(cedar,s*1.42,1.33,0,.16,2.66,.18)
    p.box(ink,s*1.42,.11,0,.154,.22,.21)
    p.box(blue,0,2.8,s*.12,3,.12,.02)
    for(const y of [2.712,2.89]) p.box(gold,0,y,s*.121,3,.018,.022)
    for(let i=-4;i<=4;i++){
      const x=i*.327
      p.box(teal,x,2.8,s*.134,.084,.084,.012,0,0,Math.PI/4)
      p.box(gold,x,2.8,s*.143,.04,.04,.012,0,0,Math.PI/4)
    }
  }
}

// 由一个可转向的阶梯形斜撑收住横梁。面板正反都嵌一颗铜钉。
function bracket(p,x,y,direction,span,z=0) {
  const outline=[[0,0],[1,0],[.92,.19],[.68,.19],[.68,.35],[.5,.39],[.42,.6],[.25,.68],[.19,1],[0,1]]
  p.prism(lacquer,outline.map(([u,v])=>[x+u*span*direction,y-v*span]),z,.152)
  const cx=x+.25*span*direction,cy=y-.25*span
  p.rod(gold,[cx,cy,z-.09],[cx,cy,z+.09],span*.078,8)
}

// 裙板上的起线刻意离开木板，避免薄层共面。
function wainscot(p) {
  for(let i=0;i<10;i++)p.box(i%3?walnut:cedar,-1.206+i*.268,.38,0,.268,.76,.108)
  for(const y of [.075,.685])p.box(ink,0,y,0,2.683,.15,.142)
  for(const s of pair)p.box(gold,0,.685,s*.075,2.68,.016,.012)
}

// 一块整厚的斜板。以垂直切口收边，脊顶翻转对接不露缝。
function roofBoard(p,material,x,w,base,h){
  const g=new BoxGeometry(w,h,3)
  const a=g.attributes.position
  for(let i=0;i<a.count;i++)a.setY(i,a.getY(i)+base+h/2+.5-a.getZ(i)/3)
  g.computeVertexNormals()
  p.mesh(material,g.translate(x,0,0))
}

function cloth(p,x,y,z,w,h,mat){
  p.box(mat,x,y-h*.5,z,w,h,.03)
  for(const s of pair){
    p.box(flax,x,y-h+.057,z+s*.017,w-.008,.016,.006)
    p.box(blue,x,y-h*.49,z+s*.018,.17,.17,.008,0,0,Math.PI/4)
    p.box(gold,x,y-h*.49,z+s*.024,.112,.112,.008,0,0,Math.PI/4)
    p.rod(mat,[x,y-h*.49,z+s*.027],[x,y-h*.49,z+s*.032],.035,12)
  }
}

export function timber(part) {
  part('wall','夹木粉墙',['墙段','实墙','wall'],p=>{
    frame(p)
    wainscot(p)
    p.box(paper,0,1.71,0,2.68,1.9,.132)
    for(const x of [-.84,.84])p.box(walnut,x,1.71,0,.098,1.9,.176)
    p.box(cedar,0,2.49,0,2.68,.093,.19)
    for(const s of pair){
      p.box(blue,0,1.09,s*.078,2.68,.07,.028)
      p.box(cedar,0,1.036,s*.082,2.68,.036,.033)
      for(const t of pair){
        p.prism(walnut,[[.893*t,2.18],[.893*t,2.443],[1.155*t,2.443]],s*.079,.025)
        p.box(gold,.97*t,2.36,s*.096,.066,.066,.014,0,0,Math.PI/4)
      }
    }
  },{seam:'x'})

  part('window','回纹通花窗',['透空','窗墙','lattice','window'],p=>{
    frame(p)
    wainscot(p)
    for(const y of [.81,2.61])p.box(walnut,0,y,0,2.68,.1,.244)
    for(const sx of pair){
      for(let i=0;i<4;i++){
        const x=sx*(i*.335+.1675)
        for(const dx of [-.145,.145])p.box(cedar,x+dx,1.71,0,.045,1.7,.072)
        for(let j=0;j<3;j++){
          const y=1.146+j*.564
          for(const dy of [-.255,.255])p.box(cedar,x,y+dy,0,.245,.044,.064)
          for(const d of pair){
            p.box(walnut,x+d*.061,y,0,.03,.328,.056)
            p.box(walnut,x,y+d*.16,0,.15,.032,.052)
            p.box(walnut,x+d*.093,y+.076*d,0,.06,.03,.049)
          }
          p.box(blue,x,y,0,.115,.115,.086,0,0,Math.PI/4)
          p.rod(gold,[x,y,-.052],[x,y,.052],.038,8)
        }
      }
    }
    p.box(walnut,0,1.71,0,.083,1.7,.116)
  },{seam:'x'})

  part('gate','雀替敞门',['门洞','入口','gate','entrance'],p=>{
    frame(p)
    for(const s of pair){
      p.box(paper,s*1.265,1.33,0,.15,2.66,.138)
      p.box(lacquer,s*1.1,1.33,0,.18,2.66,.24)
      p.box(ink,s*1.1,.15,0,.226,.3,.282)
      for(const y of [.31,2.31])p.box(gold,s*1.1,y,0,.19,.029,.255)
      bracket(p,s*1.01,2.617,-s,.29)
    }
    p.box(cedar,0,2.64,0,2.02,.046,.192)
  },{seam:'x',portal:[1.90,2.30]})

  part('post','盘础转角柱',['柱脚','柱子','转角','corner post'],p=>{
    const drum=(mat,y,h,a,b=a,n=12)=>p.rod(mat,[0,y,0],[0,y+h,0],a,n,b)
    p.box('ashlar:#ddcfb8',0,.068,0,.46,.136,.46,0,0,0,.02)
    drum(ink,.136,.08,.224,.178)
    drum(cedar,.216,.116,.178,.191)
    drum(lacquer,.332,2.312,.15,.131,20)
    for(const y of [.342,.397,2.521,2.591])drum(gold,y,.023,y<1?.156:.141,y<1?.156:.141,20)
    drum(blue,2.644,.14,.166,.225)
    p.box(cedar,0,2.82,0,.45,.072,.384)
    p.box(walnut,0,2.928,0,.39,.144,.455)
  })

  part('beam','彩梁托檐',['梁','挑梁','lintel','beam'],p=>{
    p.box(walnut,0,.33,0,3,.18,.194)
    p.box(blue,0,.448,0,3,.024,.27)
    for(let i=-4;i<=4;i++){
      p.box(lacquer,i*.335,.387,0,.133,.098,.5)
      for(const s of pair)p.box(flax,i*.335,.387,s*.252,.079,.058,.008)
    }
    for(const s of pair){
      p.box(cedar,s*1.22,.165,0,.144,.15,.27)
      p.box(blue,s*1.22,.045,0,.223,.09,.322)
      bracket(p,s*1.145,.24,-s,.236)
      p.box(gold,0,.281,s*.1,3,.025,.013)
    }
  },{seam:'x'})

  part('roof','青筒瓦坡面',['屋面','瓦片','坡顶','roof'],p=>{
    roofBoard(p,walnut,0,3,rafterHeight,.076)
    roofBoard(p,tile,0,3,.128,.053)
    for(let i=0;i<16;i++){
      const x=(i-7.5)*.1875
      if(i%2===0)roofBoard(p,cedar,x,.087,0,rafterHeight)
      p.rod(blue,[x,.174,1.477],[x,1.158,-1.477],.053,12)
      p.rod(tile,[x,.172,1.452],[x,.172,1.493],.062,12)
      p.rod(teal,[x,.172,1.493],[x,.172,1.5],.037,8)
    }
    p.box(ink,0,.06,1.464,3,.067,.072)
  },{seam:'x'})

  part('gable','人字山花',['山墙','封檐','gable'],p=>{
    p.prism(paper,[[-3,0],[3,0],[0,1]],0,.122)
    for(const s of pair){
      p.prism(walnut,[[0,1],[3*s,0],[3*s,rafterHeight],[0,1+rafterHeight]],0,.174)
    }
    for(let i=-4;i<=4;i++){
      const x=i*.56,h=.98-Math.abs(x)/3
      p.box(cedar,x,h/2,0,.089,h,.152)
    }
    for(const s of pair){
      p.prism(walnut,[[0,1],[3*s,0],[2.625*s,0],[0,.875]],0,.185)
      p.box(blue,0,.06,s*.09,5.28,.12,.02)
      p.box(gold,0,.062,s*.102,5.2,.022,.008)
    }
  })

  part('deck','排钉木栈板',['地板','栈道','deck','floor'],p=>{
    for(const z of [-1.41,0,1.41])p.box(walnut,0,.055,z,3,.11,.18)
    for(let i=0;i<15;i++){
      const x=(i-7)*.2,w=i===0||i===14?.2:.196
      p.box(i%4===0?cedar:pine,x,.145,0,w,.07,2.994)
      for(const s of pair)p.rod(ink,[x,.145,s*1.489],[x,.145,s*1.5],.015,8)
    }
  },{seam:'xz',walk:[[0,.18,0],[-1.2,.18,1.2],[1.2,.18,-1.2]]})

  part('rail','菱格美人靠栏',['栏杆','护栏','rail'],p=>{
    for(const x of [-1.42,0,1.42]){
      p.box(walnut,x,.44,0,.136,.88,.148)
      p.box(ink,x,.078,0,.152,.156,.169)
      p.box(gold,x,.816,0,.142,.032,.162)
    }
    p.box(lacquer,0,.908,0,3,.056,.182)
    p.box(cedar,0,.968,0,3,.064,.2,0,0,0,.01)
    for(const y of [.203,.789])p.box(blue,0,y,0,3,.09,.131)
    for(const s of pair)for(const c of [.39,1.03]){
      for(const dx of pair)for(const dy of pair){
        p.beam(walnut,[s*c+dx*.29,.496,0],[s*c,.496+dy*.251,0],.047,.064)
      }
      p.box(gold,c*s,.49,0,.121,.121,.076,0,0,Math.PI/4)
      p.box(cedar,c*s,.495,.01,.039,.497,.051)
    }
  },{seam:'x'})

  part('stall','斜篷茶摊',['茶具','摊位','吧台','tea stall'],p=>{
    for(const s of pair){
      p.box(walnut,s*1.104,1.204,-.416,.118,2.408,.135)
      p.beam(cedar,[s*1.104,1.692,-.416],[s*1.104,2.132,.494],.086,.086)
      p.box(walnut,s*1.104,.404,.316,.12,.808,.131)
      for(const y of [.145,.735])p.box(cedar,s*1.104,y,0,.085,.112,.83)
    }
    p.box(walnut,0,2.407,-.415,2.47,.094,.139)
    p.box(blue,0,.45,.34,2.109,.712,.083)
    for(let i=-6;i<=6;i++)p.box(cedar,i*.156,.45,.389,.044,.688,.024)
    p.box(pine,0,.862,-.012,2.476,.108,1.01,0,0,0,.014)
    p.box(walnut,0,.119,0,2.18,.07,.68)
    for(let i=-4;i<=4;i++){
      const x=i*.289, fabric=i%2?flax:clay
      p.box(fabric,x,2.289,0,.289,.066,1.347,.314)
      p.prism(fabric,[[x-.144,2.079],[x-.144,1.967],[x-.092,1.91],[x+.092,1.91],[x+.144,1.967],[x+.144,2.079]],.624,.035)
    }
    for(const x of [-.822,-.57,-.318]){
      p.rod(blue,[x,.916,.205],[x,1.03,.205],.048,16,.095)
      p.rod(flax,[x,1.03,.205],[x,1.041,.205],.096,16)
      p.rod(walnut,[x,1.041,.205],[x,1.043,.205],.08,16)
    }
    for(const x of [.353,.782]){
      p.rod(lacquer,[x,.916,-.17],[x,1.231,-.17],.144,12)
      p.rod(gold,[x,1.231,-.17],[x,1.268,-.17],.154,12)
      p.rod(walnut,[x,1.268,-.17],[x,1.313,-.17],.058,12)
      p.box(flax,x,1.08,-.024,.116,.116,.036,0,0,Math.PI/4)
    }
  })

  part('curtain','五幅染帘',['布料','暖帘','门帘','curtain'],p=>{
    p.rod(cedar,[-.94,.622,0],[.94,.622,0],.024,12)
    for(let i=-2;i<=2;i++){
      const x=i*.351
      cloth(p,x,.588,0,.339,i%2?.55:.588,blue)
      for(const s of pair)p.box(teal,x+s*.114,.611,0,.06,.077,.058)
    }
  })

  part('lantern','绢面流苏灯',['灯笼','悬挂','lantern'],p=>{
    const rings=[[.23,.137],[.292,.202],[.376,.242],[.545,.242],[.632,.202],[.698,.137]]
    for(let i=1;i<rings.length;i++){
      const [y1,r1]=rings[i-1],[y2,r2]=rings[i]
      p.rod(flax,[0,y1,0],[0,y2,0],r1,16,r2)
      for(let j=0;j<16;j++){
        const c=Math.cos(j*Math.PI/8),s=Math.sin(j*Math.PI/8)
        p.rod(clay,[c*r1,y1,s*r1],[c*r2,y2,s*r2],.008,6)
      }
    }
    for(const y of [.174,.698]){
      p.rod(walnut,[0,y,0],[0,y+.056,0],.158,16)
      p.rod(gold,[0,y+.021,0],[0,y+.035,0],.163,16)
    }
    p.rod(walnut,[0,.754,0],[0,.95,0],.014,10)
    p.rod(gold,[0,.134,0],[0,.174,0],.04,8)
    p.rod(clay,[0,0,0],[0,.134,0],.055,12,.022)
  })
}
