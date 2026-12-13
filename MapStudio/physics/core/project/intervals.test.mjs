import test from 'node:test'
import assert from 'node:assert/strict'
import {annotateIntervals,inspectIntervals} from './intervals.mjs'

const signature='7'.repeat(64)
function example(){
  const rows=[0,1,2].map(tick=>({tick,pairs:0,handPairs:0,nextPairs:tick===0?3:0,
    nextHandPairs:tick===1?5:0,uncertain:tick===1?1:0}))
  const events=[0,1].map(tick=>({tick,a:'hand',b:'other',left:'left',right:'right',handPair:!!tick,
    first:.22,last:.7,count:tick?5:3}))
  const record={schema:'cine/sweep@1',model:'linear-corresponding-vertices',copy:signature,fps:30,rows,events}
  const cache={fps:30,frames:rows.map(({tick})=>({tick,flags:Array(16).fill(false),details:[]}))}
  return {record,cache}
}
test('相邻两段分别可见，整帧、未决项和末帧分开',()=>{
  const {record,cache}=example()
  annotateIntervals(record,signature,cache)
  assert.deepEqual(cache.frames.map(f=>f.flags.slice(16)),[[true,false,false],[false,true,true],[false,false,false]])
  assert(cache.frames.every(f=>!f.flags[5]))
  assert.match(cache.frames[1].details.join(' '),/第 1→2 帧.*两手相交 5 对面.*待查/)
  assert.deepEqual(cache.intervals,{total:2,issues:2})
})
test('换包、错帧率、证据缺失和整帧不符时均不复用旧标记',()=>{
  for(const change of [r=>r.copy='4'.repeat(64),r=>r.fps=60,r=>r.events.pop(),
    r=>r.rows[0].pairs++,r=>r.model='other']){
    const {record,cache}=example()
    change(record)
    const before=structuredClone(cache)
    assert.throws(()=>annotateIntervals(record,signature,cache))
    assert.deepEqual(cache,before)
  }
})
test('未测量的旧版保持原样',async()=>{
  const {cache}=example()
  const before=structuredClone(cache)
  await inspectIntervals({native:{kind:'handoff'}},cache)
  assert.deepEqual(cache,before)
})
