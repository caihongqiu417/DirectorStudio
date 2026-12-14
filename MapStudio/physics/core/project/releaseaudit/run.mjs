import {createHash} from 'node:crypto'
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {verifiedAudit,verifyGap} from './index.mjs'

const sha=v=>createHash('sha256').update(v).digest('hex')
export function inputs(area,raw,intervals,swept) {
  const records=[]
  for(const id of [0,1]) for (const variant of ['early','swept','retreat']) {
    const name=id+'.'+variant
    const evidence=readFileSync(variant==='swept'?join(swept,id+'.json'):join(raw,name+'.json'))
    const between=variant==='retreat'?readFileSync(join(intervals,id+'.json')):null
    const doc=JSON.parse(evidence)
    const {copy,states,vertices,fps,duration}=doc
    const pack=variant==='swept'?join(area,'..','review08',id+'-avoid.directorpack'):
      join(area,'..',doc.source.replace(/\.bin(?:\.zst)?$/,'.directorpack'))
    const currentCopy=sha(readFileSync(pack))
    const binding={copy,states,vertices,fps,duration,evidence:sha(evidence),intervals:between?sha(between):null}
    records.push({id,name,variant,currentCopy,evidence,between,doc,binding})
  }
  return records
}

const summary=p=>({firstApproach:p.firstApproach,firstNear:p.firstNear,firstIntersection:p.firstIntersection,
  near:p.near,intersect:p.intersect,separate:p.geometricSeparation,intersectAgain:p.geometricReturn,
  leave:p.leave,nearAgain:p.nearReturn,unknown:p.unknown})

function detail(m) {
  const result=verifyGap(m)
  if(!result)return {lowerMm:m.lowerMm}
  return {mm:m.mm,pairs:m.pairs,padMm:m.padMm,points:result.points.map(([x,y,z])=>[-x,y,z]),
    material:m.witness.map(f=>f.material),faces:m.witness.map(f=>f.index)}
}

export async function generate(records,area) {
  const out=mkdtempSync(join(area,'review-'))
  const put=(file,data)=>{
    const bytes=data instanceof Uint8Array?data:Buffer.from(JSON.stringify(data))
    writeFileSync(join(out,file),bytes,{flag:'wx'})
    return sha(bytes)
  }
  const manifest={}
  for(const {name,currentCopy,doc,binding,evidence,between} of records) {
    const report=await verifiedAudit(binding,currentCopy,evidence,between)
    const {playback,timeline,bounded,...rest}=report
    const events=Object.fromEntries(Object.entries(playback).map(([k,p])=>[k,summary(p)]))
    const rows=timeline.map((r,tick)=>{
      const source=doc.rows[tick]
      const {giver,receiver,hands}=source.distances
      return {...r,giver:detail(giver),take:detail(receiver),betweenHands:detail(hands),
        owner:source.owner,giverGuideMm:source.giverGuideMm,receiverGuideMm:source.receiverGuideMm}
    })
    const hitSamples=(doc.sweep?.hits??[]).map(h=>({tick:h.tick,a:h.a,b:h.b,
      count:h.count,fraction:h.fraction,...detail(h.measurement)}))
    const tiny={...rest,events,rows,hitSamples}
    put(name+'.evidence.json',evidence)
    if(between)put(name+'.intervals.json',between)
    const summaryHash=put(name+'.summary.json',tiny)
    manifest[name]={...binding,summary:summaryHash}
    console.log(name,report.status,report.totalPairs,report.intervalPairs,report.holdGaps,report.firstClear,report.returns)
  }
  put('binding.json',manifest)
  console.log(out)
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  if(process.argv.length!==6)throw Error('请指定 releaseaudit、raw、intervals 和 swept 四个目录')
  const [area,raw,intervals,swept]=process.argv.slice(2).map(x=>resolve(x))
  await generate(inputs(area,raw,intervals,swept),area)
}
