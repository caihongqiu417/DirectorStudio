import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {readFile,mkdir,writeFile} from 'node:fs/promises'
import {homedir} from 'node:os'
import {join} from 'node:path'

const out=join(homedir(),'Documents/SkillStudioDev/contrib/intent')
await mkdir(out,{recursive:true})
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--disable-gpu']})
const report={screens:[],films:[],states:{}}
try{
  const page=await browser.newPage({viewport:{width:1000,height:810}})
  const errors=[];page.on('pageerror',e=>errors.push(e.message))
  await page.goto('http://127.0.0.1:49161')
  await page.waitForFunction(()=>!!document.querySelector('#stage').dataset.pose)
  const stage=page.locator('#stage'),box=await stage.boundingBox()
  const hit=id=>page.locator('#'+id).click()
  const snap=async name=>{await stage.screenshot({path:join(out,name+'.png')});report.screens.push(name)}
  const pose=()=>stage.evaluate(el=>JSON.parse(el.dataset.pose))
  const frame=n=>page.locator('#scrub').evaluate((s,n)=>{s.value=n;s.dispatchEvent(new Event('input'))},n)
  async function stroke(points){
    const move=([x,y])=>page.mouse.move(box.x+x*box.width/900,box.y+y*box.height/410)
    await move(points[0]);await page.mouse.down()
    for(const q of points.slice(1))await move(q)
    await page.mouse.up()
  }
  const loop=(cx,cy,rx,ry)=>Array.from({length:49},(_,i)=>[cx+rx*Math.cos(Math.PI*i/24),cy+ry*Math.sin(Math.PI*i/24)])
  const circle=r=>stroke(loop(450,238,r*50,r*24))
  async function preview(t=''){
    await page.locator('#text').fill(t);await hit('apply')
    if(!(await page.locator('#accept').isEnabled()))throw Error(await page.locator('#note').textContent())
  }
  async function save(name){
    const wait=page.waitForEvent('download');await hit('save')
    const data=await readFile(await (await wait).path())
    await writeFile(join(out,name+'.skillproject'),data)
    return JSON.parse(data)
  }
  async function reopen(name){
    await page.locator('#open').setInputFiles(join(out,name+'.skillproject'))
    await page.waitForFunction(()=>document.querySelector('#note').textContent==='工程已重开')
  }
  async function film(name){
    const max=+(await page.locator('#scrub').getAttribute('max'))
    const enc=spawn('ffmpeg',['-v','error','-y','-f','image2pipe','-framerate','30','-i','pipe:0','-c:v','libx264','-threads','2','-pix_fmt','yuv420p',join(out,name+'.mp4')],{stdio:['pipe','ignore','inherit']})
    const done=once(enc,'close')
    for(let n=0;n<=max;n++){
      const png=await page.evaluate(n=>{const s=document.querySelector('#scrub');s.value=n;s.dispatchEvent(new Event('input'));return document.querySelector('#stage').toDataURL().split(',')[1]},n)
      if(!enc.stdin.write(Buffer.from(png,'base64')))await once(enc.stdin,'drain')
    }
    enc.stdin.end();assert.equal((await done)[0],0);report.films.push({name,frames:max+1})
  }
  const shoot=process.argv.includes('--film')
  async function variants(name){
    if(!shoot)return
    await hit('fx');await film(name+'-pose');await hit('fx')
    await film(name+'-effects');await hit('reverse');await film(name+'-reverse')
    await hit('swap');await film(name+'-swapped');await hit('swap');await hit('reverse')
  }
  await circle(4.2);await snap('A-stroke');await preview('蓄力的时候就亮这块，蓄完让里面的人飞一点')
  assert.deepEqual((await pose()).targets,[2,3])
  await hit('accept');const wide=await save('A-wide')
  await frame(55);assert.ok((await pose()).heights[2]>.5);await snap('A-wide-launch')
  await frame(16);await circle(2.2);await preview()
  assert.deepEqual((await pose()).targets,[2])
  await hit('accept');const narrow=await save('A-narrow')
  assert.deepEqual(narrow,{...wide,skills:[{...wide.skills[0],area:narrow.skills[0].area},wide.skills[1]]})
  await preview('蓄力太久了');await hit('accept')
  const shorter=await save('A-final')
  assert.ok(shorter.skills[0].release<narrow.skills[0].release)
  assert.deepEqual(shorter,{...narrow,skills:[{...narrow.skills[0],release:shorter.skills[0].release},narrow.skills[1]]})
  await reopen('A-final');await frame(41)
  const peak=await pose();assert.ok(peak.heights[1]>.5);assert.equal(peak.heights[2],0)
  await snap('A-final-launch');await frame(17);await snap('A-windup');await variants('A')
  const miss=structuredClone(shorter)
  miss.actors[1].pos.x=4.8
  await writeFile(join(out,'A-miss.skillproject'),JSON.stringify(miss,null,2))
  await reopen('A-miss');await frame(41)
  assert.deepEqual((await pose()).heights,[0,0,0]);assert.deepEqual((await pose()).targets,[])
  if(shoot)await film('A-miss')
  report.states.A={radii:[wide.skills[0].area,narrow.skills[0].area],release:[narrow.skills[0].release,shorter.skills[0].release],peak}
  await hit('new');await circle(2.8);await preview('我想这么转');await hit('accept')
  const initial=await save('B-start');await preview('想要速度更快');await hit('accept')
  const fast=await save('B-fast')
  assert.deepEqual(fast,{...initial,skills:[{...initial.skills[0],spin:fast.skills[0].spin}]})
  await frame(12)
  const b=(await pose()).blades[0],dx=b.tip.x-b.grip.x,dy=b.tip.y-b.grip.y
  const drawBlade=async(closed=false)=>{
    await stroke(loop((b.tip.x+b.grip.x)/2,(b.tip.y+b.grip.y)/2,Math.abs(dx)*.54,13))
    const contour=[ [b.grip.x,b.grip.y], [b.grip.x+dx*.5,b.grip.y+dy*.5-(closed?4:0)], [b.grip.x+dx*1.65,b.grip.y+dy*1.65] ]
    if(closed)contour.push([b.grip.x+dx*.5,b.grip.y+dy*.5+4],[b.grip.x,b.grip.y])
    await stroke(contour)
  }
  await snap('B-before');await drawBlade();await snap('B-sketch');await preview('这把再大点')
  const after=(await pose()).blades[0]
  assert.ok(Math.hypot(after.tip.x-after.grip.x,after.tip.y-after.grip.y)>Math.hypot(dx,dy)*1.5)
  await hit('cancel');assert.deepEqual((await pose()).blades[0],b)
  await drawBlade(true);await preview();await snap('B-after');await hit('accept')
  const longer=await save('B-final')
  assert.deepEqual(longer,{...fast,skills:[{...fast.skills[0],propScale:longer.skills[0].propScale}]})
  await reopen('B-final');await frame(12);assert.deepEqual((await pose()).blades[0],after)
  await frame(10);const pre=await stage.evaluate(c=>c.toDataURL())
  await reopen('B-fast');await frame(10);assert.equal(await stage.evaluate(c=>c.toDataURL()),pre)
  await reopen('B-final');await variants('B')
  report.states.B={spin:[initial.skills[0].spin,fast.skills[0].spin],length:[b.scale,after.scale],area:longer.skills[0].area}
  // Aligned white-background sketch is uploaded through the visible file control.
  await hit('new')
  const bmp=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=900;c.height=410;const g=c.getContext('2d');g.fillStyle='white';g.fillRect(0,0,900,410);g.lineWidth=3;g.beginPath();g.ellipse(450,238,150,72,0,0,2*Math.PI);g.stroke();return c.toDataURL().split(',')[1]})
  await page.locator('#aligned').check()
  await page.locator('#image').setInputFiles({name:'circle.png',mimeType:'image/png',buffer:Buffer.from(bmp,'base64')})
  await page.waitForFunction(()=>document.querySelector('#note').textContent.includes('草图已叠'))
  await preview();await hit('accept');const upload=await save('ink-only')
  assert.ok(Math.abs(upload.skills[0].area-3)<.05)
  assert.equal(upload.skills.length,1)
  report.states.upload={area:upload.skills[0].area};assert.deepEqual(errors,[])
  await writeFile(join(out,'review.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report))
}finally{await browser.close()}
