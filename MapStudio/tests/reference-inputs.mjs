/** Capture the actual rendered catalogue image with the item name outside
 * the capture. Both examples use the same name and instruction in the study. */
import {start,base,reports} from './driver.mjs'
import {join} from 'node:path'
import {writeFile,readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'

const {page,browser,errors}=await start(1440,900,{deviceScaleFactor:2})
const cases=[]
try{
  await page.goto(base)
  await page.locator('[data-ready=true]').waitFor({timeout:60000})
  await page.getByRole('button',{name:'从资产开始',exact:true}).first().click()
  for(const id of ['armchair','hydrant']){
    await page.getByPlaceholder(/找素材/).fill(id)
    const picture=page.locator('.gallery .thumbnail img')
    await picture.waitFor()
    await picture.evaluate(img=>img.decode())
    const name='sample-'+cases.length
    const bytes=await picture.screenshot({type:'jpeg',quality:95,animations:'disabled'})
    const {width,height}=await page.evaluate(async data=>{
      const img=new Image()
      img.src='data:image/jpeg;base64,'+data
      await img.decode()
      return {width:img.naturalWidth,height:img.naturalHeight}
    },bytes.toString('base64'))
    await writeFile(join(reports,name+'.jpg'),bytes)
    const model=await readFile(join('data','models',id+'.glb'))
    cases.push({name,id,width,height,modelHash:createHash('sha256').update(model).digest('hex'),
      hash:createHash('sha256').update(bytes).digest('hex')})
  }
  if(errors.length)throw Error(errors.join('\n'))
  await writeFile(join(reports,'samples.json'),JSON.stringify(cases,null,2))
}finally{await browser.close()}
