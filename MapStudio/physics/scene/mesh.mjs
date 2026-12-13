import { Box3, Matrix4, Vector3, Ray, Triangle } from 'three'
import { check, vector, pose, matrix, zero, unique } from './space.mjs'

// Static GLB subset. Flatten active node transforms once, keep per-primitive
// material, original element order and file hash for triangle witnesses.
export function decodeMesh(bytes, hash) {
  const data = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  const u32 = i=>data.getUint32(i,true)
  check(u32(0)===0x46546c67 && u32(4)===2 && u32(8)===bytes.length && u32(16)===0x4e4f534a,'Invalid GLB')
  const end = 20+u32(12), base = end+8
  const g = JSON.parse(new TextDecoder().decode(bytes.subarray(20,end)))
  check(g.asset?.version==='2.0' && u32(end+4)===0x004e4942 && base+u32(end)<=bytes.length &&
    g.buffers?.length===1 && !g.buffers[0].uri && g.buffers[0].byteLength<=u32(end),'Expected embedded GLB')
  const primitives = [], sockets = [], box = new Box3(), seen = new Set()
  let triangles = 0, budget = 32e6
  function read(id, vertex) {
    const a = g.accessors[id], b = g.bufferViews[a.bufferView]
    const n = vertex ? 3 : 1, step = ({5121:1,5123:2,5125:4,5126:4})[a.componentType]
    const width = step*n, stride = b.byteStride ?? width, offset = a.byteOffset ?? 0
    const start = base+(b.byteOffset??0)+offset
    check(!a.sparse && !a.normalized && b.buffer===0 && !b.extensions?.EXT_meshopt_compression &&
      (vertex ? a.type==='VEC3' && a.componentType===5126 : a.type==='SCALAR' && [5121,5123,5125].includes(a.componentType)) &&
      [a.count,b.byteLength,b.byteOffset??0,offset,stride].every(i=>Number.isSafeInteger(i)&&i>=0) &&
      stride>=width && a.count>0 && (budget-=a.count*n)>=0 &&
      offset+(a.count-1)*stride+width<=b.byteLength && (b.byteOffset??0)+b.byteLength<=g.buffers[0].byteLength,
      'Unsupported GLB accessor or bounds '+id)
    const out = vertex ? new Float32Array(a.count*3) : new Uint32Array(a.count)
    for (let i=0,j=start; i<a.count; ++i,j+=stride) {
      if (vertex) for (let k=0;k<3;k++) out[i*3+k] = data.getFloat32(j+4*k,true)
      else out[i] = step===4 ? u32(j) : step===2 ? data.getUint16(j,true) : data.getUint8(j)
    }
    return out
  }
  function visit(id,parent,depth) {
    check(!seen.has(id) && depth<=128,'GLB node reused or cyclic')
    seen.add(id)
    const node = g.nodes[id]
    check(node.skin==null && !node.extensions?.EXT_mesh_gpu_instancing,'Unsupported skinned or instanced GLB node')
    const local = node.matrix ? new Matrix4().fromArray(vector(node.matrix,16)) :
      matrix(pose(node.translation??zero,node.rotation,node.scale))
    const m = parent.clone().multiply(local), mirrored = m.determinant()<0
    check(Math.abs(m.determinant())>1e-15,'Degenerate GLB transform')
    if (node.name?.startsWith('SOCKET_') && node.name.length>7) {
      const name = node.name.slice(7)
      sockets.push({id:name,kind:name.startsWith('Join_')?'join':'contact',origin:'glb/nodes/'+id,
        local:m.elements.slice(12,15),normal:new Vector3(0,0,1).transformDirection(m).toArray()})
    }
    if (node.mesh!=null) for (const [index,p] of g.meshes[node.mesh].primitives.entries()) {
      check((p.mode??4)===4 && !p.targets?.length && !p.extensions?.KHR_draco_mesh_compression,'Expected static TRIANGLES')
      const positions = read(p.attributes.POSITION,true), count = positions.length/3, v = new Vector3()
      const indices = p.indices==null ? Uint32Array.from({length:count},(_,i)=>i) : read(p.indices,false)
      check(indices.length%3===0 && indices.every(i=>i<count),'Bad triangle indices')
      for (let i=0;i<positions.length;i+=3) {
        v.fromArray(positions,i).applyMatrix4(m).toArray(positions,i)
        box.expandByPoint(v)
      }
      check(positions.every(Number.isFinite),'Invalid GLB positions')
      if (mirrored) for(let i=0;i<indices.length;i+=3) [indices[i+1],indices[i+2]]=[indices[i+2],indices[i+1]]
      triangles += indices.length/3
      primitives.push({node:id,mesh:node.mesh,index,positions,indices,material:p.material??-1,mirrored})
    }
    for (const child of node.children??[]) visit(child,m,depth+1)
  }
  for (const id of g.scenes[g.scene??0].nodes) visit(id,new Matrix4(),0)
  check(triangles>0,'Empty GLB')
  unique(sockets,'socket')
  const materials = (g.materials??[]).map(({name,pbrMetallicRoughness:p},index)=>({
    index,name:name??'',roughness:p?.roughnessFactor??1,metallic:p?.metallicFactor??1
  }))
  return {hash,primitives,triangles,sockets,materials,min:box.min.toArray(),max:box.max.toArray()}
}

function witness(t, target, primitive, face, point, distance) {
  return {distance,point:point.toArray(),normal:t.getNormal(new Vector3()).toArray(),
    barycentric:t.getBarycoord(point,new Vector3()).toArray(),body:target.id,geometry:target.geometry,
    primitive,face,material:target.surfaces[primitive].material,source:'mesh'}
}

// Evaluate in world metres. Nearest points in unscaled mesh space are not
// generally nearest after nonuniform scaling.
export function surfaceQuery(scene, body, {point,direction,maxDistance=Infinity}) {
  if (!body.geometry) return null
  const mesh = scene.meshes[body.geometry], m = matrix(body), reverse = m.determinant()<0
  const origin = new Vector3(...vector(point)), tri = new Triangle(), hit = new Vector3()
  const ray = direction ? new Ray(origin,new Vector3(...vector(direction)).normalize()) : null
  check(!ray || ray.direction.lengthSq()>0,'Zero ray direction')
  let result = null, limit = maxDistance
  if (ray) {
    const bounds = new Box3(new Vector3(...mesh.min),new Vector3(...mesh.max)).applyMatrix4(m)
    if (!ray.intersectsBox(bounds)) return null
  }
  for (const [pi,{positions,indices}] of mesh.primitives.entries()) {
    for (let i=0;i<indices.length;i+=3) {
      tri.a.fromArray(positions,indices[i]*3).applyMatrix4(m)
      tri.b.fromArray(positions,indices[i+(reverse?2:1)]*3).applyMatrix4(m)
      tri.c.fromArray(positions,indices[i+(reverse?1:2)]*3).applyMatrix4(m)
      if (ray) {
        if (!ray.intersectTriangle(tri.a,tri.b,tri.c,false,hit)) continue
      } else {
        if (tri.getArea()===0) continue
        tri.closestPointToPoint(origin,hit)
      }
      const d = origin.distanceTo(hit)
      if (d<=limit && (!result || d<limit)) {
        result = witness(tri,body,pi,i/3,hit,d)
        if (reverse) [result.barycentric[1],result.barycentric[2]]=[result.barycentric[2],result.barycentric[1]]
        limit = d
      }
    }
  }
  return result
}

export function firstSurface(scene,sample,query) {
  let result=null
  for (const body of sample.bodies) {
    if (body.collision==='none') continue
    const hit=surfaceQuery(scene,body,{...query,maxDistance:result?.distance??query.maxDistance})
    if (hit && (!result || hit.distance<result.distance)) result=hit
  }
  return result
}

// A point on the visible mesh is a candidate, not proof of actor contact.
export function suggestAnchor(scene,body,id,query) {
  const hit=surfaceQuery(scene,body,query)
  if (!hit) return null
  const m=matrix(body)
  return {witness:hit,anchor:{id,kind:'contact',
    local:new Vector3(...hit.point).applyMatrix4(m.clone().invert()).toArray(),
    normal:new Vector3(...hit.normal).transformDirection(m.transpose()).toArray()}}
}
