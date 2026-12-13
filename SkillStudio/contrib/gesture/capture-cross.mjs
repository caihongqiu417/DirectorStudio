import assert from 'node:assert/strict'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {chromium} from 'playwright-core'
import {Matrix4} from 'three'
import {lens} from './camera.ts'

const local=join(homedir(),'Documents/SkillStudioDev/contrib/gesture/ink')
const baseline=process.argv[2]??join(local,'sword-before.gesture.json')
const destination=process.argv[3]??join(local,'frame12.ink.json')
const work=JSON.parse(await readFile(baseline,'utf8')),layer=work.contours.layers.find(l=>l.kind==='prop')
const actor=work.project.actors[0],node=work.project.skills.find(s=>s.id===layer.id)
const frame=12,fps=work.project.fps,text='这把再大点',angle=.12,rotation=frame/fps*layer.spin
const planeHeight=1.02
const pose=new Matrix4().makeRotationY(rotation).setPosition(actor.pos.x,planeHeight,actor.pos.z)
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--disable-gpu']})
try{
 const page=await browser.newPage({viewport:{width:1260,height:900}})
 await page.goto('http://127.0.0.1:49162/ink.html')
 await page.waitForFunction(()=>document.querySelector('#frameNo')?.textContent.includes('fps'))
 await page.locator('#open').setInputFiles(baseline)
 await page.waitForFunction(()=>document.querySelector('#note').textContent.includes('重新打开'))
 // Start from a different selection to prove that the lasso really resolved this node.
 await page.locator('#nodes').selectOption(work.contours.layers.find(l=>l.kind==='field').id)
 await page.locator('#frame').fill(String(frame));await page.locator('#tool').selectOption('select')
 const pad=page.locator('#ink'),box=await pad.boundingBox()
 const [w,h]=await pad.evaluate(c=>[c.clientWidth,c.clientHeight])
 const cam=lens(w,h,angle,46)
 await pad.evaluate(c=>{
  const strokes=[];let ps
  c.dataset.crossStrokes='[]'
  const pixel=e=>{const r=c.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top]}
  c.addEventListener('pointerdown',e=>{ps=[pixel(e)]})
  const add=e=>{if(!ps)return;const p=pixel(e),last=ps.at(-1)
   if(Math.hypot(last[0]-p[0],last[1]-p[1])>=2)ps.push(p)}
  c.addEventListener('pointermove',add)
  c.addEventListener('pointerup',e=>{if(!ps)return;add(e);strokes.push(ps);ps=null;c.dataset.crossStrokes=JSON.stringify(strokes)})
 })
 const xs=layer.outline.map(p=>p[0]),zs=layer.outline.map(p=>p[1])
 const xmin=Math.min(...xs),xmax=Math.max(...xs),zmin=Math.min(...zs),zmax=Math.max(...zs)
 async function stroke(points){
  for(const [i,[x,z]] of points.entries()){
   const q=cam.projectPoint({x:actor.pos.x+Math.cos(rotation)*x+Math.sin(rotation)*z,y:planeHeight,z:actor.pos.z-Math.sin(rotation)*x+Math.cos(rotation)*z})
   await page.mouse.move(box.x+q.x,box.y+q.y);if(!i)await page.mouse.down()
  }
  await page.mouse.up()
 }
 const left=xmin-.1,right=xmax+.1,bottom=zmin-.08,top=zmax+.08
 await stroke([[left,bottom],[right,bottom],[right,top],[left,top],[left,bottom]])
 const nodeId=await page.locator('#nodes').inputValue()
 assert.equal(nodeId,node.id);assert.equal(await page.locator('#tool').inputValue(),'reshape')
 await page.locator('#words').fill(text)
 await stroke([[.28,-.07],[.5,-.08],[.5,-.19],[.68,-.09],[1.85,-.12],[2.65,0],[1.85,.12],[.68,.09],[.5,.19],[.5,.08],[.28,.07],[.28,-.07]])
 assert.ok(await page.locator('#accept').isEnabled())
 await mkdir(local,{recursive:true});await page.screenshot({path:join(local,'cross-frame12.png')})
 await page.locator('#accept').click()
 const dl=page.waitForEvent('download');await page.locator('#save').click()
 const saved=JSON.parse(await readFile(await (await dl).path(),'utf8'))
 const outline=saved.contours.layers.find(l=>l.id===nodeId).outline
 const expected=structuredClone(work);expected.contours.layers.find(l=>l.id===nodeId).outline=outline
 assert.deepEqual(saved,expected)
 const [lassoCss,outlineCss]=JSON.parse(await pad.getAttribute('data-cross-strokes'))
 const endpoint=x=>{const edge=layer.outline.filter(p=>p[0]===x);return [x,edge.reduce((v,p)=>v+p[1],0)/edge.length]}
 const packet={format:'gesture/frame-ink@1',frame,fps,revision:0,text,work,
  camera:{eye:[9*Math.sin(angle),5,9*Math.cos(angle)],focus:[0,.5,0],up:[0,1,0],cssExtent:[w,h],verticalFovDeg:46,near:.05,far:100},
  selection:{nodeId,actorId:actor.id,phase:'spin',castStart:0,localToWorld:pose.toArray(),bladeEndpoints:{grip:endpoint(xmin),tip:endpoint(xmax)}},
  strokes:{lassoCss,outlineCss},expectedBrushOutline: outline}
 await writeFile(destination,JSON.stringify(packet,null,2)+'\n')
 console.log('第 '+frame+' 帧捕获 '+lassoCss.length+' 个圈选点和 '+outlineCss.length+' 个轮廓点 · '+destination)
}finally{await browser.close()}
