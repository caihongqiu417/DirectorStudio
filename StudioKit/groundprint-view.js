// MapStudio owns a cached, shared terrain grid. Keep its original attributes,
// material, BVH and indices intact. Only this viewport gets the cut index copy.
// Refined cells reuse the exact base triangles, UVs and soil blend on both sides.
function terrainGrid(stage){
  let mesh
  stage.scene.traverseVisible(node=>{
    if(!mesh&&node.isMesh&&node.userData.terrain&&node.geometry.index)mesh=node
  })
  if(!mesh||Array.isArray(mesh.material))return
  const original=mesh.geometry,p=original.attributes.position,indices=original.index.array
  mesh.updateWorldMatrix(true,false)
  if(!mesh.matrixWorld.equals(new stage.THREE.Matrix4()))return
  let width=1
  while(width<p.count&&p.getZ(width)===p.getZ(0))width++
  const rows=p.count/width
  if(width<2||!Number.isInteger(rows)||rows<2||indices.length!==6*(width-1)*(rows-1))return
  const xs=Array.from({length:width},(_,i)=>p.getX(i))
  const zs=Array.from({length:rows},(_,i)=>p.getZ(i*width))
  if(xs.some((x,i)=>i&&x<=xs[i-1])||zs.some((z,i)=>i&&z<=zs[i-1]))return
  const diagonal=indices[0]===indices[3]||indices[0]===indices[4]||indices[0]===indices[5]
  function first(axis,x){
    let lo=0,hi=axis.length-1
    while(hi-lo>1){
      const k=(hi+lo)>>1
      if(axis[k]<x)lo=k
      else hi=k
    }
    return lo
  }
  function visit(m,add){
    const r=m.extent+.03
    for(let j=first(zs,m.z-r);j<rows-1&&zs[j]<m.z+r;j++){
      for(let i=first(xs,m.x-r);i<width-1&&xs[i]<m.x+r;i++){
        if(xs[i+1]<m.x-r||zs[j+1]<m.z-r)continue
        const key=6*(i+j*(width-1))
        add({key,x:xs[i],z:zs[j],w:xs[i+1]-xs[i],h:zs[j+1]-zs[j],base:i+j*width},m)
      }
    }
  }
  let copy,hidden=new Set()
  function mask(cells){
    if(!cells.size){
      if(copy&&mesh.geometry===copy)mesh.geometry=original
      copy?.dispose();copy=undefined;hidden.clear()
      return
    }
    if(!copy){
      copy=original.clone()
      copy.index.setUsage(stage.THREE.DynamicDrawUsage)
      mesh.geometry=copy
    }
    const index=copy.index
    for(const k of hidden)if(!cells.has(k)){
      index.array.set(indices.subarray(k,k+6),k)
      index.addUpdateRange(k,6);hidden.delete(k)
    }
    for(const k of cells.keys())if(!hidden.has(k)){
      index.array.fill(indices[k],k,k+6)
      index.addUpdateRange(k,6);hidden.add(k)
    }
    if(index.updateRanges.length)index.needsUpdate=true
  }
  return {mesh,visit,mask,width,diagonal,attributes:original.attributes}
}

// A host without a replaceable grid can still show raised banks, and relief
// relative to those banks. The private mesh is buried outside the affected area.
function looseCells(m,add){
  const r=m.extent+.03,w=.4
  for(let i=Math.floor((m.x-r)/w);i*w<m.x+r;i++)
    for(let j=Math.floor((m.z-r)/w);j*w<m.z+r;j++)
      add({key:i+','+j,x:i*w,z:j*w,w,h:w},m)
}

// Retain the original diagonal even on large, sparsely sampled worlds. Only
// descend near contact, so a 12 m base quad does not need 600 x 600 samples.
function leaves(cell,marks,out,key=String(cell.key),u=0,v=0,size=1){
  const w=cell.w*size,h=cell.h*size,x=cell.x+cell.w*u,z=cell.z+cell.h*v
  const local=marks.filter(m=>{
    const dx=Math.max(0,x-m.x,m.x-x-w),dz=Math.max(0,z-m.z,m.z-z-h)
    return dx*dx+dz*dz<(m.extent+.032)**2
  })
  if(local.length&&Math.max(w,h)>.58){
    for(let k=0;k<4;k++)leaves(cell,local,out,key+'/'+k,u+(k%2)*size/2,v+(k>>1)*size/2,size/2)
    return
  }
  const n=local.length?Math.max(2,Math.ceil(Math.max(w,h)/.019)):1
  out.push({key,cell,x,z,w,h,u,v,size,n,marks:local})
}

const fallbackColors={snow:0xd3e0ea,sand:0xc49f6d,mud:0x604536,soil:0x856346}
function prepare(tile,grid,T,surface,sim){
  const {cell,u,v,size,n,x,z,w,h}=tile
  const count=(n+1)**2
  const attrs={}
  if(grid){
    // Barycentric interpolation preserves sloped heights as well as the
    // original terrain shader's custom soil, growth and texture attributes.
    const a=cell.base,b=a+1,c=a+grid.width,d=c+1
    for(const [name,attr] of Object.entries(grid.attributes)){
      const stride=attr.itemSize,buf=attrs[name]=new Float32Array(count*stride)
      for(let j=0,k=0;j<=n;j++)for(let i=0;i<=n;i++){
        const s=u+size*i/n,t=v+size*j/n
        const wd=grid.diagonal?Math.min(s,t):Math.max(0,s+t-1)
        for(let l=0;l<stride;l++){
          buf[k++]=attr.getComponent(a,l)*(1-s-t+wd)+attr.getComponent(b,l)*(s-wd)+
            attr.getComponent(c,l)*(t-wd)+attr.getComponent(d,l)*wd
        }
      }
    }
  }else{
    attrs.position=new Float32Array(3*count)
    attrs.normal=new Float32Array(3*count)
    attrs.color=new Float32Array(3*count)
  }
  // A coarse, cached support mask keeps a footprint spanning a coastline off
  // water and rock. Avoid invoking the full map query for every render vertex.
  const pitch=.055
  const support=new Map(),allowed=new Uint8Array((n+3)**2)
  for(let j=-1,k=0;j<=n+1;j++)for(let i=-1;i<=n+1;i++,k++){
    const px=x+i*w/n,pz=z+j*h/n
    const ix=Math.floor(px/pitch),iz=Math.floor(pz/pitch),key=ix+','+iz
    if(!support.has(key))support.set(key,surface((ix+.5)*pitch,(iz+.5)*pitch))
    const site=support.get(key)
    allowed[k]=sim.accepts(site)?1:0
    if(!grid&&i>=0&&j>=0&&i<=n&&j<=n){
      const p=(i+j*(n+1))*3,base=surface(px,pz)
      attrs.position.set([px,(base?.height??0)-.004,pz],p)
      attrs.normal.set([base?.normal?.x??0,base?.normal?.y??1,base?.normal?.z??0],p)
      new T.Color(fallbackColors[base?.material]??fallbackColors.soil).toArray(attrs.color,p)
    }
  }
  tile.allowed=allowed
  tile.attrs=attrs
  tile.offset=new Float32Array(allowed.length)
}

function computeProfiles(tile,sim){
  const {x,z,w,h,n,allowed}=tile
  tile.profiles=tile.marks.map(mark=>{
    const buf=new Float32Array(allowed.length)
    for(let j=-1,k=0;j<=n+1;j++)for(let i=-1;i<=n+1;i++,k++)
      if(allowed[k])buf[k]=sim.profile(mark,x+w*i/n,z+h*j/n)
    return buf
  })
}

function displace(tile,geometry,loose){
  const {n,attrs,first,offset,profiles,marks,w,h}=tile
  const {position,normal,color}=geometry.attributes
  const row=n+3
  offset.fill(0)
  for(let r=0;r<marks.length;r++){
    const values=profiles[r],depth=marks[r].depth
    for(let k=0;k<values.length;k++){
      const y=values[k]*depth
      if(y<0?y<offset[k]:offset[k]>=0&&y>offset[k])offset[k]=y
    }
  }
  for(let j=0,p=0;j<=n;j++)for(let i=0;i<=n;i++,p+=3){
    const k=(j+1)*row+i+1,index=first*3+p,dy=offset[k]
    const height=loose?(dy<0?Math.min(.007,-dy*.9):dy*1.4):dy
    position.array[index+1]=attrs.position[p+1]+height
    const gx=(offset[k+1]-offset[k-1])*n/(2*w),gz=(offset[k+row]-offset[k-row])*n/(2*h)
    const ny=attrs.normal[p+1]
    let nx=attrs.normal[p]-gx*ny,nz=attrs.normal[p+2]-gz*ny
    const scale=dy||gx||gz?1/(Math.sqrt(nx*nx+ny*ny+nz*nz)||1):1
    normal.array[index]=nx*scale;normal.array[index+1]=ny*scale;normal.array[index+2]=nz*scale
    if(color){
      const shade=1+Math.max(-.54,Math.min(.22,dy*27))
      for(let c=0;c<3;c++)color.array[index+c]=attrs.color[p+c]*shade
    }
  }
}

export function createGroundprintView(stage,{createGroundprint,surface=stage.surface, ...rules}={}){
  const {THREE:T,scene}=stage
  surface??=((x,z)=>({height:stage.ground(x,z),material:'soil'}))
  const sim=createGroundprint({...rules,surface})
  const grid=terrainGrid(stage)
  const material=grid?.mesh.material??new T.MeshStandardMaterial({vertexColors:true,roughness:.9})
  let mesh,capacity=0,cache=new Map(),revision=-1,last=-1,disposed=false
  function allocate(count,attrs){
    if(count<=capacity)return
    capacity=Math.max(count,Math.ceil(capacity*1.5),2048)
    const geo=new T.BufferGeometry()
    for(const name of Object.keys(attrs)){
      const size=grid?.attributes[name].itemSize??3
      geo.setAttribute(name,new T.BufferAttribute(new Float32Array(capacity*size),size).setUsage(T.DynamicDrawUsage))
    }
    geo.setIndex(new T.BufferAttribute(new Uint32Array(6*capacity),1).setUsage(T.DynamicDrawUsage))
    if(mesh){mesh.geometry.dispose();mesh.geometry=geo;return}
    mesh=new T.Mesh(geo,material)
    mesh.name='Groundprint'
    mesh.frustumCulled=false
    mesh.castShadow=grid?.mesh.castShadow??false
    mesh.receiveShadow=grid?.mesh.receiveShadow??true
    scene.add(mesh)
  }
  function layout(){
    const cells=new Map(),tiles=[],next=new Map(),visit=grid?.visit??looseCells
    // Budget whole marks newest first. Never drop a triangle after masking it.
    let area=0
    for(let i=sim.marks.length-1;i>=0&&area<48;i--){
      const mark=sim.marks[i]
      visit(mark,(cell,m)=>{
        if(!cells.has(cell.key)){
          cells.set(cell.key,{cell,marks:[]})
          area+=Math.min(cell.w*cell.h,4*(m.extent+.58)**2)
        }
        cells.get(cell.key).marks.push(m)
      })
    }
    for(const {cell,marks} of cells.values())leaves(cell,marks,tiles)
    let count=0
    for(let tile of tiles){
      const old=cache.get(tile.key)
      if(old&&old.n===tile.n&&old.marks.length===tile.marks.length&&old.marks.every((m,i)=>tile.marks[i]===m)){
        tile=old
      }else{
        if(old&&old.n===tile.n){
          tile.allowed=old.allowed;tile.attrs=old.attrs;tile.offset=old.offset
        }else prepare(tile,grid,T,surface,sim)
        computeProfiles(tile,sim)
      }
      tile.first=count;count+=(tile.n+1)**2
      next.set(tile.key,tile)
    }
    cache=next
    if(!count){
      if(mesh)mesh.visible=false
      grid?.mask(cells)
      return
    }
    allocate(count,cache.get(tiles[0].key).attrs)
    const geo=mesh.geometry,indices=geo.index.array
    let t=0
    for(const {n,first,attrs} of cache.values()){
      for(const [name,attribute] of Object.entries(geo.attributes))
        attribute.array.set(attrs[name],first*attribute.itemSize)
      for(let j=0;j<n;j++)for(let i=0;i<n;i++){
        const a=first+i+j*(n+1),b=a+1,c=a+n+1,d=c+1
        indices[t++]=a;indices[t++]=c;indices[t++]=grid?.diagonal===false?b:d
        indices[t++]=grid?.diagonal===false?c:a;indices[t++]=d;indices[t++]=b
      }
    }
    geo.index.clearUpdateRanges();geo.index.addUpdateRange(0,t);geo.index.needsUpdate=true
    for(const attr of Object.values(geo.attributes)){
      attr.clearUpdateRanges();attr.addUpdateRange(0,count*attr.itemSize);attr.needsUpdate=true
    }
    geo.setDrawRange(0,t)
    grid?.mask(cells)
    mesh.visible=true
  }
  function draw(){
    if(disposed)return
    const change=revision!==sim.revision
    if(!change&&sim.time-last<1/20)return
    if(change){layout();revision=sim.revision}
    last=sim.time
    if(!mesh?.visible)return
    const geo=mesh.geometry
    let count=0
    for(const tile of cache.values()){
      displace(tile,geo,!grid)
      count+=(tile.n+1)**2
    }
    for(const name of ['position','normal','color']){
      const attr=geo.attributes[name]
      if(attr){
        attr.clearUpdateRanges();attr.addUpdateRange(0,count*attr.itemSize);attr.needsUpdate=true
      }
    }
    geo.boundingSphere=null
  }
  function reset(){
    sim.reset();cache.clear();grid?.mask(new Map())
    if(mesh){mesh.removeFromParent();mesh.geometry.dispose();mesh=undefined}
    capacity=0;last=revision=-1
  }
  function dispose(){
    if(disposed)return
    reset();disposed=true
    if(!grid)material.dispose()
  }
  return {step:(dt,input)=>{if(!disposed)return sim.step(dt,input)},draw,reset,dispose,setRules:changes=>{reset();sim.setRules(changes)},simulation:sim}
}
