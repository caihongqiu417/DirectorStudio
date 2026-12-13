import * as T from 'three'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { PaintView } from './painting.js'

type Vertex={p:T.Vector3,uv:T.Vector2}
function clip(input:Vertex[],axis:'x'|'y',edge:0|1){
  const out:Vertex[]=[]
  for(let i=0;i<input.length;i++){
    const a=input[i],b=input[(i+1)%input.length]
    const inside=(u:number)=>edge===0?u>=0:u<=1
    const x=a.uv[axis],y=b.uv[axis]
    if(inside(x))out.push(a)
    if(inside(x)!==inside(y)){
      const t=(edge-x)/(y-x)
      out.push({p:a.p.clone().lerp(b.p,t),uv:a.uv.clone().lerp(b.uv,t)})
    }
  }
  return out
}
/** Standard glTF does not carry the editor's half-open tile discard.
 * Clip triangles to each tile's UV square and bake the world transform.
 * Preserve exact depth in editor. Apply a 1 mm lift in the GLB only. */
function patch(mesh:T.Mesh){
  if(Array.isArray(mesh.material))throw Error('笔迹表面应只有一个材质。')
  const {position,uv}=mesh.geometry.attributes,p:number[]=[],st:number[]=[]
  for(let j=0;j<position.count;j+=3){
    let poly=[0,1,2].map(k=>({
      p:new T.Vector3().fromBufferAttribute(position,j+k).applyMatrix4(mesh.matrixWorld),
      uv:new T.Vector2(uv.getX(j+k),uv.getY(j+k))
    }))
    const normal=new T.Triangle(...poly.map(v=>v.p)).getNormal(new T.Vector3())
    for(const axis of ['x','y'] as const)poly=clip(clip(poly,axis,0),axis,1)
    for(let i=2;i<poly.length;i++){
      const tri=[poly[0],poly[i-1],poly[i]]
      if(new T.Triangle(...tri.map(v=>v.p)).getArea()<=1e-12)continue
      for(const v of tri){
        p.push(...v.p.clone().addScaledVector(normal,.001).toArray())
        st.push(...v.uv.toArray())
      }
    }
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(p,3));g.setAttribute('uv',new T.Float32BufferAttribute(st,2))
  g.computeVertexNormals()
  const out=new T.Mesh(g,mesh.material.clone())
  out.userData={...mesh.userData};out.name=mesh.name
  return out
}
export async function publish(layer:PaintView){
  if(layer.missing.size)throw Error('存在失去对应表面的笔迹，无法导出完整图层。')
  const scene=new T.Scene()
  layer.group.updateWorldMatrix(true,true)
  scene.userData={world:layer.targets.view.site.world.id,units:'metres',lift:.001}
  for(const tile of layer.group.children){
    if(!(tile instanceof T.Mesh))continue
    const c=tile.material.map.image as HTMLCanvasElement
    if(!c.getContext('2d')!.getImageData(0,0,c.width,c.height).data.some((a,i)=>i%4===3&&a))continue
    const part=patch(tile)
    if(part.geometry.attributes.position.count)scene.add(part)
  }
  if(!scene.children.length)throw Error('还没有可导出的笔迹。')
  try{
    const buffer=await new GLTFExporter().parseAsync(scene,{binary:true}) as ArrayBuffer
    const reopened=await new GLTFLoader().parseAsync(buffer,'')
    const result={tiles:0,triangles:0,bytes:buffer.byteLength}
    reopened.scene.traverse(o=>{
      if(!(o instanceof T.Mesh))return
      const g=o.geometry
      if(!o.material.map||!o.material.transparent||!o.userData.tile||!g.attributes.uv)throw Error('笔迹贴图回读失败。')
      result.tiles++;result.triangles+=(g.index?.count??g.attributes.position.count)/3
      g.dispose();o.material.map.image.close?.();o.material.map.dispose();o.material.dispose()
    })
    if(result.tiles!==scene.children.length||!result.triangles)throw Error('导出回读的网格数量不完整。')
    return {blob:new Blob([buffer],{type:'model/gltf-binary'}),result}
  }finally{
    for(const child of scene.children)if(child instanceof T.Mesh){child.geometry.dispose();child.material.dispose()}
  }
}
