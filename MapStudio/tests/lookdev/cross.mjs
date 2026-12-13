import {run,save,output} from './browser.mjs'
import {join} from 'node:path'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
const root=process.argv[2]
const read=async name=>JSON.parse(await readFile(join(root,name),'utf8'))
const data=await read('exposure-input.json'),motion=process.argv.includes('--motion')
const {animation}=data
const {width,height}=motion?animation:data
const shots=motion?animation.cameraPath:data.views
const reference=(await read('sightline-comparison.json')).plans[0]
const {left,top,right,bottom}=reference.rect
const trace=data.brushUVWithinVisibleSubjectBounds.map(([u,v])=>[left+(right-left)*u,top+(bottom-top)*v])
const stroke={trace,radiusUV:data.brushRadiusCssPx/data.height}
const rows=[]
const sha=p=>createHash('sha256').update(p).digest('hex')
await run('tests/lookdev/cross.ts',width,height,async page=>{
  const worlds=[]
  for(const key of ['unlit','confirmedLights']){
    const file=await readFile(join(root,data[key]))
    assert.equal(sha(file),data.projectSha256[key])
    worlds.push(await page.evaluate(([k,b])=>window.lab.load(k,b),[key,file.toString('base64')]))
  }
  assert.deepEqual({...worlds[1],nodes:worlds[1].nodes.filter(n=>n.body.kind!=='light')},worlds[0])
  if(motion)await mkdir(join(output,'frames'))
  for(let batch=0;batch<shots.length;batch+=12){
    for(const lit of [false,true])for(let i=batch;i<Math.min(batch+12,shots.length);i++){
      const args=[i,lit,shots[i],motion?i/animation.fps:0,data.subjectId,motion,!motion&&i===0?stroke:null]
      const result=await page.evaluate(args=>window.lab.frame(...args),args)
      if(!lit)continue
      const {pngs,...row}=result
      rows.push(row)
      if(motion)await writeFile(join(output,'frames',String(i).padStart(4,'0')+'.jpg'),Buffer.from(pngs[0],'base64'))
      else{
        for(const [k,png] of pngs.entries())await writeFile(join(output,i+'-'+['base','global','local','both'][k]+'.png'),Buffer.from(png,'base64'))
        console.log(JSON.stringify(row))
      }
    }
    await save('combination.json',{root,hash:data.projectSha256,width,height,stroke,shots,rows})
    console.log('measured',rows.length)
  }
  if(!motion){
    const original=await page.evaluate(view=>window.lab.restore(view,0),shots[1])
    const restored=Buffer.from(original,'base64').equals(await readFile(join(output,'1-base.png')))
    await save('restored.json',{restored})
    assert(restored&&rows.every(r=>r.reset))
    const ref=(await read('pixel-report.json')).find(r=>r.shot==='gallery-1')
    const obs=rows[1].metrics[0]
    assert.equal(obs.target,ref.targetPixels)
    assert.equal(obs.bright,ref.brightSkyOrBeyond8mPixels)
    assert(Math.abs(obs.ev-ref.targetEV)<.0001)
  }else{
    execFileSync('ffmpeg',['-n','-loglevel','error','-framerate',String(animation.fps),'-i','frames/%04d.jpg',
      '-pix_fmt','yuv420p','-c:v','libx264','-threads','4','-crf','16','-movflags','+faststart','four.mp4'],{cwd:output})
  }
})
