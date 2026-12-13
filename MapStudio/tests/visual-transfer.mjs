/** Set MAP_REPORTS to a fresh sibling of table-start02 etc.
 * node --import tsx tests/visual-transfer.mjs [--check]
 * Images are the only inputs. Neither scene nor mask is passed to recognition. */
import assert from 'node:assert/strict'
import {mkdir,writeFile} from 'node:fs/promises'
import {dirname,join} from 'node:path'
import {strToU8,zipSync} from 'fflate'
import {base,reports,start} from './driver.mjs'
import {digest,fixtures,size} from './visual-fixtures.mjs'

function capture({view,time,ids}){
  const v=window.sequence.viewport
  v.renderAt(view,time,'beauty')
  const png=v.canvas.toDataURL().split(',')[1]
  const {id,width,height,keys,projection,cameraToWorld}=v.measure()
  const layers=ids.map(id=>({id,box:[width,height,0,0],pixels:0}))
  const lookup=keys.map(key=>layers.find(l=>l.id===key))
  for(let y=0,i=0;y<height;y++)for(let x=0;x<width;x++,i+=4){
    const hit=lookup[id[i]+256*id[i+1]+65536*id[i+2]]
    if(!hit)continue
    hit.pixels++
    const b=hit.box
    b[0]=Math.min(b[0],x);b[1]=Math.min(b[1],y)
    b[2]=Math.max(b[2],x+1);b[3]=Math.max(b[3],y+1)
  }
  const canvas=document.createElement('canvas')
  canvas.width=width;canvas.height=height
  canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(id),width,height),0,0)
  const mask=canvas.toDataURL().split(',')[1]
  return {png,mask,layers,keys,width,height,projection,cameraToWorld}
}
const json=data=>JSON.stringify(data,null,2)+'\n'
const save=(name,data)=>writeFile(join(reports,name),data)
const project=world=>zipSync({'world.json':strToU8(json(world))},{level:3})
const groups=await fixtures(dirname(reports))
console.log('Preview, discard, confirmation and reload passed',groups.length)
if(process.argv.includes('--check'))process.exit(0)
for(const dir of ['images','worlds','labels'])await mkdir(join(reports,dir),{recursive:true})
const cases=[],audit=[],issues=[]
const {browser,page,errors}=await start(...size)
try{
  await page.goto(base+'/sequence.html')
  await page.waitForFunction(()=>!!window.sequence)
  for(const {source,sha256,empty,world,host,children,shots} of groups){
    const bytes=Buffer.from(project(world))
    const loaded=await page.evaluate(data=>window.sequence.load(data),bytes.toString('base64'))
    assert.equal(loaded.id,world.id)
    const ids=children.map(n=>n.id)
    for(const shot of shots){
      const {key}=shot,folder='worlds/'+key,image='images/'+key+'.png'
      const {png,mask,layers,...camera}=await page.evaluate(capture,{...shot,ids})
      assert.deepEqual([camera.width,camera.height],size)
      const items=layers.map(layer=>{
        const {asset,variant}=children.find(n=>n.id===layer.id).body
        const [x,y,r,b]=layer.box
        if(layer.pixels<300||x<=0||y<=0||r>=size[0]||b>=size[1])issues.push([key,asset,layer])
        return {...layer,asset,variant}
      }).sort((a,b)=>a.box[0]+a.box[2]-b.box[0]-b.box[2])
      const order=items.map(o=>o.id)
      const expected=shot===shots[0]?ids:ids.slice().reverse()
      if(order.join()!==expected.join())issues.push([key,order,expected])
      console.log(key,items.map(i=>i.asset+' '+i.pixels+' px').join(' | '))
      const frame=Buffer.from(png,'base64')
      await mkdir(join(reports,folder),{recursive:true})
      await Promise.all([
        save(image,frame),save('labels/'+key+'.png',Buffer.from(mask,'base64')),
        save('labels/'+key+'.json',json({...camera,...shot,host})),
        save(folder+'/source.zaojing',bytes),save(folder+'/world.json',json(world)),
        save(folder+'/empty.zaojing',project(empty)),
      ])
      cases.push({key,image,items,world:folder+'/world.json'})
      audit.push({key,source,inputSha256:sha256,frameSha256:digest(frame),worldSha256:digest(json(world))})
    }
  }
}finally{await browser.close()}
await save('audit.json',json({size,audit,issues,errors}))
assert.deepEqual(issues,[])
assert.deepEqual(errors,[])
assert.equal(cases.length,8)
await save('cases.json',json(cases))
