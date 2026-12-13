// Same light, cameras and exposure before/after. No application storage.
import {base,start,reports} from './driver.mjs'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {zipSync,unzipSync,strToU8} from 'fflate'
import {blank,Session,compile} from '../dist/sdk/index.js'
import assert from 'node:assert/strict'
const {page,errors,browser}=await start(1440,810)
const catalog=['poppy','oxeye','coreopsis','salvia','silvergrass']
function bed(i,assets,x,z,X,Z,height){
  return {id:'flowers'+i,name:'试种'+i,body:{kind:'scatter',area:[[x,z],[X,z],[X,Z],[x,Z]],assets,
    grove:{abundance:.9,clump:3},spacing:.45*height,density:100/(.6*height)**2,minScale:.72,maxScale:1.26,seed:247+i}}
}
async function open(raw,files={}){
  const {world}=new Session(raw)
  const site=compile(world)
  console.log('instances',site.objects.length)
  const data=Buffer.from(zipSync({...files,'world.json':strToU8(JSON.stringify(world))}))
  await page.evaluate(data=>window.sequence.load(data),data.toString('base64'))
}
async function shot(name,eye,target,fov=48){
  const img=await page.evaluate(({eye,target,fov})=>{
    const v=window.sequence.viewport
    v.renderAt({eye,target,fov,aspect:16/9},4,'beauty')
    return v.canvas.toDataURL('image/jpeg',.96).split(',')[1]
  },{eye,target,fov})
  await writeFile(join(reports,name+'.jpg'),Buffer.from(img,'base64'))
}
try{
  await page.goto(base+'/sequence.html')
  await page.waitForFunction(()=>!!window.sequence)
  await open({...blank('花草近看'),terrain:{span:32,cover:.24},sky:{hour:15.5,wind:.85},
    nodes:catalog.map((id,i)=>bed(i,[id],i*3-7.5,-7,i*3-4.5,3,[.68,.62,.72,.81,1.28][i]))})
  await shot('rows',[0,4.6,10],[0,.35,0],51)
  await shot('petals',[-5.2,.72,3.45],[-5.65,.58,1.2],55)
  await shot('plume',[4.85,1.04,3.45],[5.82,.85,1],55)
  if(process.argv[2]){
    const files=unzipSync(await readFile(process.argv[2]))
    const world=JSON.parse(Buffer.from(files['world.json']))
    await open({...world,nodes:[...world.nodes,bed(1,['poppy','oxeye'],-12,1,11,24,.62),bed(2,['silvergrass'],-18,-12,15,1,1.28)]},files)
    await shot('approach',[-2,1.55,18],[.2,2,-2],45)
    await shot('bend',[3.5,1.28,13],[0,2,-3],51)
  }
  assert.deepEqual(errors,[])
}finally{await browser.close()}
