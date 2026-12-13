import {compile} from '../../sdk/compiler.js'
import type {World,XYZ} from '../../sdk/model.js'
import {port,type Graph,type Station} from './flow.js'
import {templates} from './content.js'
const X=(x:number)=>x*20+560,Z=(z:number)=>z*20+315
export const point=(p:XYZ)=>X(p[0])+','+Z(p[2])
const bg=document.querySelector<HTMLCanvasElement>('#map')!
export const ink=document.querySelector<SVGSVGElement>('#ink')!
export const cursor=(e:PointerEvent)=>{
  const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(ink.getScreenCTM()!.inverse())
  return [Math.round((p.x-560)/10)/2,Math.round((p.y-315)/10)/2]
}
let last:World
export function drawGround(w:World,ids:Set<string>){
  if(w===last)return
  last=w
  const c=bg.getContext('2d')!,site=compile(w)
  const data=c.createImageData(560,315)
  for(let i=0;i<560*315;i++){
    const x=(i%560-280)/10,z=(Math.floor(i/560)-157.5)/10
    const {y,paint}=site.ground.sample([x,z])
    const v=y*4+(paint?11:0)+(Math.abs(y*2-Math.round(y*2))<.06&&Math.abs(y)>.01?4:0)
    data.data.set([20+v,37+v,43+v,255],i*4)
  }
  c.putImageData(data,0,0)
  for(const r of site.ground.roads.values()){
    c.beginPath()
    r.curve.points.forEach(([x,z],i)=>i?c.lineTo(X(x)/2,Z(z)/2):c.moveTo(X(x)/2,Z(z)/2))
    c.lineWidth=r.width*10;c.strokeStyle='#64716c77';c.stroke()
  }
  c.fillStyle='#0d1a1fcc'
  for(const ob of site.obstacles)if(!ids.has(ob.id)){
    c.save();c.translate(X(ob.center[0])/2,Z(ob.center[1])/2);c.rotate(-ob.yaw*Math.PI/180)
    if(ob.round){c.beginPath();c.arc(0,0,ob.half[0]*10,0,Math.PI*2);c.fill()}
    else c.fillRect(-ob.half[0]*10,-ob.half[1]*10,ob.half[0]*20,ob.half[1]*20)
    c.restore()
  }
}
function hall(s:Station,guide=false){
  const p=port(s),x=X(s.at[0]),z=Z(s.at[2]),w=s.width*20,d=s.depth*20
  const out=s.port.role==='out',c=out?'#ed9668':'#70dac7',title=out?'① 出货':'② 收货'
  return `<g transform="translate(${x},${z})"><rect transform="rotate(${-s.yaw})" x="${-w/2}" y="${-d/2}" width="${w}" height="${d}" rx="6" stroke="${c}" stroke-width="2" fill="${guide?'none':out?'#713f31':'#185651'}" ${guide?'stroke-dasharray="6 7"':''}/>
    <g text-anchor="middle" fill="${c}"><text y="-13" font-size="19" font-weight="bold">${guide?'建议位置':title}</text><text y="19" font-size="15">${guide?'X '+s.at[0]+'   Z '+s.at[2]:'带高 '+p[1].toFixed(1)+' m'}</text></g></g>
    ${guide?'':`<circle cx="${X(p[0])}" cy="${Z(p[2])}" fill="#10242b" stroke="${c}" r="16" stroke-width="4"/><text x="${X(p[0])}" y="${Z(p[2])+6}" fill="#fff" font-size="19" text-anchor="middle">➜</text>`}`
}
export function draw(g:Graph,guide=-1,drag?:XYZ){
  let s=`<defs><pattern id="g1" width="20" height="20" patternUnits="userSpaceOnUse" y="15"><path d="M0 20V0H20" fill="none" stroke="#8fbbb82e"/></pattern>
  <pattern id="g5" width="100" height="100" x="60" y="15" patternUnits="userSpaceOnUse"><path d="M0 100V0H100" fill="none" stroke="#8fbbb83e" stroke-width="2"/></pattern></defs>
  <rect width="1120" height="630" fill="url(#g1)"/><rect width="1120" height="630" fill="url(#g5)"/>
  <path d="M560 0V630 M0 315H1120" stroke="#a9c8cd40"/>`
  if(guide>=0)s+=hall(templates[guide],true)
  if(drag)s+=`<polyline points="${point(port(g.stations.find(a=>a.port.role==='out')!))} ${point(drag)}" stroke="#f0c663" stroke-width="7" stroke-dasharray="10 7"/>`
  for(const l of g.links){
    const pts=[port(g.stations.find(s=>s.id===l.from)!),...l.via,port(g.stations.find(s=>s.id===l.to)!)]
    const line=pts.map(point).join(' ')
    for(const [stroke,width] of [['#f9c05e',44],['#182731',36],['#c99d57',2]])s+=`<polyline points="${line}" stroke="${stroke}" stroke-width="${width}" fill="none"/>`
    for(const p of l.via)s+=`<circle cx="${X(p[0])}" cy="${Z(p[2])}" r="24" fill="#23343d" stroke="#f5b957" stroke-width="4" stroke-dasharray="6 4"/>`
    for(let i=1;i<pts.length;i++){
      const a=pts[i-1],b=pts[i],x=X((a[0]+b[0])/2),z=Z((a[2]+b[2])/2)
      s+=`<g transform="translate(${x},${z})"><circle r="17" fill="#384643"/><text y="7" font-size="22" text-anchor="middle" fill="#f9cc71">${i===2?'↔':b[0]>a[0]?'→':'←'}</text></g>`
    }
  }
  ink.innerHTML=s+g.stations.map(st=>hall(st)).join('')
}
