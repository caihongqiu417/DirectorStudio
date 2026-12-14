import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {sha,readPack,bytesOf} from '../pack.mjs'
import {zipSync,unzipSync} from 'fflate'

async function changedKey(input){
  const files=unzipSync(input)
  const doc=JSON.parse(new TextDecoder().decode(files['project.director']))
  doc.props.find(p=>p.motion?.length).motion.at(-1).position.x+=.01
  files['project.director']=bytesOf(doc)
  const list=new TextDecoder().decode(files['package.sha256'])
  files['package.sha256']=new TextEncoder().encode(list.replace(/^[a-f0-9]{64}  project\.director$/m,
    await sha(files['project.director'])+'  project.director'))
  const pkg=zipSync(files,{level:1})
  await readPack(pkg)
  return pkg
}
export async function verifyLanding({page,at,click,wait,seek,pixels,snap,stats,shoot,fixtures,dest,movie}){
  const title='松手后按外形落地'
  const load=async name=>JSON.parse(await readFile(join(fixtures,name+'.json'),'utf8'))
  const preview=async()=>{
    await click('preview');await wait('approve')
    for(const id of ['pack','save','open','library'])assert(await at(id).isDisabled())
  }
  const download=async(name,signature,kind='pack')=>{
    const ready=page.waitForEvent('download')
    await click(kind)
    const file=dest(name+(kind==='pack'?'.directorpack':'.take.json'))
    await (await ready).saveAs(file)
    await wait('open')
    if(signature)assert.equal(await sha(await readFile(file)),signature)
    return file
  }
  const change=async id=>{await click(id);await wait('approve');await click('approve')}
  const rows=await load('report')
  for(const row of rows){
    const {i,choice,base,original,copy,start,first,lowest,intervals}=row
    if(i)await at('library').selectOption(String(i))
    await wait('preview')
    const source=await load(i+'.original.take')
    assert(!(await at('choice').innerText()).includes(title))
    await at('choice').selectOption(String(choice))
    await preview()
    await click('approve')
    await download(i+'-base',base)
    assert.equal(await at('choice').locator('option:checked').innerText(),title)
    await preview()
    assert.equal(await at('left').innerText(),'已确认 · 盒形')
    await seek(start-1)
    assert(await pixels())
    await click('discard')
    await download(i+'-discard',base)
    await preview()
    const summary=await at('summary').innerText()
    assert(summary.includes('帧间线性检查 '+intervals+' 段，0 段需查'))
    assert(summary.includes('最深穿地 '+(-lowest.gapMm).toFixed(2)))
    await seek(first.tick)
    assert(!await pixels())
    const details=await at('detail').innerText()
    assert(details.includes('首次冲量步末')&&details.includes('（'+first.step+'/'+first.steps+'）'))
    console.log(i,summary,details)
    await snap(i+'-impact')
    if(movie){
      await shoot(i+'-front',source,0)
      await shoot(i+'-reverse',source,1)
      await page.locator('[data-view="0"]').click()
    }
    await click('approve')
    assert.equal(await at('left').innerText(),'原版')
    assert(!(await at('choice').innerText()).includes(title))
    const file=await download(i+'-landing',copy)
    const take=await download(i+'-landing',null,'save')
    await change('undo');await download(i+'-undo',base)
    await change('redo');await download(i+'-redo',copy)
    await change('undo');await change('undo')
    await download(i+'-original',original)
    for(const [n,key] of [file,take].entries()){
      await at('open').setInputFiles(key);await wait('preview')
      assert.equal(await at('revision').innerText(),'V0')
      assert.equal(await at('summary').innerText(),summary)
      for(const t of [lowest.tick,first.tick,start,start-1,0]){
        await seek(t);assert(await pixels())
      }
      await download(i+'-again-'+n,copy)
    }
    const bad=await changedKey(await readFile(file))
    await at('open').setInputFiles({name:'改过运动.directorpack',mimeType:'application/octet-stream',buffer:Buffer.from(bad)})
    await page.waitForSelector('#status.bad')
    assert.match(await at('status').innerText(),/重新采样/)
    assert.equal(await at('summary').innerText(),summary)
    await download(i+'-retained',copy)
    stats.clips.push({i,copy,base,original,summary,details,undo:true,redo:true,reopened:true,tamperRejected:true})
  }

  // A separate single-actor performance is not in the hull registry. Its
  // save must still pass a full second solve, without a speculative edit.
  await at('library').selectOption('2')
  await wait('preview')
  await at('v0').fill('15')
  await preview();await click('approve')
  await download('solo-base')
  await at('choice').selectOption({label:title})
  await preview()
  const summary=await at('summary').innerText()
  assert(summary.includes('按外形落地'))
  await click('approve')
  const file=await download('solo')
  const copy=await sha(await readFile(file))
  await at('open').setInputFiles(file);await wait('preview')
  assert.equal(await at('summary').innerText(),summary)
  await download('solo-again',copy)
  stats.clips.push({role:'solo',copy,summary,reopened:true})
  console.log('solo',copy,summary)
}
