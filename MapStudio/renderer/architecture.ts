import { clamp, deg, hash, lerp, rng } from '../sdk/geometry.js'
import type { Building, XYZ } from '../sdk/model.js'
import { opening, isDoor, plinth, entrySlabs } from '../sdk/structure.js'
import { Batch, Palette, type PBR } from './kit.js'
import {portalWall,roofVents} from './portal.js'
import type {Aperture} from './facade-light.js'

/** A facade is a sequence of bays. The four facades use the same construction
 * rules, with a wider opening at the entry. Window recesses, post feet and
 * overhangs have actual depth so they survive a reverse angle. */
export function building(b:Building,pal:Palette,name:string,seed:string,emit?:(source:Aperture)=>void) {
  const batch=new Batch(), r=rng(hash(seed)), night=pal.world.sky.hour
  const warm=Math.max(0,Math.min(1,Math.abs(night-12)/6))
  const light=b.glow*(.07+warm**4*.72)
  const timber=b.frame==='timber', arch=b.frame==='arch', ruin=b.frame==='ruin'
  const open=b.frame==='colonnade'||ruin, glass=b.frame==='glass', sweep=b.roof==='swept'
  const mat=(...args:Parameters<Palette['finish']>)=>pal.finish(...args)
  const wall=mat(b.wall),trim=mat(b.trim,timber?'#f0c7ac':'#e5e4df'), stone=mat('ashlar','#d3cdc1'),
    slate=mat('stone','#c1bcaa'), tiles=mat(b.tiles), bronze=mat('bronze'),door=mat('board','#8b6753'),
    pane=mat('glass','#96afc1'), lit=mat('glass','#ffc480',light), glow=mat('canvas','#ffb967',light*2.8+.31*b.glow),
    ink=mat(b.trim,timber?'#936754':'#848580'), red=mat('canvas','#bb492d')
  const level=b.floorHeight,base=plinth, portal=opening(b)
  const post=clamp(b.width*.028,.12,.26)
  const mass=(m:PBR,x:number,y:number,z:number,w:number,h:number,d:number,shade=1)=>
    batch.box(m,[x,y,z],[w,h,d],0,shade)
  const foot=b.porch
  mass(slate,0,-.36,0,b.width+.36+foot*2,1.16,b.depth+.36+foot*2,.71)
  for(const s of entrySlabs(b))
    mass(stone,0,s.top-s.height/2,s.z,s.width,s.height,s.depth,s.z===0?1:.84)

  let w=b.width,d=b.depth
  for(let floor=0;floor<b.floors;floor++){
    const y=base+floor*level,top=y+level, final=floor===b.floors-1
    const previousW=w,previousD=d
    if(floor){
      const factor=1-b.stepped*floor/b.floors
      w=b.width*factor; d=b.depth*factor
      mass(trim,0,y,0,previousW+.34,.24,previousD+.34)
      if(sweep&&b.stepped>.05&&b.frame!=='portal')roof(previousW,previousD,y-.57,.65,false)
    }
    for(let side=0;side<4;side++){
      const angle=90*side,co=Math.cos(angle*deg),si=Math.sin(angle*deg)
      const span=side%2?d:w, fixed=(side%2?w:d)*.5
      const point=(u:number,h:number,v:number):XYZ=>[co*u+si*(fixed+v),y+h,co*(fixed+v)-si*u]
      const shine=(m:PBR,center:XYZ,area:number)=>{
        if(m.emissiveIntensity>0&&area>0)emit?.({center,normal:[si,0,co],area,intensity:m.emissiveIntensity,color:m.emissive})
      }
      const box=(m:PBR,x:number,z0:number,out:number,l:number,h:number,thick:number,shade=1)=>{
        batch.box(m,point(x,z0,out),[l,h,thick],angle,shade)
        // The luminous aperture projects out of the facade, even when the
        // window pane is recessed behind its sill.
        if(m.emissiveIntensity>0)shine(m,point(x,z0,Math.max(0,out+thick/2)),l*h)
      }
      if(b.frame==='portal'){
        portalWall(b,pal,box,span,side,floor,light)
        continue
      }
      const beam=(m:PBR,a:number,h:number,c:number,k:number,out:number,s:number)=>
        batch.beam(m,point(a,h,out),point(c,k,out),s,s*.95)
      const bays=Math.max(1,Math.min(24,Math.round(span/(glass?1.85:2.35))))
      const doorSide=isDoor(b,side,floor)
      const entrance=doorSide&&b.entry!=='closed'
      const count=doorSide?portal.count:bays
      const width=span/count
      const h=level-.15,rail=level-.32
      const detailed=b.detail>.29&&floor<9
      const high=b.detail>.55&&floor<5
      if(!ruin) {
        box(trim,0,level-.12,0,span+post,.26,.28,.72)
        if(!glass)box(ink,0,level-.34,.045,span+.28,.09,.23,.68)
        const railAt=(m:PBR,y:number,v:number,h:number,d:number,shade=1)=>{
          if(!entrance){box(m,0,y,v,span,h,d,shade);return}
          const wing=(span-portal.width)/2
          for(const sign of [-1,1])box(m,sign*(span-wing)/2,y,v,wing,h,d,shade)
        }
        if(!open)railAt(stone,.18,0,.32,.26,.68)
        if(timber&&high)railAt(trim,.47,.12,.1,.12)
      }
      for(let i=0;i<=count;i++){
        const x=-span*.5+i*width
        const entry=i===Math.floor(count/2)&&doorSide
        const solidHeight=ruin?level*(.18+r()*.92):level
        if(i!==count){
          const px=foot>.62&&open?foot:0
          if(arch||open){
            const [cx,cy,cz]=point(x,0,px)
            const diameter=Math.min(.38,width*.22)
            batch.cylinder(trim,[cx,cy,cz],diameter*.56,solidHeight,12,diameter*.45)
            box(stone,x,.13,px,diameter+.25,.26,diameter+.25)
            box(stone,x,.32,px,diameter+.11,.14,diameter+.11)
            if(!ruin) {
              box(trim,x,h-.1,px,diameter+.16,.22,diameter+.16)
              box(stone,x,h-.24,px,diameter+.12,.1,diameter+.12)
            }
          }else{
            box(trim,x,h*.5,.05,glass?.082:post,h,.22,.89)
            if(!glass)box(stone,x,.15,.045,post+.12,.34,post+.13)
            if(timber&&detailed){
              box(trim,x,rail-.17,.13,post+.14,.16,.35,.7)
              box(trim,x,rail-.02,.24,post+.36,.13,.33,.82)
              if(sweep)box(trim,x,level+.025,.33,post+.025,.18,.94,.82)
            }
          }
        }
        if(i===count)break
        const cx=x+width*.5
        if(ruin){
          const H=solidHeight*(.32+r()*.51)
          box(wall,cx,H/2,0,width,H,.46)
          for(let j=0;j<3;j++)if(r()<.6)box(stone,x+width*(j+.5)/3,H+.12,0,width/3-.025,.24,.43)
          continue
        }
        if(arch){
          const radius=width*.43
          const start=level-.3-radius
          for(let k=0;k<11;k++){
            const a=Math.PI*k/11,c=Math.PI*(k+1)/11
            beam(stone,cx+Math.cos(a)*radius,start+Math.sin(a)*radius,cx+Math.cos(c)*radius,start+Math.sin(c)*radius,.14,.23)
          }
        }
        if(open){
          if(floor&&detailed){
            for(let k=1;k<7;k++)box(trim,x+k*width/7,.49,.02,.057,.86,.064)
            box(trim,cx,.96,.02,width,.09,.125)
          }
          continue
        }
        const hasWindow=entry||glass||r()>.14
        if(!hasWindow) {
          box(wall,cx,h*.5,-.094,width,h,.16,.85)
          if(timber&&detailed) {
            beam(trim,x+.07,.55,x+width-.07,rail-.08,.03,.11)
            beam(trim,x+.07,rail-.08,x+width-.07,.55,.03,.11)
          }
          continue
        }
        const opening=entry?portal.width:width*(glass?.94:arch?.5:.63)
        const ledge=entry?.09:glass?.24:level*.3
        const head=entry?Math.min(h-.19,2.61):h-(glass?.12:arch?.64:.48)
        const mid=(ledge+head)/2, height=head-ledge, wing=(width-opening)*.5
        const inset=glass?-.043:-.17
        const interior=b.entry!=='closed'&&floor===0
        // Build a real reveal; flush coplanar cards flicker at distance.
        for(const s of [-1,1]){
          box(wall,cx+s*(width-wing)*.5,h*.5,-.093,wing,h,.21,.92)
          box(trim,cx+s*opening*.5,mid,.025,.09,height+.15,.22,.82)
          if(interior)box(trim,cx+s*opening*.5,mid,-.15,.09,height+.15,.119,.86)
        }
        if(ledge>.1)box(wall,cx,ledge*.5,-.1,opening,ledge,.21,.76)
        box(wall,cx,(head+h)*.5,-.1,opening,h-head,.21,.68)
        if(!entry||!entrance)box(trim,cx,ledge,.055,opening+.27,.105,.32)
        box(trim,cx,head,.04,opening+.2,.125,.23,.75)
        if(interior){
          box(trim,cx,head,-.15,opening+.2,.125,.119,.81)
          if(!entry)box(trim,cx,ledge,-.15,opening+.2,.105,.119)
        }
        if(entry){
          if(!entrance)for(const s of [-1,1]) {
            const u=cx+s*opening*.25
            box(door,u,mid,-.045,opening*.487,height,.12)
            for(const k of [.15,.56,.93])box(ink,u,ledge+height*k,.043,opening*.485,.07,.052)
            box(bronze,cx+s*.105,mid,.065,.053,.29,.082)
          }
          if(high){
            box(trim,cx,head+.23,.2,opening+.36,.32,.135)
            box(bronze,cx,head+.23,.28,opening*.72,.024,.02)
            for(const s of [-1,1]){
              const pt=point(cx+s*(opening*.5+.22),head-.39,.37)
              const [xx,yy,zz]=pt
              batch.cylinder(glow,pt,.14,.36,10,.16)
              shine(glow,[xx,yy+.18,zz],2*Math.PI*.15*.36)
              for(const dy of [0,.355])batch.cylinder(ink,[xx,yy+dy,zz],.18,.039)
              box(bronze,cx+s*(opening*.5+.22),head+.12,.36,.033,.28,.03)
            }
          }
        }else{
          // Consume the same draw when the lights are off. Lighting edits
          // must not rearrange the windows and blank bays that follow.
          const on=r()<.45+b.glow*.42&&b.glow>0
          box(on?lit:pane,cx,mid,inset,opening,height,.035,on?.93:.7)
          if(detailed){
            const cols=timber&&high?5:2,rows=timber&&high?4:2
            const line=high?.035:.061
            for(let j=1;j<cols;j++)box(ink,cx+opening*(j/cols-.5),mid,inset+.046,line,height,.053)
            for(let j=1;j<rows;j++)box(ink,cx,ledge+height*j/rows,inset+.057,opening,line,.043)
            // The sash is visible from both sides. Its inner face stays
            // within the same 21 cm wall half-thickness used for collision.
            if(interior){
              for(let j=1;j<cols;j++)box(trim,cx+opening*(j/cols-.5),mid,inset-.028,line,height,.022)
              for(let j=1;j<rows;j++)box(trim,cx,ledge+height*j/rows,inset-.029,opening,line,.022)
            }
            if(!glass&&high)box(trim,cx,ledge-.11,.15,opening+.31,.092,.4)
          }
        }
        if(high&&timber&&floor===0&&side===0&&foot>.62){
          const out=foot-.05
          box(trim,x,level*.44,out,.145,level*.9,.145)
          box(trim,cx,rail-.014,out,width+.21,.17,.18)
          beam(trim,x,rail-.6,x+.56,rail-.075,out,.116)
          beam(trim,x+width,rail-.6,x+width-.56,rail-.075,out,.116)
          if(i===count-1)box(trim,x+width,level*.44,out,.145,level*.9,.145)
          if(entry&&!entrance&&b.detail>.83)for(let k=0;k<4;k++){
            box(red,cx+width*(k/4-.375),rail-.42,out+.098,width*.239,.72+r()*.13,.025)
          }
        }
      }
    }
    if(final&&b.roof!=='open'){
      const rise=b.roof==='flat'||b.roof==='terrace'?0:b.roof==='spire'?Math.min(w,d)*.96:clamp(Math.min(w,d)*.32,.95,4.8)
      roof(w,d,top,rise,true)
    }
  }

  /** Each patch sweeps a ridge into an eave. Corner uplift and concavity vary
   * continuously; gables use a full ridge, spires collapse it to the centre. */
  function roof(w:number,d:number,y:number,rise:number,final:boolean) {
    const over=sweep?.92+Math.min(1,foot*.46):b.roof==='flat'?.2:.56
    const x=w*.5+over,z=d*.5+over
    mass(trim,0,y-.04,0,w+.24,.16,d+.24,.62)
    if(!rise){
      mass(tiles,0,y+.12,0,x*2,.23,z*2)
      const h=b.roof==='terrace'?.87:.24
      for(const s of [-1,1]){
        mass(trim,s*(x-.07),y+h*.5+.18,0,.14,h,z*2)
        mass(trim,0,y+h*.5+.18,s*(z-.07),x*2,h,.14)
      }
      if(b.roof==='flat'&&b.detail>.4){
        if(b.frame==='portal'){
          roofVents(pal,mass,w,d,y+.235)
          return
        }
        mass(wall,-w*.16,y+.58,d*.07,w*.36,.86,d*.21)
        mass(trim,-w*.16,y+1.03,d*.07,w*.36+.24,.12,d*.21+.24)
        for(let i=0;i<3;i++)mass(ink,-w*.16,y+.47+i*.153,d*.18,w*.3,.063,.064)
      }
      return
    }
    const gable=b.roof==='gable',peak=b.roof==='spire'?0:gable?x:Math.max(.05,x-z*.68)
    const subdivisions=sweep?6:1, along=sweep?14:1
    for(let side=0;side<4;side++){
      const end=side%2===1, axis=end?z:x
      const yaw=side*Math.PI/2
      const roofPoint=(u:number,t:number,offset=0):XYZ=>{
        const lift=sweep?Math.pow(Math.abs(u),3.6)*.52*t*t:0
        // Ridge falloff ends at the eave. The decorative peak continues beyond
        // it using only the corner lift; negative fractional powers are undefined.
        const h=rise*(sweep?Math.max(0,1-t)**1.63:1-t)+lift
        const a=end?u*z*t:lerp(peak,x,t)*u, c=end?lerp(peak,x,t):z*t
        return [Math.cos(yaw)*a+Math.sin(yaw)*c,y+.12+h+offset,Math.cos(yaw)*c-Math.sin(yaw)*a]
      }
      if(gable&&end){
        batch.face(wall,[roofPoint(-1,1),roofPoint(1,1),roofPoint(0,0)], [0,0,z,0,z*.5,rise*.5])
        batch.beam(trim,roofPoint(0,1),roofPoint(0,0),.13)
        continue
      }
      for(let k=0;k<along;k++){
        const i=k*2/along-1,j=(k+1)*2/along-1
        for(let l=0;l<subdivisions;l++){
          const a=l/subdivisions,c=(l+1)/subdivisions
          const uv=(u:number,t:number)=>[u*(end?z*t:lerp(peak,x,t))/1.64,(1-t)*Math.hypot(end?x-peak:z,rise)/1.64]
          batch.face(tiles,[roofPoint(i,c),roofPoint(j,c),roofPoint(j,a),roofPoint(i,a)],
            [...uv(i,c),...uv(j,c),...uv(j,a),...uv(i,a)],[.89,.89,1,1])
        }
        batch.beam(ink,roofPoint(i,1,-.068),roofPoint(j,1,-.068),.18,.18)
        batch.beam(tiles,roofPoint(i,1,.014),roofPoint(j,1,.014),.095,.22)
      }
      for(let l=0;l<subdivisions;l++){
        const t=l/subdivisions,t2=(l+1)/subdivisions
        batch.beam(tiles,roofPoint(-1,t,.077),roofPoint(-1,t2,.077),.2,.2)
        if(gable)batch.beam(tiles,roofPoint(1,t,.077),roofPoint(1,t2,.077),.2,.2)
      }
      if(sweep){
        batch.beam(trim,roofPoint(-1,.95,.04),roofPoint(-1,1.095,.23),.12,.13)
        const rafters=Math.min(54,Math.ceil(axis*5.5))
        for(let j=1;j<rafters;j++)batch.beam(trim,roofPoint(j*2/rafters-1,.71,-.16),roofPoint(j*2/rafters-1,1,-.151),.074,.12)
      }
    }
    if(peak>0)mass(tiles,0,y+rise+.185,0,peak*2+.44,.26,.31)
    if(final&&(sweep||b.roof==='spire'))for(const s of peak?[-1,1]:[0]){
      batch.cylinder(bronze,[s*peak,y+rise+.2,0],.13,.58,8,.025)
    }
  }
  return batch.emit(name)
}
