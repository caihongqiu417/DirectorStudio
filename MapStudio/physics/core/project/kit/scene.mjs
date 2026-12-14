import assert from 'node:assert/strict'

export async function scene({record,include,groups,digests,hash,files}){
  const ui='project/ease/check-26',world='project/retreat/film-irzyngzg',digits='project/ease/film-ed178avp'
  const work=await record(ui+'/result.json')
  const native=await record('project/retreat/audit-8xd6thc9/report.json')
  const smooth=await record('project/ease/audit-jgsyrg50/report.json')
  const review=await record('project/ease/library-jtSi5M/report.json')
  const arms=await record(world+'/report.json'),release=await record(digits+'/report.json')
  assert.equal(arms.world,smooth.reference)
  assert.equal(release.audit,'audit-jgsyrg50')
  assert.equal(work.clips.length,2)
  assert.deepEqual(work.errors,[])
  for(const f of arms.films)digests.set(world+'/'+f.name+'.mp4',f.sha)
  for(const [name,film] of Object.entries(release.films))digests.set(digits+'/'+name+'.mp4',film.sha)
  const options=[['接收者如何退手','同一持物角度，先看罗盘再看杯子。对比第 28 至 30 帧的手腕和肩部。',
    '实采全身骨架与手部网格。注意另一只手和骨盆会跟着肩膀移动。',
    [[28,'腕弯'],[29,'转腕'],[80,'杯子腕弯'],[81,'杯子转腕']],world,['front','back']]]
  const combined=[['退手后再松指','退手相同，上排按原作松手，下排只加指骨缓出。先看罗盘，再看杯子。',
    '播放器蒙皮网格重绘。第 36 帧的单帧位移下降，第 38 帧的位移会上升。',
    [[36,'张开'],[38,'缓出中段'],[88,'杯子松手'],[90,'杯子缓出']],digits,['front','reverse']]]
  for(const {i,angle,retreat,linked,changed,focus,...flags} of work.clips){
    const src=native[i],proof=smooth.clips.find(r=>+r.i===i),data=review.find(r=>r.i===i)
    assert(src.clear&&src.focusPassed&&src.giverAndPropExact&&src.copy===retreat&&src.source===angle)
    assert.equal(hash(files['angles/'+i+'.directorpack']),angle)
    assert.equal(proof.linked,linked)
    assert.equal(proof.copy,retreat)
    assert.deepEqual(proof.changed,changed)
    assert(flags.discarded&&flags.retained&&flags.undo&&flags.redo&&flags.reopened&&flags.different===changed.length)
    await include('retreat/'+i+'.directorpack',ui+'/'+i+'-retreat.directorpack',retreat)
    await include('release/'+i+'.directorpack',ui+'/'+i+'-linked.directorpack',linked)
    const name=i?'杯子':'罗盘'
    options.push([name+'退手前后','左侧是已换持物角度的版本，右侧调整接收方。递出者和道具不变。',
      '另一只手腕最多移动 '+data.impact.otherMm.toFixed(2)+' 毫米，骨盆 '+data.impact.pelvisMm.toFixed(2)+
      ' 毫米，脚 '+data.impact.footMm.toFixed(2)+' 毫米。',[[focus-1,'腕弯'],[focus,'转腕'],[focus+1,'退手']],
      ui,[i+'-retreat-front',i+'-retreat-back']])
    combined.push([name+'退手并松指','左侧保留退手，右侧加松指。只改递出者松手后的五帧手指。',
      '工作台全身骨架。普通导演包可保留退手，需联动包才能同时保留松指。',
      [[changed[0]-1,'持有'],[changed[0],'离手'],[changed.at(-1)+1,'接回原动作']],ui,[i+'-front',i+'-back']])
  }
  const path='grade/port/run-2MjdOs',workshop='grade/portui/run-BkltDR'
  const field=await record(path+'/report.json'),edits=await record(workshop+'/results.json')
  assert(field.verified&&edits.passed&&edits.tests.length===4&&edits.movies.length===6)
  assert.deepEqual(edits.errors,[])
  for(const m of edits.movies){
    assert(m.played.ended&&m.played.rate===1&&+m.video.nb_frames===field.capture.frames)
    digests.set(workshop+'/'+m.name,m.sha)
  }
  const routes=[['山路上的三条走位','同一段动作先碰挡板和布，再从旁边涉水，最后保持演员动作，只把箱子挪到干地。',
    '动作与造境山道均取自真实文件。水、挡板、布和箱子是试摆件。下排从反面看腿脚。',
    [[14,'挡板'],[26,'挂布与箱子'],[69,'水边箱子']],path+'/movie-fPueNX',['view'],['三路对照']]]
  const names=['横移 68 厘米','把箱子挪到干地','把箱子挪回水边']
  for(const t of edits.tests){
    const {i}=t
    assert(t.passed&&t.frames===124&&t.fps===24)
    if(i<3){
      assert.equal(t.exports.before.sha,field.routes[i].sourceHash)
      routes.push([names[i],i?'演员走位相同。左右画面只换试摆箱的位置。':'左侧碰挡板 3 帧、碰布 20 帧。右侧避开两者，小腿擦到箱子。',
        '本机工作台回放。腿脚仍可能穿入箱面，实际穿入量随摆位改变。',
        [[8,'干地脚掌'],[26,'挂布与小腿'],[69,'水边箱子']],workshop,[i+'-front',i+'-reverse']])
    }
    await include('road/'+i+'.take.json',workshop+'/'+i+'-before.take.json',t.exports.before.sha)
  }
  groups.splice(1,0,...options,...combined,...routes)
  return '<div class="row"><strong>调整退手</strong><a href="retreat/0.directorpack" download>罗盘</a><a href="retreat/1.directorpack" download>杯子</a></div>'+
    '<div class="row"><strong>退手并松指</strong><a href="release/0.directorpack" download>罗盘</a><a href="release/1.directorpack" download>杯子</a></div>'+
    '<p>先打开换持物角度版，选“收回接收者的手”。确认后可再试松指。普通播放器只保留退手。</p>'+
    '<div class="row"><strong>山路来信</strong><a href="road/3.take.json" download>初稿</a><a href="road/0.take.json" download>挡板和挂布</a><a href="road/1.take.json" download>水边箱子</a><a href="road/2.take.json" download>干地箱子</a></div>'+
    '<p>打开“挡板和挂布”，选“走向积水边的箱子”。打开水边版可以挪动试摆箱。原场景的物件位置保留，碰撞只接入局部。</p>'
}
