import {chromium} from 'playwright-core'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import assert from 'node:assert/strict'
const out=join(homedir(),'Documents/SkillStudioDev/contrib/gesture')
await mkdir(out,{recursive:true})
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--disable-gpu']})
try{
 const page=await browser.newPage({viewport:{width:1240,height:720},hasTouch:true})
 const errors=[];page.on('pageerror',e=>errors.push(String(e)))
 await page.goto('http://127.0.0.1:49162')
 const click=name=>page.getByRole('button',{name,exact:true}).click()
 await click('弯轨迹')
 const box=await page.locator('#after').boundingBox()
 async function project(){
  const dl=page.waitForEvent('download');await click('保存工程')
  return JSON.parse(await readFile(await (await dl).path(),'utf8'))
 }
 const old=await project()
 const x=box.x+box.width*.52,y=box.y+box.height*.54
 await page.mouse.move(x,y);await page.mouse.down()
 await page.mouse.move(x+20,y-42,{steps:16});await page.mouse.up()
 assert.deepEqual(await project(),old)
 await click('采用');assert.notEqual((await project()).skills[0].bend,old.skills[0].bend)
 await click('撤销');assert.deepEqual(await project(),old)
 await click('范围')
 const cdp=await page.context().newCDPSession(page)
 for(const [type,points] of [['touchStart',[{x,y}]],['touchMove',[{x:x+25,y}]],['touchEnd',[]]]){
  await cdp.send('Input.dispatchTouchEvent',{type,touchPoints:points})
 }
 await click('采用');assert.notEqual((await project()).skills[0].area,old.skills[0].area)
 await click('落点');await page.mouse.click(x+62,y-8);await click('采用')
 await click('弯轨迹');await page.mouse.click(x+5,y-38);await click('采用')
 const edited=await project()
 await writeFile(join(out,'gesture.skillproject'),JSON.stringify(edited,null,2))
 async function film(name){
  const max=Number(await page.locator('#scrub').getAttribute('max'))
  const ff=spawn('ffmpeg',['-hide_banner','-loglevel','error','-y','-f','image2pipe','-framerate',String(edited.fps),'-i','pipe:0','-vf','pad=ceil(iw/2)*2:ceil(ih/2)*2','-pix_fmt','yuv420p',join(out,name+'.mp4')],{stdio:['pipe','ignore','inherit']})
  const done=once(ff,'close')
  for(let i=0;i<=max;i++){
   const data=await page.evaluate(n=>{scrub.value=n;scrub.dispatchEvent(new Event('input'));return document.querySelector('#after').toDataURL().split(',')[1]},i)
   if(!ff.stdin.write(Buffer.from(data,'base64')))await once(ff.stdin,'drain')
  }
  ff.stdin.end();assert.equal((await done)[0],0);console.log(name,max)
 }
 await click('特效开关');await film('fixed')
 await click('特效开关');await film('effects')
 await click('反面机位');await film('reverse')
 await click('换位');await film('swapped')
 const overlap=structuredClone(edited);overlap.actors[1].pos=overlap.actors[0].pos
 await page.locator('#open').setInputFiles({name:'overlap.skillproject',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(overlap))})
 await page.waitForFunction(()=>document.querySelector('#scrub').value==='0')
 const {lens}=await import('./camera.ts')
 const cam=lens(box.width,box.height,Math.PI+.18)
 const q=cam.projectPoint({...overlap.actors[0].pos,y:overlap.actors[0].height*.65})
 await page.mouse.click(box.x+q.x,box.y+q.y)
 assert.equal(await page.getByRole('button',{name:'施法者 1'}).count(),1)
 await click('目标 2');assert.deepEqual(await project(),overlap);assert.deepEqual(errors,[])
 console.log('通过：连续拖动、撤销、触控、点选歧义、换位、工程重开')
}finally{await browser.close()}
