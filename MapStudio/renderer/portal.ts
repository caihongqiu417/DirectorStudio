import {clamp} from '../sdk/geometry.js'
import {isDoor,opening,plinth} from '../sdk/structure.js'
import type {Building} from '../sdk/model.js'
import type {PBR,Palette} from './kit.js'

type Box=(material:PBR,x:number,y:number,out:number,length:number,height:number,depth:number,shade?:number)=>void

/** Build the current wall in its own tangent frame. Dimensions are unscaled
 * metres. The door is cut out before placing any panels. A portal and its
 * reverse therefore share exactly the jambs and clear height used by walk().
 * Exterior hardware stays within the 21 cm wall half-depth below the lintel. */
export function portalWall(b:Building,pal:Palette,box:Box,span:number,side:number,floor:number,light:number){
  const level=b.floorHeight
  const entry=isDoor(b,side,floor)
  const portal=opening(b)
  const head=portal.head-plinth
  const frame=pal.finish(b.trim,'#a7b2bb')
  const inner=pal.finish(b.trim,'#5a6469')
  const wall=pal.finish(b.wall)
  const base=pal.finish('cement','#c5c5bb')
  const accent=pal.finish('canvas','#ed9b3b')
  const pane=pal.finish('glass','#b9d5e2')
  const lamp=pal.finish('canvas','#ffd28c',light*3.4)
  const rail=.18
  const detail=b.detail>.3&&floor<10
  const fine=b.detail>.55&&floor<5
  const tall=level-rail
  const step=Math.min(.72,level*.18)
  const band=clamp(level*.22,.54,1.65)
  const sill=tall-band-.26

  // A steel web with two separate flanges. No exterior-only card when
  // standing in the hall. Shared corners are supplied by the next wall.
  function post(x:number){
    box(frame,x,tall/2,0,.075,tall,.34,.8)
    for(const sign of [-1,1])box(frame,x,tall/2,sign*.178,.158,tall,.025)
    if(detail)box(inner,x,.145,0,.192,.29,.406)
  }
  function panel(x:number,width:number){
    if(width<=.001)return
    if(width<.62){
      box(wall,x,tall/2,0,width,tall,.18)
      return
    }
    // Raised base, solid spandrel and a recessed ribbon of high windows.
    box(base,x,step/2,0,width,step,.295,.77)
    box(inner,x,step-.028,.146,width,.065,.057)
    box(wall,x,(step+sill)/2,0,width,sill-step,.188)
    box(wall,x,tall-.13,0,width,.26,.188,.75)
    const inset=Math.min(.15,width*.16),glazing=width-2*inset
    for(const sign of [-1,1])box(frame,x+sign*(width-inset)/2,sill+band/2,0,inset,band,.24)
    box(pane,x,sill+band/2,-.02,glazing,band,.035,.81)
    for(const h of [sill,sill+band])box(frame,x,h,0,width,.092,.307)
    if(detail){
      const cells=Math.min(10,Math.max(2,Math.ceil(glazing/.83)))
      for(let k=1;k<cells;k++)box(frame,x+glazing*(k/cells-.5),sill+band/2,-.014,.038,band,.106)
      if(band>.8)box(inner,x,sill+band*.63,.001,glazing,.044,.119)
      if(b.wall==='metal'||b.wall==='rust'){
        const ribs=Math.min(14,Math.max(1,Math.round(width/.38)))
        for(let k=1;k<ribs;k++)box(wall,x+width*(k/ribs-.5),(step+sill)/2,.109,.036,sill-step,.042,.8)
      }
      if(fine){
        // The internal sill and support brackets read from a reverse view.
        box(inner,x,sill-.085,-.117,width,.062,.15,.75)
        for(const sign of [-1,1])box(frame,x+sign*width*.34,sill-.14,.119,.08,.22,.083)
      }
    }
  }
  function run(start:number,length:number){
    const bays=Math.min(24,Math.max(1,Math.round(length/3.25)))
    const width=length/bays
    for(let i=0;i<bays;i++){
      if(i>0)post(start+i*width)
      panel(start+(i+.5)*width,width)
    }
  }

  if(span<.62){
    box(wall,0,level/2,0,span,level,.18)
    return
  }
  post(-span/2)
  box(frame,0,level-rail/2,0,span,rail,.325,.79)
  if(!entry){
    run(-span/2,span)
    return
  }

  const openingWidth=portal.width
  const wing=(span-openingWidth)/2
  run(-span/2,wing)
  run(openingWidth/2,wing)
  // Jamb centres and the underside of the 130 mm lintel are the aperture.
  for(const sign of [-1,1]){
    const x=sign*openingWidth/2
    box(frame,x,head/2,0,openingWidth-portal.clear,head,.42)
    const outside=x+sign*.106
    box(inner,outside,head/2,.028,.108,head,.30)
    if(detail){
      const bumper=Math.min(1.18,level*.3)
      box(accent,outside,bumper/2,.175,.123,bumper,.05)
      for(let k=0;k<3;k++)box(inner,outside,bumper*(.21+k*.3),.202,.123,.091,.011)
    }
  }
  box(frame,0,head,0,openingWidth+.37,2*portal.lintelHalfHeight,.42)
  box(wall,0,(head+tall)/2,0,openingWidth,tall-head,.188)
  if(b.entry==='closed'){
    box(inner,0,head/2,-.054,portal.clear,head,.11,.82)
    if(detail){
      const rows=Math.min(60,Math.round(head/.16))
      for(let i=1;i<rows;i++)box(frame,0,i*head/rows,.016,portal.clear,.025,.038,.86)
      box(frame,0,.12,.045,portal.clear,.18,.085)
    }
  }
  if(detail){
    // Rolled header, drip lip and work light all sit above the aperture.
    const cover=Math.min(span-.05,openingWidth+.54)
    box(inner,0,head+.23,.16,cover,.302,.40)
    box(frame,0,head+.38,.21,cover+.08,.057,.494)
    box(accent,0,head+.125,.364,cover-.092,.07,.023)
    box(lamp,0,head+.23,.37,Math.min(1.5,openingWidth*.72),.081,.036)
    if(fine)for(const sign of [-1,1]){
      box(frame,sign*(cover/2-.064),head+.22,.355,.075,.262,.052)
      box(inner,sign*(openingWidth/2+.207),head*.68,.145,.105,.26,.081)
    }
  }
}

/** Low louvred ventilators on the finished flat deck. Leave a service
 * margin all round, and never stretch a single grille across a long span. */
export function roofVents(pal:Palette,box:Box,w:number,d:number,deck:number){
  if(Math.min(w,d)<2.5)return
  const long=w>=d
  const count=Math.min(5,Math.ceil((Math.max(w,d)-1)/7))
  const spacing=Math.min(3.25,(Math.max(w,d)-1)/count)
  const rim=pal.finish('metal','#a2afb7')
  const slats=pal.finish('metal','#ccd1cc')
  const gap=pal.finish('metal','#434750')
  const offset=Math.min(.16*Math.min(w,d),Math.min(w,d)/2-.94)
  for(let i=0;i<count;i++){
    const t=(i-(count-1)/2)*spacing
    const x=long?t:-offset,z=long?offset:t
    const block=(m:PBR,y:number,u:number,v:number,h:number)=>box(m,x,deck+y,z,u,h,v)
    block(rim,.066,1.36,1.16,.132)
    block(gap,.34,1.14,.94,.44)
    for(const side of [-1,1]){
      for(const end of [-1,1])box(rim,x+.567*side,deck+.347,z+.467*end,.084,.46,.084)
      for(let j=0;j<5;j++){
        const y=deck+.176+j*.079
        box(slats,x, y,z+side*.505,1.08,.041,.085)
        box(slats,x+side*.605,y,z,.085,.041,.88)
      }
    }
    block(rim,.58,1.39,1.19,.096)
    block(slats,.643,1.29,1.09,.032)
  }
}
