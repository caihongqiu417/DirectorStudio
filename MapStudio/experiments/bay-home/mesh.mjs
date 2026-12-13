/** Static mesh builder. Inputs in metres, degrees, sRGB. No exporter plug-ins or temporary asset files. */
import * as T from 'three'
import {createHash} from 'node:crypto'
const deg=Math.PI/180
export function model(){
  const position=[],normal=[],colors=[],indices=[]
  function add(g,color,x=0,y=0,z=0,roll=0,yaw=0,pitch=0){
    g.rotateX(pitch*deg).rotateZ(roll*deg).rotateY(yaw*deg).translate(x,y,z)
    const c=new T.Color(color),offset=position.length/3
    for(let i=0;i<g.attributes.position.count;i++){
      const p=new T.Vector3().fromBufferAttribute(g.attributes.position,i)
      position.push(...p.toArray())
      normal.push(...new T.Vector3().fromBufferAttribute(g.attributes.normal,i).toArray())
      colors.push(...c.toArray())
    }
    for(let i=0;i<(g.index?.count??g.attributes.position.count);i++)indices.push(offset+(g.index?g.index.getX(i):i))
    g.dispose()
  }
  const box=(c,x,y,z,w,h,d,...r)=>add(new T.BoxGeometry(w,h,d),c,x,y,z,...r)
  const cone=(c,x,y,z,b,t,h,n=16,...r)=>add(new T.CylinderGeometry(t,b,h,n),c,x,y,z,...r)
  const ball=(c,x,y,z,w,h=w,d=w,...r)=>add(new T.SphereGeometry(1,10,6).scale(w,h,d),c,x,y,z,...r)
  const ring=(c,x,y,z,r,t,pitch=90,yaw=0,arc=360,roll=0)=>add(new T.TorusGeometry(r,t,7,28,arc*deg).rotateZ(roll*deg),c,x,y,z,0,yaw,pitch)
  function beam(c,p,q,r,n=7){
    const a=new T.Vector3(...p),b=new T.Vector3(...q),v=b.clone().sub(a)
    const g=new T.CylinderGeometry(r,r,v.length(),n)
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),v.normalize()))
    add(g,c,...a.lerp(b,.5).toArray())
  }
  function finish(id,name){
    const attrs=[position,normal,colors,indices].map((a,i)=>i===3?new Uint32Array(a):new Float32Array(a))
    const bounds=new T.Box3().setFromArray(attrs[0]),span=bounds.getSize(new T.Vector3()),mid=bounds.getCenter(new T.Vector3())
    let radius=0,byteLength=0
    for(let i=0;i<position.length;i+=3)radius=Math.max(radius,Math.hypot(position[i]-mid.x,position[i+2]-mid.z))
    const bufferViews=attrs.map(a=>{
      const view={buffer:0,byteOffset:byteLength,byteLength:a.byteLength}
      byteLength+=a.byteLength
      return view
    })
    const gltf={asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],
      meshes:[{primitives:[{attributes:{POSITION:0,NORMAL:1,COLOR_0:2},indices:3,material:0}]}],
      materials:[{pbrMetallicRoughness:{metallicFactor:0,roughnessFactor:.68}}],
      buffers:[{byteLength}],bufferViews,accessors:attrs.map((a,i)=>({bufferView:i,
        componentType:i===3?5125:5126,count:i===3?a.length:a.length/3,type:i===3?'SCALAR':'VEC3',
        ...(!i?{min:bounds.min.toArray(),max:bounds.max.toArray()}:{})}))}
    const raw=JSON.stringify(gltf),json=Buffer.from(raw.padEnd(Math.ceil(raw.length/4)*4))
    const words=(...w)=>Buffer.from(new Uint32Array(w).buffer)
    const bytes=Buffer.concat([words(0x46546c67,2,28+json.length+byteLength,json.length,0x4e4f534a),json,
      words(byteLength,0x004e4942),...attrs.map(a=>Buffer.from(a.buffer))])
    const height=span.y,hash=createHash('sha256').update(bytes).digest('hex')
    return {bytes,asset:{id,name,height,radius,hash,source:'造境 · 程序建模 / props.mjs',license:'项目原创',
      bounds:{width:span.x/height,depth:span.z/height,low:0}}}
  }
  return {box,ball,cone,ring,beam,finish,add}
}
