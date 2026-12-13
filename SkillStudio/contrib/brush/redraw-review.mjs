import {chromium} from 'playwright-core'
import * as T from 'three'
import assert from 'node:assert/strict'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {spawnSync} from 'node:child_process'

const out=join(homedir(),'Documents','SkillStudioDev','contrib','brush','redraw')
await mkdir(out,{recursive:true})
const browser=await chromium.launch({channel:'chrome',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
try{
 const page=await browser.newPage({viewport:{width:1300,height:980},acceptDownloads:true})
 const errors=[];page.on('pageerror',e=>errors.push(e.message))
 await page.goto('http://127.0.0.1:49164/draw')
 await page.waitForFunction(()=>document.querySelector('#note').textContent.startsWith('在地面'))
 const canvas=page.locator('#world'),box=await canvas.boundingBox()
 const camera=new T.PerspectiveCamera(38,800/480,.08,50)
 function setCamera(reverse=false){
   camera.position.set(0,reverse?5.2:5.6,reverse?-5.9:5.9);camera.lookAt(0,.5,0);camera.updateMatrixWorld()
 }
 setCamera()
 function pixel(x,y,z){
   const q=new T.Vector3(x,y,z).project(camera)
   return [box.x+(q.x+1)*box.width/2,box.y+(1-q.y)*box.height/2]
 }
 const pickMode=s=>page.locator('#tool').selectOption(s)
 async function frame(f){await page.locator('#clock').evaluate((el,f)=>{el.value=f;el.dispatchEvent(new Event('input'))},f)}
 async function stroke(p){
   await page.mouse.move(...p[0]);await page.mouse.down()
   for(const pt of p.slice(1))await page.mouse.move(...pt)
   await page.mouse.up()
 }
 async function checkNote(pattern){assert.match(await page.locator('#note').textContent(),pattern)}
 async function save(name){
   const waiting=page.waitForEvent('download');await page.locator('#download').click()
   const path=join(out,name+'.contours.json');await (await waiting).saveAs(path)
   return JSON.parse(await readFile(path,'utf8'))
 }
 const heights=async()=>[...(await page.locator('#castStatus').textContent()).matchAll(/↑ (\d+\.\d+) m/g)].map(m=>Number(m[1]))
 async function capture(name){await canvas.screenshot({path:join(out,name+'.png')})}
 const pixels=()=>canvas.evaluate(c=>c.toDataURL())
 const closed=(p)=>[...p,p[0]]
 const circle=(cx,cz,rx,rz)=>closed(Array.from({length:36},(_,i)=>{
   const a=i*Math.PI/18;return pixel(cx+Math.cos(a)*rx,.024,cz+Math.sin(a)*rz)
 }))
 await pickMode('stroke')
 await stroke([pixel(-.5,1.02,1.6),pixel(1.5,1.02,1.6)])
 await checkNote(/预览/);await pickMode('pick')
 await stroke([pixel(.5,1.05,1.6)]);await checkNote(/已选中/)
 await stroke([pixel(.1,1.02,1.6),pixel(.48,1.02,1.96),pixel(.95,1.02,1.6)])
 await checkNote(/预览/);await capture('open-line-reshape')
 await page.locator('#revert').click();assert.equal(await page.locator('#object option').count(),1)
 await pickMode('field')
 await frame(17)
 await page.locator('#words').fill('蓄力的时候就亮这块，蓄完让里面的人飞一点')
 await stroke(circle(1.08,.08,1.27,.76))
 await checkNote(/预览/);await page.locator('#confirm').click()
 const broad=await save('A1-wide')
 assert.equal(broad.layers.length,1);assert.equal(broad.layers[0].lift,.38)
 await capture('A1-charge');await frame(43);assert.deepEqual(await heights(),[0,.37,.37]);await capture('A1-lift')
 await frame(17);await pickMode('pick');await stroke([pixel(1.1,.024,.45)])
 await checkNote(/已选中/);await pickMode('reshape')
 await stroke(circle(.43,.3,.61,.47));await checkNote(/预览/)
 await page.locator('#confirm').click();const small=await save('A2-small')
 const {outline:before,...fields}=broad.layers[0],{outline:after,...unchanged}=small.layers[0]
 assert.deepEqual(unchanged,fields);assert.notDeepEqual(before,after)
 await frame(43);assert.deepEqual(await heights(),[0,.37,0]);await capture('A2-lift')
 await frame(30);assert.deepEqual(await heights(),[0,0,0])
 await page.locator('#words').fill('蓄力太久了');await page.locator('#applyWords').click()
 await checkNote(/预览/);assert((await heights())[1]>.30)
 await page.locator('#confirm').click();const quick=await save('A3-short')
 assert.deepEqual(quick,{...small,layers:[{...small.layers[0],wait:.78}]})
 await capture('A3-earlier')
 await frame(0);await pickMode('prop')
 const outline=[[.28,-.055],[.57,-.055],[.57,-.22],[.68,-.22],[.7,-.10],[1.12,-.10],[1.63,0],[1.12,.10],[.7,.10],[.68,.22],[.57,.22],[.57,.055],[.28,.055]]
 function prop(points,f,spin){
   const theta=f/30*spin
   return points.map(([x,z])=>pixel(-1.65+Math.cos(theta)*x+Math.sin(theta)*z,1.085,-Math.sin(theta)*x+Math.cos(theta)*z))
 }
 await page.locator('#words').fill('我想这么转');await stroke(prop(closed(outline),0,2.4))
 await checkNote(/预览/);await page.locator('#confirm').click()
 await page.locator('#spin').fill('3.4');await page.locator('#radius').fill('1.2')
 await page.locator('#applyParams').click();await page.locator('#confirm').click()
 const old=await save('B1-tuned');assert.equal(old.layers.length,2)
 const original=old.layers[1];assert.equal(original.spin,3.4);assert.equal(original.radius,1.2)
 await frame(13);await capture('B1-tip');const priorImage=await pixels()
 await pickMode('pick')
 const tipRegion=[[.84,-.23],[1.78,-.23],[1.78,.23],[.84,.23]]
 await stroke(prop(closed(tipRegion),13,3.4));await checkNote(/已选中/)
 const tip=[[1.12,-.1],[1.58,-.085],[2.23,0],[1.58,.085],[1.12,.1]]
 await page.locator('#words').fill('这把再大点');await stroke(prop(tip,13,3.4));await checkNote(/预览/)
 const candidateImage=await pixels();assert.notEqual(candidateImage,priorImage)
 await capture('B2-long-tip-preview')
 await page.locator('#revert').click();assert.equal(await pixels(),priorImage)
 assert.deepEqual(await save('B-cancel'),old)
 // The same geometric edit without words must produce exactly the same visible result.
 await stroke(prop(tip,13,3.4));await checkNote(/预览/);assert.equal(await pixels(),candidateImage)
 await page.locator('#confirm').click();const edited=await save('B2-long-tip')
 const {outline:prev,...oldParams}=original,{outline:next,...newParams}=edited.layers[1]
 assert.deepEqual(oldParams,newParams);assert.deepEqual(edited.layers[0],quick.layers[0])
 assert(Math.max(...next.map(p=>p[0]))>2.17)
 assert(prev.filter(p=>p[0]<1).every(p=>next.some(q=>q[0]===p[0]&&q[1]===p[1])))
 await page.locator('#upload').setInputFiles(join(out,'B2-long-tip.contours.json'))
 await checkNote(/重新打开/)
 await page.locator('#object').selectOption(edited.layers[1].id)
 assert.equal(await pixels(),candidateImage)
 await page.locator('#angle').selectOption({index:1});setCamera(true);await capture('B2-reverse')
 await pickMode('pick');await stroke(prop(closed([[1.45,-.28],[2.31,-.28],[2.31,.28],[1.45,.28]]),13,3.4))
 await checkNote(/已选中/)
 // Import a light-background hand sketch through the same user-facing file picker.
 const sketch=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=180;c.height=80
   const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,180,80)
   ctx.strokeStyle='#172a35';ctx.lineWidth=5;ctx.beginPath()
   for(const [i,p] of [[12,40],[58,36],[60,23],[68,23],[70,34],[158,32],[170,40],[80,49],[68,47],[66,57],[57,56],[55,46]].entries())
     ctx[i?'lineTo':'moveTo'](...p)
   ctx.closePath();ctx.stroke();return c.toDataURL().split(',')[1]})
 const sketchFile=join(out,'sketch.png');await writeFile(sketchFile,Buffer.from(sketch,'base64'))
 await page.locator('#sketch').setInputFiles(sketchFile)
 await page.waitForFunction(()=>document.querySelector('#object').options.length===4,{},{timeout:4000})
 await capture('imported-sketch');await page.locator('#revert').click()
 assert.deepEqual(await save('after-sketch-cancel'),edited)
 await page.locator('#angle').selectOption({index:0})
 async function movie(name,frames){
   const folder=join(out,name);await mkdir(folder,{recursive:true})
   for(let f=0;f<frames;f++){await frame(f)
     await writeFile(join(folder,String(f).padStart(3,'0')+'.png'),Buffer.from((await pixels()).split(',')[1],'base64'))}
   const result=spawnSync('ffmpeg',['-loglevel','error','-y','-framerate','30','-i',join(folder,'%03d.png'),
     '-pix_fmt','yuv420p',join(out,name+'.mp4')]);assert.equal(result.status,0,result.stderr?.toString())
 }
 await movie('B-final',72)
 await page.locator('#upload').setInputFiles(join(out,'A3-short.contours.json'));await checkNote(/重新打开/)
 await movie('A-final',54)
 assert.deepEqual(errors,[])
 console.log(JSON.stringify({out,wide:[0,.37,.37],small:[0,.37,0],before:1.2,after:.78,
   spin:original.spin,radius:original.radius,tipBefore:Math.max(...prev.map(p=>p[0])),tipAfter:Math.max(...next.map(p=>p[0])),errors},null,2))
}finally{await browser.close()}
