// 独立审片页，全部样本来自 edit.mjs 的可重开工程。用宿主的蒙皮和两姿势混合。
import * as T from 'three'
import {loadActor} from '../../motion/index.js'
import {overlapPose} from '../../app/chainPose.js'
import {HeldProps} from '../../app/props.js'

const tracks=await fetch('/tracks').then(r=>r.json())
const [lead,other]=await Promise.all(tracks.cross.project.actors.map(a=>loadActor(a.rig)))
const scene=new T.Scene(),camera=new T.PerspectiveCamera(36,16/9,.03,40)
const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true})
renderer.setSize(640,360)
document.body.appendChild(renderer.domElement)
scene.background=new T.Color(0x18263a)
scene.add(lead.root,other.root)
const sun=new T.DirectionalLight(0xffeee0,2.4)
sun.position.set(-4,6,4)
const back=new T.DirectionalLight(0x79ccff,3.2)
back.position.set(2,3,-4)
scene.add(new T.HemisphereLight(0xdaf6ff,0xf8bad6,1.5),sun,back)
const floor=new T.Mesh(new T.CircleGeometry(5.5,80),new T.MeshStandardMaterial({color:0x324356}))
floor.rotation.x=-Math.PI/2
scene.add(floor)
const grid=new T.GridHelper(9,18,0x566472,0x4a6172)
grid.position.y=.001
scene.add(grid)
const held=new HeldProps(scene)
function ring(r,w,color,opacity=1){
  const obj=new T.Mesh(new T.RingGeometry(r-w,r,80),new T.MeshBasicMaterial({color,transparent:true,opacity,depthWrite:false,side:T.DoubleSide}))
  obj.rotation.x=-Math.PI/2
  scene.add(obj)
  return obj
}
const markers=[ring(.34,.015,0x86ffee,.85),ring(.34,.015,0xffca84,.85)]
const wave=ring(1,.036,0x9efaff)
const flash=ring(.34,.042,0xffcd8b)
flash.rotation.x=0
const bone=n=>lead.root.getObjectByName(n)
const vec=()=>new T.Vector3()
const point=n=>bone(n).getWorldPosition(vec()).toArray()
const shoe=lead.root.getObjectsByProperty('isSkinnedMesh',true).find(o=>o.name.endsWith('_Feet'))
function measure(){
  const pos=shoe.geometry.attributes.position
  const result=[Infinity,Infinity]
  const v=vec()
  for(let i=0;i<pos.count;i++){
    const y=shoe.getVertexPosition(i,v).applyMatrix4(shoe.matrixWorld).y
    const j=pos.getX(i)>0?0:1
    result[j]=Math.min(result[j],y)
  }
  return {sole:result,toe:[point('ball_l'),point('ball_r')],hip:point('pelvis'),palm:lead.point('right').toArray(),
    wrist:bone('hand_r').getWorldQuaternion(new T.Quaternion()).toArray(),elbow:point('lowerarm_r'),prop:held.root.quaternion.toArray()}
}
const pose=(s,time)=>({...s,time,duration:s.release+s.recovery})
const idle={action:'idle',duration:1,hand:'right',release:.5,power:1,time:0}
function sample(name,f,metricOnly=false){
  const track=tracks[name]??tracks.cross
  const {project,segments,events}=track
  const row=track.rows[f],t=f/project.fps
  const {pos,local,index,phase,speed,distance}=row
  const seg=segments[index],prev=segments[index-1],next=segments[index+1]
  lead.root.position.copy(pos)
  lead.root.rotation.y=name==='snap'?row.raw:name==='late'?row.late:row.yaw
  const s=seg.move?next.s:seg.s
  if(seg.move){
    const walk={...idle,action:speed>.03?'move':'idle',distance,speed,time:t}
    if(seg.end-t<.14)overlapPose(lead,walk,pose(s,0),1-(seg.end-t)/.14)
    else if(local<.13)overlapPose(lead,prev?pose(prev.s,prev.end-prev.start):idle,walk,local/.13)
    else lead.sample(walk)
    lead.reground?.()
  }else lead.sample(pose(s,phase))
  lead.root.updateMatrixWorld(true)
  held.update(lead,s,seg.move?0:phase)
  const world=['snap','late','cross'].includes(name)?measure():undefined
  if(metricOnly)return {world}
  const event=events.findLast(e=>t+1e-9>=e.time),age=event?t-event.time:0
  const contact=event?.contacts.find(c=>c.target===project.actors[1].id)
  const target=project.actors[1].pos
  other.root.position.copy(target)
  other.root.rotation.y=row.other
  other.sample(contact&&age<.62?{...idle,action:'hit',duration:.62,time:Math.max(0,age)}:{...idle,time:t})
  const fx=name==='film'||name==='mirror'||name==='miss'
  const orbit=name==='film'?.27*Math.sin(t*1.55):0
  if(name==='reverse')camera.position.set(1.7,2.5,-5.8)
  else camera.position.set(5.75*Math.sin(orbit-.13),3.1,5.75*Math.cos(orbit-.13))
  if(name==='miss')camera.position.set(-3,4.65,7.3)
  camera.lookAt(name==='film'?pos.x*.16:0,.79,name==='miss'?1:0)
  for(const [i,o] of [pos,target].entries())markers[i].position.set(o.x,.01,o.z)
  wave.visible=!!(fx&&event&&age<.28)
  flash.visible=!!(fx&&contact&&age<.21)
  if(wave.visible){
    wave.position.set(event.at.x,.018,event.at.z)
    wave.scale.setScalar(.55+Math.max(age,0)*4.4)
    wave.material.opacity=.9*(1-age/.28)
  }
  if(flash.visible){
    flash.position.copy(contact.pos)
    flash.quaternion.copy(camera.quaternion)
    flash.scale.setScalar(.5+age*3.4)
    flash.material.opacity=1-age/.21
  }
  renderer.render(scene,camera)
  return {world,image:renderer.domElement.toDataURL('image/jpeg',.95)}
}
window.sampleFacing=sample

// 单独核对主拍附近的可见蒙皮。以掌心与装饰端点为样本，输出点到三角面的间隙。
window.facingContacts=()=>{
  const results=[]
  const closest=vec(),triangle=new T.Triangle()
  for(const name of ['cross','miss']){
    for(const event of tracks[name].events){
      const frame=Math.round(event.time*tracks[name].project.fps)
      for(const f of [frame-1,frame,frame+1]){
        sample(name,f)
        const palm=lead.point('right')
        const dir=new T.Vector3(0,1,0).transformDirection(held.root.matrixWorld)
        const tip=vec(),tmp=vec()
        let extent=-Infinity
        held.root.traverseVisible(o=>{
          if(!o.isMesh||o.material.isShaderMaterial)return
          const attr=o.geometry.attributes.position
          for(let i=0;i<attr.count;i++){
            tmp.fromBufferAttribute(attr,i).applyMatrix4(o.matrixWorld)
            const d=tmp.dot(dir)
            if(d>extent){extent=d;tip.copy(tmp)}
          }
        })
        let tipGap=Infinity,palmGap=Infinity
        other.root.traverseVisible(o=>{
          if(!o.isSkinnedMesh)return
          const {attributes,index}=o.geometry
          const points=Array.from({length:attributes.position.count},(_,i)=>o.getVertexPosition(i,vec()).applyMatrix4(o.matrixWorld))
          const at=i=>points[index?index.getX(i):i]
          for(let i=0;i<(index?.count??points.length);i+=3){
            triangle.set(at(i),at(i+1),at(i+2))
            tipGap=Math.min(tipGap,triangle.closestPointToPoint(tip,closest).distanceTo(tip))
            palmGap=Math.min(palmGap,triangle.closestPointToPoint(palm,closest).distanceTo(palm))
          }
        })
        results.push({name,f,tipGap,palmGap})
      }
    }
  }
  return results
}
