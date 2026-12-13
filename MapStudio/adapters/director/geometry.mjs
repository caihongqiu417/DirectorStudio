/** Director queries the highest triangle of every walkable StageProp. Split
 * the actual plinth and steps from an enterable structure, otherwise either
 * the roof becomes the floor or the actor walks below the landing.
 *
 * This operates only on our published, indexed, static building primitives.
 * Whole connected shells stay together. Input positions, UVs, normals, colours
 * and images are copied exactly. No overlay geometry or fake collision floor. */
import {landing} from '../../dist/sdk/structure.js'
const alignment=n=>Math.ceil(n/4)*4
const components={SCALAR:1,VEC2:2,VEC3:3,VEC4:4}

function writeGlb(doc,chunks){
  const json=Buffer.from(JSON.stringify(doc))
  const length=alignment(json.length)
  const size=chunks.reduce((total,b)=>total+b.byteLength,0)
  const header=Buffer.alloc(28+length,32)
  header.write('glTF',0)
  header.writeUInt32LE(2,4)
  header.writeUInt32LE(header.length+size,8)
  header.writeUInt32LE(length,12)
  header.write('JSON',16)
  json.copy(header,20)
  header.writeUInt32LE(size,20+length)
  header.writeUInt32LE(0x004e4942,24+length)
  return Buffer.concat([header,...chunks])
}

// Native PropGlb only supports UV0 without a material transform. A shared
// affine transform can be folded into the vertices before they reach Unity.
// Reject incompatible channels instead of silently misaligning normal or AO.
export function bakeUV(bytes){
  const end=20+bytes.readUInt32LE(12)
  const doc=JSON.parse(bytes.toString('utf8',20,end))
  const extension='KHR_texture_transform'
  if(!doc.extensionsUsed?.includes(extension))return bytes
  const binary=bytes.subarray(end+8),chunks=[binary]
  let size=binary.length
  const transforms=doc.materials.map(m=>{
    const all=new Set()
    function collect(obj){
      for(const [name,value] of Object.entries(obj)){
        if(name.endsWith('Texture')&&Number.isInteger(value?.index)){
          const t=value.extensions?.[extension]??{}
          if((t.texCoord??value.texCoord??0)!==0)throw Error('片场仅支持第一套纹理坐标')
          const [x,y]=t.offset??[0,0],[u,v]=t.scale??[1,1],angle=t.rotation??0
          if((angle||u<=0||v<=0)&&name==='normalTexture')throw Error('片场法线贴图旋转或镜像需要重建切线')
          all.add(JSON.stringify([x,y,u,v,angle]))
          value.texCoord=0
          if(value.extensions){
            delete value.extensions[extension]
            if(!Object.keys(value.extensions).length)delete value.extensions
          }
        }else if(value&&typeof value==='object')collect(value)
      }
    }
    collect(m)
    if(all.size>1)throw Error('片场要求同一材质的贴图变换一致')
    return all.size?JSON.parse([...all][0]):null
  })
  for(const mesh of doc.meshes)for(const p of mesh.primitives){
    const tr=transforms[p.material]
    if(!tr)continue
    const [x,y,u,v,angle]=tr
    if(!x&&!y&&u===1&&v===1&&!angle)continue
    const a=doc.accessors[p.attributes.TEXCOORD_0]
    if(!a||a.componentType!==5126||a.type!=='VEC2'||a.sparse)throw Error('片场需要浮点 UV0')
    const view=doc.bufferViews[a.bufferView],offset=(view.byteOffset??0)+(a.byteOffset??0)
    const stride=view.byteStride??8
    const out=Buffer.alloc(8*a.count)
    const c=Math.cos(angle),s=Math.sin(angle)
    for(let i=0;i<a.count;i++){
      const tx=binary.readFloatLE(offset+i*stride)*u,ty=binary.readFloatLE(offset+i*stride+4)*v
      out.writeFloatLE(x+c*tx-s*ty,i*8)
      out.writeFloatLE(y+s*tx+c*ty,i*8+4)
    }
    const bufferView=doc.bufferViews.push({buffer:0,byteOffset:size,byteLength:out.length,target:34962})-1
    p.attributes.TEXCOORD_0=doc.accessors.push({bufferView,componentType:5126,type:'VEC2',count:a.count})-1
    chunks.push(out)
    size+=out.length
  }
  doc.buffers=[{byteLength:size}]
  for(const key of ['extensionsUsed','extensionsRequired']){
    if(!doc[key])continue
    doc[key]=doc[key].filter(x=>x!==extension)
    if(!doc[key].length)delete doc[key]
  }
  return writeGlb(doc,chunks)
}

function shells(pos,indices){
  // UV/material seams give adjacent faces separate indices. Weld by position
  // only for connectivity. The actual exported vertices remain independent.
  const ids=new Map(),parent=[]
  const vertex=[]
  for(let i=0;i<pos.length;i+=3){
    const key=pos[i]+','+pos[i+1]+','+pos[i+2]
    if(!ids.has(key)){ids.set(key,parent.length);parent.push(parent.length)}
    vertex.push(ids.get(key))
  }
  function root(i){
    while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i]}
    return i
  }
  for(let i=0;i<indices.length;i+=3){
    const r=root(vertex[indices[i]])
    parent[root(vertex[indices[i+1]])]=r
    parent[root(vertex[indices[i+2]])]=r
  }
  const highest=new Map()
  for(const index of indices){
    const c=root(vertex[index])
    highest.set(c,Math.max(highest.get(c)??-Infinity,pos[3*index+1]))
  }
  const body=[],floor=[]
  for(let i=0;i<indices.length;i+=3){
    const c=root(vertex[indices[i]])
    const out=highest.get(c)<=Math.fround(landing)?floor:body
    out.push(indices[i],indices[i+1],indices[i+2])
  }
  return {body,floor}
}

export function splitFloor(bytes){
  const jsonEnd=20+bytes.readUInt32LE(12)
  const doc=JSON.parse(bytes.toString('utf8',20,jsonEnd))
  const binary=bytes.subarray(jsonEnd+8)
  const buffer=i=>{
    const v=doc.bufferViews[i]
    if(v.buffer)throw Error('建筑拆分要求独立连续缓冲区')
    const offset=v.byteOffset??0
    return binary.subarray(offset,offset+v.byteLength)
  }
  function read(id){
    const acc=doc.accessors[id]
    const data=buffer(acc.bufferView)
    const ctor={5126:Float32Array,5125:Uint32Array,5123:Uint16Array}[acc.componentType]
    if(!ctor||!components[acc.type]||acc.sparse)throw Error('建筑网格属性类型不支持')
    const stride=doc.bufferViews[acc.bufferView].byteStride
    if(stride&&stride!==components[acc.type]*ctor.BYTES_PER_ELEMENT)throw Error('建筑拆分要求独立连续缓冲区')
    return new ctor(data.buffer,data.byteOffset+(acc.byteOffset??0),acc.count*components[acc.type])
  }
  if(doc.meshes.length!==1||doc.nodes.length!==1||doc.nodes[0].mesh!==0)
    throw Error('建筑网格需要一个局部坐标节点')
  const slices=doc.meshes[0].primitives.map(p=>({
    primitive:p,...shells(read(p.attributes.POSITION),read(p.indices))
  }))
  function make(side){
    const chunks=[],views=[],accessors=[],images=[],textures=[],materials=[],primitives=[]
    const imageRefs=new Map(),textureRefs=new Map(),materialRefs=new Map()
    let size=0
    function emit(data,target){
      const view={buffer:0,byteOffset:size,byteLength:data.byteLength,target}
      const padding=alignment(data.byteLength)-data.byteLength
      chunks.push(Buffer.from(data.buffer,data.byteOffset,data.byteLength),Buffer.alloc(padding))
      size+=data.byteLength+padding
      return views.push(view)-1
    }
    function compact(id,values,target){
      const a=doc.accessors[id]
      const width=components[a.type],data=read(id)
      const result=new data.constructor(values.length*width)
      const min=Array(width).fill(Infinity),max=Array(width).fill(-Infinity)
      for(let i=0;i<values.length;i++)for(let k=0;k<width;k++){
        const v=target===34963?values[i]:data[values[i]*width+k]
        result[i*width+k]=v
        min[k]=Math.min(min[k],v);max[k]=Math.max(max[k],v)
      }
      return accessors.push({...a,bufferView:emit(result,target),byteOffset:0,count:values.length,min,max})-1
    }
    function texture(i){
      if(textureRefs.has(i))return textureRefs.get(i)
      const t=doc.textures[i],image=doc.images[t.source]
      if(!imageRefs.has(t.source))
        imageRefs.set(t.source,images.push({...image,bufferView:emit(buffer(image.bufferView))})-1)
      const result=textures.push({...t,source:imageRefs.get(t.source)})-1
      textureRefs.set(i,result)
      return result
    }
    function material(i){
      if(materialRefs.has(i))return materialRefs.get(i)
      const m=structuredClone(doc.materials[i])
      function remap(obj){
        for(const [name,value] of Object.entries(obj)){
          if(name.endsWith('Texture')&&Number.isInteger(value?.index))value.index=texture(value.index)
          else if(value&&typeof value==='object')remap(value)
        }
      }
      remap(m)
      const index=materials.push(m)-1
      materialRefs.set(i,index)
      return index
    }
    for(const slice of slices){
      if(!slice[side].length)continue
      const p=slice.primitive
      const original=[...new Set(slice[side])]
      const mapping=new Map(original.map((id,i)=>[id,i]))
      const attributes=Object.fromEntries(Object.entries(p.attributes).map(([name,id])=>
        [name,compact(id,original,34962)]))
      const indices=compact(p.indices,slice[side].map(id=>mapping.get(id)),34963)
      primitives.push({...p,attributes,indices,material:material(p.material)})
    }
    if(!primitives.length)throw Error('建筑模型缺少独立首层地台或主体')
    const output={...doc,meshes:[{primitives}],materials,accessors,bufferViews:views,buffers:[{byteLength:size}]}
    if(images.length){output.images=images;output.textures=textures}
    else{delete output.images;delete output.textures;delete output.samplers}
    return writeGlb(output,chunks)
  }
  return {floor:make('floor'),body:make('body')}
}
