// node tests/sdk-score.mjs — build and consume a fresh package without npm or the editor.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {access,cp,mkdir,mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {dirname,join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import test from 'node:test'

const root=fileURLToPath(new URL('..',import.meta.url))
const tsc=join(root,'node_modules/typescript/bin/tsc')
function node(cwd,...args){
  return execFileSync(process.execPath,args,{cwd,encoding:'utf8',windowsHide:true})
}

test('独立安装目录支持根入口、score、WASM、类型声明及随包源码',async t=>{
  const temp=resolve(tmpdir())
  const work=await mkdtemp(join(temp,'skillstudio-sdk-score-'))
  t.after(async()=>{
    assert.equal(dirname(work),temp)
    await rm(work,{recursive:true,force:true})
  })
  const modules=join(work,'node_modules'),pkg=join(modules,'@skillstudio/sdk')
  await mkdir(pkg,{recursive:true})
  node(root,tsc,'-p','tsconfig.sdk.json','--outDir',pkg)
  node(root,'tools/sdk.mjs',pkg)

  // Copy just the declared runtime dependencies. Resolution must not fall back to
  // the editor or a workspace symlink, even while checking the SDK's sources.
  const manifest=JSON.parse(await readFile(join(pkg,'package.json'),'utf8'))
  for(const dep of Object.keys(manifest.dependencies)){
    await cp(join(root,'node_modules',dep),join(modules,dep),{recursive:true,dereference:true})
  }
  for(const item of Object.values(manifest.exports)){
    for(const target of typeof item==='string'?[item]:Object.values(item))await access(join(pkg,target))
  }
  for(const file of await readdir(pkg,{recursive:true})){
    if(!file.endsWith('.js'))continue
    const base=file.slice(0,-3)
    await access(join(pkg,base+'.d.ts'))
    await access(join(pkg,'src',base+'.ts'))
  }
  node(work,tsc,'-p',join(pkg,'src/tsconfig.json'))
  await writeFile(join(work,'consumer.mts'),`
import * as core from '@skillstudio/sdk'
import {compileScore,fromProject,captureMotion,type Score,type Take,type ScoreOptions} from '@skillstudio/sdk/score'

export function fromScene(project:core.Project, runtime:core.Runtime):Take {
  const {score,options,sequence}=fromProject(project,runtime)
  if(sequence)options.tracks=captureMotion(sequence,score.fps,10)
  return compileScore(score,options)
}
const score:Score={version:1,fps:30,entry:'a',nodes:[
  {id:'a',op:'cue',channel:'action',name:'抬手',frames:12},
  {id:'b',op:'cue',channel:'vfx',name:'星环',frames:20}
],edges:[{from:'a',port:'done',to:'b'}]}
const options:ScoreOptions={}
const take:Take=compileScore(score,options)
if(!take.ok||take.sample(12).active[0]?.node!=='b'||take.sample(32).active.length)throw Error('score interval')
if('compileScore' in core||!core.emptyProject().actors.length)throw Error('SDK root changed')
`)
  // Check the consumer with library checks enabled, then run its emitted ESM.
  node(work,tsc,'--strict','--target','ES2022','--module','NodeNext','consumer.mts')
  node(work,'consumer.mjs')
  const base=JSON.parse(node(work,join(pkg,'examples/sample.mjs')))
  assert.ok(base.sequence.length>0)
  const result=JSON.parse(node(work,join(pkg,'examples/score.mjs')))
  assert.equal(result.fps,30)
  assert.ok(result.base>0&&result.events.length>result.base)
  assert.deepEqual(result.events.filter(e=>e.node==='ripple').map(e=>e.frame),[56,60,64])
  assert.ok(result.events.some(e=>e.node==='catch'&&e.frame===71&&e.target===1))
  t.diagnostic('原工程 '+result.base+' 个事件，追加按键交互后 '+result.events.length+' 个事件，结束帧 '+result.end)
})
