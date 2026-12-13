import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {homedir} from 'node:os'
const out=join(homedir(),'Documents/SkillStudioDev/contrib/intent')
const {face,sword,circle}=JSON.parse(readFileSync(new URL('./human-input.json',import.meta.url),'utf8'))
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--disable-gpu']})
try{
  const page=await browser.newPage({viewport:{width:1000,height:880}})
  await page.goto('http://127.0.0.1:49161')
  await page.waitForFunction(()=>document.querySelector('#stage').dataset.pose)
  const click=id=>page.locator('#'+id).click()
  async function stroke(selector,points,w,h){
    const box=await page.locator(selector).boundingBox()
    const move=q=>page.mouse.move(box.x+q.x*box.width/w,box.y+q.y*box.height/h)
    await move(points[0]);await page.mouse.down();for(const q of points.slice(1))await move(q);await page.mouse.up()
  }
  async function file(name){
    const done=page.waitForEvent('download');await click('save')
    const bytes=readFileSync(await (await done).path());writeFileSync(join(out,name+'.skillproject'),bytes)
    return JSON.parse(bytes)
  }
  const raw=circle.strokes[0],x0=Math.min(...raw[0]),y0=Math.min(...raw[1])
  const pathCircle=(cx,cy,w,h)=>raw[0].map((v,i)=>({x:cx+w*((v-x0)/(Math.max(...raw[0])-x0)-.5),y:cy+h*((raw[1][i]-y0)/(Math.max(...raw[1])-y0)-.5)}))
  await stroke('#stage',pathCircle(450,238,210,101),900,410)
  await page.locator('#text').fill('蓄力的时候就亮这块，蓄完让里面的人飞一点')
  await click('apply');assert.ok(await page.locator('#accept').isEnabled(),await page.locator('#note').innerText())
  await click('accept');const a=await file('human-ground')
  await click('new')
  // Actual independent human drawings, placed together on a sheet for the crop test.
  const png=await page.evaluate(({face,sword})=>{
    const c=document.createElement('canvas');c.width=900;c.height=410
    const g=c.getContext('2d');g.fillStyle='#fbf8ef';g.fillRect(0,0,900,410)
    g.strokeStyle='#29282c';g.lineWidth=3;g.lineCap='round';g.lineJoin='round'
    for(const [item,left] of [[face,110],[sword,540]]){
      for(const [xs,ys] of item.strokes){
        g.beginPath();xs.forEach((x,i)=>i?g.lineTo(left+x,70+ys[i]):g.moveTo(left+x,70+ys[i]));g.stroke()
      }
    }
    return c.toDataURL().split(',')[1]
  },{face,sword})
  const bytes=Buffer.from(png,'base64')
  writeFileSync(join(out,'human-paper.png'),bytes)
  await page.locator('#image').setInputFiles({name:'paper.png',mimeType:'image/png',buffer:bytes})
  await page.locator('#paper').waitFor({state:'visible'})
  await stroke('#paper',pathCircle(650,195,350,368),900,410)
  await page.screenshot({path:join(out,'human-selected.png'),fullPage:true})
  await page.locator('#text').fill('我想这么转');await click('apply')
  assert.ok(await page.locator('#accept').isEnabled(),await page.locator('#note').innerText())
  await page.locator('#text').fill('想要速度更快');await click('apply')
  assert.match(await page.locator('#frame').innerText(),/1.50 圈\/秒/)
  await click('cancel')
  assert.match(await page.locator('#frame').innerText(),/1.00 圈\/秒/)
  await click('accept');const b=await file('human-spin')
  await page.locator('#text').fill('想要速度更快');await click('apply');await click('accept')
  const fast=await file('human-fast')
  await page.locator('#scrub').evaluate(s=>{s.value=12;s.dispatchEvent(new Event('input'))})
  const blade=await page.locator('#stage').evaluate(c=>JSON.parse(c.dataset.pose).blades[0])
  const mid={x:(blade.grip.x+blade.tip.x)/2,y:(blade.grip.y+blade.tip.y)/2}
  await stroke('#stage',pathCircle(mid.x,mid.y,46,25),900,410)
  // Extend the visible tip with two loose strokes; neither starts at the grip.
  const dx=blade.tip.x-blade.grip.x,dy=blade.tip.y-blade.grip.y
  for(const side of [-1,1]){
    await stroke('#stage',[.76,.94,1.24,1.47,1.57].map((u,i)=>({x:blade.grip.x+dx*u,y:blade.grip.y+dy*u+side*(4-i)})),900,410)
  }
  await page.locator('#stage').screenshot({path:join(out,'human-tip-edit.png')})
  await page.locator('#text').fill('这把再大点');await click('apply')
  assert.ok(await page.locator('#accept').isEnabled(),await page.locator('#note').innerText())
  await click('accept');const final=await file('human-final')
  assert.deepEqual(final,{...fast,skills:[{...fast.skills[0],propScale:final.skills[0].propScale}]})
  assert.ok(final.skills[0].propScale>1.5)
  await page.screenshot({path:join(out,'human-final.png')})
  const report={circle:circle.id,face:face.id,sword:sword.id,groundRadius:a.skills[0].area,initialSpin:b.skills[0].spin,
    finalSpin:final.skills[0].spin,finalScale:final.skills[0].propScale}
  writeFileSync(join(out,'human-review.json'),JSON.stringify(report,null,2))
  console.log(report)
}finally{await browser.close()}
