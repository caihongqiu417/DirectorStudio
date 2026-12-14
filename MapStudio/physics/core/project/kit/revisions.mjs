import assert from 'node:assert/strict'

// These are separate, versioned trials. Do not apply the arm or finger
// recordings to the landing copies, even though the actors are unchanged.
export async function revisions({record,include,history,groups,hash,files,linked}){
  const landing='project/landing/player-IRtCEI'
  const film='project/landing/trial-yMRLLp/views-OCUT9w'
  const proofs=await record(landing+'/report.json')
  const views=await record(film+'/height.json')
  const grade='grade/feedback/check-12'
  const report=await record(grade+'/result.json')
  assert.deepEqual(report.errors,[])
  assert.equal(report.clips.length,3)
  for(const [i,row] of report.clips.entries()){
    assert(row.undo&&row.reopened&&row.sameRoute)
    const file=grade+'/'+row.stem+'.take.json'
    const take=await record(file)
    const prior=JSON.parse(files['takes/route-'+i+'.take.json'])
    assert.deepEqual(take.frames,prior.frames)
    assert.equal(hash(JSON.stringify(take.systems)),row.verifiedAgainst)
    assert(take.metadata.legAdjustment&&!prior.metadata.legAdjustment)
    await include('takes/leg-'+i+'.take.json',file)
  }
  for(const i of [0,1]){
    const arm=await record('project/wrist/audit-hqzfivdb/'+i+'.json')
    const rr=proofs[i],view=views[i]
    assert.equal(arm.plan.copy,history[i].copy)
    assert.equal(rr.original,history[i].copy)
    assert(rr.undo&&rr.rewind&&rr.actorExact&&rr.intervals===rr.frames-1)
    assert(Math.abs(rr.firstStepMm)<.11&&rr.minimumStepMm>=-1.04)
    assert.equal(view.source,rr.original)
    assert.equal(view.target,rr.copy)
    assert(view.maxHeightErrorMm<.001&&view.targetHeightErrorMm<.001)
    await include('player/'+i+'.directorpack',landing+'/'+i+'-landing.directorpack',rr.copy)
    files['elbows/'+i+'.json']=Buffer.from(JSON.stringify(arm.plan))
  }
  groups.splice(1,0,
    ['道具落地','左边用盒子，右边按道具凸包求解。先看罗盘，再看杯。首次受力时离地约 21.8 和 8.1 毫米，右侧分别约 0.1 和 0 毫米。',
      '片中显示帧末位置。第 48 帧内先触地再回弹，后续仍有约 1 毫米穿地。下方两份落地作品由导演播放器打开。',
      [[36,'松手'],[48,'罗盘触地'],[100,'杯子触地']],film,['front','reverse']],
    ['交接时的肘和腕','右边让肘部平顺通过交接点，保留握持手的位置和朝向。第 24 帧仍有腕弯，罗盘 85.6°，杯子 73.0°。',
      '上下两排是不同视角的实测关节。只复采第 20 至 27 帧，其他帧沿用原轨。宿主需在手部定位后应用。',
      [[23,'罗盘靠近'],[24,'罗盘交接'],[76,'杯子交接']],'project/wrist/film-kwf7rykr',['speed'],['双视角']])
  const labels=['小腿与箱角','换路线复查小腿','门帘与水面复查']
  const notes=[
    '第 7 帧仍进入箱角约 24 毫米。右边的箱子多移动 4.7 厘米，实际小腿碰撞体最大穿入也从 0.02 增至 0.66 毫米。',
    '相同路线，右边小腿进入箱子的峰值从 51.52 降至 23.30 毫米。腿脚重叠从 22 帧降至 15 帧，箱子多触水一帧。',
    '同一走位，推门和碰布轨迹一致。第 25 至 45 帧碰布，演员全段涉水。']
  const marks=[[[7,'箱角'],[14,'脚尖']],[[36,'新峰值'],[37,'原峰值']],[[13,'推门'],[25,'碰布'],[45,'离开']]]
  groups.splice(9,0,...labels.map((label,i)=>[label,notes[i],
    '腿脚按骨点估算。打开“工作台走位记录”中的对应文件，选“贴坡 · 减少小腿穿插”重拍。',
    marks[i],grade,['route-'+i+'-front','route-'+i+'-back']]))
  return `<div class="row"><strong>小腿调整后</strong>
    <a href="takes/leg-0.take.json" download>贴坡推箱</a><a href="takes/leg-1.take.json" download>换路线推箱</a>
    <a href="takes/leg-2.take.json" download>推门穿布</a></div>
    <div class="row"><strong>${linked?'工作台与导演播放器':'导演播放器专用'}</strong>
    <a href="player/0.directorpack" download>罗盘落地</a><a href="player/1.directorpack" download>杯子落地</a></div>
    <div class="row"><strong>接入测试用肘部目标</strong>
    <a href="elbows/0.json" download>罗盘</a><a href="elbows/1.json" download>杯子</a></div>
    <p>以上单项试验的肘部和指骨轨道各自与“罗盘避让”和“杯子帧间避让”配对。落地作品只含原生动作。</p>`
}
