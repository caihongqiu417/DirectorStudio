import {Matrix4} from 'three'
import type {PreviewFrame} from '../../sdk/preview.js'

/** 每个窗口独占一份历史。frame 是拍摄序号，seconds 是同一条时间线的拍摄秒数。
 * scope 要区分工程、原版、待确认方案、模型和参数，不能只传工程名。
 * changed 仅用于调用方能完整列出受影响物件的局部修改，含旧键、派生实例和新键。 */
export interface Sample {
  frame:number
  scope:string
  cut?:boolean
  changed?:readonly string[]
}
export interface Options {
  fps:number
  history?:number
  maxGapFrames?:number
  maxTurnDegrees?:number
  minOverlap?:number
  normalDegrees?:number
  depthPixels?:number
  colorLimit?:number
}
export const labels=['used','empty','outside','other','nearer','farther','normal','edited','reset','color'] as const
type Reset='first'|'scope'|'cut'|'gap'|'size'|'revision'|'turn'|'overlap'|'lens'
type Plane=Omit<PreviewFrame<unknown>,'block'>
type Stored=Plane & {frame:number,scope:string,rgba:Uint8Array}
type Result={rgba:Uint8Array,mask:Uint8Array,reset:Reset|null}
const unpack=(a:Uint8Array,i:number)=>a[i]+256*a[i+1]+65536*a[i+2]
const cosine=(d:number)=>Math.cos(d*Math.PI/180)

function check(f:Plane,rgba:Uint8Array,s:Sample){
  const {width:w,height:h,cameraToWorld:m,projection:p,keys}=f
  if(!Number.isSafeInteger(w)||!Number.isSafeInteger(h)||w<=0||h<=0||
     [rgba,f.id,f.depth,f.normal].some(x=>x.length!==w*h*4))throw Error('需要同尺寸的四通道图层')
  if(!s.scope||!Number.isSafeInteger(s.frame)||!Number.isFinite(f.seconds)||!Number.isSafeInteger(f.revision))
    throw Error('缺少画面来源、版本、帧号或时间')
  if(keys.length<3||keys.slice(0,3).some(x=>x!==null)||keys.slice(3).some(x=>!x)||
     new Set(keys.slice(3)).size!==keys.length-3)throw Error('对象键表无效')
  if([m,p].some(x=>x.length!==16||!x.every(Number.isFinite)||!new Matrix4().fromArray(x).determinant())||
     p[0]<=0||p[5]<=0||[1,2,3,4,6,7].some(i=>p[i]!==0)||
     !(p[11]===-1&&p[15]===0||p[11]===0&&p[15]===1)||
     m[3]!==0||m[7]!==0||m[11]!==0||m[15]!==1)throw Error('仅支持标准 WebGL 透视或正交相机')
  for(let a=0;a<12;a+=4)for(let b=0;b<=a;b+=4){
    const dot=m[a]*m[b]+m[a+1]*m[b+1]+m[a+2]*m[b+2]
    if(Math.abs(dot-(a===b?1:0))>1e-5)throw Error('相机不能含缩放或错切')
  }
}

/** CPU 后处理。只接受当前帧可用的增强图，不用参考成景填洞。
 * 按帧同步调用；异步推理先用 PreviewStream 拦截过时响应。clear 用于关闭或跳播。 */
export function createHistory(options:Options){
  const {fps,history=.6,maxGapFrames=1.5,maxTurnDegrees=45,minOverlap=.15,
    normalDegrees=30,depthPixels=1,colorLimit=48}=options
  if(![fps,history,maxGapFrames,maxTurnDegrees,minOverlap,normalDegrees,depthPixels,colorLimit].every(Number.isFinite)||
     fps<=0||history<0||history>=1||maxGapFrames<1||maxTurnDegrees<=0||maxTurnDegrees>180||
     minOverlap<0||minOverlap>1||normalDegrees<=0||normalDegrees>180||depthPixels<0||
     colorLimit<=0||colorLimit>255)throw Error('历史参数超出范围')
  const minCos=cosine(normalDegrees)
  let last:Stored|undefined
  function resetFor(f:Plane,s:Sample,b:Stored):Reset|null{
    if(s.scope!==b.scope)return 'scope'
    if(s.cut)return 'cut'
    if(s.frame!==b.frame+1||f.seconds<=b.seconds||(f.seconds-b.seconds)*fps>maxGapFrames)return 'gap'
    if(f.width!==b.width||f.height!==b.height)return 'size'
    if(f.revision!==b.revision&&!s.changed?.length)return 'revision'
    const p=f.projection,q=b.projection
    if(p[11]!==q[11]||Math.abs(Math.log2(p[5]/q[5]))>=1)return 'lens'
    // 用相对旋转矩阵的迹同时检查俯仰、转向和绕镜头轴的翻转
    let trace=0
    for(let i=0;i<12;i++)trace+=f.cameraToWorld[i]*b.cameraToWorld[i]
    return trace<1+2*cosine(maxTurnDegrees)?'turn':null
  }
  function push(f:Plane,input:Uint8Array,s:Sample):Result{
    check(f,input,s)
    const rgba=new Uint8Array(input), mask=new Uint8Array(f.width*f.height), b=last
    let reset:Reset|null=b?resetFor(f,s,b):'first'
    if(b&&!reset){
      const overlap=warp(f,b,new Set(s.changed),rgba,mask)
      if(overlap<minOverlap)reset='overlap'
    }
    if(reset){mask.fill(8);rgba.set(input)}
    // 捕获端可能复用缓冲区。复制当帧需要的字节，不持有 block、工程或外部输出
    last={frame:s.frame,scope:s.scope,width:f.width,height:f.height,seconds:f.seconds,revision:f.revision,
      keys:f.keys.slice(),cameraToWorld:f.cameraToWorld.slice(),projection:f.projection.slice(),
      id:new Uint8Array(f.id),depth:new Uint8Array(f.depth),normal:new Uint8Array(f.normal),
      rgba:new Uint8Array(rgba)}
    return {rgba,mask,reset}
  }

  function warp(f:Plane,b:Stored,changed:Set<string>,rgba:Uint8Array,mask:Uint8Array){
    const {width:w,height:h,projection:p}=f, q=b.projection
    const r=new Matrix4().fromArray(b.cameraToWorld).invert().multiply(new Matrix4().fromArray(f.cameraToWorld)).elements
    const oldKeys=new Map(b.keys.map((key,i)=>[key,i]))
    const match=f.keys.map((key,i)=>i<3?i:changed.has(key!)?-1:oldKeys.get(key)??-1)
    let total=0, inside=0
    for(let y=0,k=0;y<h;y++)for(let x=0;x<w;x++,k++){
      const i=k*4,id=unpack(f.id,i),z=unpack(f.depth,i)*.001
      if(!z||!id||id>=match.length){mask[k]=1;continue}
      total++
      // 深度是 -viewZ（米），像素原点在左上。保留非对称投影的偏移
      const cw=p[15]-z*p[11]
      const a=((2*(x+.5)/w-1)*cw+p[8]*z-p[12])/p[0]
      const c=((1-2*(y+.5)/h)*cw+p[9]*z-p[13])/p[5]
      const X=r[0]*a+r[4]*c-r[8]*z+r[12], Y=r[1]*a+r[5]*c-r[9]*z+r[13]
      const d=r[10]*z-r[2]*a-r[6]*c-r[14], pw=q[15]-q[11]*d
      const u=(1+(q[0]*X-q[8]*d+q[12])/pw)*w*.5-.5
      const v=(1-(q[5]*Y-q[9]*d+q[13])/pw)*h*.5-.5
      if(!(d>0&&pw>0&&u>=-1e-6&&u<=w-1+1e-6&&v>=-1e-6&&v<=h-1+1e-6)){
        mask[k]=2;continue
      }
      inside++
      const key=match[id]
      if(key<0){mask[k]=7;continue}
      const x0=Math.max(0,Math.floor(u)),y0=Math.max(0,Math.floor(v))
      const dx=u-x0,dy=v-y0
      // 检查所有参与插值的样本。平均深度会把前后两层误认作中间的表面
      const tol=.001+depthPixels*2*pw/(w*q[0])
      const nx=f.normal[i]-127.5,ny=f.normal[i+1]-127.5,nz=f.normal[i+2]-127.5
      const rx=r[0]*nx+r[4]*ny+r[8]*nz,ry=r[1]*nx+r[5]*ny+r[9]*nz,rz=r[2]*nx+r[6]*ny+r[10]*nz
      let red=0,green=0,blue=0
      for(let t=0;t<4;t++){
        const weight=(t&1?dx:1-dx)*(t&2?dy:1-dy)
        if(weight<=1e-6)continue
        const j=((y0+(t>>1))*w+x0+(t&1))*4
        const old=unpack(b.id,j),depth=unpack(b.depth,j)*.001
        if(!old||!depth){mask[k]=1;break}
        if(old>=3&&changed.has(b.keys[old]!)){mask[k]=7;break}
        if(d-depth>tol){mask[k]=4;break}
        if(depth-d>tol){mask[k]=5;break}
        if(old!==key){mask[k]=3;break}
        const ox=b.normal[j]-127.5,oy=b.normal[j+1]-127.5,oz=b.normal[j+2]-127.5
        if(rx*ox+ry*oy+rz*oz<minCos*127.5*127.5){mask[k]=6;break}
        red+=weight*b.rgba[j];green+=weight*b.rgba[j+1];blue+=weight*b.rgba[j+2]
      }
      if(mask[k])continue
      // 旧帧的虚构结构可能仍落在同一平面上。大色差直接丢弃，小色差平滑减权
      const dr=red-rgba[i],dg=green-rgba[i+1],db=blue-rgba[i+2]
      const change=Math.max(Math.abs(dr),Math.abs(dg),Math.abs(db))/colorLimit
      if(change>=1||!history){mask[k]=9;continue}
      const alpha=history*(1-change*change)**2
      rgba[i]=Math.round(rgba[i]+dr*alpha)
      rgba[i+1]=Math.round(rgba[i+1]+dg*alpha)
      rgba[i+2]=Math.round(rgba[i+2]+db*alpha)
    }
    return total?inside/total:0
  }
  return {push,clear(){last=undefined}}
}
