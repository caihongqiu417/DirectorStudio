/** A hand placement uses picked triangles; never inject position or metadata.
 * Start with an empty stand acquired in table-import, or the empty desk from
 * table-ui. Move the entire assembly after approval and verify the saved pose. */
import {log,file,page,browser,snap,errors,click,ready,shot,preview,decide,save,open,hide,finish,capture,startFilm,video,src} from './flora-tools.mjs'
import {readFile,writeFile} from 'node:fs/promises'
import {compile,rotate} from '../dist/sdk/index.js'
import {base} from './driver.mjs'
import assert from 'node:assert/strict'
try{
  await page.goto(base);await ready()
  if(video)await startFilm()
  await open(src)
  const initial=await save('original'),site=compile(initial)
  const parent=site.objects.find(n=>n.body.kind==='prop'&&(n.body.asset==='desk'||site.library.get(n.body.asset).source==='project'))
  const [x,y,z]=parent.position
  const top=site.library.get(parent.body.asset).tops[0][0]
  const h=site.library.get(parent.body.asset).height
  const [dx,dz]=rotate([top.center[0]*h,top.center[2]*h],parent.rotation[1])
  const hit=[x+dx,y+top.center[1]*h,z+dz]
  const camera=[[x+.48,y+1.89,z+1.45],hit,46]
  await capture('00-aim',camera)
  await click('素材库')
  await page.locator('.gallery button').filter({has:page.getByText('油灯',{exact:true})}).click({timeout:9000})
  await hide();await page.waitForTimeout(460)
  const rect=await page.getByLabel('三维视口').boundingBox()
  await page.mouse.click(rect.x+rect.width/2,rect.y+rect.height/2)
  assert.match(await preview(),/一起移动/)
  await shot('01-picked');await decide()
  const placed=await save('clicked')
  const child=placed.nodes.at(-1)
  assert.equal(child.rest,parent.id)
  const first=compile(placed).byId.get(child.id)
  log.metres=Math.hypot(...first.position.map((v,i)=>v-hit[i]))
  assert.ok(log.metres<.012)
  await click('选中下面的物件')
  await page.getByText('精确调整位置、方向和大小',{exact:true}).first().click()
  await page.getByLabel('旋转 · °Y',{exact:true}).fill('60')
  await click('预览修改');await preview();await shot('02-turn');await decide()
  const rotated=await save('rotated')
  const second=compile(rotated).byId.get(child.id)
  assert.equal(second.rotation[1],60)
  assert.deepEqual(rotated.nodes.at(-1),child)
  await page.locator('.onTop button').filter({hasText:'油灯'}).first().click()
  await click('留在原处');await preview();await shot('03-unlink');await decide()
  const free=await save('detached'),item=free.nodes.at(-1)
  assert.equal(item.rest,undefined)
  assert.deepEqual(item.position,second.position)
  assert.deepEqual(item.rotation,second.rotation)
  await click('撤销 Ctrl+Z');await decide()
  assert.deepEqual(await save('restored'),rotated)
  assert.deepEqual(errors,[])
  log.pass=true
}catch(e){await snap('error');throw e}
finally{
  await writeFile(file('trace.json'),JSON.stringify({...log,errors},null,2))
  try{await finish()}finally{await browser.close()}
}
