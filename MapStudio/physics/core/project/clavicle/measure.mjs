import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {mkdir,mkdtemp,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {readPack} from '../pack.mjs'
import {armSample} from '../exchange/solver.mjs'
import {review,file} from '../swivel/load.mjs'
import {fitted} from '../axisverify/load.mjs'
import {ease} from './index.mjs'

export async function records(home){
  const shots=await review(home,fitted)
  const result=[]
  for(const [i,j] of shots.entries()){
    const pack=await readPack(j.input.candidate)
    const cue=pack.doc.handoffs[0]
    const proof=j.input.evidence.native.actual
    const world=JSON.parse(await file(join(home,'swivel',fitted.host,i+'.world.json'),proof.files['world.json']))
    const {pivot,cut,frames}=j.state.info
    assert.equal(frames,world.frames.length)
    const name=cue.giverHand+'Shoulder'
    const chain=world.frames.map(({tick,actors},t)=>{
      assert.equal(tick,t)
      const a=actors.filter(x=>x.id===cue.giver)
      assert.equal(a.length,1)
      const c=a[0].joints.filter(x=>x.name===name)
      assert.equal(c.length,1)
      const {position:p,rotation:q}=c[0]
      const collar={p:[-p.x,p.y,p.z],q:[q.x,-q.y,-q.z,q.w]}
      return {collar,...armSample(a[0],cue.giverHand)}
    })
    const options={fps:world.fps,allowed:chain.map((_,t)=>pivot.includes(t)&&t>cut)}
    const shot=ease(chain,options)
    const native=j.input.evidence.native.data.native
    for(const r of shot.before.rows){
      for(const [k,v] of [['elbow','elbowRelativeStep'],['wrist','wristRelativeStep'],['travel','elbowStepMm']]){
        assert(Math.abs(r[k]-native[v][r.tick])<.001)
      }
    }
    result.push({chain,options,shot,proof})
  }
  return result
}
if(import.meta.url===pathToFileURL(process.argv[1]).href){
  const home=process.argv[2],area=join(home,'clavicle')
  await mkdir(area,{recursive:true})
  const out=await mkdtemp(join(area,'plan-'))
  console.log(out)
  for(const [i,{chain,options,shot,proof}] of (await records(home)).entries()){
    for(const [label,config] of [['default',{}],['small',{limitDps:576,arcDeg:2,maxShiftMM:6,maxElbowMM:18}],
      ['loose',{spareDeg:1}]]){
      const data=label==='default'?shot:ease(chain,{...options,...config})
      const path=join(out,i+'-'+label+'.json')
      await writeFile(path,JSON.stringify({proof,options:{...options,...config},data}),{flag:'wx'})
      const peak=p=>Object.values(p.peaks).map(r=>+r.value.toFixed(3))
      console.log(i,label,data.changed,peak(data.before),peak(data.after))
    }
  }
}
