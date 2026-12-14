import {join} from 'node:path'
import assert from 'node:assert/strict'
import {file,inspect} from '../castinput/load.mjs'
import {captures} from '../casttrial/load.mjs'
const json=async(...args)=>JSON.parse(await file(...args))

export const runs=[
  {role:'weight',host:'host-8d4s4ww6',series:'series-wtwerv34',film:'film-q1toa8ud',watch:'watch-BmO80s',
   stamp:'bcb01522dedb6c08dd221bb57f3bdc358e6ba1b7c3a09bc10706b0e86fdd5757',
   audit:'4d3600226894dc5d2cdf1d737a3c9322a9c53e20962dfffb8e7fdd3f2636fa63',
   view:'b05c6998a1766a79051e223308c887227ef0947be6cdb230eb4aa504c211e3be',
   replay:'7120a31ab09ec9c3ca5c5374f0077fd21b4bbd9515c71a48f789f47b8e80774c'},
  {role:'nearest',host:'host-kh1qtqdq',series:'series-cpxttj8x',film:'film-wzz6vy7a',watch:'watch-102njk',
   stamp:'40d52933b30aa6bf31263ee43520ce26debaf3817a330fd93d463b8520d138fe',
   audit:'cd2cd1aa214af4946ea052e425b86f6fc4904ce3d2432716dfedd211bebf8a69',
   view:'88e561dc41f00677c462aca2e8203fa9efaa273d60679764ebf8490eb7dbbed9',
   replay:'2dc520ad43e29e8d9f94d038f7d8ddfd8af16817f4c1d2518e5c76bfaabe26de'}]

export function metrics(report,time){
  const {frames,intervals,unresolved}=inspect(report,time)
  const role=(name,field)=>{
    const slot=report.summary.roles[name]
    return report.rows.map(row=>[row.hands[slot][field],row.tick]).reduce((a,b)=>b[0]>a[0]?b:a)
  }
  const arm=k=>Object.fromEntries(['wristStepMm','elbowStepMm','relativeDeg','bendDeg'].map(f=>[f,role(k,f)]))
  return {frames:frames.length,intervals:intervals.length,unresolved,giver:arm('giver'),receiver:arm('receiver')}
}

export async function measure(home,set,area){
  const root=join(home,area)
  const rows=await json(join(home,'casttrial',captures.build,'selection.json'),captures.manifest)
  const host=join(root,set.host),series=join(root,set.series),film=join(root,set.film)
  const receipt=await json(join(host,'receipt.json'),set.stamp)
  const audit=await json(join(series,'series.json'),set.audit)
  const videos=await json(join(film,'film.json'),set.view)
  const watch=await json(join(film,set.watch,'report.json'),set.replay)
  assert(watch.completed&&watch.film===set.view&&!watch.errors.length&&!watch.network.length)
  const data=[]
  for(const [i,r] of rows.entries()){
    const s=receipt[i],a=audit.records[i]
    assert.equal(r.copy,s.copy)
    assert.equal(s.copy,a.copy)
    await file(join(host,i+'.directorpack'),r.copy)
    const report=await json(join(series,audit.report,i+'.json'),a.report)
    assert.deepEqual(report.receipt,s)
    assert.equal(a.pairs,report.pairDigest)
    await file(join(series,audit.pairs,i+'.pairs.json.gz'),a.pairs)
    for(const [k,digest] of Object.entries(s.files))await file(join(host,i+'.'+k),digest)
    const states=(await json(join(host,i+'.states.json'),s.files['states.json'])).states
    const details=metrics(report,r.timing)
    data.push({states,details,mode:r.mode})
    assert.deepEqual(videos[i].candidate,s)
    for(const side of ['front','reverse']){
      const name=i+'-'+side
      await file(join(film,name+'.mp4'),videos[i].views[name])
      const m=watch.movies.find(v=>v.file===name+'.mp4')
      assert(m.ended&&m.observed===m.count&&m.count===s.duration&&m.rate===1&&!m.dropped)
    }
  }
  return data
}
