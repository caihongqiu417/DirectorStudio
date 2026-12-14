import {scene} from '../../../index.mjs'
import {axisAngle,rotate,add,compose} from '../../../actors/math.mjs'
import {bindTake} from '../../bind/index.mjs'
import {createIndexedFloor} from '../cells.mjs'
import {livePreview,fitBed} from '../live/index.mjs'
import {hash} from '../recheck/replay.mjs'
import {edited} from '../../studio/edit.mjs'

const check=(ok,reason)=>{if(!ok)throw Error(reason)}
const up=[0,1,0]
const world=b=>b.position.every(v=>v===0)&&b.rotation.every((v,k)=>v===[0,0,0,1][k])&&b.scale.every(v=>v===1)&&!b.track

// Keep source faces in order. The extraction only changes the delivered mesh
// reference. The authored object keeps its original world transform.
export function excerpt(mesh,bounds,material){
  const [x,z,X,Z]=bounds
  const positions=[],indices=[],sourceFaces=[]
  for(const [pi,part] of mesh.primitives.entries()){
    const p=part.positions
    for(let i=0;i<part.indices.length;i+=3){
      const a=3*part.indices[i],b=3*part.indices[i+1],c=3*part.indices[i+2]
      if(Math.max(p[a],p[b],p[c])<x||Math.min(p[a],p[b],p[c])>X||
        Math.max(p[a+2],p[b+2],p[c+2])<z||Math.min(p[a+2],p[b+2],p[c+2])>Z)continue
      for(const key of [a,b,c]){
        indices.push(indices.length)
        positions.push(p[key],p[key+1],p[key+2])
      }
      sourceFaces.push([pi,i/3])
    }
  }
  if(!indices.length)return null
  const primitive={positions,indices,material}
  return {hash:hash(primitive),source:mesh.hash,sourceFaces,triangles:sourceFaces.length,primitives:[primitive]}
}

function floorMeshes(project,map,bedId,bounds){
  const host=project.systems.scene.scene
  host.meshes={}
  const [x,z,X,Z]=bounds
  const visible=[x-1.7,z-.9,X+1.7,Z+.9]
  const records=[]
  for(const b of host.bodies.filter(b=>b.collision==='floor'&&world(b))){
    const mesh=excerpt(map.meshes[b.geometry],visible,b.id===bedId?1:0)
    if(!mesh)continue
    const rec={id:b.id,original:b.geometry,excerpt:mesh.hash,triangles:mesh.triangles}
    b.geometry=mesh.hash
    b.surfaces=[{id:b.id+'/excerpt',primitive:0,triangles:mesh.triangles,material:mesh.primitives[0].material,role:'floor',origin:'mesh'}]
    host.meshes[mesh.hash]=mesh
    if(b.id===bedId)project.metadata.grade.geometry=rec
    records.push(rec)
  }
  check(project.metadata.grade.geometry,'未找到对应的支撑三角面')
  return records
}

// A prop can leave the walkable corridor. Sample four adjoining strips on
// the underlying terrain. Never extend a flat plane beneath an unmeasured edge.
function shoulders(project,map,bounds,bedId,floor){
  const body=map.bodies.find(b=>b.id!==bedId&&b.collision==='floor'&&b.kind==='terrain'&&world(b))
  if(!body||body.proxies.length)return null
  const sample=createIndexedFloor(map,{ids:[body.id],up:2,down:2})
  const [x,z,X,Z]=bounds,w=1.7,d=.9
  const strips=[[x-w,z-d,x,Z+d],[X,z-d,X+w,Z+d],[x,z-d,X,z],[x,Z,X,Z+d]]
  const shapes=strips.flatMap(b=>fitBed({sample,body:body.id,bounds:b,floor,cell:.32}).shapes)
  const {rigid,scene:host}=project.systems
  check(!rigid.bodies.some(b=>b.id===body.id),'原地形已有碰撞，不叠加试算区')
  rigid.bodies.push({id:body.id,mode:'static',position:[0,0,0],rotation:[0,0,0,1],shapes})
  const terrain=host.scene.bodies.find(b=>b.id===body.id)
  terrain.proxies=shapes.map(({size,offset,rotation},i)=>({id:body.id+'/margin/'+i,kind:'box',
    origin:'sampled-margin',size,position:offset,rotation,ground:true}))
  host.scene.revision=hash([host.scene.revision,body.id,shapes])
  host.layer.base=host.scene.revision
  return {id:body.id,count:shapes.length,strips}
}

function fixtures(source,{cfg,rotation,position,height,bedId}){
  const {id,boxSize,boxMass}=cfg
  const {rigid,scene:host,environment}=source.systems
  const used=new Set([...host.scene.bodies.map(b=>b.id),id,bedId,...environment.surfaces.map(s=>s.id)])
  const trial=[]
  const tag=s=>{
    let name='trial-'+s
    while(used.has(name))name+='_'
    used.add(name)
    trial.push(name)
    return name
  }
  const labels=source.metadata.labels
  function box(key,title,point,size,mode='static',q=rotation,options={}){
    const name=tag(key)
    labels[name]=title
    const body={id:name,position:point,rotation:q,shape:{type:'box',size},mode,...options}
    rigid.bodies.push(body)
    if(mode==='dynamic')source.dynamicIds.push(name)
    host.scene.bodies.push({id:name,kind:'prop',geometry:null,collision:'solid',scale:[1,1,1],
      position:point,rotation:q,anchors:[],surfaces:[],mass:options.mass??null,
      material:{friction:.45,restitution:0},proxies:[{id:name+'/box',kind:'box',local:[0,0,0],size}]})
    return name
  }
  const [forward,across]=cfg.box
  const orientation=compose(rotation,axisAngle(up,cfg.boxYaw))
  const place=position(forward,0,across)
  const bottoms=[-1,1].flatMap(dx=>[-1,1].map(dz=>height(add(place,
    rotate(orientation,[dx*boxSize[0]/2,0,dz*boxSize[2]/2])))))
  place[1]=Math.max(...bottoms)+boxSize[1]/2+.005
  const crate=box('crate','试摆箱',place,boxSize,'dynamic',orientation,{mass:boxMass})
  environment.probes.push({id:JSON.stringify(['body',crate]),body:crate,offset:[0,0,0],
    radius:Math.min(...boxSize)/2,mass:boxMass,load:9.81*boxMass})
  const [gx,gz]=cfg.gate,[cx,cz]=cfg.cloth
  const pole=(k,title,x,z,top)=>{
    const p=position(x,0,z),y=height(p)
    p[1]=(top+y)/2
    return box(k,title,p,[.07,top-y,.07])
  }
  const gateY=height(position(gx,0,gz))+.87
  const post=pole('post','试摆铰柱',gx,gz-.04,gateY+.28)
  const gate=box('gate','试摆活动挡板',position(gx,gateY,gz+.355),[.045,.56,.71],'dynamic',
    rotation,{mass:2.4,angularDamping:1.6,friction:.28,restitution:0})
  const joint=tag('hinge')
  rigid.joints=[{id:joint,type:'hinge',parent:post,child:gate,axis:up,
    pivot:position(gx,gateY,gz),limits:[0,Math.PI*.51]}]
  const top=height(position(cx,0,cz))+1.68,start=cz-.11,end=cz+1.12
  pole('mast','试摆挂布立柱',cx,end,top)
  box('rail','试摆横杆',position(cx,top+.03,(start+end)/2),[.06,.06,end-start+.06])
  const vertices=[],pins=[],triangles=[],cols=4,rows=19
  for(let j=0;j<=rows;j++)for(let i=0;i<=cols;i++){
    const k=vertices.length
    vertices.push(position(cx,top-1.06*j/rows,start+.22*i/cols))
    if(!j)pins.push({index:k})
    if(i&&j){
      const a=k-cols-2
      triangles.push([a,a+1,k],[a,k,k-1])
    }
  }
  const parts=[['Chest','Pelvis',.115],['Neck','Chest',.09],['Head','Head',.104]]
  for(const s of ['Left','Right'])parts.push([s+'UpperArm',s+'Forearm',.047],[s+'Forearm',s+'Hand',.034],[s+'Hand',s+'Hand',.035])
  const strip=tag('strip')
  labels[strip]='试摆挂布'
  source.systems.cloth={hz:240,iterations:5,items:[{id:strip,kind:'cloth',vertices,pins,triangles,damping:3.1}],
    colliders:parts.map(([jointA,jointB,radius])=>({id:jointA,actor:id,jointA,jointB,radius}))}
  host.scene.revision=hash([host.scene.revision,trial,host.scene.bodies,rigid.joints])
  host.layer.base=host.scene.revision
  return {trial,crate,gate,strip,joint}
}

export function stageWalk(map,clip,cfg){
  check(map.coordinates==='RH_Y_UP_METRES_XYZW'&&cfg.fps===map.fps,'请核对世界米制坐标和采样率')
  const {id,anchor,yaw,bounds,waterY,waterDepth,cell}=cfg
  const rotation=axisAngle(up,yaw)
  const position=(x,y,z)=>add([anchor[0],0,anchor[2]],rotate(rotation,[x,y,z]))
  const sample=createIndexedFloor(map,{up:2,down:2})
  const seed=sample(anchor)
  check(seed.valid,'请把试摆基准放在可确认的地面')
  const bedId=seed.body,floor=seed.point[1]
  const height=p=>{
    const h=sample([p[0],floor,p[2]])
    check(h.valid&&h.body===bedId&&h.normal[1]>.75,'试摆范围内地面编号改变或坡度过大')
    return h.point[1]
  }
  const [x,z,X,Z]=bounds
  const layer=scene.makeLayer(map,[{id:bedId,proxies:[{kind:'box',size:[X-x,.10,Z-z],local:[(x+X)/2,floor-.05,(z+Z)/2]}]}])
  let waterId='trial-water'
  while(map.bodies.some(b=>b.id===waterId))waterId+='_'
  const offset=add(position(...cfg.motionOffset),[0,floor,0])
  const {take:source,diagnostics}=bindTake({scene:map,auto:false,layer,floor,
    tracks:[{...clip,id,offset,yaw,rig:{heel:.045,toe:.02},footLoad:300}],
    surfaces:[{id:waterId,kind:'water',bounds,cell:.06,depth:waterDepth,y:waterY}]})
  source.title=cfg.title??'新场地行走试拍'
  source.metadata={sceneBase:map.revision,labels:{...Object.fromEntries(map.bodies.map(b=>[b.id,b.name])),
    [id]:'试拍演员',[waterId]:'试摆积水'}}
  source.systems.environment.fields=true
  const extras=fixtures(source,{cfg,rotation,position,height,bedId})
  const {project}=livePreview(source,id,{revision:map.revision,sample,bedId,waterId,cell})
  const margins=shoulders(project,map,bounds,bedId,floor)
  const geometry=floorMeshes(project,map,bedId,bounds)
  project.metadata.levelWalk=source
  project.metadata.port={world:map.worldId,revision:map.revision,worldSHA256:map.source.worldSHA256,
    sourceBodies:map.bodies.length,geometry,margins,extras:{...extras,waterId,actor:id},yaw,offset}
  project.metadata.description='保留造境原物件，沿实测三角面贴坡。演员、积水、箱子、挡板和挂布是另加的试摆内容。'
  const sole=edited(project,{action:'sole',id,value:[0,0,0]})
  const driven=edited(sole,{action:'calf',id})
  return {source,project,driven,diagnostics,extras,sample}
}
