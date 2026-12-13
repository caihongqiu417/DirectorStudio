import {serveInk} from './ink-server.mjs'
import {chromium} from 'playwright-core'
import {lens} from '../gesture/camera.ts'
import {readWork} from '../gesture/ink-author.ts'
import {inkScore} from './ink-bridge.ts'
import {compileScore} from './index.ts'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
const dir=join(homedir(),'Documents','SkillStudioDev','contrib','score','ink')
mkdirSync(dir,{recursive:true})
const server=await serveInk()
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--disable-gpu']})
try{
  const page=await browser.newPage({viewport:{width:1320,height:920}})
  const errors=[]
  page.on('pageerror',e=>errors.push(String(e)))
  await page.goto('http://127.0.0.1:49231/')
  await page.waitForSelector('#nodes option',{state:'attached'})
  const $=key=>page.locator('#'+key),click=k=>$(k).click(),at=f=>$('frame').fill(String(f))
  const set=t=>$('words').fill(t),tool=k=>$('tool').selectOption(k)
  const shot=name=>page.screenshot({path:join(dir,name+'.png')})
  const image=()=>$('right').evaluate(c=>c.toDataURL())
  const expectPreview=async()=>assert.ok(await $('accept').isEnabled(),await $('note').innerText())
  const loop=(x,z,r)=>Array.from({length:49},(_,i)=>[x+Math.cos(i*Math.PI/24)*r,z+Math.sin(i*Math.PI/24)*r])
  async function draw(points,y=0){
    const rect=await $('ink').boundingBox(),project=lens(rect.width,rect.height,.12,46)
    for(const [i,[x,z]] of points.entries()){
      const p=project.projectPoint({x,y,z})
      await page.mouse.move(rect.x+p.x,rect.y+p.y)
      if(!i)await page.mouse.down()
    }
    await page.mouse.up()
  }
  async function save(name){
    const download=page.waitForEvent('download')
    await click('save')
    const data=readFileSync(await (await download).path())
    const work=readWork(JSON.parse(data))
    const {score,options}=inkScore(work)
    const t=compileScore(score,options)
    assert.ok(t.ok,JSON.stringify(t.diagnostics))
    if(name){
      writeFileSync(join(dir,name+'.gesture.json'),data)
      writeFileSync(join(dir,name+'.json'),JSON.stringify({score,options,events:t.events},null,2))
      console.log(name,t.events.filter(e=>e.channel==='trajectory').map(e=>[e.node,e.frame,e.target]))
    }
    return work
  }
  await set('蓄力的时候就亮这块，蓄完让里面的人飞一点')
  await draw(loop(1.25,.12,1.55));await expectPreview()
  const id=await $('nodes').inputValue()
  await at(44)
  assert.equal(await $('affected').innerText(),'离地 · 2、3')
  assert.equal((await save()).project.skills.length,0)
  await shot('wide')
  await tool('select');await draw(loop(1.25,.12,1.75));assert.equal(await $('nodes').inputValue(),id)
  await draw(loop(.25,0,.58))
  assert.equal(await $('affected').innerText(),'离地 · 2')
  await shot('small')
  await click('accept')
  const small=await save('small')
  await set('蓄力太久了');await click('applyWords');await expectPreview();await at(30)
  assert.equal(await $('affected').innerText(),'离地 · 2')
  await shot('faster')
  await click('accept')
  const fast=await save('faster')
  small.project.skills[0].release=.78;small.contours.layers[0].wait=.78
  assert.deepEqual(fast,small);assert.equal(fast.contours.layers[0].id,id)
  await at(0);await tool('field');await set('我想这么转')
  await draw(loop(-2,0,1.35));await expectPreview()
  await $('spin').fill('3.75');await $('radius').fill('1.85');await click('applyParams')
  await click('accept')
  const original=await save('short'),prop=original.contours.layers[1],r=3.75*10/30
  const local=ps=>ps.map(([x,z])=>[-2+x*Math.cos(r)+z*Math.sin(r),z*Math.cos(r)-x*Math.sin(r)])
  await at(10);await tool('select')
  await draw(local([[.1,-.21],[1.65,-.21],[1.65,.21],[.1,.21],[.1,-.21]]),1.02)
  assert.equal(await $('nodes').inputValue(),prop.id)
  const long=local([[.22,-.04],[.48,-.1],[1.9,-.09],[2.56,0],[1.9,.09],[.48,.1],[.22,.04],[.22,-.04]])
  await set('这把再大点');await draw(long,1.02);await expectPreview()
  const enlarged=await image()
  await shot('long')
  await click('cancel');assert.deepEqual(await save(),original);assert.notEqual(await image(),enlarged)
  await draw(long,1.02);await expectPreview();assert.equal(await image(),enlarged)
  await click('accept')
  const final=await save('long')
  assert.ok(Math.max(...final.contours.layers[1].outline.map(p=>p[0]))>2.5)
  prop.outline=final.contours.layers[1].outline
  assert.deepEqual(final,original);assert.equal(prop.spin,3.75);assert.equal(prop.radius,1.85)
  await $('open').setInputFiles(join(dir,'long.gesture.json'))
  await page.waitForFunction(()=>document.querySelector('#note').innerText.includes('重新打开'))
  await at(10);assert.deepEqual(await save(),final);assert.equal(await image(),enlarged)
  const ff=spawn('ffmpeg',['-loglevel','error','-y','-f','image2pipe','-framerate','30','-i','pipe:0','-vf','pad=ceil(iw/2)*2:ceil(ih/2)*2','-c:v','libx264','-threads','2','-pix_fmt','yuv420p',join(dir,'ink.mp4')],{stdio:['pipe','ignore','inherit'],windowsHide:true})
  const exit=once(ff,'exit'),raised=[]
  for(let f=0;f<120;f++){
    await at(f)
    const status=await $('affected').innerText()
    if(status!=='全部着地'){assert.equal(status,'离地 · 2');raised.push(f)}
    if(!ff.stdin.write(Buffer.from((await image()).split(',')[1],'base64')))await once(ff.stdin,'drain')
  }
  ff.stdin.end();assert.equal((await exit)[0],0)
  assert.deepEqual(raised,Array.from({length:16},(_,i)=>i+24))
  await click('angle');await at(32);await shot('reverse')
  assert.deepEqual(errors,[])
  console.log({id,prop:prop.id,raised,reopened:true})
}finally{
  await browser.close()
  server.close()
}
