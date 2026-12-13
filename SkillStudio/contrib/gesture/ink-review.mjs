import {chromium} from 'playwright-core'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import assert from 'node:assert/strict'
import {lens} from './camera.ts'

const out=join(homedir(),'Documents/SkillStudioDev/contrib/gesture/ink')
await mkdir(out,{recursive:true})
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--disable-gpu']})
try{
 const page=await browser.newPage({viewport:{width:1260,height:900}})
 const errors=[];page.on('pageerror',e=>errors.push(String(e)))
 await page.goto('http://127.0.0.1:49162/ink.html')
 await page.locator('#nodes option').first().waitFor({state:'attached'})
 const at=async n=>{await page.locator('#frame').fill(String(n))}
 const tool=v=>page.locator('#tool').selectOption(v),click=id=>page.locator('#'+id).click()
 const words=v=>page.locator('#words').fill(v)
 const img=()=>page.locator('#right').evaluate(c=>c.toDataURL())
 async function save(name){
  const promise=page.waitForEvent('download');await click('save')
  const dl=await promise,bytes=await readFile(await dl.path())
  if(name)await writeFile(join(out,name+'.gesture.json'),bytes)
  return JSON.parse(bytes.toString())
 }
 async function checkPreview(){assert.equal(await page.locator('#accept').isEnabled(),true,await page.locator('#note').innerText())}
 async function stroke(world,height=0){
  const box=await page.locator('#ink').boundingBox(),cam=lens(box.width,box.height,.12,46)
  const pts=world.map(([x,z])=>cam.projectPoint({x,y:height,z}))
  await page.mouse.move(box.x+pts[0].x,box.y+pts[0].y);await page.mouse.down()
  for(const q of pts.slice(1))await page.mouse.move(box.x+q.x,box.y+q.y)
  await page.mouse.up()
 }
 const circle=(x,z,r)=>Array.from({length:41},(_,i)=>[x+r*Math.cos(i*Math.PI/20),z+r*Math.sin(i*Math.PI/20)])
 const fieldText='蓄力的时候就亮这块，蓄完让里面的人飞一点'
 await words(fieldText);await stroke(circle(1.2,.1,1.55));await checkPreview()
 await at(44);assert.equal(await page.locator('#affected').innerText(),'离地 · 2、3')
 const blank=await save();assert.equal(blank.project.skills.length,0)
 await click('accept');const A0=await save('wide')
 await tool('select');await stroke(circle(1.2,0,1.75));assert.equal(await page.locator('#tool').inputValue(),'reshape')
 await stroke(circle(.25,0,.66));await checkPreview()
 assert.equal(await page.locator('#affected').innerText(),'离地 · 2')
 await page.screenshot({path:join(out,'A-compare.png')})
 await click('accept');const A1=await save()
 await words('蓄力太久了');await click('applyWords');await checkPreview();await click('accept')
 const A2=await save('field')
 assert.equal(A2.project.skills[0].release,.78)
 const expected=structuredClone(A1);expected.project.skills[0].release=.78;expected.contours.layers[0].wait=.78
 assert.deepEqual(A2,expected);assert.equal(A0.contours.layers[0].id,A2.contours.layers[0].id)
 await at(26);assert.equal(await page.locator('#affected').innerText(),'离地 · 2')
 await at(0)
 // A ground circle plus a verb creates a rotating blade. Cancel this trial,
 // then use the same words with an actual uploaded silhouette.
 await tool('field');await words('我想这么转');await stroke(circle(-2,0,1.2));await checkPreview()
 await page.screenshot({path:join(out,'B-circle.png')});await click('cancel');assert.deepEqual(await save(),A2)
 const png=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=180;c.height=75
  const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height)
  g.fillStyle='#102033';g.beginPath();[[8,34],[45,34],[43,18],[57,29],[133,29],[169,37],[133,45],[57,45],[43,57],[45,42],[8,42]].forEach(([x,y],i)=>g[i?'lineTo':'moveTo'](x,y));g.fill()
  return c.toDataURL().split(',')[1]})
 const bytes=Buffer.from(png,'base64');await writeFile(join(out,'sketch.png'),bytes)
 await words('我想这么转');await page.locator('#image').setInputFiles({name:'sketch.png',mimeType:'image/png',buffer:bytes})
 await page.waitForFunction(()=>!document.querySelector('#accept').disabled)
 await page.locator('#spin').fill('3.5');await page.locator('#radius').fill('2.1');await click('applyParams');await click('accept')
 const B0=await save('sword-before'),prop=B0.contours.layers[1]
 assert.equal(prop.spin,3.5);assert.equal(prop.radius,2.1)
 const caster=B0.project.actors[0].pos,rot=3.5*12/30
 function toWorld(qs){return qs.map(([x,z])=>[caster.x+x*Math.cos(rot)+z*Math.sin(rot),caster.z-x*Math.sin(rot)+z*Math.cos(rot)])}
 await at(12);await tool('select')
 const xs=prop.outline.map(q=>q[0]),zs=prop.outline.map(q=>q[1])
 const lo=Math.min(...xs)-.1,hi=Math.max(...xs)+.1,bottom=Math.min(...zs)-.08,top=Math.max(...zs)+.08
 await stroke(toWorld([[lo,bottom],[hi,bottom],[hi,top],[lo,top],[lo,bottom]]),1.02)
 assert.equal(await page.locator('#nodes').inputValue(),prop.id);assert.equal(await page.locator('#tool').inputValue(),'reshape')
 const reshaped=[[.28,-.07],[.5,-.08],[.5,-.19],[.68,-.09],[1.85,-.12],[2.65,0],[1.85,.12],[.68,.09],[.5,.19],[.5,.08],[.28,.07]]
 await words('这把再大点');await stroke(toWorld([...reshaped,reshaped[0]]),1.02);await checkPreview()
 const bigger=await img()
 await page.screenshot({path:join(out,'B-compare.png')})
 await click('cancel');assert.deepEqual(await save(),B0);assert.notEqual(await img(),bigger)
 await stroke(toWorld([...reshaped,reshaped[0]]),1.02);await checkPreview()
 assert.equal(await img(),bigger);await click('accept')
 const B1=await save('sword');const identical=structuredClone(B0)
 identical.contours.layers[1].outline=B1.contours.layers[1].outline;assert.deepEqual(B1,identical)
 assert.ok(Math.max(...B1.contours.layers[1].outline.map(q=>q[0]))>hi)
 // Open stroke changes a single edge of the same object.
 await tool('edge');await stroke(toWorld([[1.85,-.12],[2.9,-.05],[2.65,0]]),1.02)
 await checkPreview();await click('cancel');assert.deepEqual(await save(),B1)
 await page.locator('#open').setInputFiles(join(out,'sword.gesture.json'))
 await page.waitForFunction(()=>document.querySelector('#note').textContent.includes('重新打开'))
 assert.deepEqual(await save(),B1);await at(12);assert.equal(await img(),bigger)
 // Click-to-draw an open line, lasso it and redraw the outstanding preview.
 await tool('stroke');await page.locator('#tap').check()
 const pad=await page.locator('#ink').boundingBox(),cam=lens(pad.width,pad.height,.12,46)
 for(const [x,z] of [[-.35,1.5],[.7,2],[1.4,1.4]]){
   const q=cam.projectPoint({x,y:0,z});await page.mouse.click(pad.x+q.x,pad.y+q.y)
 }
 await click('finishStroke');await checkPreview();await page.locator('#tap').uncheck()
 const lineId=await page.locator('#nodes').inputValue()
 await tool('select');await stroke(circle(.65,1.72,1.04))
 assert.equal(await page.locator('#nodes').inputValue(),lineId);assert.equal(await page.locator('#tool').inputValue(),'reshape')
 await stroke([[-.1,1.3],[.4,2],[1.5,1.3]]);await checkPreview()
 assert.deepEqual(await save(),B1);await click('cancel');assert.deepEqual(await save(),B1)
 const ff=spawn('ffmpeg',['-loglevel','error','-y','-f','image2pipe','-framerate','30','-i','pipe:0','-vf','pad=ceil(iw/2)*2:ceil(ih/2)*2','-pix_fmt','yuv420p',join(out,'playback.mp4')],{stdio:['pipe','ignore','inherit']})
 const done=once(ff,'close')
 const airborne=[]
 for(let n=0;n<=120;n++){
   await at(n)
   const status=await page.locator('#affected').innerText()
   if(status!=='全部着地'){assert.equal(status,'离地 · 2');airborne.push(n)}
   if(!ff.stdin.write(Buffer.from((await img()).split(',')[1],'base64')))await once(ff.stdin,'drain')
 }
 ff.stdin.end();assert.equal((await done)[0],0);assert.deepEqual(airborne,Array.from({length:16},(_,i)=>i+24))
 const swapped=structuredClone(B1),actors=swapped.project.actors
 ;[actors[1].pos,actors[2].pos]=[actors[2].pos,actors[1].pos]
 await page.locator('#open').setInputFiles({name:'swap.gesture.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(swapped))})
 await page.waitForFunction(()=>document.querySelector('#frame').value==='0')
 await at(32);assert.equal(await page.locator('#affected').innerText(),'离地 · 3')
 await click('angle');assert.equal(await page.locator('#affected').innerText(),'离地 · 3')
 await page.screenshot({path:join(out,'swapped-reverse.png')})
 assert.deepEqual(errors,[])
 console.log(JSON.stringify({fieldTargetsBefore:[2,3],fieldTargetsAfter:[2],release:A2.project.skills[0].release,
  selected:prop.id,spin:prop.spin,radius:prop.radius,frames:121,resaved:true,errors}))
}finally{await browser.close()}
