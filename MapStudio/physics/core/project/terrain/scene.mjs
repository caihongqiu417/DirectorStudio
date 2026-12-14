import {zipSync} from 'fflate'
import {bytesOf,dropKeys,readPack,sha} from '../pack.mjs'
import {mannequin,solid,check,block} from './geometry.mjs'

const position=([x,y,z])=>({x:-x,y,z})
const identity={position:[0,0,0],rotation:[0,0,0,1],scale:[1,1,1]}
const actorAt=(frames,id)=>frames.map(f=>f.actors.find(a=>a.id===id)?.joints)
const sizes=[.55,.46,.34]
const body=(f,id)=>f.bodies.find(b=>b.id===id)

export function tiles(nx,nz,duration){
  const max=Math.min(1200,Math.floor(300000/duration))
  check([nx,nz,duration].every(Number.isSafeInteger)&&duration>=2&&duration<=360&&nx>1&&nz>1&&nx*nz<=200000,'表面帧数或网格尺寸超出支持范围')
  const width=Math.min(nx,Math.floor(Math.sqrt(max)))
  const height=Math.floor(max/width)
  const result=[]
  for(let z=0;z<nz-1;z+=height-1)for(let x=0;x<nx-1;x+=width-1){
    const w=Math.min(width,nx-x),h=Math.min(height,nz-z)
    const indices=[],cells=[]
    for(let j=0;j<h;j++)for(let i=0;i<w;i++){
      const k=cells.push((z+j)*nx+x+i)-1
      if(i&&j)indices.push(k-w-1,k-1,k,k-w-1,k,k-w)
    }
    result.push({cells,indices})
  }
  return result
}
export function surfaces(frames){
  const all=[]
  for(const item of frames[0].channels.cloth?.items??[]){
    const rows=frames.map(f=>f.channels.cloth.items.find(i=>i.id===item.id))
    const key=JSON.stringify(item.triangles)
    check(rows.every(r=>r&&r.vertices.length===item.vertices.length&&JSON.stringify(r.triangles)===key)&&
      item.vertices.length<=1200&&item.triangles.length<=3000&&item.vertices.length*rows.length<=300000,'布面拓扑改变或超出单块缓存容量')
    all.push({id:item.id,kind:'cloth',name:'挂布',edge:'+Y',indices:item.triangles.flat(),
      color:[.86,.28,.065],contacts:rows.reduce((s,r)=>s+r.metrics.hits.length,0),frames:rows.map(r=>r.vertices.flat())})
  }
  for(const area of frames[0].channels.environment?.surfaces??[]){
    if(area.kind!=='water')continue
    const rows=frames.map(f=>f.channels.environment.surfaces.find(s=>s.id===area.id))
    const {nx,nz,bounds:[x,z],dx,dz,y}=area
    check(rows.every(a=>a?.height?.length===nx*nz&&a.nx===nx&&a.dx===dx&&a.dz===dz&&a.y===y&&
      a.bounds[0]===x&&a.bounds[1]===z),'水面高度场与首帧不符')
    for(const [i,{cells,indices}] of tiles(nx,nz,frames.length).entries()){
      const data=rows.map(a=>cells.flatMap(k=>[x+(k%nx)*dx,y+a.height[k],z+Math.floor(k/nx)*dz]))
      all.push({id:area.id+'-'+i,kind:'water',name:'水面缓存 '+(i+1),edge:'+X',indices,contacts:0,
        color:[.065,.32,.52],frames:data})
    }
  }
  return all
}
export async function encodeDocument(doc,models){
  const files={'project.director':bytesOf(doc)}
  for(const [digest,bytes] of models){
    check(await sha(bytes)===digest,'模型摘要已经改变')
    files['Models/'+digest+'.glb']=bytes
  }
  const entries=await Promise.all(Object.entries(files).map(async([name,b])=>await sha(b)+'  '+name+'\n'))
  files['package.sha256']=new TextEncoder().encode(entries.join(''))
  const archive=zipSync(files,{level:4,mtime:new Date(2000,0,1)})
  await readPack(archive)
  return archive
}

// Pull positions from the solved SDK stream. World transforms are independent
// of the original level's title, staging axes, actor name and prop labels.
export async function exportScene(take,bind,open){
  const {actor,props}=bind
  const {fps,frames:input}=take
  check(Array.isArray(input)&&input.length>=2&&input.length<=360&&Number.isInteger(fps)&&fps>0&&fps<=120,'当前缓存只支持 2 至 360 帧及整数帧率')
  check(Array.isArray(props)&&props.length>0&&new Set(props).size===props.length,'请选择独立的道具')
  check(typeof actor==='string'&&actor.length>0&&props.every(k=>typeof k==='string'&&k.length>0&&k!==actor),'演员和道具编号无效')
  const solver=open(take)
  const frames=[]
  try{for(let t=0;t<input.length;t++){
    const f=solver.at(t)
    check(f.tick===t,'缺少连续的求解帧')
    frames.push({tick:t,actors:f.actors,channels:{cloth:f.channels.cloth,environment:f.channels.environment},
      bodies:f.bodies.filter(b=>props.includes(b.id))})
  }}finally{solver.dispose()}
  const models=new Map()
  const add=async(data,prefix='glb:')=>{
    const digest=await sha(data)
    models.set(digest,data)
    return prefix+digest
  }
  const joints=actorAt(frames,actor)
  const feet=Object.fromEntries((bind.shoeProxies??take.systems.rigid?.proxies??[]).filter(p=>p.actor===actor&&
    p.joint?.endsWith('Foot')&&p.shapes?.length>=2&&p.shapes.every(s=>s.type==='sphere')).map(p=>[p.joint,p.shapes]))
  const rig=mannequin(joints,fps,feet)
  const asset=await add(rig.bytes,'castglb:')
  const duration=frames.length
  const path=rig.origins.map((p,frame)=>({frame,position:position(p),yaw:0,ease:false}))
  const actions=[{start:0,length:duration,blend:0,clip:rig.clip,speed:1,sourceSeconds:0}]
  const cast={id:actor,name:'排练演员',asset,position:path[0].position,yaw:0,path,actions,face:[],poses:[],keepSourceFeet:true}
  const source={asset,name:'排练骨架',sourceName:'SDK.glb',yaw:0,scale:1,idle:'',walk:'',run:'',joints:[],faces:[]}
  const centre=bind.centre??rig.origins[Math.floor(duration/2)]
  const aim=position([centre[0],.85,centre[2]])
  const shot={id:'wide',name:'固定全身',start:0,keys:[{frame:0,
    position:position([centre[0]+5.4,2.1,centre[2]-1.7]),aim,focal:30,focus:5.8,aperture:5.6}]}
  const doc={version:1,title:take.title+' · '+(bind.version??'试拍'),fps,duration,stage:{set:'Terrain',weather:'Clear',intensity:1,
    hour:14,weatherKeys:[]},actors:[cast],importedCast:[source],props:[],shots:[shot],dialogue:[],lamps:[]}
  const plan={fps,duration,actor,names:rig.names,joints:frames.flatMap((_,t)=>rig.names.flatMap(k=>joints[t][k])),
    tracks:[],panels:[],source:await sha(bytesOf(take))}
  async function append(id,name,data,poses=[identity]){
    check(id&&id!==actor&&!doc.props.some(p=>p.id===id),'道具编号重复')
    const keys=dropKeys(poses.map((p,tick)=>({...p,tick})))
    doc.props.push({id,name,asset:await add(data),position:keys[0].position,rotation:keys[0].rotation,scale:keys[0].scale,
      motion:poses.length>1?keys:[],wear:[],finishes:[],sockets:[]})
    plan.tracks.push({id,frames:poses.map(({position,rotation,scale})=>({position,rotation,scale}))})
  }
  const sc=take.systems.scene.scene
  for(const id of props){
    const rows=frames.map(f=>body(f,id))
    check(rows.every(Boolean),'场景中没有该道具')
    const mesh=sc.meshes?.[rows[0].geometry]
    const name=bind.labels?.[id]||id
    if(mesh){
      const points=[],indices=[]
      for(const p of mesh.primitives){
        const offset=points.length/3
        points.push(...p.positions)
        indices.push(...p.indices.map(k=>k+offset))
      }
      const poses=rows.map(({position,rotation,scale})=>({position,rotation,scale}))
      await append(id,name,solid('Ground',points,indices,bind.colors?.[id]??[.23,.31,.22]),
        poses.every(p=>JSON.stringify(p)===JSON.stringify(poses[0]))?[poses[0]]:poses)
    }else{
      const pieces=rows.map(r=>r.proxies)
      const dims=pieces[0][0]?.size
      check(pieces.every(p=>p.length===1&&p[0].kind==='box'&&JSON.stringify(p[0].size)===JSON.stringify(dims)),
        '未绑定几何的道具需要尺寸不变的独立箱形')
      const poses=pieces.map(([{position,rotation}])=>({position,rotation,scale:identity.scale}))
      const dynamic=take.dynamicIds.includes(id)||!poses.every(p=>JSON.stringify(p)===JSON.stringify(poses[0]))
      await append(id,name,block('Box',dims,bind.colors?.[id]??sizes),dynamic?poses:[poses[0]])
    }
  }
  // A studio floor at Y=0 would obscure valleys and water below the origin.
  // Keep the native terrain underneath the measured performance.
  const low=Math.min(...plan.joints.filter((_,i)=>i%3===1))
  doc.stage.terrain={centerX:aim.x,centerZ:aim.z,width:44,depth:48,baseY:low-2,relief:0,ridge:0,strokes:[]}
  const panels=surfaces(frames)
  for(const p of panels){
    await append(p.id,p.name,solid('Surface',p.frames[0],p.indices,p.color))
    plan.panels.push({id:p.id,kind:p.kind,edge:p.edge,contacts:p.contacts,count:p.frames[0].length/3})
  }
  return {doc,plan,models,panels,archive:await encodeDocument(doc,models)}
}
