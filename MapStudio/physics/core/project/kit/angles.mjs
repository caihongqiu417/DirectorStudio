import assert from 'node:assert/strict'

// Published footage is local. Check that each workbench download is exactly
// the package that was independently reopened and measured in the Player.
export async function angles({record,include,groups,files,hash}){
  const folder='project/angle/check-23'
  const actions=await record(folder+'/result.json')
  const proof=await record('project/anglecapture/run-mocat580/verified.json')
  assert.deepEqual(actions.errors,[])
  assert.equal(actions.clips.length,2)
  const previews=[['持物角度与退手','上排是普通落地版，下排改变展示角。两件各 52 帧，先看罗盘，再看杯子。留意给方肘弯和收回的手。',
    '播放器实测四手、肩肘与道具。能减少递出者腕弯，接收者的腕弯会增大。两版均保留原生松手。',
    [[24,'罗盘递出'],[28,'接手收回'],[76,'杯子递出'],[82,'复查杯位']],'project/handle/film-9yx483qz',['front','back']]]
  for(const {i,angle,copy,summary,discarded,undo,redo,reopened,retained} of actions.clips){
    const r=proof.find(p=>p.label===String(i))
    assert(discarded&&undo&&redo&&reopened&&retained&&r.reverse===r.duration&&r.states===r.reference)
    assert.equal(r.copy,angle)
    assert.equal(copy,hash(files['player/'+i+'.directorpack']))
    await include('angles/'+i+'.directorpack',folder+'/'+i+'.directorpack',angle)
    previews.push([(i?'杯子':'罗盘')+'换持物角度',summary.note,
      '同一机位的工作台实测骨架。普通播放器可打开新姿势，展示方向改变会影响构图。',
      [[summary.exchange,'看交接'],[summary.receiver,'看接手'],[summary.peak,'最大偏移'],[36,'松手']],folder,[i+'-front',i+'-back']])
  }
  const source='grade/stepfit/check-24'
  const test=await record(source+'/result.json')
  const data=await record('grade/stepfit/run-262vcr/report.json')
  assert(data.verified&&test.clips.length===3&&test.clips[2].unchanged)
  assert.deepEqual(test.errors,[])
  assert.equal(test.clips[2].hash,data.routes[2].sourceHash)
  for(const row of test.clips.slice(0,2)){
    const {i,contact:{before,after}}=row
    const name='stepfit-'+i+'.take.json'
    assert(row.discarded&&row.undo&&row.redo&&row.reopened&&row.reblocked)
    assert.equal(hash(JSON.stringify(JSON.parse(files['takes/knee-'+i+'.take.json']))),data.routes[i].sourceHash)
    const saved=await record(source+'/'+name)
    assert.equal(hash(JSON.stringify(saved)),row.hash)
    assert.equal(saved.metadata.stepAdjustment.strategy,'stepfit')
    assert(after.peakMM<before.peakMM&&after.over1<before.over1)
    await include('takes/'+name,source+'/'+name)
    previews.push([(i?'换位后':'贴坡时')+'减少擦碰',
      '脚掌最大穿入 '+before.peakMM.toFixed(2)+' → '+after.peakMM.toFixed(2)+' 毫米。超过 1 毫米的帧数 '+
        before.over1+' → '+after.over1+'。轻擦 '+before.lightCount+' → '+after.lightCount+' 帧。',
      (i?'第 25 帧左脚穿入减小，第 26 帧却从 6.09 增至 8.41 毫米。':'脚掌改动比上一种方案小。')+
        '箱子同帧最大偏移 '+row.pathMm.toFixed(2)+' 毫米。采用骨点与箱面估算。',
      [[before.peakTick,'原峰值'],[after.peakTick,'新峰值'],...after.lightTicks.map(t=>[t,'轻擦'])],source,
      ['stepfit-'+i+'-front','stepfit-'+i+'-back']])
  }
  groups.splice(8,0,...previews)
  return '<div class="row"><strong>换持物角度</strong><a href="angles/0.directorpack" download>罗盘</a><a href="angles/1.directorpack" download>杯子</a></div>'+
    '<p>在本工作台或普通导演片场打开。要恢复对照，请从落地版再选“换持物角度”。该版本和联动作品分别保留。</p>'+
    '<div class="row"><strong>减少擦碰后</strong><a href="takes/stepfit-0.take.json" download>贴坡</a><a href="takes/stepfit-1.take.json" download>换位后</a></div>'+
    '<p>从“调整膝盖后”重新试拍，选择“缩短脚掌擦碰”。以超过 1 毫米的帧数比较，细小擦碰可能增加。</p>'
}
