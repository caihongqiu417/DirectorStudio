import assert from 'node:assert/strict'

// Collect the native project, its optional host track, and a fully editable
// take as three separate files. Match the CPU replay and UI download first.
export async function linkedClips({record,include,groups,hash,files,bundled}){
  const directory='project/combined/check-16'
  const rows=await record(directory+'/result.json')
  const player=await record('project/combined/audit-jzi488tp/report.json')
  const free=await record('project/landing/readcheck-nly9pE/report.json')
  const work=await record('project/landing/check-13/result.json')
  const solo=free.find(r=>r.name==='solo')
  assert.equal(solo.hash,work.clips.find(r=>r.role==='solo').copy)
  await include('player/solo.directorpack','project/landing/check-13/solo.directorpack',solo.hash)
  assert.deepEqual(rows.errors,[])
  assert.equal(rows.clips.length,2)
  for(const r of rows.clips){
    const proof=player.clips.find(c=>c.i===r.i)
    assert(proof.rewindGeometry&&proof.undo&&proof.propAndOtherHandsExact)
    assert(r.undo&&r.redo&&r.soloPackage&&r.reopened&&r.alteredFingerRejected)
    assert.equal(proof.copy,r.copy)
    assert.equal(proof.track,r.track)
    assert.equal(r.copy,hash(files['player/'+r.i+'.directorpack']))
    const take=await record(directory+'/'+r.i+'.take.json')
    assert.equal(take.native.active.performance,proof.track)
    assert.equal(take.native.combined.clip.copy,r.copy)
    await include('takes/arm-'+r.i+'.take.json',directory+'/'+r.i+'.take.json')
    await include('arm/'+r.i+'.json',directory+'/'+r.i+'.combined.json',r.track)
  }
  const marks=[[23,'调整肘部'],[24,'交接'],[36,'松指'],[48,'落地']]
  groups.splice(1,0,
    ['交接与松手联动','先看罗盘，再看杯子。上排是已调整落地的作品，下排加上同一件作品重新采样的肘部与松指轨道。道具和另外三只手的蒙皮保持不变。',
      '由隔离播放器实测的四手、道具和关节重绘。罗盘交接仍有 85.6° 腕弯。正式播放器需要接入配套轨道。',
      [[24,'罗盘交接'],[36,'罗盘松手'],[76,'杯子交接'],[88,'杯子松手']],'project/combined/film-zrhu1r95',['front','reverse']],
    ...['罗盘','杯子'].map((name,i)=>[name+'手臂试拍',
      '左侧为确认后的落地版，右侧仅修改给方肘和手指。第 36 帧指面最大位移由 77.08 降至 5.88 毫米。',
      '工作台实采骨架。选择手部近景查看。下方的联动试拍记录可在工作台重新打开。',marks,
      directory,[i+'-front',i+'-back',i+'-hand'],['正面','反面','手部近景']]))
  return `<div class="row"><strong>单人落地版</strong><a href="player/solo.directorpack" download>放杯后按外形落地</a></div>
    <div class="row"><strong>工作台联动试拍</strong>
    <a href="takes/arm-0.take.json" download>罗盘试拍记录</a><a href="takes/arm-1.take.json" download>杯子试拍记录</a></div>
    <div class="row"><strong>配套手臂轨道</strong>
    <a href="arm/0.json" download>配罗盘落地版</a><a href="arm/1.json" download>配杯子落地版</a></div>
    <p>在工作台打开上方的落地作品，选“交接时稳住肘部，松手时放开手指”查看对照。打开联动试拍记录可直接回放确认版。${bundled?'也可以直接打开单文件联动作品。':'只加载导演作品不会应用手臂轨道。'}</p>`
}
