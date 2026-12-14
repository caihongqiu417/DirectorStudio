import {join} from 'node:path'
import {captures,verified} from '../casttrial/load.mjs'
import {fixtures} from '../castinput/load.mjs'
import {file} from '../castinput/load.mjs'
import {sha} from '../pack.mjs'

async function wrists(home,area,set,index){
  const dir=join(home,area,set.series)
  const summary=JSON.parse(await file(join(dir,'series.json'),set.audit))
  const data=JSON.parse(await file(join(dir,summary.report,index+'.json'),summary.records[index].report))
  const ids=Object.values(data.summary.roles)
  const peak=field=>data.rows.flatMap(r=>ids.map(j=>({tick:r.tick,value:r.hands[j][field]})))
    .reduce((a,b)=>b.value>a.value?b:a)
  return {step:peak('wristStepMm'),angle:peak('relativeDeg')}
}

export async function prepare(home){
  const jobs=[]
  for await(const record of verified(home)){
    const {index,title,seal,mode,info,before,after,propMm,peakTick,film,views}=record
    before.wrist=await wrists(home,'castinput',fixtures,index)
    after.wrist=await wrists(home,'casttrial',captures,index)
    const base64=data=>Buffer.from(data).toString('base64')
    const clips={}
    for(const side of ['front','reverse']){
      const key=index+'-'+side
      const data=await file(join(home,'casttrial',film,key+'.mp4'),views[key])
      clips[side]=base64(data)
    }
    jobs.push({index,title,seal,mode,timing:info.timing,before,after,propMm,peakTick,clips,
      original:base64(record.source),candidate:base64(record.candidate)})
  }
  const buffer=Buffer.from(JSON.stringify(jobs))
  return {jobs,buffer,digest:await sha(buffer)}
}
