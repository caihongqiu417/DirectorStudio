// Run from SkillStudio. The portable ESM includes the validator and no host code.
import {build} from 'esbuild'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {copyFile,mkdir,readFile,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
const dir=join(homedir(),'Documents','SkillStudioDev','contrib','effectkit','sdk')
await mkdir(dir,{recursive:true})
const dest=join(dir,'index.mjs')
const result=await build({entryPoints:['contrib/effectkit/index.ts'],outfile:dest,
  format:'esm',platform:'neutral',target:'es2022',bundle:true,metafile:true,minify:true})
assert.ok(Object.keys(result.metafile.inputs).every(p=>p.startsWith('node_modules/zod/')||p.startsWith('contrib/effectkit/')))
await copyFile('node_modules/zod/LICENSE',join(dir,'Zod-LICENSE.txt'))
const {compileFx,sampleFx,reviseFx,emptyFx,fxTool}=await import(pathToFileURL(dest).href)
await writeFile(join(dir,'revise-fx.schema.json'),JSON.stringify(fxTool(),null,2))
const shape=reviseFx(emptyFx(),'三道青色光弧，十二颗金色光点').document
assert.equal(sampleFx(compileFx(shape),10).commands.length,15)
const sample={hand:{pos:{x:0,y:1,z:0}},shot:{pos:{x:1,y:1.4,z:0}},
  trail:{pos:{x:1,y:1.4,z:0},trail:Array.from({length:32},(_,i)=>({x:i/31,y:1+.4*i/31,z:0}))},
  contact:{pos:{x:2,y:1,z:0}}}
const report={node:process.version,bytes:(await readFile(dest)).length,items:[]}
for(const name of ['light','weight']){
  const text=await readFile('contrib/effectkit/examples/'+name+'.fx.json','utf8')
  const doc=JSON.parse(text),fx=compileFx(doc)
  const digest=createHash('sha256')
  const frames=Array.from({length:fx.durationFrames},(_,f)=>sampleFx(fx,f,sample))
  for(const data of frames)digest.update(JSON.stringify(data))
  const timings=[]
  // 让所有挂点同时激活来测 CPU 指令开销，排除渲染、WASM、文件读写与编译。
  for(let j=-1000;j<10000;j++){
    const frame=Math.abs(j*17)%frames.length
    const start=performance.now()
    const actual=sampleFx(fx,frame,sample)
    const dt=performance.now()-start
    if(j>=0)timings.push(dt)
    if(j>=0&&j<frames.length*10)assert.deepEqual(actual,frames[frame])
  }
  timings.sort((a,b)=>a-b)
  report.items.push({name,iterations:timings.length,p50ms:timings[5000],p95ms:timings[9500],
    peak:Math.max(...frames.map(f=>f.commands.length)),sha256:digest.digest('hex')})
}
await writeFile(join(dir,'bench.json'),JSON.stringify(report,null,2))
console.log(dir,report)
