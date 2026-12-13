// Use an existing host recording or recreate just its edited cue. No game runtime here.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {bindReports,choreograph,revise,validate} from '../sdk/index.mjs'
import {score} from '../app/score.mjs'
const root=process.env.NPC_OUT||'review/tmp'
mkdirSync(root,{recursive:true})
const read=p=>JSON.parse(readFileSync(p,'utf8'))
const skill='09ed0eb5-f728-4b8c-a8fc-7049fef20fed',index=3,actor='a',target='b'
let t=read(process.argv[2]||'examples/moonlight.take.json')
if(!process.argv[2]){
  const library=[{id:skill,name:'流光 · 晶翼',color:'#70deff',release:.8,recovery:.9}]
  const take={...t,library,skills:[...t.skills,skill],skillSeconds:{...t.skillSeconds,[skill]:2}}
  const beat={actor,target,action:'skill',skill,text:t.cues[index].text}
  t=await revise({take,index,beat},{synthesize:()=>assert.fail('不应重配对白')})
}
assert.equal(t.frames,449)
assert.equal(t.cues[index].frame,235)
assert.equal(t.cues[index].frames,60)
const results={}
for(const result of ['hit','miss','unknown','block']){
  const report={index,actor,target,skill,releaseFrame:259,result,contactFrame:result==='hit'||result==='block'?274:null}
  const take=validate(bindReports(t,[report]))
  assert.deepEqual(take.cues.map(c=>c.pcm),t.cues.map(c=>c.pcm))
  const poses=Array.from({length:60},(_,j)=>{
    const {poses,b}=choreograph(take,j+235)
    return poses[b].kinetics?.kind||'rest'
  })
  const impact=poses.indexOf('impact')
  assert.equal(impact,result==='hit'?39:-1)
  const audio=score(take,{music:false})
  assert.ok(audio.every(Number.isFinite))
  results[result]={report,firstImpact:impact<0?null:impact+235,pose273:poses[38],pose274:poses[39],sampleCount:audio.length}
  writeFileSync(join(root,result+'.npc.json'),JSON.stringify(take))
}
writeFileSync(join(root,'reports.json'),JSON.stringify(results,null,2))
console.table(Object.fromEntries(Object.entries(results).map(([k,{report,...row}])=>[k,row])))
