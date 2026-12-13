/** Original, texture-free display plinth. All dimensions in metres.
 * The two usable stone slabs have different heights. The lower one cannot
 * be found by putting everything on top of the assembly bounding box. */
import {Group,Mesh,MeshStandardMaterial,CylinderGeometry} from 'three'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'

export const stand={
  name:'叠翠双层展台',source:'造境 · tests/table-asset.mjs',license:'项目原创，可随工程使用及修改',
  high:1.04,low:.76,
}

export async function displayGLB(){
  const group=new Group(),parts=new Map()
  group.name='Two stone counters'
  // A displaced modelling origin tests XZ centering and floor normalization.
  group.position.set(.17,-.16,.32)
  const enamel=new MeshStandardMaterial({name:'Peacock',color:0x0d4b50,roughness:.36})
  const ribs=new MeshStandardMaterial({name:'Jade',color:0x257272,roughness:.44})
  const bronze=new MeshStandardMaterial({name:'Honey bronze',color:0xd8a25b,roughness:.32,metalness:.68})
  const stone=new MeshStandardMaterial({name:'Ivory',color:0xf1dfbd,roughness:.57})
  const foot=new MeshStandardMaterial({name:'Umber',color:0x39272b,roughness:.58})
  function add(mat,g,x,y,z){
    if(!parts.has(mat))parts.set(mat,[])
    parts.get(mat).push((g.index?g.toNonIndexed():g).translate(x,y,z))
  }
  function slab(mat,w,h,d,x,y,z,r=.008){
    add(mat,new RoundedBoxGeometry(w,h,d,1,r),x,y,z)
  }
  function counter(x,w,h){
    slab(foot,w-.14,.085,.68,x,.0425,0)
    slab(bronze,w-.092,.018,.726,x,.094,0)
    slab(enamel,w-.080,h-.194,.74,x,(h+.012)/2,0,.022)
    slab(bronze,w-.056,.018,.76,x,h-.082,0)
    slab(foot,w-.046,.013,.772,x,h-.0665,0)
    slab(stone,w,.06,.82,x,h-.03,0,.012)
    // Fluted fronts, inset rails and a raised medallion on either side.
    const pitch=(w-.19)/16
    for(const side of [-1,1]){
      const y=h/2+.012
      for(let i=-8;i<=8;i++){
        slab(ribs,.021,h-.30,.024,x+pitch*i,y,side*.374,.010)
      }
      for(const up of [-1,1])slab(bronze,w-.134,.009,.015,x,y+up*(h-.274)/2,side*.371,.003)
      for(const [r,t,mat,z] of [[.084,.019,bronze,.394],[.071,.009,enamel,.408],[.037,.014,bronze,.419]]){
        add(mat,new CylinderGeometry(r,r,t,32).rotateX(Math.PI/2),x,y,side*z)
      }
    }
  }
  counter(-.55,.90,stand.high)
  counter(.47,1.06,stand.low)
  for(const [material,pieces] of parts)group.add(new Mesh(mergeGeometries(pieces),material))

  // The Node runtime supplies Blob but does not require a browser FileReader.
  const previous=globalThis.FileReader
  if(!previous)globalThis.FileReader=class{
    async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend?.()}
  }
  try{
    return Buffer.from(await new GLTFExporter().parseAsync(group,{binary:true}))
  }finally{
    if(!previous)delete globalThis.FileReader
  }
}
