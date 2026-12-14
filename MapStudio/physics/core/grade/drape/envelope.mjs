import {add,sub,mul,dot,norm} from '../../../cloth/contact.mjs'
const need=(v,reason)=>{if(!v)throw Error(reason)}
const vec=p=>Array.isArray(p)&&p.length===3&&p.every(Number.isFinite)
const avg=ps=>mul(ps.reduce((a,p)=>add(a,p),[0,0,0]),1/ps.length)
const unit=p=>mul(p,1/norm(p))

// Faces sharing at least one vertex must use the same hull. A convex
// capsule enclosing all vertices also encloses each of those triangles.
export function islands(count,faces){
  need(Number.isSafeInteger(count)&&count>=3&&faces.length>0,'没有演员表面')
  const parents=Array.from({length:count},(_,i)=>i)
  const root=i=>{
    while(parents[i]!==i){
      parents[i]=parents[parents[i]]
      i=parents[i]
    }
    return i
  }
  const used=new Set()
  for(const face of faces){
    need(Array.isArray(face)&&face.length===3&&face.every(k=>Number.isInteger(k)&&k>=0&&k<count),'蒙皮面号无效')
    for(const k of face){
      parents[root(k)]=root(face[0])
      used.add(k)
    }
  }
  const grouped=new Map()
  for(const k of [...used].sort((a,b)=>a-b)){
    const id=root(k)
    if(!grouped.has(id))grouped.set(id,[])
    grouped.get(id).push(k)
  }
  return [...grouped.values()]
}

function weights(rest){
  const c=avg(rest)
  const offsets=rest.map(v=>sub(v,c))
  // Use the same vertex coefficients to transport the dominant axis across
  // poses. This avoids orientation flips from separate per-frame PCA.
  const score=v=>offsets.reduce((a,p)=>add(a,mul(p,dot(p,v))),[0,0,0])
  let axis=null,largest=0
  for(const guess of [[1,0,0],[0,1,0],[0,0,1]]){
    let v=guess
    for(let k=0;k<28;k++){
      const u=score(v)
      if(norm(u)<1e-12)break
      v=unit(u)
    }
    const s=dot(v,score(v))
    if(s>largest){axis=v;largest=s}
  }
  need(largest>1e-10,'表面退化，无法取得稳定的长轴')
  return offsets.map(p=>dot(p,axis)/largest)
}

export function cover(vertices,n,indices,margin=0){
  need(indices.length>=3&&n>=1&&Number.isSafeInteger(n)&&Number.isFinite(margin)&&margin>=0,'碰撞余量或帧数无效')
  const part=t=>indices.map(i=>{
    const v=vertices(t)[i]
    need(vec(v),'缺少逐帧顶点或含有无效坐标')
    return v
  })
  const w=weights(part(0))
  let maxR2=0
  const samples=Array.from({length:n},(_,t)=>{
    const ps=part(t)
    const c=avg(ps)
    const v=ps.reduce((q,p,i)=>add(q,mul(sub(p,c),w[i])),[0,0,0])
    need(norm(v)>1e-6,'表面运动使长轴退化')
    const axis=unit(v)
    const points=ps.map(p=>{
      const d=sub(p,c),s=dot(axis,d)
      const r2=Math.max(0,dot(d,d)-s*s)
      maxR2=Math.max(maxR2,r2)
      return [s,r2]
    })
    return {c,axis,points}
  })
  const radius=Math.sqrt(maxR2)+margin
  need(radius>1e-5,'衣料碰撞需要实体宽度')
  const endpoints=samples.map(({c,axis,points})=>{
    let lo=Infinity,hi=-Infinity
    for(const [s,r2] of points){
      const allowance=Math.sqrt(Math.max(0,radius*radius-r2))
      lo=Math.min(lo,s+allowance)
      hi=Math.max(hi,s-allowance)
    }
    if(lo>hi)lo=hi=(lo+hi)*.5
    return [lo,hi].map(t=>add(c,mul(axis,t)))
  })
  return {radius,endpoints}
}

export function fitMesh(grab,margin=.0001){
  const {vertices,triangles}=grab
  const groups=islands(vertices(0).length,triangles)
  return groups.map(ids=>cover(vertices,grab.meta.frames,ids,margin))
}

export function mount(project,actor,capsules,replace){
  const config=project.systems.cloth
  const old=new Set(replace)
  need(capsules.length&&old.size===replace.length&&replace.every(id=>config.colliders.some(c=>c.actor===actor&&c.id===id)),'替换清单与演员不符')
  need(config.colliders.filter(c=>old.has(c.id)).length===old.size,'碰撞编号不唯一')
  const result=config.colliders.filter(c=>!old.has(c.id))
  const next=project.frames.map(f=>{
    const a=f.actors.filter(a=>a.id===actor)
    need(a.length===1&&a[0].joints,'缺少对应演员或演员编号重复')
    return {...a[0].joints}
  })
  for(const [index,{radius,endpoints}] of capsules.entries()){
    const id='skin/'+actor+'/'+index,jointA=id+'/a',jointB=id+'/b'
    need(radius>0&&Number.isFinite(radius)&&endpoints.length===next.length&&
      !result.some(c=>c.id===id),'胶囊尺寸、编号或帧段不匹配')
    for(let i=0;i<next.length;i++){
      const [a,b]=endpoints[i],j=next[i]
      need(vec(a)&&vec(b)&&!Object.hasOwn(j,jointA)&&!Object.hasOwn(j,jointB),'缺失或重复碰撞端点')
      j[jointA]=a.slice();j[jointB]=b.slice()
    }
    result.push({actor,id,jointA,jointB,radius})
  }
  for(let i=0;i<next.length;i++)project.frames[i].actors.find(a=>a.id===actor).joints=next[i]
  config.colliders=result
}
