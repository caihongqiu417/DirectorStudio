// Millimetre inputs. Closed, star-shaped pieces are split into tetrahedra,
// clipped as polygons, then integrated from their individual centres.
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'

const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]]
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
const mean=a=>{
  let x=0,y=0,z=0
  for(const p of a){x+=p[0];y+=p[1];z+=p[2]}
  return [x/a.length,y/a.length,z/a.length]
}
const norm=v=>v.map(x=>x/Math.sqrt(dot(v,v)))
const eps=1e-8
function plane(face,inside){
  const [a,b,c]=face
  let n=norm(cross(sub(b,a),sub(c,a)))
  if(dot(sub(inside,a),n)>0)n=n.map(x=>-x)
  return [n,dot(n,a)]
}

function clip(faces,[n,d]){
  const parts=[],ends=[]
  let cuts=false
  for(const face of faces){
    const path=[]
    let p=face.at(-1),a=dot(p,n)-d
    if(Math.abs(a)<eps)a=0
    for(const q of face){
      let b=dot(q,n)-d
      if(Math.abs(b)<eps)b=0
      if(b===0)ends.push(q)
      if(a*b<0){
        const w=a/(a-b)
        const r=[p[0]+w*(q[0]-p[0]),p[1]+w*(q[1]-p[1]),p[2]+w*(q[2]-p[2])]
        path.push(r);ends.push(r)
      }
      if(b<=0)path.push(q)
      else cuts=true
      p=q;a=b
    }
    if(path.length>=3)parts.push(path)
  }
  if(!parts.length)return []
  if(!cuts)return faces
  const pts=[]
  for(const p of ends)if(!pts.some(q=>dot(sub(p,q),sub(p,q))<eps*eps))pts.push(p)
  if(pts.length>=3){
    const x=norm(cross(n,Math.abs(n[0])>.8?[0,1,0]:[1,0,0])),y=cross(n,x),o=mean(pts)
    const angle=p=>Math.atan2(dot(sub(p,o),y),dot(sub(p,o),x))
    pts.sort((a,b)=>angle(a)-angle(b))
    parts.push(pts)
  }
  return parts
}

const axes=[[1,0,0],[0,1,0],[0,0,1]]
const boxPlanes=h=>axes.flatMap((n,k)=>[[n,h[k]],[n.map(x=>-x),h[k]]])
const bounds=pts=>{
  const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity]
  for(const p of pts)for(let k=0;k<3;k++){
    if(p[k]<lo[k])lo[k]=p[k]
    if(p[k]>hi[k])hi[k]=p[k]
  }
  return {lo,hi}
}
const apart=(a,b)=>a.lo.some((v,i)=>v>=b.hi[i]||a.hi[i]<=b.lo[i])
function cut(faces,planes){
  for(const pl of planes){
    faces=clip(faces,pl)
    if(faces.length<4)return null
  }
  const pts=faces.flat(),o=mean(pts)
  let sum=0
  for(const face of faces){
    const a=sub(face[0],o)
    for(let i=2;i<face.length;i++)sum+=Math.abs(dot(a,cross(sub(face[i-1],o),sub(face[i],o))))
  }
  if(sum<1e-10)return null
  return {faces,cc:sum/6000,...bounds(pts)}
}

export function closed(faces){
  const edges=new Set()
  for(const face of faces){
    assert.equal(new Set(face).size,3)
    for(let i=0;i<3;i++){
      const edge=[face[i],face[(i+1)%3]].join(',')
      assert(!edges.has(edge),'面重复或绕序有误')
      edges.add(edge)
    }
  }
  for(const key of edges)assert(edges.has(key.split(',').reverse().join(',')),'腿部网格未封口')
}

export function decompose(xyz,faces,h){
  if(!xyz)return []
  const o=mean(xyz),planes=boxPlanes(h),box={lo:h.map(x=>-x),hi:h},pieces=[]
  for(const [i,j,k] of faces){
    const a=xyz[i],b=xyz[j],c=xyz[k]
    assert(dot(sub(a,o),cross(sub(b,o),sub(c,o)))>1e-8,'要求外向闭合网格，中心在所有面内侧')
    if(apart(bounds([o,a,b,c]),box))continue
    const sides=[[a,b,c],[o,a,b],[o,b,c],[o,c,a]]
    const part=cut(sides,planes)
    if(!part)continue
    const ctr=mean([o,a,b,c])
    part.planes=sides.map(f=>plane(f,ctr))
    pieces.push(part)
  }
  return pieces
}

function overlap(a,b){
  const shared=[]
  for(const x of a)for(const y of b){
    if(apart(x,y))continue
    const piece=cut(x.faces,y.planes)
    if(piece)shared.push(piece)
  }
  return shared
}

export function union(groups){
  const names=Object.keys(groups),single={},common={}
  let cc=0
  function visit(first,prior,labels){
    for(let i=first;i<names.length;i++){
      const key=names[i],pieces=prior?overlap(prior,groups[key]):groups[key]
      const v=pieces.reduce((s,t)=>s+t.cc,0)
      const tag=[...labels,key]
      if(!labels.length)single[key]=v
      else if(v>0)common[tag.join('+')]=v
      cc+=labels.length%2?-v:v
      if(v>0)visit(i+1,pieces,tag)
    }
  }
  visit(0,null,[])
  assert(cc>=Math.max(0,...Object.values(single))-1e-7)
  return {cc,single,common}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const {faces,half,frames}=JSON.parse(readFileSync(0,'utf8'))
  for(const f of Object.values(faces))closed(f)
  const result=frames.map(frame=>{
    const chunks=Object.fromEntries(Object.keys(faces).map(k=>[k,decompose(frame[k],faces[k],half)]))
    const record=union(chunks)
    if(process.argv.includes('--shells')){
      record.shells=Object.fromEntries(Object.entries(chunks).map(([key,items])=>
        [key,items.flatMap(x=>x.faces.flatMap(f=>f.slice(2).map((q,j)=>[f[0],f[j+1],q])))]))
    }
    return record
  })
  process.stdout.write(JSON.stringify(result))
}
