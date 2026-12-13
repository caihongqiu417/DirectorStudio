import {readFile,writeFile,open,mkdtemp} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {cameraFit,raster} from '../../screen/raster.mjs'
import {bake} from '../../studio/bake.mjs'
import {createTake} from '../../../index.mjs'
import {hash} from '../recheck/replay.mjs'

const [dir]=process.argv.slice(2)
if(!dir)throw Error('请指定复查结果目录')
const load=async stem=>JSON.parse(await readFile(join(dir,stem+'.json'),'utf8'))
const report=await load('report')
assert.ok(report.verified)
const out=await mkdtemp(join(dir,'compare-'))
console.log(out)
const width=710,height=406,routes=[]
let reference
const raw=await open(join(out,'pair.rgb'),'wx')
try{
  for(const {index,outcomes} of report.routes){
    const pair=[]
    for(const mode of ['original','finer']){
      const take=await load(index+'-'+mode+'.take')
      const rows=await load(index+'-'+mode+'.trace')
      const timeline=createTake(take),digests=[]
      const cache=bake({fps:timeline.fps,length:timeline.length,dispose:timeline.dispose,at(i){
        const f=timeline.at(i)
        digests.push(hash(f))
        return f
      }},()=>{},take)
      assert.equal(hash(digests),outcomes[mode].digest)
      assert.equal(cache.fps,24)
      const start=take.frames[0].actors[0].joints.Pelvis
      reference=start
      const {rigid,scene}=take.systems
      pair.push({cache,meshes:scene.scene.meshes,info:{start,mode,hz:rigid.hz,rows,digest:hash(digests)}})
    }
    assert.deepEqual(pair[0].info.start,pair[1].info.start)
    const fit=cameraFit(pair.map(p=>p.cache)),draw=raster(fit,width,height,0)
    const count=pair[0].cache.frames.length
    for(let i=0;i<count;i++)for(const shot of pair){
      const pixels=draw(shot.cache.frames[i],true,true,shot.meshes)
      const rgb=Buffer.allocUnsafe(width*height*3)
      for(let p=0,k=0;p<pixels.length;p+=4){
        rgb[k++]=pixels[p];rgb[k++]=pixels[p+1];rgb[k++]=pixels[p+2]
      }
      await raw.writeFile(rgb)
    }
    routes.push({index,count,fit,pair:pair.map(s=>s.info)})
  }
}finally{await raw.close()}
await writeFile(join(out,'camera.json'),JSON.stringify({routes,width,height,reference,fps:24}))
