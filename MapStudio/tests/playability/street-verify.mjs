// node tests/playability/street-verify.mjs <district-check> <before> <after> <connect>
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {readFile,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {strFromU8,unzipSync} from 'fflate'
import {chromium} from 'playwright-core'

const [sdk,before,after,connect]=process.argv.slice(2).map(p=>resolve(p))
assert.ok(connect,'请提供几何复测、原版、新版及接街实录的四个目录。')
const read=async(path,file)=>JSON.parse(await readFile(join(path,file+'.json'),'utf8'))
const readArchive=async file=>JSON.parse(strFromU8(unzipSync(await readFile(file))['world.json']))
const project=(path,file)=>readArchive(join(path,file+'.zaojing'))
const old=await read(sdk,'before'),current=await read(sdk,'after')
const sameArea=await read(sdk,'same-area')
assert.equal(sameArea.before.spanM,sameArea.after.spanM)
assert.equal(sameArea.before.heightM.range,0)
assert.ok(sameArea.after.heightM.range>0)
assert.ok(old.buildings.every(b=>b.entry==='closed'))
assert.equal(old.streets.forward,null)
assert.equal(old.streets.backward,null)
const doors=current.buildings.flatMap(b=>b.doors)
assert.ok(current.buildings.length>=old.buildings.length&&current.buildings.every(b=>b.doors.length))
for(const d of doors){
  assert.ok(d.walked.arrived&&d.fromFirstPinM!=null&&d.toStreetM!=null&&d.fromStreetM!=null)
}
const blocker=current.grid.directFailure.blocker
assert.equal(blocker,old.grid.directFailure.blocker)
const repaired=current.preview.streets
for(const key of ['forward','backward']){
  for(const result of [current.streets,repaired]){
    const route=result[key]
    assert.ok(route.replay.maxError<.0001)
    assert.ok(route.minWidthM>=2*current.walker.radius)
  }
  assert.ok(repaired[key].lengthM<current.streets[key].lengthM)
}
assert.equal(current.streets.bidirectionalComponents,1)
assert.ok(current.streets.bidirectionalLoops>0)
assert.ok(repaired.bidirectionalLoops>current.streets.bidirectionalLoops)
assert.deepEqual(repaired.rejections,[])
const street=await project(after,'street')
const openRoads=current.roadChecks.filter(r=>r.id!=='paving')
for(const road of openRoads){
  for(const direction of [road.forward,road.backward]){
    assert.ok(direction&&direction.replay.maxError<.0001,road.id)
    const path=street.nodes.find(n=>n.id===road.id).body
    if(path.gradeLimit)assert.ok(Math.tan(direction.maxSlopeDeg*Math.PI/180)<=path.gradeLimit+1e-9)
  }
}
// The two empty sessions have independent world IDs.
for(const [file,dir] of [['before',before],['after',after]]){
  const simulated=await project(sdk,file),actual=await project(dir,'street')
  assert.deepEqual({...simulated,id:actual.id},actual)
}
assert.deepEqual(await project(after,'discarded'),street)
const moved=await project(after,'cleared')
assert.equal(current.preview.ops.length,1)
assert.equal(current.preview.ops[0].node.id,blocker)
assert.deepEqual(moved,{...street,nodes:street.nodes.map(n=>n.id===blocker?current.preview.ops[0].node:n)})
const edit=await project(connect,'hill')
assert.deepEqual(edit,await project(connect,'reopened'))
// The existing-map test opens a file from a previous capture. Preserve that
// exact project's identity on discard, and compare its content to the fresh run.
const previous=await readArchive((await read(connect,'review')).source)
assert.deepEqual(previous,await project(connect,'discarded'))
assert.deepEqual({...await project(before,'street'),id:previous.id},previous)
const review=await read(after,'review')
assert.equal(review.summary.roadLength,current.streets.forward.lengthM)
assert.equal(review.summary.reopenedRoadLength,repaired.forward.lengthM)
for(const dir of [before,after,connect]){
  const r=await read(dir,'review')
  assert.deepEqual(r.errors,[])
  assert.deepEqual(r.outside,[])
}

// Exercise the offline page in the browser, including the real file paths.
const executablePath=[process.env.ZAOJING_BROWSER,'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p=>p&&existsSync(p))
const browser=await chromium.launch({headless:true,executablePath,args:['--disable-gpu']})
const page=await browser.newPage({viewport:{width:1280,height:900}})
try{
  await page.goto(pathToFileURL(join(after,'index.html')).href)
  assert.equal(await page.locator('figure img').count(),8)
  assert.ok(await page.locator('figure img').evaluateAll(l=>l.every(i=>i.complete&&i.naturalWidth===1440)))
  for(const width of [375,1280]){
    await page.setViewportSize({width,height:900})
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    for(const tab of await page.locator('nav button').all()){
      await tab.click()
      assert.ok(await page.locator('[id="'+await tab.getAttribute('aria-controls')+'"]').isVisible())
    }
  }
  await page.getByText('街区',{exact:true}).click()
  const slider=page.getByRole('slider')
  for(const [key,value] of [['Home','0%'],['End','100%']]){
    await slider.press(key)
    assert.equal(await page.locator('figure').evaluate(f=>f.style.getPropertyValue('--cut')),value)
  }
  await slider.fill('50')
  await page.screenshot({path:join(after,'comparison.png')})
}finally{await browser.close()}
const stats={doors:doors.length,steps:doors.reduce((s,d)=>s+d.walked.steps,0),openRoads:openRoads.length,
  samples:sameArea.after.samples,rangeM:sameArea.after.heightM.range,views:review.comparisons,measurements:review.summary}
await writeFile(join(after,'verification.json'),JSON.stringify(stats,null,2))
console.log(stats)
