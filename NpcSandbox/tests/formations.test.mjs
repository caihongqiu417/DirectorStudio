import {test} from 'node:test'
import assert from 'node:assert/strict'
import {choreograph,directTake} from '../sdk/director.mjs'

function exchange(left,right,fps){
  const group=(team,size)=>Array.from({length:size},(_,i)=>({id:team+i,team}))
  const teams=[group('east',left),group('west',right)]
  // Interleave the cast. Neither a particular team name nor contiguous cast
  // indices should be required to assign each performer a distinct mark.
  const cast=Array.from({length:Math.max(left,right)},(_,i)=>teams.map(team=>team[i])).flat().filter(Boolean)
  const cues=cast.map(({id,team},i)=>{
    const opponents=teams[team==='east'?1:0]
    const target=opponents[opponents.length-1-i%opponents.length].id
    return {actor:id,target,action:'skill',skill:'arc',frame:2*fps*i,frames:2*fps,
      director:{kind:'cast',release:.9,arrival:1.3,side:i%2?1:-1,leap:i%2===0,
        result:['hit','miss','block','unknown'][i%4],down:i===0}}
  })
  return directTake({genre:'fantasy',fps,cast,cues,frames:cues.length*2*fps})
}

test('每方最多两人时保留原站位和正面跃击落点',()=>{
  for(const [left,right] of [[1,1],[1,2],[2,1],[2,2]]){
    const take=exchange(left,right,30)
    take.cues[0].target='west0'
    const marks=choreograph(take,0).poses.map(p=>[p.x,p.z])
    assert.deepEqual(marks,[[-2.52,1.27],[2.52,1.27],
      ...(left===2?[[-3.59,-1.27]]:[]),...(right===2?[[3.59,-1.27]]:[])])
    const [land]=choreograph(take,39).poses
    assert.ok(Math.hypot(land.x+1.02,land.z-1.45)<1e-9)
    assert.equal(land.air,0)
  }
})

for(const [left,right] of [[3,1],[3,3],[4,4],[5,2],[2,6],[1,7]]){
  test(`玄幻 ${left} 对 ${right} 逐帧保持间距、落脚在台内，倒拖和重开一致`,()=>{
    for(const [fps,spread] of [[24,.84],[30,1],[60,1.16]]){
      const take=exchange(left,right,fps)
      const reopened=JSON.parse(JSON.stringify(take))
      const moved=new Set()
      let previous
      for(let frame=0;frame<take.frames;frame++){
        const {poses,a,b,t}=choreograph(take,frame,spread)
        for(const [i,p] of poses.entries()){
          const where=`${fps} fps, frame ${frame}, ${take.cast[i].id}`
          assert.equal(Math.sign(p.x),p.team==='east'?-1:1,where)
          assert.ok(Math.hypot(p.x,p.z)<=4.071,where)
          for(const foot of p.step.swing){
            // The SDK gives offsets from the root. Reserve room on the
            // 4.8 m floor for the host's stance and shoe beyond those offsets.
            assert.ok(Math.hypot(p.x+foot.x,p.z+foot.z)<=4.34,where)
          }
          for(let j=0;j<i;j++){
            const q=poses[j]
            assert.ok(Math.hypot(p.x-q.x,p.z-q.z)>=1.56-1e-9,where+' / '+take.cast[j].id)
          }
          if(previous){
            const step=Math.hypot(p.x-previous[i].x,p.z-previous[i].z)
            assert.ok(step*fps<3.36,where)
            if(step>.001)moved.add(i)
          }
        }
        if(t>.43){
          assert.equal(poses[a].partner,b)
          if(!poses[b].down)assert.equal(poses[b].partner,a)
        }
        previous=poses
      }
      assert.equal(moved.size,take.cast.length)
      for(const frame of [take.frames-1,2*fps,2*fps-1,0]){
        assert.deepEqual(choreograph(reopened,frame,spread).poses,choreograph(take,frame,spread).poses)
      }
    }
  })
}
