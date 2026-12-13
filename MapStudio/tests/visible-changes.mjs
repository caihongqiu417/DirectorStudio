/** Use a fresh MAP_REPORTS, optionally RECORD=1. All edits and camera
 * readings use player controls. Replay the downloaded world separately
 * after recording, at the measured lens, for frontmost object pixels. */
import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {base} from './driver.mjs'
import {log,file,page,browser,snap,errors,btn,click,ready,shot,preview,decide,
  save,open,hide,finish,startFilm,video} from './flora-tools.mjs'

const canvas=page.getByLabel('三维视口',{exact:true})
const rev=()=>page.locator('.app').getAttribute('data-rev')
const frames=log.frames={}
const checks=log.checks=[]
const check=(condition,name)=>{
  checks.push({name,pass:!!condition})
  assert.ok(condition,name)
}
async function camera(){
  if(!await btn('视角').isVisible())await click('环境设置')
  await click('视角')
  await click('调节机位')
  const read=async name=>Number(await page.getByLabel(name,{exact:true}).inputValue())
  const vector=label=>Promise.all(['X','Y','Z'].map(axis=>read(label+axis)))
  const eye=await vector('镜头位置 · m'),target=await vector('注视点 · m'),fov=await read('视场角值')
  await hide()
  return {eye,target,fov}
}
async function frame(name){
  await ready()
  await hide()
  await page.waitForTimeout(video?490:230)
  const layout=await canvas.evaluate(el=>{
    const c=el.getBoundingClientRect()
    const panels=Array.from(el.parentElement.querySelectorAll('.floating,.notification,.viewInfo,.welcome'),node=>{
      const r=node.getBoundingClientRect()
      return [r.left-c.left,r.top-c.top,r.right-c.left,r.bottom-c.top]
    })
    return {width:c.width,height:c.height,panels}
  })
  await page.screenshot({path:file(name+'.png')})
  const top=(await btn('从上看').getAttribute('aria-pressed'))==='true'
  const revision=await rev()
  const lens=await camera()
  const distance=Math.hypot(...lens.eye.map((v,i)=>v-lens.target[i]))
  const result={...layout,top,revision,view:{...lens,aspect:layout.width/layout.height},distance}
  frames[name]=result
  console.log(name,revision,distance.toFixed(3))
  return result
}
function same(a,b,name){
  // Numeric fields round to 0.1 mm. Opening the drawer can change aspect.
  const values=f=>[...f.view.eye,...f.view.target,f.view.fov]
  const previous=values(a)
  const delta=Math.max(...values(b).map((n,i)=>Math.abs(n-previous[i])))
  check(a.top===b.top&&delta<=.0002,name+' · 最大坐标或角度差 '+delta.toFixed(5))
}
async function place(name,x,y,stem){
  const before=await rev()
  await click('素材库')
  await page.getByPlaceholder('找素材、标签、作者').fill(name)
  const tile=page.locator('.gallery button').filter({has:page.getByText(name,{exact:true})})
  await tile.locator('img').waitFor({timeout:30000})
  await shot(stem)
  await tile.click()
  await hide()
  await page.waitForTimeout(300)
  const r=await canvas.boundingBox()
  await page.mouse.click(r.x+r.width*x,r.y+r.height*y)
  const text=await preview()
  check(text.includes(name)&&await rev()===before,'放置预览未写入 · '+name)
}
async function compare(near){
  await click('对照原版')
  await btn('返回预览').waitFor()
  await preview()
  check(await btn('确认写入').isDisabled(),'对照原版时不能确认')
  const original=await frame('03-compare')
  same(near,original,'原版对照留在同一机位')
  await click('返回预览')
  await btn('对照原版').waitFor()
  await preview()
  same(near,await frame('04-preview'),'返回预览留在同一机位')
}
async function measure(key,frame,id){
  const {mask,...result}=await page.evaluate(({frame,id})=>{
    const {view,width:w,height:h,panels}=frame
    const {width,height,keys,id:data}=window.sequence.viewport.measure(view)
    const k=keys.indexOf(id)
    if(k<3)throw Error('物件没有进入重放场景')
    const layer=document.createElement('canvas')
    layer.width=width;layer.height=height
    const ctx=layer.getContext('2d'),im=ctx.createImageData(width,height)
    let pixels=0,covered=0,x0=width,y0=height,x1=0,y1=0
    for(let y=0,i=0;y<height;y++)for(let x=0;x<width;x++,i+=4){
      im.data[i+3]=255
      if(data[i]+256*data[i+1]+65536*data[i+2]!==k)continue
      const u=(x+.5)*w/width,v=(y+.5)*h/height
      const hidden=panels.some(([l,t,r,b])=>u>=l&&u<r&&v>=t&&v<b)
      pixels++;if(hidden)covered++
      im.data[i]=255
      if(!hidden)im.data[i+1]=im.data[i+2]=255
      x0=Math.min(x,x0);x1=Math.max(x+1,x1);y0=Math.min(y,y0);y1=Math.max(y+1,y1)
    }
    ctx.putImageData(im,0,0)
    return {width,height,pixels,covered,visible:pixels-covered,box:pixels?[x0,y0,x1,y1]:null,
      mask:layer.toDataURL().split(',')[1]}
  },{frame,id})
  await writeFile(file(key+'-mask.png'),Buffer.from(mask,'base64'))
  assert.deepEqual([result.width,result.height],[frame.width,frame.height])
  return result
}

try{
  await page.goto(base)
  await ready()
  if(video)await startFilm()
  const blank=await save('empty')
  assert.equal(blank.nodes.length+blank.assets.length+blank.boards.length,0)
  log.span=blank.terrain.span
  const start=await frame('00-blank')
  await place('木碗',.54,.505,'01-library')
  await btn('回原机位').waitFor({timeout:6000})
  const near=await frame('02-auto')
  check(!near.top&&near.distance<start.distance/5,'首次放置自动近看')
  await compare(near)
  await click('回原机位')
  await btn('看改动').waitFor()
  const wide=await frame('05-overview')
  same(start,wide,'预览中回原机位')
  await click('看改动')
  await btn('回原机位').waitFor()
  same(near,await frame('06-focus'),'手动查看同一改动')
  await decide(false)
  assert.deepEqual(await save('discarded'),blank)
  same(start,await frame('07-discarded'),'放弃后恢复机位和工程')

  await place('木碗',.54,.505,'08-repeat')
  await btn('回原机位').waitFor({timeout:6000})
  same(near,await frame('09-repeated'),'同处重放')
  await decide()
  const placed=await save('placed')
  const [piece]=placed.nodes
  assert.deepEqual({...placed,nodes:[]},blank)
  check(placed.nodes.length===1&&piece.body.asset==='bowl'&&piece.visible,'只写入一件木碗')
  await btn('回原机位').waitFor({timeout:6000})
  same(near,await frame('10-confirmed'),'确认后保留近景')
  await click('回原机位')
  same(start,await frame('11-returned'),'确认后可退回原机位')

  await click('我的物件')
  await page.locator('.leafTitle').filter({hasText:piece.name}).click()
  await page.getByText('精确调整位置、方向和大小',{exact:true}).click()
  await page.getByLabel('旋转 · °Y',{exact:true}).fill('33')
  await click('预览修改')
  await preview()
  await shot('12-edit')
  await decide()
  const edited=await save('edited')
  const expected=structuredClone(placed)
  expected.nodes[0].rotation[1]=33
  assert.deepEqual(edited,expected)
  await open(file('edited.zaojing'))
  assert.deepEqual(await save('reopened'),expected)
  await hide();await click('从上看')
  const top=await frame('13-map')
  await place('瓷瓶',.42,.46,'14-other')
  const mapPreview=await frame('15-map-preview')
  same(top,mapPreview,'已有工程俯视图不自动切镜')
  check(top.top&&await btn('看改动').isVisible(),'俯视图保留手动查看入口')
  await decide(false)
  assert.deepEqual(await save('map-discarded'),expected)
  same(top,await frame('16-final'),'俯视图放弃不改变工程或镜头')
  check(!log.calls.length,'没有模型请求')
  await finish()

  // Empty-workbench grid and ordinary ground differ. A color difference
  // would count the whole ground. Use a separate ID pass on the saved prop.
  await page.goto(base+'/sequence.html')
  await page.waitForFunction(()=>!!window.sequence)
  await page.evaluate(bytes=>window.sequence.load(bytes),(await readFile(file('placed.zaojing'))).toString('base64'))
  log.pixels={method:'保存工程重放，界面坐标精度 0.0001 米。白色为编号通道可见面，红色为界面矩形覆盖部分。'}
  const far=log.pixels.overview=await measure('05-overview',wide,piece.id)
  const close=log.pixels.auto=await measure('02-auto',near,piece.id)
  check(close.visible>=2500&&close.visible>far.visible*16,'近景未遮挡面积和增幅')
  check(close.covered===0,'预览操作栏未遮挡主体')
  assert.deepEqual(errors,[])
  log.pass=true
}catch(e){
  log.error=String(e)
  await snap('error').catch(()=>{})
  throw e
}finally{
  await writeFile(file('trace.json'),JSON.stringify({...log,errors},null,2))
  try{await finish()}finally{await browser.close()}
}
