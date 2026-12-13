import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {Vector3,Quaternion,Group} from 'three'
import {out} from './build.mjs'
import {rigModule,gltf} from './rig.mjs'
const vec=()=>new Vector3()
const deg=180/Math.PI
const change=(a,b)=>a.angleTo(b)*deg
const max=(rows,k)=>rows.reduce((a,b)=>a[k]>=b[k]?a:b)
const width=(rows,k)=>Math.max(...rows.map(r=>r[k]))-Math.min(...rows.map(r=>r[k]))
export function record(actor,held,s,fps=30){
  const {root}=actor
  const bone=n=>root.getObjectByName(n)
  const pos=n=>root.worldToLocal(bone(n).getWorldPosition(vec()))
  const mesh=root.getObjectsByProperty('isSkinnedMesh',true).find(o=>o.name.endsWith('_Feet'))
  const attr=mesh.geometry.attributes.position
  const rows=[]
  const support={}
  const samples={}
  let prev
  for(let f=0;f<=Math.ceil((s.release+s.recovery+(['cast','gather'].includes(s.action)?(s.count-1)*s.interval:0))*fps);f++){
    const time=f/fps
    actor.sample({...s,time,duration:s.release+s.recovery,channel:{count:s.count,interval:s.interval}})
    held.update(actor,s,time)
    const side=s.hand==='left'?'l':'r'
    const hip=pos('pelvis'),shoulder=pos('upperarm_'+side),elbow=pos('lowerarm_'+side),wrist=pos('hand_'+side),hand=root.worldToLocal(actor.point(s.hand))
    const prop=held.root.quaternion.clone()
    const row={f,hipZ:hip.z,hipY:hip.y,shoulderZ:shoulder.z,elbowZ:elbow.z,handX:hand.x,handY:hand.y,handZ:hand.z,
      low_l:Infinity,low_r:Infinity,propSpeed:prev&&s.prop!=='none'?change(prev.prop,prop)*fps:0}
    const v=vec()
    for(let i=0;i<attr.count;i++){
      const y=mesh.getVertexPosition(i,v).applyMatrix4(mesh.matrixWorld).y-root.position.y
      const foot=attr.getX(i)>0?'l':'r'
      const k='low_'+foot
      if(!f&&y<row[k])samples[foot]=i
      row[k]=Math.min(row[k],y)
    }
    row.low=Math.min(row.low_l,row.low_r)
    const now={prop}
    for(const j of ['l','r']){
      const sole=mesh.getVertexPosition(samples[j],vec()).applyMatrix4(mesh.matrixWorld)
      row['soleX_'+j]=sole.x
      row['soleZ_'+j]=sole.z
      const tip=pos('middle_01_'+j),a=pos('hand_'+j),b=pos('lowerarm_'+j)
      const toe=pos('ball_'+j).setY(0)
      support[j]??=toe
      row['toe_'+j]=toe.distanceTo(support[j])
      row['bend_'+j]=change(a.clone().sub(b),tip.sub(a))
      now[j]=bone('hand_'+j).getWorldQuaternion(new Quaternion())
      now['local_'+j]=bone('hand_'+j).quaternion.clone()
      for(const k of [j,'local_'+j]) row['turn_'+k]=prev?change(now[k],prev[k]):0
      now['toe_'+j]=toe
      row['step_'+j]=prev?toe.distanceTo(prev['toe_'+j]):0
    }
    prev=now;rows.push(row)
  }
  const stats={hipTravel:width(rows,'hipZ'),sink:width(rows,'hipY'),arc:width(rows,'handX'),minY:Math.min(...rows.map(r=>r.low))}
  for(const k of ['low','propSpeed','toe_l','toe_r','bend_l','bend_r','turn_l','turn_r','turn_local_l','turn_local_r']){
    const r=max(rows,k);stats[k]=r[k];stats[k+'F']=r.f
  }
  return {stats,rows}
}
if(process.argv[1].endsWith('measure.mjs')){
  const version=process.argv[2]??'after'
  const {rigActor,HeldProps,projectSchema}=await rigModule(version)
  const result={}
  for(const id of ['astral','ember','ranger']){
    const project=projectSchema.parse(JSON.parse(await readFile('contrib/performance/'+(id==='ember'?'swap':'study')+'.skillproject')))
    const actor=rigActor(id,await gltf(id))
    const held=new HeldProps(new Group())
    const a=project.actors[0].pos,b=project.actors[1].pos
    actor.root.position.copy(a)
    actor.root.rotation.y=Math.atan2(b.x-a.x,b.z-a.z)
    for(const s of project.skills){
      const rec=record(actor,held,s)
      result[id+'-'+s.action]=rec
      const {stats:m,rows}=rec
      console.log(id,s.action,['hipTravel','sink','arc','minY','low','propSpeed','toe_l','toe_r','bend_l','bend_r','turn_l','turn_r','turn_local_l','turn_local_r'].map(k=>m[k].toFixed(3)+(m[k+'F']!=null?'@'+m[k+'F']:'')).join(' '))
      if(process.argv.includes('--trace')&&id==='astral'){
        console.log('F / hipY hipZ shZ elZ handX handY handZ soleL soleR')
        for(const r of rows.filter(r=>r.f%4===0))console.log(r.f,['hipY','hipZ','shoulderZ','elbowZ','handX','handY','handZ','low_l','low_r'].map(k=>r[k].toFixed(3)).join(' '))
      }
    }
    held.dispose();actor.dispose()
  }
  await writeFile(join(out,version+'-metrics.json'),JSON.stringify(result))
}
