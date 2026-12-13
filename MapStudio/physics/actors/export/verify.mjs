// Offline verification only. No exporter math, pose state or name lookup is shared with Three.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join,basename} from 'node:path'
import {Quaternion,REVISION,Vector3} from 'three'
import {BVHLoader} from 'three/addons/loaders/BVHLoader.js'
import {readBVH} from '../motion.mjs'
import {exportBVH} from './index.mjs'

const names={Hips:'Pelvis',Spine:'Spine',Spine1:'Chest',Neck:'Neck',Head:'Head'}
const chains={trunk:['Pelvis','Spine','Chest','Neck','Head']}
for(const s of ['Left','Right']){
  for(const [alias,key] of Object.entries({Arm:'UpperArm',ForeArm:'Forearm',Hand:'Hand',UpLeg:'Thigh',Leg:'Shin',Foot:'Foot',ToeBase:'Toes'}))
    names[s+alias]=s+key
  chains[s+'Arm']=['Chest',s+'UpperArm',s+'Forearm',s+'Hand']
  chains[s+'Leg']=['Pelvis',s+'Thigh',s+'Shin',s+'Foot',s+'Toes']
}
const mm=(a,b)=>1000*Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2])
const peak=()=>({max:0,frame:null})
function record(stat,value,frame,key){
  assert.ok(Number.isFinite(value))
  if(stat.frame===null || value>stat.max) Object.assign(stat,{max:value,frame,key})
}
const stats=()=>({...peak(),sum2:0,n:0})
function error(stat,value,t,key){
  record(stat,value,t,key)
  stat.sum2+=value*value
  stat.rms=Math.sqrt(stat.sum2/++stat.n)
}
const delta=(q,last)=>q.angleTo(last)*180/Math.PI

// Evaluate each stored Float32 key directly. No interpolator, loop or end-key wrap.
function threeFK(text,count,fps,unit){
  const {skeleton,clip}=new BVHLoader().parse(text)
  const bones=skeleton.bones.filter(b=>b.name!=='ENDSITE')
  const tracks=new Map(clip.tracks.map(track=>[track.name,track]))
  assert.equal(tracks.size,2*bones.length)
  const localDeg=peak(),worldDeg=peak(),eulerDeg=peak(),perBone={},samples=[],fixed={}
  const rows=text.split('Frame Time:')[1].trim().split('\n').slice(1).map(row=>row.split(/\s+/).map(Number))
  const vec=new Vector3(), previous=new Map()
  assert.equal(rows.length,count)
  for(const b of bones){
    perBone[b.name]={localDeg:peak(),worldDeg:peak(),eulerDeg:peak()}
    if(b.parent) fixed[b.name]={parent:b.parent.name,offsetMm:b.position.length()*1000*unit,driftMm:peak()}
    for(const suffix of ['.position','.quaternion']){
      const track=tracks.get(b.name+suffix)
      assert.equal(track.times.length,count)
      track.times.forEach((s,t)=>assert.equal(s,Math.fround(t/fps)))
    }
  }
  for(let t=0;t<count;t++){
    const frame={}
    assert.equal(rows[t].length,3+3*bones.length)
    for(const b of bones){
      b.position.fromArray(tracks.get(b.name+'.position').values,3*t)
      b.quaternion.fromArray(tracks.get(b.name+'.quaternion').values,4*t).normalize()
    }
    bones[0].updateMatrixWorld(true)
    for(const [i,b] of bones.entries()){
      const key=b.name, prior=previous.get(key), world=b.getWorldQuaternion(new Quaternion()).normalize()
      if(names[key]) frame[names[key]]=vec.setFromMatrixPosition(b.matrixWorld).multiplyScalar(unit).toArray()
      if(b.parent){
        const d=vec.setFromMatrixPosition(b.matrixWorld).distanceTo(new Vector3().setFromMatrixPosition(b.parent.matrixWorld))
        record(fixed[key].driftMm,Math.abs(1000*unit*d-fixed[key].offsetMm),t)
      }
      if(prior){
        const e=3+i*3
        const steps=rows[t].slice(e,e+3).map((v,k)=>Math.abs(v-rows[t-1][e+k]))
        for(const [label,global,value] of [
          ['localDeg',localDeg,delta(b.quaternion,prior.local)],['worldDeg',worldDeg,delta(world,prior.world)],
          ['eulerDeg',eulerDeg,Math.max(...steps)]]){
          record(perBone[key][label],value,t)
          record(global,value,t,key)
        }
      }
      previous.set(key,{local:b.quaternion.clone(),world})
    }
    samples.push(frame)
  }
  return {samples,fixed,turns:{localDeg,worldDeg,eulerDeg,perBone}}
}

const hip=j=>[0,2].map(i=>(j.LeftThigh[i]+j.RightThigh[i])/2)
function travel(frames,point){
  let total=0, [x,z]=point(frames[0])
  for(let i=1;i<frames.length;i++){
    const [u,w]=point(frames[i])
    total+=Math.hypot(x-u,z-w)
    x=u; z=w
  }
  return total
}

function compare(input,decoded){
  const all=stats(),perJoint={},lengths={}
  const paths=point=>({inputM:travel(input,point),outputM:travel(decoded,point)})
  for(const [chain,keys] of Object.entries(chains)){
    const links=keys.slice(1).map((b,i)=>[keys[i],b])
    for(const [label,path] of [[chain,links],...links.map(pair=>[pair.join('->'),[pair]])]){
      const measure=frame=>path.reduce((d,[a,b])=>d+mm(frame[a],frame[b]),0)
      const source=input.map(measure), result=decoded.map(measure)
      const range=v=>[Math.min(...v),Math.max(...v)]
      lengths[label]={inputMm:range(source),outputMm:range(result),maxErrorMm:Math.max(...result.map((d,i)=>Math.abs(d-source[i])))}
      if(path.length===1 && Math.min(...source)>0){
        const [a,b]=path[0], step=peak()
        const axis=j=>new Vector3().fromArray(j[b]).sub(new Vector3().fromArray(j[a]))
        for(let i=1;i<input.length;i++) record(step,axis(input[i]).angleTo(axis(input[i-1]))*180/Math.PI,i)
        lengths[label].inputDirectionStepDeg=step
      }
    }
  }
  for(const [t,j] of input.entries()){
    for(const key of Object.values(names)){
      const d=mm(j[key],decoded[t][key])
      error(all,d,t,key)
      error(perJoint[key]??=stats(),d,t)
    }
  }
  return {allMm:all,perJointMm:perJoint,rootXZ:paths(j=>[j.Pelvis[0],j.Pelvis[2]]),hipMidXZ:paths(hip),lengths}
}

export function verify(text,samples,{fps,metersPerUnit=1}){
  const project=readBVH(text,fps,metersPerUnit)
  assert.equal(project.stride,1)
  assert.equal(project.samples.length,samples.length)
  const three=threeFK(text,samples.length,fps,metersPerUnit)
  return {project:compare(samples,project.samples),three:compare(samples,three.samples),fixed:three.fixed,turns:three.turns}
}

if(import.meta.main){
  const [input,output]=process.argv.slice(2)
  if(!input || !output) throw Error('Usage: node verify.mjs FINAL_DIR OUTPUT_DIR')
  mkdirSync(output,{recursive:true})
  const sha256=value=>createHash('sha256').update(value).digest('hex')
  for(const name of ['high','moved','jump',...(process.argv.slice(4))]){
    assert.ok(/^[a-z0-9_-]+$/i.test(name))
    const source=readFileSync(join(input,name+'.json'))
    const {actors,fps}=JSON.parse(source)
    const samples=actors.map(a=>a.joints)
    const text=exportBVH(samples,{fps})
    const report={
      name,source:basename(input)+'/'+name+'.json actors[].joints',sourceSha256:sha256(source),bvhSha256:sha256(text),
      fps,frames:samples.length,lastKeySec:(samples.length-1)/fps,metersPerUnit:1,axes:'RH Y-up',node:process.version,threeRevision:REVISION,
      policy:'Hips and Spine1 from bilateral landmarks. Local swing transported without extra twist. LumbarPivot at Hips. NeckMid inferred. End Sites illustrative.',
      ...verify(text,samples,{fps})
    }
    const {project,three,turns}=report
    const prior=JSON.parse(readFileSync(join(input,name+'.report.json')))
    assert.ok(Math.abs(three.hipMidXZ.outputM-prior.hipTravel.solved)<1e-5)
    assert.ok(Object.values(report.fixed).every(j=>j.driftMm.max<.001))
    assert.ok(project.allMm.max<.001 && three.allMm.max<.001)
    assert.ok(turns.localDeg.max<60 && turns.worldDeg.max<60 && turns.eulerDeg.max<60)
    assert.equal(text,exportBVH(samples,{fps}))
    const base=join(output,name)
    writeFileSync(base+'.bvh',text,{flag:'wx'})
    assert.equal(sha256(readFileSync(base+'.bvh')),report.bvhSha256)
    writeFileSync(base+'.report.json',JSON.stringify(report,null,2)+'\n',{flag:'wx'})
    console.log(name,samples.length,project.allMm,three.allMm,three.rootXZ,turns.localDeg,turns.worldDeg,turns.eulerDeg)
  }
}
