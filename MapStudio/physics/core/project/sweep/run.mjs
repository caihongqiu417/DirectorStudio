import assert from 'node:assert/strict'
import {readFile,writeFile,mkdtemp} from 'node:fs/promises'
import {createReadStream} from 'node:fs'
import {createHash} from 'node:crypto'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'
import {readPack} from '../pack.mjs'
import {sweepRows} from './rows.mjs'

const path=fileURLToPath(new URL('.',import.meta.url))
const base=join(homedir(),'Documents/ZaojingReview/CinePhysics-1213/core/project')
const load=async file=>JSON.parse(await readFile(file,'utf8'))
async function digest(file){
  const hash=createHash('sha256')
  for await(const data of createReadStream(file))hash.update(data)
  return hash.digest('hex')
}
function execute(out,file,args){
  const item=spawnSync(file,args,{cwd:out,windowsHide:true,encoding:'utf8',maxBuffer:64*1024*1024,
    env:{...process.env,TEMP:out,TMP:out,MAP_DIST:out,DOTNET_CLI_HOME:out,DOTNET_PROCESSOR_COUNT:'1',
      DOTNET_CLI_TELEMETRY_OPTOUT:'1',CUDA_VISIBLE_DEVICES:'-1',PYTHONDONTWRITEBYTECODE:'1'}})
  if(item.status!==0)throw Error(item.error?.message||item.stderr||item.stdout)
  return item.stdout
}
export function compact(ticks,order,copy,fps,duration){
  assert.equal(ticks.length,duration-1)
  assert.equal(new Set(order).size,5)
  const rows=Array.from({length:duration},(_,tick)=>({tick,pairs:0,handPairs:0,nextPairs:0,nextHandPairs:0,uncertain:0}))
  const events=[]
  for(const [tick,section] of ticks.entries()){
    assert.equal(section.tick,tick)
    const grouped=new Map()
    for(const hit of section.rows){
      const {a,b,between,start,end,t,left,right}=hit
      assert(a>=0&&a<b&&b<5)
      const handPair=b<4
      for(const [raw,index] of [[start,tick],[end,tick+1],[between,tick]]){
        assert([-1,0,1].includes(raw))
        if(raw===-1)rows[index].uncertain++
      }
      if(start===1)rows[tick][handPair?'handPairs':'pairs']++
      if(end===1)rows[tick+1][handPair?'handPairs':'pairs']++
      if(between!==1)continue
      rows[tick][handPair?'nextHandPairs':'nextPairs']++
      const key=JSON.stringify([a,b,left,right])
      if(!grouped.has(key))grouped.set(key,{tick,a:order[a],b:order[b],left,right,handPair,count:0,first:t,last:t})
      const e=grouped.get(key)
      e.count++
      e.first=Math.min(e.first,t)
      e.last=Math.max(e.last,t)
    }
    events.push(...grouped.values())
  }
  const record={schema:'cine/sweep@1',copy,fps,model:'linear-corresponding-vertices',rows,events}
  sweepRows(record,copy,fps,duration)
  return record
}

export async function verify(delivered,captured){
  const [pack,sample]=await Promise.all([delivered,captured].map(async file=>readPack(await readFile(file))))
  assert.deepEqual(pack.doc,sample.doc)
  assert.deepEqual(new Set(pack.hashes.keys()),new Set(sample.hashes.keys()))
  for(const [name,sum] of sample.hashes)if(name!=='project.director')assert.equal(pack.hashes.get(name),sum)
  return {doc:pack.doc,copy:pack.signature,player:sample.signature}
}

const profiles=[
  ['validation-06gibi7p','audit-f1euzx4m/0.json','0057f03de2edd00e2c629a9c8aca20c0a75145b36e5af5ec746dc9107cf2351d',
    '2ff210272925505b308970636fd1f63f3e9c95dab12f1669329651fa150246da'],
  ['latecheck-9jgnkcop','lateaudit-ru_dvink/early1.json','4b8592fc346eeec00a1d0a16828f744acddf317827ebdb3cff36cb0d483842ab',
    'e8dbeba52ed0ae20e63a28cdadb4b8b0a351a31b6bc3fb9331207c8d4ca98ba4']
]
async function main(){
  const out=await mkdtemp(join(base,'sweep','check-'))
  console.log(out)
  const save=(name,data)=>writeFile(join(out,name),typeof data==='string'?data:JSON.stringify(data),{flag:'wx'})
  console.log(execute(out,'python',['-B','-X','utf8',join(path,'build.py')]))
  const results=await load(join(base,'review08','result.json'))
  for(const [i,[folder,measures,meshHash,stateHash]] of profiles.entries()){
    const start=performance.now()
    const original=join(base,'review08',i+'-avoid.directorpack')
    const validation=join(base,'early',folder)
    const stem=join(validation,'early'+i+'-after')
    const {doc,copy,player}=await verify(original,stem+'.directorpack')
    assert.equal(results.clips.find(c=>c.i===i).copy,copy)
    assert.equal(await digest(stem+'.bin'),meshHash)
    assert.equal(await digest(stem+'.states.json'),stateHash)
    const run=await load(join(validation,'run.json'))
    assert(run.nullGfx&&run.rewindChecked&&Object.values(run.inputs).includes(player))
    const prior=await load(join(base,'early',measures))
    assert.equal(prior.copy,player)
    const detected=prior.after.frames??prior.after
    const {states}=await load(stem+'.states.json')
    const {fps,duration}=doc
    const names=row=>row.hands.map(h=>h.actor+'.'+h.hand)
    const order=names(states[0].row)
    assert.equal(duration,states.length)
    for(const [t,{row}] of states.entries()){
      assert.equal(row.tick,t)
      assert.deepEqual(names(row),order)
      const archived=detected[t].row
      const hands=archived.hands.map(({elbow,elbowAngle,...h})=>h)
      assert.deepEqual({...archived,hands},row)
    }
    order.push(doc.handoffs[0].prop)
    const raw=execute(out,'dotnet',['Linear.dll',stem+'.bin',String(duration)])
    await save(i+'.jsonl',raw)
    const ticks=raw.trim().split(/\r?\n/).map(line=>JSON.parse(line))
    const record=compact(ticks,order,copy,fps,duration)
    for(const r of record.rows){
      const frame=detected[r.tick]
      assert.equal(r.pairs,frame.pairs)
      assert.equal(r.handPairs,Object.values(frame.handPairs).reduce((a,b)=>a+b,0))
    }
    await save(i+'.json',record)
    const report={copy,player,meshHash,stateHash,folder,order,duration,fps,
      checks:ticks.reduce((n,r)=>n+r.checks,0),seconds:(performance.now()-start)/1000,
      unresolved:record.rows.reduce((n,r)=>n+r.uncertain,0),sha:await digest(join(out,i+'.json'))}
    await save(i+'.audit.json',report)
    console.log(i,report.seconds,report.unresolved,record.events)
  }
}
if(process.argv[1]===fileURLToPath(import.meta.url))await main()
