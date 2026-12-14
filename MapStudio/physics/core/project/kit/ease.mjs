import assert from 'node:assert/strict'

export async function releases({record,include,groups,digests,hash,files}){
  const ui='project/ease/check-25',film='project/ease/film-zfix77u7'
  const clips=await record(ui+'/result.json')
  const movies=await record(film+'/report.json')
  assert(/^audit-[\w-]+$/.test(movies.audit))
  const audit=await record('project/ease/'+movies.audit+'/report.json')
  assert.deepEqual(clips.errors,[])
  assert.equal(clips.clips.length,2)
  const groupsToAdd=[['换角度后松指','上排保留持物角度版的松手，下排只调整离手后的手指。先看罗盘，再看杯子。',
    '播放器实采网格重绘。手腕、肘部、道具和另外三只手保持原样。请在第 36 至 41 帧看手指如何张开。',
    [[35,'握住'],[36,'松手'],[38,'张开'],[88,'杯子松手'],[90,'杯子张开']],film,['front','reverse']]]
  for(const name of ['front','reverse'])digests.set(film+'/'+name+'.mp4',movies.films[name].sha)
  for(const row of clips.clips){
    const {i,angle,linked,changed}=row
    const proof=audit.clips.find(c=>c.i===String(i))
    assert(proof.linked===linked&&proof.copy===angle&&proof.propAndOtherHandsExact&&proof.intervals===proof.frames-1)
    assert.equal(angle,hash(files['angles/'+i+'.directorpack']))
    assert.deepEqual(proof.changed,changed)
    assert(row.discarded&&row.undo&&row.redo&&row.reopened&&row.retained&&row.different===changed.length)
    await include('ease/'+i+'.directorpack',ui+'/'+i+'-linked.directorpack',linked)
    groupsToAdd.push([(i?'杯子':'罗盘')+'缓缓松指',
      '从最后持物的手势开始缓出，指面单帧最大位移 '+proof.peaksMm.map(x=>x.toFixed(2)).join(' → ')+' 毫米。',
      '工作台实采骨架。左侧已换持物角度，右侧另加松指。仅工作台和接入联动的播放器能播放这一层。',
      [[proof.firstFree-1,'握住'],[proof.firstFree,'松手'],[changed.at(-1)+1,'接回原动作']],ui,[i+'-front',i+'-back']])
  }
  groups.splice(11,0,...groupsToAdd)
  return '<div class="row"><strong>换角度并缓缓松指</strong><a href="ease/0.directorpack" download>罗盘</a><a href="ease/1.directorpack" download>杯子</a></div>'+
    '<p>在本工作台中打开。要重新比较，请先打开下方“换持物角度”的文件，选“保持角度，松手时缓缓放开手指”。普通播放器只读出持物角度，另存会丢失松指。</p>'
}
