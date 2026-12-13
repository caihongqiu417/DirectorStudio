import assert from 'node:assert/strict'

// Offline editorial grouping of previously verified takes. No solver depends
// on their names, scene, route or frame numbers.
export async function performanceClips({record,include,history,groups,hash}){
  const grip='project/gripcheck'
  const grade='grade/drive/check-11-film'
  const report=await record(grade+'/result.json')
  assert.deepEqual(report.errors,[])
  assert.equal(report.clips.length,3)
  for(const row of report.clips){
    assert(row.undo&&row.reopened&&row.sameRoute)
    const file=row.stem+'.take.json'
    const take=await record(grade+'/'+file)
    assert.equal(hash(JSON.stringify(take.systems)),row.verifiedAgainst)
    await include('takes/'+file,grade+'/'+file)
  }
  for(const i of [0,1]){
    const file=grip+'/tracks-d1C8wU/'+i+'.sdk.json'
    const track=await record(file)
    const checked=await record(grip+'/report-03fedd65/'+i+'.sdk.json')
    assert.equal(track.copy,history[i].copy)
    assert.equal(checked.copy,track.copy)
    assert(track.plan.schema==='cine/finger-release@1'&&!checked.flagged.length)
    assert(track.frames.length===checked.rows.length&&track.plan.fps===checked.fps)
    await include('tracks/'+i+'.json',file)
  }
  groups.splice(2,0,
    ['松开手指','先看罗盘，再看杯子。左边松手时手指突然张开，右边用四分之一秒恢复原动作。第一帧指面最大位移从 77.08 降至 5.88 毫米。',
      '右边是接入指骨轨道的独立播放器。正式播放器尚未接入。第 24 帧腕弯和第 48 帧收臂仍需复核。',
      [[35,'罗盘握持'],[36,'罗盘松手'],[87,'杯子握持'],[88,'杯子松手']],grip+'/film-uil597ki',['front','back']])
  const labels=['贴坡推箱','换路线推箱','推门穿布']
  const notes=[
    '同一路线，按脚掌和小腿推物。左边腿脚进入盒内 35 帧，右边 11 帧。箱子水平位移从 51.6 缩至 14.1 厘米。',
    '同一演员向 Z 方向挪 75 厘米。腿脚进入盒内从 33 帧降到 22 帧。第 37 帧仍有约 52 毫米的小腿重叠。',
    '保留原始走位。两版都在第 13 至 15 帧推门，第 25 至 45 帧碰布，全段涉水。']
  const marks=[[[7,'小腿'],[14,'脚尖'],[24,'箱角']],[[8,'前脚掌'],[25,'推箱'],[37,'小腿']],[[13,'推门'],[25,'碰布'],[45,'离开']]]
  groups.splice(4,0,...labels.map((label,i)=>[label,notes[i],
    '腿脚范围按动画骨点估算。打开工作台第 4 个镜头，选择“贴坡 · 用脚掌推物”可重拍。',
    marks[i],grade,['route-'+i+'-front','route-'+i+'-back']]))
  return `<div class="row"><strong>工作台走位记录</strong>
    <a href="takes/route-0.take.json" download>贴坡推箱</a>
    <a href="takes/route-1.take.json" download>换路线推箱</a>
    <a href="takes/route-2.take.json" download>推门穿布</a></div>
    <div class="row"><strong>接入测试用指骨轨道</strong>
    <a href="tracks/0.json" download>罗盘松指</a><a href="tracks/1.json" download>杯子松指</a></div>
    <p>走位记录用七镜头工作台打开。指骨轨道供接入方与同版本导演作品配对，正式播放器暂不读取。</p>`
}
