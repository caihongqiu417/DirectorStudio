import {Session,type View,type XZ,type SurfaceFrame} from '../../sdk/index.js'
import {installLook,complete} from '../../renderer/lookdev/index.js'
import {gather,installLocalLights,type ShadedProbe} from '../../renderer/lookdev/local-light/spatial.js'
import {Viewport} from '../../renderer/viewport.js'
import {unpack} from '../../renderer/surfaces.js'
import {openProject} from '../../app/files.js'

document.body.style.margin='0'
const canvas=document.body.appendChild(document.createElement('canvas'))
canvas.style.cssText='width:100vw;height:100vh;display:block'
const v=new Viewport(canvas,{lens(){},hit(){},move(){},place(){},mark(){},status(){}})
v.paused=true
const local=installLocalLights(v)
const look=installLook(v,{})
const projects=new Map<string,Awaited<ReturnType<typeof openProject>>>()
async function load(name:string,base64:string){
  const src=await openProject(new File([Uint8Array.from(atob(base64),c=>c.charCodeAt(0))],'gallery.zaojing'))
  const world=new Session(src.world).world
  projects.set(name,{world,media:src.media})
  return world
}

const linear=Array.from({length:256},(_,i)=>{
  const x=i/255
  return x<=.04045?x/12.92:((x+.055)/1.055)**2.4
})
type RGB=Uint8ClampedArray
const Y=(p:RGB,i:number)=>.2126*linear[p[i]]+.7152*linear[p[i+1]]+.0722*linear[p[i+2]]
const clip=(p:RGB,i:number)=>Math.max(p[i],p[i+1],p[i+2])>=254
const balance=(p:RGB,i:number)=>(linear[p[i]]-linear[p[i+2]])/(linear[p[i]]+linear[p[i+1]]+linear[p[i+2]]+.002)
const far=(f:SurfaceFrame,i:number)=>!unpack(f.depth,i)||unpack(f.depth,i)>8000

/** Match local-light/image-review.py, including the untouched bright
 * background mask. Also count the original bright set after grading. */
function compare(f:SurfaceFrame,g:SurfaceFrame,a:RGB,b:RGB,original:RGB,id:string){
  const subject=f.keys.indexOf(id),next=g.keys.indexOf(id)
  let target=0,paired=0,l=0,r=0,warm=0,out=0,spill=0,bright=0,hidden=0,max=0,clips=0
  let fixed=0,fixedHidden=0,fixedDelta=0,fixedClips=0
  for(let i=0;i<a.length;i+=4){
    const x=Y(a,i),y=Y(b,i),delta=Math.abs(y-x)
    if(unpack(f.id,i)===subject){
      target++
      if(unpack(g.id,i)===next){
        paired++;l+=x;r+=y
        warm+=linear[b[i]]-linear[a[i]]-linear[b[i+2]]+linear[a[i+2]]
      }
      continue
    }
    out++;spill+=delta
    if(!far(f,i))continue
    if(x>=.72){
      bright++
      if(!far(g,i))hidden++
      max=Math.max(max,delta)
      if(clip(b,i)&&!clip(a,i))clips++
    }
    if(Y(original,i)>=.72){
      fixed++
      if(!far(g,i))fixedHidden++
      fixedDelta=Math.max(fixedDelta,delta)
      if(clip(b,i)&&!clip(a,i))fixedClips++
    }
  }
  return {target,paired,ev:paired?Math.log2(r/Math.max(1e-8*paired,l)):null,
    warm:paired?warm/paired:null,spill:out?spill/out:null,bright,hidden,max,clips,fixed,fixedHidden,fixedDelta,fixedClips}
}

// Keep local director.ts's brush feedback and guard thresholds unchanged.
function brush(f:SurfaceFrame,g:SurfaceFrame,a:RGB,b:RGB,probes:ShadedProbe[]){
  let targets=0,occluded=0,warm=0,l=0,r=0,others=0,spill=0,guard=0,peak=0,colorPeak=0,clips=0
  for(const {role,uv:[u,w]} of probes){
    const i=(Math.floor(w*f.height)*f.width+Math.floor(u*f.width))*4
    const x=Y(a,i),y=Y(b,i)
    if(role==='target'){
      const key=(s:SurfaceFrame)=>s.keys[unpack(s.id,i)]??unpack(s.id,i)
      if(key(f)!==key(g)||Math.abs(unpack(f.depth,i)-unpack(g.depth,i))>3){occluded++;continue}
      l+=x;r+=y;targets++;warm+=balance(b,i)-balance(a,i)
    }else{
      others++;spill+=Math.abs(y-x)
      if(role==='protected'){
        guard++;peak=Math.max(peak,Math.abs(y-x))
        for(let k=i;k<i+3;k++)colorPeak=Math.max(colorPeak,Math.abs(linear[a[k]]-linear[b[k]]))
        if(clip(b,i)&&!clip(a,i))clips++
      }
    }
  }
  const ev=Math.log2((r+.001*targets)/(l+.001*targets))
  return {ev,targets,occluded,others,spill:spill/others,guard,peak,colorPeak,clips,warm:warm/targets,
    effective:ev>=.045&&warm/targets>=.002,protected:peak<=.035&&colorPeak<=.06&&!clips&&occluded<=.08*(targets+occluded)&&targets>0,
    partial:Math.abs(ev-.9)>.22}
}

const sheet=document.createElement('canvas')
const ctx=sheet.getContext('2d',{willReadFrequently:true})!
type Stroke={trace:XZ[],radiusUV:number}
type Pair={planes:SurfaceFrame,rgb:RGB[],probes:ShadedProbe[][],pngs:string[]}
const pending=new Map<number,Pair>()
async function frame(index:number,lit:boolean,view:View,seconds:number,id:string,motion:boolean,stroke?:Stroke){
  const project=projects.get(lit?'confirmedLights':'unlit')!
  if(v.active?.site.world!==project.world)await v.show(project.world,project.media)
  const pair:Pair={planes:null!,rgb:[],probes:[],pngs:[]}
  const start=performance.now()
  for(const enabled of [false,true,...(motion?[]:[false])]){
    look.set(enabled?complete:{})
    v.renderAt(view,seconds,'beauty')
    sheet.width=canvas.width;sheet.height=canvas.height
    ctx.drawImage(canvas,0,0)
    pair.rgb.push(ctx.getImageData(0,0,canvas.width,canvas.height).data)
    if(!motion)pair.pngs.push(sheet.toDataURL().split(',')[1])
    if(!pair.planes)pair.planes=v.measure(view)
    if(stroke&&!lit&&pair.probes.length<2)
      pair.probes.push(gather(v,{mask:{...stroke,view,tool:'brush',frame:pair.planes}}).probes)
  }
  if(!lit){pending.set(index,pair);return null}
  const a=pending.get(index)!
  pending.delete(index)
  const metrics=[0,1].map(k=>({
    ...compare(a.planes,pair.planes,a.rgb[k],pair.rgb[k],a.rgb[0],id),
    brush:stroke?brush(a.planes,pair.planes,a.rgb[k],pair.rgb[k],a.probes[k]):undefined
  }))
  const pngs=[...a.pngs.slice(0,2),...pair.pngs.slice(0,2)]
  if(motion){
    sheet.width=canvas.width*2;sheet.height=canvas.height*2
    for(const [i,rgb] of [a.rgb[0],pair.rgb[0],a.rgb[1],pair.rgb[1]].entries())
      ctx.putImageData(new ImageData(rgb as Uint8ClampedArray<ArrayBuffer>,canvas.width,canvas.height),
        (i%2)*canvas.width,Math.floor(i/2)*canvas.height)
    pngs.push(sheet.toDataURL('image/jpeg',.95).split(',')[1])
  }
  return {index,seconds,metrics,pngs,pairedMs:performance.now()-start,
    reset:motion?undefined:a.pngs[0]===a.pngs[2]&&pair.pngs[0]===pair.pngs[2]}
}
async function restore(view:View,seconds:number){
  look.dispose()
  const p=projects.get('unlit')!
  await v.show(p.world,p.media)
  v.renderAt(view,seconds,'beauty')
  const rgb=canvas.toDataURL().split(',')[1]
  local.dispose()
  return rgb
}
Object.assign(window,{lab:{v,load,frame,restore}})
