/** Original test scenes. Re-render a relocated building in the real editor,
 * rather than flipping a raster or borrowing a third-party reference. */
import {start,base,reports} from './driver.mjs'
import {readWorld} from '../sdk/index.ts'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'

assert.equal(new URL(base).origin,'http://127.0.0.1:47960')
const folder=join(reports,'inputs')
await mkdir(folder)
const save=(name,obj)=>writeFile(join(folder,name+'.json'),JSON.stringify(obj,null,2),{flag:'wx'})
const {browser,page,errors}=await start(1152,768)
const ready=()=>page.locator('.app[data-ready=true]').waitFor({timeout:75000})
const click=name=>page.getByRole('button',{name,exact:true}).first().click({timeout:12000})
const shots=[]
try{
  await page.goto(base)
  await ready()
  const camera={eye:[0,4,22],target:[0,4,0],aspect:1.6,fov:47}
  for(const [id,x,wall] of [['a',-7,'plaster'],['b',7,'plaster'],['c',7,'brick'],['d',-7,'brick'],['e',7,'wood']]){
    const tower=id==='a'||id==='b'
    const body=tower
      ?{kind:'building',floors:3,width:9,depth:6,frame:'beam',wall,trim:'concrete',tiles:'slate',roof:'flat',glow:0}
      :{kind:'building',floors:2,width:12,depth:7,frame:'beam',wall,trim:wall,roof:'gable',glow:0}
    const world=readWorld({id:'sample',seed:35,cameras:[{name:'固定',view:camera}],
      terrain:{span:110,ground:'gravel'},sky:{hour:13.8,haze:.09,cloud:.2},
      nodes:[{id:'item',name:'样本',position:[x,0,0],body}]})
    await save(id,world)
    await page.locator('input[aria-label="打开工程"]').setInputFiles(join(folder,id+'.json'))
    await page.locator('[data-review]').waitFor()
    await ready()
    await click('确认写入')
    await page.locator('[data-review]').waitFor({state:'detached'})
    await ready()
    await click('导出')
    const [dl]=await Promise.all([page.waitForEvent('download'),click('视口图片')])
    const file=join(folder,id+'.png')
    await dl.saveAs(file)
    await ready()
    const bytes=await readFile(file)
    const width=bytes.readUInt32BE(16),height=bytes.readUInt32BE(20)
    const hash=createHash('sha256').update(bytes).digest('hex')
    shots.push({id,x,width,height,camera:{...camera,aspect:width/height},hash})
    console.log(id,width,height,hash)
  }
  assert.deepEqual(errors,[])
  await save('manifest',shots)
}finally{await browser.close()}
