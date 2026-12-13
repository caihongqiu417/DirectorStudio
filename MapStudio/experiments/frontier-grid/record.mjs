import {run,common} from './browser.mjs'
import {out} from './serve.mjs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {mkdir,writeFile,readFile} from 'node:fs/promises'
import {unzipSync,strFromU8} from 'fflate'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
const dir=join(out,'capture')
await mkdir(dir,{recursive:true})
const frames=[],events=[]
const mode=process.argv[2]??'full'
async function data(name){
 const files=unzipSync(await readFile(join(out,name+'.zaojing')))
 return {world:JSON.parse(strFromU8(files['world.json'])),board:JSON.parse(strFromU8(files['frontier-grid/board-v1.json']))}
}
function encode(){
 const list=frames.map(([t,f],i)=>"file '"+f+"'\nduration "+((frames[i+1]?.[0]??t+1.8)-t).toFixed(6)).join('\n')+"\nfile '"+frames.at(-1)[1]+"'\n"
 const manifest=join(dir,'frames.ffconcat')
 return writeFile(manifest,list).then(()=>execFileSync('ffmpeg',['-v','error','-y','-f','concat','-safe','0','-i',manifest,'-vf','fps=24','-threads','3','-c:v','libx264','-preset','veryfast','-crf','17','-pix_fmt','yuv420p','-movflags','+faststart',join(out,'play.mp4')]))
}
await run(async ctx=>{
 const {page,snap,button,save}=ctx
 page.setDefaultTimeout(30000)
 const ready=()=>page.locator('body[data-ready=true]').waitFor()
 const review=()=>page.locator('body[data-ready=true][data-review=true]').waitFor({timeout:10000})
 const wait=(t=620)=>page.waitForTimeout(t)
 const click=async id=>{
  await page.locator('#'+id).click()
  await ready()
 }
 const check=async (name,delay=580)=>{
  await ready()
  await wait(delay)
  const status=await page.evaluate(()=>({nodes:+document.body.dataset.cells,stats:[...document.querySelectorAll('#stats b')].map(v=>v.textContent),delta:document.querySelector('#delta').textContent,warning:document.querySelector('#message').textContent}))
  events.push({name,ts:Date.now(),...status})
  assert.equal(status.warning,'')
  await snap(name)
  return status
 }
 const cell=async i=>{
  return page.locator('[data-cell="'+i+'"]').evaluate(el=>{
   const pts=[...el.points],rect=el.ownerSVGElement.getBoundingClientRect()
   return {x:rect.x+pts.reduce((s,v)=>s+v.x,0)/pts.length,y:rect.y+pts.reduce((s,v)=>s+v.y,0)/pts.length}
  })
 }
 const dot=async i=>{const {x,y}=await cell(i);await page.mouse.click(x,y);await review()}
 const open=async name=>{await page.locator('#load').setInputFiles(join(out,name+'.zaojing'));await review();await click('confirm')}
 const url=pathToFileURL(join(out,'editor.html')).href
 if(mode!=='public'){
  await page.setViewportSize({width:1600,height:1000})
  await page.goto(url)
  await ready()
  const session=await page.context().newCDPSession(page)
  session.on('Page.screencastFrame',async({data,metadata,sessionId})=>{
   await session.send('Page.screencastFrameAck',{sessionId}).catch(()=>{})
   const file='frame'+frames.length+'.jpg'
   frames.push([metadata.timestamp,file])
   await writeFile(join(dir,file),Buffer.from(data,'base64'))
  })
  await session.send('Page.startScreencast',{format:'jpeg',quality:91,maxWidth:1600,maxHeight:1000,everyNthFrame:1})
  await check('00-blank',920)
  const a=await cell(204),z=await cell(211)
  await page.mouse.move(a.x,a.y);await page.mouse.down()
  await page.mouse.move(z.x,z.y,{steps:13});await page.mouse.up();await review()
  await check('01-draw',850);await click('confirm')
  await button('麦田村落');await dot(206);await check('02-stamp');await click('confirm')
  await button('秋林');await dot(209);await check('03-cell');await click('confirm')
  await save('first-stroke',()=>click('save'))
  await click('empty');await review();await click('confirm')
  for(let i=0;i<6;i++){
   await click('layer');await review()
   if(i===2){
    await click('compare');await check('before-woods')
    await click('compare')
   }
   await check('0'+(i+4)+'-layer',750)
   await click('confirm');await wait(280)
  }
  await save('scene',()=>click('save'))
  const original=await data('scene'),sdk=await data('sdk-hex')
  assert.deepEqual(original.board,sdk.board)
  assert.equal(original.world.nodes.length,sdk.world.nodes.length)
  await click('overlay')
  const direct=await check('10-range')
  await button('水面');await dot(212)
  const cut=await check('11-detour',1280)
  assert.ok(+cut.stats[0]<+direct.stats[0])
  await click('compare');await check('12-compare',950)
  await click('compare');await click('confirm');await wait(700)
  await save('detour',()=>click('save'))
  await click('undo');await review();await check('13-undo');await click('confirm')
  await click('reverse');await check('14-reverse');await click('reverse')
  await click('square');await review();await click('confirm')
  const square=await check('15-square')
  await save('square',()=>click('save'))
  await dot(212);const squareCut=await check('16-square-cut',1100)
  assert.ok(+squareCut.stats[0]<+square.stats[0])
  await click('cancel');await click('overlay')
  await click('undo');await review();await click('confirm')
  await click('rear');await check('17-rear',1000)
  await click('near');await check('18-near',1150)
  await click('front');await check('19-end',1350)
  await session.send('Page.stopScreencast')
  await writeFile(join(out,'events.json'),JSON.stringify({frames,events},null,2))
  await encode()
  await page.reload();await ready();await open('scene')
  await page.setViewportSize({width:2400,height:1440})
  await click('clean');await check('cover',1000)
  await page.keyboard.press('Escape')
  await page.setViewportSize({width:1600,height:1000})
  await click('top');await check('20-top')
  await button('水面');await dot(212);await click('confirm')
  await save('reopen-cut',()=>click('save'))
  assert.deepEqual((await data('reopen-cut')).world,(await data('detour')).world)
 }
 if(mode!=='ui'){
  await page.setViewportSize({width:1536,height:960})
  await common(ctx,'scene')
  const [a,b]=await Promise.all(['scene','public-saved'].map(data))
  assert.deepEqual(a,b)
  await page.goto(url);await ready();await open('public-saved')
  await button('水面');await dot(212);await click('confirm')
  await save('roundtrip-cut',()=>click('save'))
  assert.deepEqual((await data('roundtrip-cut')).world,(await data('detour')).world)
  await writeFile(join(out,'roundtrip.json'),JSON.stringify({publicSaveEqual:true,subsequentEditEqual:true,nodes:a.world.nodes.length},null,2))
 }
})
