import {chromium} from 'playwright-core'
import {out} from './build.mjs'
import server from './hand-server.mjs'
import {join} from 'node:path'
import {readFile,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {spawn} from 'node:child_process'
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
const page=await browser.newPage({viewport:{width:1040,height:880},acceptDownloads:true})
page.on('pageerror',console.error)
const get=()=>page.evaluate(()=>window.handReview.get())
const click=k=>page.locator('#'+k).click()
const snap=name=>page.screenshot({path:join(out,'hand-'+name+'.jpg')})
const seek=f=>page.evaluate(n=>{const slider=document.querySelector('#frame');slider.value=n;slider.dispatchEvent(new Event('input'));return window.handReview.get()},f)
const history=[]
async function preview(text){
  await page.fill('#words',text)
  const before=await get()
  await click('try')
  const g=await get()
  console.log(text||'仅笔迹',g.notice)
  assert.ok(g.pending&&g.ink.revision>before.ink.revision,g.notice)
  history.push({text,before:before.ink,strokes:before.fields,project:g.project})
  return g
}
async function drag(path){
  const box=await page.locator('#pad').boundingBox()
  await page.mouse.move(box.x+path[0].x,box.y+path[0].y)
  await page.mouse.down()
  for(const p of path.slice(1))await page.mouse.move(box.x+p.x,box.y+p.y)
  await page.mouse.up()
}
async function ring(r){
  const path=await page.evaluate(r=>Array.from({length:49},(_,i)=>{
    const a=i*Math.PI/24,d=r*(1+.022*Math.sin(5*a))
    return window.handReview.world(d*Math.cos(a),d*Math.sin(a))
  }),r)
  await drag(path)
}
async function lengthen(ratio=1.45){
  const b=(await get()).ink.blades[0]
  assert.ok(b,'所选帧没有可见持物')
  const u=b.tip.x-b.grip.x,v=b.tip.y-b.grip.y
  const point=(t,s)=>({x:b.grip.x+u*t-v*s,y:b.grip.y+v*t+u*s})
  await drag(Array.from({length:36},(_,i)=>point(.5+.61*Math.cos(i*2*Math.PI/35),.20*Math.sin(i*2*Math.PI/35))))
  await drag([point(0,0),point(.58,.126),point(ratio,0),point(.6,-.126),point(0,0)])
}
async function record(name){
  if(process.argv.includes('--quick'))return []
  const encoder=spawn('ffmpeg',['-v','error','-y','-f','image2pipe','-framerate','30','-vcodec','mjpeg','-i','pipe:0',
    '-vf','pad=ceil(iw/2)*2:ceil(ih/2)*2','-c:v','libx264','-threads','4','-crf','15','-pix_fmt','yuv420p',join(out,name+'.mp4')],
    {windowsHide:true,stdio:['pipe','ignore','inherit']})
  const done=once(encoder,'exit')
  const logs=[]
  try{
    for(let n=0;n<120;n++){
      const {jpg,...row}=await page.evaluate(f=>window.handReview.frame(f),n)
      assert.equal(row.frame,n)
      logs.push(row)
      if(!encoder.stdin.write(Buffer.from(jpg.split(',')[1],'base64')))await once(encoder.stdin,'drain')
    }
  }finally{encoder.stdin.end()}
  assert.equal((await done)[0],0)
  await writeFile(join(out,name+'.json'),JSON.stringify(logs))
  return logs
}
try{
  await page.goto('http://127.0.0.1:49234/?review')
  await page.waitForFunction(()=>!!window.handReview)
  await ring(2.6)
  await snap('A-ink')
  const full=await preview('蓄力的时候就亮这块，蓄完让里面的人飞一点')
  assert.ok(Math.abs(full.last.area-2.6)<.03)
  const high=await seek(55)
  assert.ok(high.last.heights[1]>.54&&high.last.heights[2]>.54)
  await snap('A-both')
  await seek(12)
  await ring(1.56)
  const small=await preview('')
  assert.ok(Math.abs(small.last.area-1.56)<.03)
  await snap('A-charge')
  const one=await seek(55)
  assert.ok(one.last.heights[1]>.54&&one.last.heights[2]===0)
  await snap('A-one')
  const short=await preview('蓄力太久了')
  const wanted=structuredClone(small.project)
  wanted.skills[0].release=1.05
  assert.deepEqual(short.project,wanted)
  const reduced=await seek(41)
  assert.ok(reduced.last.heights[1]>.54&&reduced.last.heights[2]===0)
  await snap('A-short')
  await click('accept')
  await click('new')
  await ring(1.8)
  const spin=await preview('我想这么转')
  assert.equal(spin.project.skills.at(-1).spin,1)
  const faster=await preview('想要速度更快')
  assert.equal(faster.project.skills.at(-1).spin,1.5)
  await click('accept')
  await seek(12)
  await lengthen()
  await click('try')
  const overlap=await get()
  assert.ok(!overlap.pending&&overlap.notice.includes('角色'))
  assert.deepEqual(overlap.project,faster.project)
  await snap('B-overlap')
  let found
  for(let f=21;f<32;f++){
    const test=await seek(f)
    const blade=test.ink.blades[0]
    if(blade&&Math.hypot(blade.tip.x-blade.grip.x,blade.tip.y-blade.grip.y)>90&&blade.tip.y>75){found=test;break}
  }
  assert.ok(found,'未找到清晰的旋转画面')
  const f=found.last.frame
  console.log('画面帧',f,found.ink.blades[0])
  await snap('B-before')
  await lengthen()
  await snap('B-ink')
  const drawing=await preview('')
  assert.ok(drawing.last.extent>1.4*found.last.extent)
  await click('cancel')
  const restored=await get()
  assert.deepEqual(restored.project,faster.project)
  assert.equal(restored.last.extent,found.last.extent)
  await lengthen()
  const enlarged=await preview('这把再大点')
  await snap('B-after')
  assert.deepEqual(enlarged.project,drawing.project)
  const expected=structuredClone(faster.project)
  const ratio=enlarged.project.skills.at(-1).propScale
  expected.skills.at(-1).propScale=ratio
  expected.ink=enlarged.project.ink
  assert.deepEqual(expected,enlarged.project)
  await click('accept')
  const download=page.waitForEvent('download')
  await click('save')
  const path=join(out,'painted.skillproject')
  await (await download).saveAs(path)
  assert.deepEqual(JSON.parse(await readFile(path,'utf8')),enlarged.project)
  await page.reload();await page.waitForFunction(()=>!!window.handReview)
  await page.locator('#file').setInputFiles(path)
  await page.waitForFunction(()=>window.handReview.get().project.skills.length===3)
  assert.deepEqual((await get()).project,enlarged.project)
  const marks=enlarged.project.ink
  await page.selectOption('#marks','0')
  assert.equal((await get()).last.id,small.last.id)
  await page.selectOption('#marks',String(marks.length-1))
  const repeat=await get()
  assert.deepEqual(repeat.last,enlarged.last)
  await snap('B-reopen')
  await writeFile(join(out,'hand-session.json'),JSON.stringify(history))
  console.log('重开',f,found.last.extent,repeat.last.extent,ratio)
  const rows=await page.evaluate(()=>window.handReview.hostScales())
  await writeFile(join(out,'host-extent.json'),JSON.stringify(rows))
  console.log('公共挂点在旋转段外的尺寸差异',rows.filter(r=>!r.inside&&Math.abs(r.ratio-1)>1e-6))
  assert.equal((await seek(11)).ink.blades.length,0)
  assert.equal((await seek(72)).ink.blades.length,0)
  await seek(f)
  await lengthen(.86)
  const changed=await preview('')
  assert.ok(changed.last.extent<repeat.last.extent&&changed.last.extent>found.last.extent)
  assert.equal(changed.project.skills.at(-1).spin,1.5)
  assert.equal(changed.project.skills.at(-1).area,faster.project.skills.at(-1).area)
  await click('cancel')
  assert.deepEqual((await get()).project,enlarged.project)
  if(!process.argv.includes('--quick')){
    const load=async (project,id)=>{
      await page.locator('#file').setInputFiles({name:'check.skillproject',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(project))})
      await page.waitForFunction(p=>JSON.stringify(window.handReview.get().project)===JSON.stringify(p),project)
      await page.selectOption('#node',id)
    }
    await load(full.project,full.last.id);await record('range-wide')
    await load(small.project,small.last.id);await record('range-small')
    await load(short.project,short.last.id);await record('range-short')
    await load(faster.project,faster.last.id)
    const a=await record('turn-before')
    await load(enlarged.project,enlarged.last.id)
    const b=await record('turn-after')
    for(const [i,x] of a.entries()){
      const y=b[i]
      for(const k of ['contacts','angle','palm','heights','area'])assert.deepEqual(x[k],y[k])
      const measured=y.extent/x.extent
      if(i<=12||i>=72)assert.ok(Math.abs(measured-1)<1e-6)
      else if(i>=15&&i<=69)assert.ok(Math.abs(measured-ratio)<1e-6)
      else assert.ok(measured>1&&measured<ratio)
      assert.ok(y.gripError<1e-6)
    }
    await click('fx');await record('turn-clean')
    await click('fx');await click('camera');await record('turn-reverse')
    console.log('120 帧逐帧尺寸、角色与接触比对通过')
  }
}catch(e){await snap('failed');console.log((await get().catch(()=>null))?.notice);throw e}
finally{await browser.close();server.close()}
