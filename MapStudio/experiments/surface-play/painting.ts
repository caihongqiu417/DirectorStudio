import * as T from 'three'
import { Chart,Receivers,faceAt,type Hit,visibility,type TileGeometry } from './receivers.js'
import { type Brush,type Stroke,type Face,type State,type Mask,blend,metres,side,ppm,pigment,tileId } from './layers.js'
import type { SurfaceFrame } from '../../renderer/surfaces.js'

class Tile {
  readonly canvas=document.createElement('canvas')
  readonly ctx:CanvasRenderingContext2D
  readonly image:ImageData
  readonly mesh:T.Mesh<T.BufferGeometry,T.MeshStandardMaterial>
  readonly data:TileGeometry
  constructor(readonly chart:Chart,readonly x:number,readonly y:number){
    this.canvas.width=this.canvas.height=side
    this.ctx=this.canvas.getContext('2d')!
    this.image=this.ctx.createImageData(side,side)
    this.data=chart.tile(x,y)
    const map=new T.CanvasTexture(this.canvas)
    map.flipY=false;map.colorSpace=T.SRGBColorSpace
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(this.data.pos,3))
    g.setAttribute('uv',new T.Float32BufferAttribute(this.data.uv,2))
    g.computeVertexNormals()
    const mat=new T.MeshStandardMaterial({map,roughness:.94,transparent:true,depthWrite:false})
    mat.onBeforeCompile=shader=>{
      shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',
        'if(any(lessThan(vMapUv,vec2(0.)))||any(greaterThanEqual(vMapUv,vec2(1.))))discard;\n#include <map_fragment>')
    }
    this.mesh=new T.Mesh(g,mat)
    this.mesh.receiveShadow=true;this.mesh.matrixAutoUpdate=false
    this.mesh.matrix.copy(chart.part.mesh.matrixWorld)
    this.mesh.name='局部笔迹'
    this.mesh.userData={owner:chart.face.owner,geometry:chart.face.geometry,tile:[x,y]}
  }
  upload(){
    this.ctx.putImageData(this.image,0,0)
    this.mesh.material.map!.needsUpdate=true
  }
  dispose(){
    this.mesh.removeFromParent()
    this.mesh.material.map!.dispose();this.mesh.material.dispose();this.mesh.geometry.dispose()
  }
}
type Work={tile:Tile,base:Uint8ClampedArray,mask:Mask,nearest?:Float32Array,changed:boolean}

/** Scene sibling of view.root. Never enters the picker, visibility pass,
 * collision tree, authored node mesh, or shared material cache. */
export class PaintView {
  readonly group=new T.Group()
  private tiles=new Map<string,Tile>()
  private charts=new Map<string,Chart>()
  readonly missing=new Set<string>()
  constructor(readonly targets:Receivers){targets.view.scene.add(this.group)}
  chart(face:Face){
    const key=JSON.stringify(face)
    if(!this.charts.has(key)){
      const part=this.targets.find(face)
      if(!part)return
      this.charts.set(key,new Chart(face,part,this.targets.view.site.world.terrain.span))
    }
    return this.charts.get(key)!
  }
  get(chart:Chart,x:number,y:number){
    const key=tileId(chart.face,x,y)
    if(!this.tiles.has(key)){
      const tile=new Tile(chart,x,y)
      this.tiles.set(key,tile);this.group.add(tile.mesh)
    }
    return this.tiles.get(key)!
  }
  show(state:State){
    const keep=new Set<string>()
    this.missing.clear()
    for(const s of state.strokes.slice(0,state.cursor)){
      const chart=this.chart(s.face)
      if(!chart){this.missing.add(s.face.owner??'地面');continue}
      for(const t of s.tiles){
        const tile=this.get(chart,t.x,t.y),dst=tile.image.data
        const id=tileId(s.face,t.x,t.y)
        if(!keep.has(id))dst.fill(0)
        keep.add(id)
        blend(dst,dst,s.brush,t.alpha)
      }
    }
    for(const [key,tile] of this.tiles){
      if(keep.has(key)){tile.upload();continue}
      tile.dispose();this.tiles.delete(key)
    }
  }
  begin(hit:Hit,frame:SurfaceFrame,brush:Brush){
    const face=faceAt(hit)
    if(!this.targets.writable(face))throw Error('这里已锁定或表面不唯一，换一处试试。')
    const chart=this.chart(face)!
    return new Pen(this,chart,visibility(frame,chart),{...brush})
  }
  dispose(){
    for(const t of this.tiles.values())t.dispose()
    this.tiles.clear();this.charts.clear();this.group.removeFromParent()
  }
}

/** An event can span many brush diameters. Evaluate a swept capsule, then
 * retain the closest sample for ornaments. Opacity is per stroke, never
 * per frame. Crossing the silhouette breaks the polyline. */
export class Pen {
  private work=new Map<string,Work>()
  private last?:T.Vector2
  private arc=0
  private dirty=new Set<Work>()
  constructor(private view:PaintView,readonly chart:Chart,private visible:ReturnType<typeof visibility>,private brush:Brush){}
  move(hit?:Hit){
    const p=hit&&this.chart.point(hit)
    if(!p){this.last=undefined;return}
    if(this.last?.equals(p))return
    const start=this.last??p
    // Subdivide long diagonal bounds, not every pointer sample. The
    // physical path and ornament phase stay identical across segments.
    const count=Math.max(1,Math.ceil(start.distanceTo(p)/metres))
    if(count>64)throw Error('单段跨得太远，请放大后分段绘制。')
    for(let i=1;i<=count;i++)this.sweep(start.clone().lerp(p,i/count))
  }
  private sweep(p:T.Vector2){
    const a=this.last??p,b=p,dx=b.x-a.x,dy=b.y-a.y,length=Math.hypot(dx,dy),r=this.brush.width/2
    const x0=Math.floor((Math.min(a.x,b.x)-r)*ppm),x1=Math.ceil((Math.max(a.x,b.x)+r)*ppm)
    const y0=Math.floor((Math.min(a.y,b.y)-r)*ppm),y1=Math.ceil((Math.max(a.y,b.y)+r)*ppm)
    if((x1-x0)*(y1-y0)>16*side*side)throw Error('单段跨得太远，请放大后分段绘制。')
    for(let ty=Math.floor(y0/side);ty<=Math.floor(y1/side);ty++)for(let tx=Math.floor(x0/side);tx<=Math.floor(x1/side);tx++){
      const key=tx+','+ty
      if(!this.work.has(key)){
        if(this.work.size>=64)throw Error('单笔超过 64 块，请分几笔画。')
        const tile=this.view.get(this.chart,tx,ty)
        this.work.set(key,{tile,base:tile.image.data.slice(),changed:false,
          nearest:this.brush.tool==='trim'?new Float32Array(side*side).fill(Infinity):undefined,
          mask:{x:tx,y:ty,alpha:new Uint8Array(side*side)}})
      }
      const work=this.work.get(key)!,{tile,mask,nearest}=work
      const left=tx*side,bottom=ty*side
      for(let j=Math.max(y0-bottom,0);j<Math.min(side,y1-bottom);j++)for(let i=Math.max(x0-left,0);i<Math.min(side,x1-left);i++){
        const k=j*side+i,z=tile.data.heights[k]
        if(!Number.isFinite(z))continue
        const x=tx*metres+(i+.5)/ppm,y=ty*metres+(j+.5)/ppm
        const t=length?Math.max(0,Math.min(1,((x-a.x)*dx+(y-a.y)*dy)/(length*length))):0
        const du=x-a.x-t*dx,dv=y-a.y-t*dy,d2=du*du+dv*dv
        if(d2>r*r)continue
        const d=Math.sqrt(d2)
        if(nearest&&d>=nearest[k]||!this.visible(x,y,z))continue
        const alpha=pigment(this.brush,d,this.arc+t*length,x,y)
        if(nearest)nearest[k]=d
        else if(alpha<=mask.alpha[k])continue
        if(mask.alpha[k]===alpha)continue
        mask.alpha[k]=alpha
        this.dirty.add(work)
      }
    }
    this.last=p;this.arc+=length
  }
  flush(){
    for(const w of this.dirty){
      const dst=w.tile.image.data
      dst.set(w.base)
      w.changed=blend(dst,w.base,this.brush,w.mask.alpha)
      w.tile.upload()
    }
    this.dirty.clear()
  }
  end():Stroke{
    this.flush()
    return {face:this.chart.face,brush:this.brush,tiles:[...this.work.values()].filter(w=>w.changed).map(w=>w.mask)}
  }
}
