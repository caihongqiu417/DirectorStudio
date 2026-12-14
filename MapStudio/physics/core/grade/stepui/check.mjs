import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {hash} from '../recheck/replay.mjs'

const read=async file=>JSON.parse(await readFile(file,'utf8'))
const actor=(frame,id)=>frame.actors.find(a=>a.id===id)

// A browser may round the last bit of a trigonometric calculation differently.
// Tick numbers, labels, candidate rejections and all edited bones are checked too.
function compareMetrics(actual,expected,path='stepAdjustment'){
  if(typeof expected==='number'&&!Number.isInteger(expected)){
    assert(Number.isFinite(actual)&&Math.abs(actual-expected)<1e-6,path+' 与独立复算不一致')
  }else if(expected&&typeof expected==='object'){
    assert(actual&&typeof actual==='object'&&Array.isArray(actual)===Array.isArray(expected),path)
    assert.deepEqual(Object.keys(actual).sort(),Object.keys(expected).sort(),path)
    for(const key of Object.keys(expected))compareMetrics(actual[key],expected[key],path+'.'+key)
  }else assert.equal(actual,expected,path)
}

function compareMotion(saved,source,expected,row){
  const {id,supports}=source.metadata.grade
  assert.equal(saved.frames.length,source.frames.length)
  assert.equal(hash(saved.systems),hash(source.systems))
  assert.equal(hash(saved.metadata.levelWalk),hash(source.metadata.levelWalk))
  const shifts=[]
  for(const [tick,frame] of saved.frames.entries()){
    const old=actor(source.frames[tick],id),now=actor(frame,id),ref=actor(expected.frames[tick],id)
    assert.deepEqual(now.joints.Pelvis,old.joints.Pelvis)
    for(const side of ['Left','Right']){
      const locked=supports.some(s=>s.side===side&&tick>=s.start&&tick<=s.end)
      for(const part of ['Thigh','Shin','Foot','Toes']){
        const key=side+part
        for(const field of ['joints','rotations']){
          const label='F'+tick+' '+field+' '+key
          assert.deepEqual(now[field][key],ref[field][key],label)
          if(locked)assert.deepEqual(now[field][key],old[field][key],label+' 处于承重段')
        }
      }
      const foot=side+'Foot'
      if(Math.hypot(...now.joints[foot].map((v,k)=>v-old.joints[foot][k]))>1e-8)shifts.push([tick,side])
    }
  }
  assert.deepEqual(shifts,row.motion.edits)
  assert.equal(hash(saved.frames),hash(expected.frames))
}

export async function verifyStep({page,at,click,wait,seek,pixels,snap,stats,shoot,fixtures,dest,movie,prior}){
  assert(prior,'--step 需要 --from= 指向已保存膝盖调整的目录')
  const report=await read(join(fixtures,'report.json'))
  assert(report.verified)
  assert.deepEqual(report.routes.map(r=>[r.index,r.proposed]),[[0,true],[1,true],[2,false]])
  const feedback=join(prior,'..','..','feedback','check-12')
  const inputFor=row=>{
    if(row.proposed)return join(prior,row.name+'.take.json')
    const candidates=[join(feedback,'leg-'+row.index+'.take.json'),join(feedback,'route-'+row.index+'.take.json'),
      join(prior,row.name+'.take.json')]
    return candidates.find(existsSync)??candidates[0]
  }
  const download=async stem=>{
    const pending=page.waitForEvent('download')
    await click('save')
    const path=dest(stem+'.take.json')
    await (await pending).saveAs(path)
    return {path,project:await read(path)}
  }
  const open=async file=>{
    await at('open').setInputFiles(file)
    await wait('preview')
    assert.equal(await at('revision').innerText(),'V0')
    assert(await at('approve').isDisabled())
  }
  const select=async label=>{
    const names=await at('choice').locator('option').allTextContents()
    const index=names.findIndex(text=>text.includes(label))
    assert(index>=0,'缺少操作 '+label+'，当前选项 '+names.join('、'))
    await at('choice').selectOption({index})
  }
  const hasStep=async()=>(await at('choice').innerText()).includes('调整脚步')
  const preview=async proposed=>{
    await click('preview')
    // A worker may resolve with an unchanged take. Fail with the visible
    // message immediately instead of waiting for a button that never enables.
    await page.waitForFunction(()=>['approve','preview'].some(id=>!document.getElementById(id).matches(':disabled'))
      ||document.querySelector('#status.bad'))
    const message=await at('status').innerText()
    assert.equal(await at('approve').isEnabled(),proposed,message)
    await wait(proposed?'approve':'preview')
    return message
  }
  const history=async(action,expected,stem)=>{
    await click(action)
    await wait('approve')
    assert(await at('save').isDisabled())
    await click('approve')
    assert.equal(hash((await download(stem)).project),hash(expected))
  }
  const jump=async tick=>{
    if(await at('legView').getAttribute('aria-pressed')==='true')await click('legView')
    await seek(tick?0:1)
    assert(await at('legView').isVisible())
    await click('legView')
    assert.equal(Number(await at('scrub').inputValue()),tick,'脚部近景跳错帧')
  }
  for(const row of report.routes){
    const i=row.index,path=inputFor(row)
    const source=await read(path),expected=await read(join(fixtures,i+'-step.take.json'))
    assert.equal(hash(source),row.sourceHash,'与独立测试的输入不同 '+path)
    assert(!source.metadata.stepAdjustment)
    await open(path)
    await select('调整脚步')
    const before=await at('summary').innerText()
    assert(before.includes('演员涉水 '+row.before.wet+' 帧'))
    await click('preview')
    await click('discard')
    assert.equal(await at('revision').innerText(),'V0')
    assert(await at('approve').isDisabled())
    assert.equal(await at('summary').innerText(),before)
    const first=await preview(row.proposed)
    if(!row.proposed){
      assert.match(first,/未发现可调整的摆动脚穿入/)
      assert.equal(await at('summary').innerText(),before)
      assert(before.includes('碰布 '+row.before.clothTicks.length+' 帧'))
      assert(await at('undo').isDisabled())
      const untouched=(await download('unchanged-'+i)).project
      assert.equal(hash(untouched),row.sourceHash)
      assert.equal(hash(untouched),hash(expected))
      await seek(row.before.clothTicks[Math.floor(row.before.clothTicks.length/2)])
      assert(await pixels())
      await snap('untouched-'+i)
      stats.clips.push({i,unchanged:true,before,status:first,hash:hash(untouched)})
      continue
    }
    assert.match(first,/脚掌最大穿入/)
    await click('discard')
    assert.equal(await at('revision').innerText(),'V0')
    assert.equal(hash((await download('discard-'+i)).project),row.sourceHash)
    assert(await at('undo').isDisabled())
    await select('调整脚步')
    const status=await preview(true)
    const summary=await at('summary').innerText()
    const {after}=row.adjustment
    for(const key of ['save','open','library','undo','redo'])assert(await at(key).isDisabled(),key)
    assert.match(status,/脚掌最大穿入/)
    assert(status.includes(after.sole.depth.toFixed(2)),status)
    await seek(row.before.targetSole.tick)
    assert(!await pixels(),'预览未显示脚步变化')
    await snap('step-'+i)
    if(movie){
      await shoot('step-'+i+'-front',source,0)
      await shoot('step-'+i+'-back',source,1)
      await page.locator('[data-view="0"]').click()
    }
    await click('approve')
    assert.equal(await at('revision').innerText(),'V1')
    assert(!await hasStep())
    await jump(after.sole.tick)
    const detail=await at('detail').innerText()
    assert(detail.includes('脚掌进入盒内 '+after.sole.depth.toFixed(2)+' 毫米'),detail)
    await page.locator('[data-view="1"]').click()
    await snap('step-'+i+'-close')
    await page.locator('[data-view="3"]').click()
    await snap('step-'+i+'-side')
    await click('legView')
    await page.locator('[data-view="0"]').click()
    const {path:file,project:saved}=await download('step-'+i)
    compareMetrics(saved.metadata.stepAdjustment,row.adjustment)
    compareMetrics(saved.metadata.stepAdjustment,expected.metadata.stepAdjustment)
    compareMotion(saved,source,expected,row)
    await history('undo',source,'undo-'+i)
    assert(await hasStep())
    await history('redo',saved,'redo-'+i)
    assert(!await hasStep())
    await open(file)
    assert(!await hasStep())
    for(const tick of row.after.seeks){
      await seek(tick)
      assert(await pixels(),'重开后对照不一致 F'+tick)
    }
    await jump(after.sole.tick)
    await click('legView')
    assert.equal(hash((await download('reopened-'+i)).project),hash(saved))

    // Reblocking the saved project must regenerate the original walk.
    const reference=await read(join(prior,'moved-'+i+'.take.json'))
    const id=source.metadata.grade.id
    const pelvis=p=>actor(p.metadata.levelWalk.frames[0],id).joints.Pelvis
    const offset=pelvis(reference).map((v,k)=>Math.round((v-pelvis(saved)[k])*1e6)/1e4)
    await select('走位 · '+(source.metadata.labels?.[id]??id))
    for(const k of [0,2])await at('v'+k).fill(String(offset[k]))
    await preview(true)
    await click('approve')
    const moved=(await download('moved-'+i)).project
    assert(!moved.metadata.stepAdjustment&&!moved.metadata.kneeAdjustment)
    assert.equal(hash(moved.frames),hash(reference.frames))
    assert.equal(hash(moved.systems),hash(source.systems))
    assert(await hasStep())
    assert(await at('legView').isHidden())
    await history('undo',saved,'restore-'+i)
    await jump(after.sole.tick)
    await click('legView')
    await history('redo',moved,'reblocked-'+i)
    assert(await hasStep())
    assert.equal(hash(await read(path)),row.sourceHash)
    stats.clips.push({i,summary,status,hash:hash(saved),peak:after.sole,edits:row.motion.edits,
      discarded:true,undo:true,redo:true,reopened:true,reblocked:true})
  }
}
