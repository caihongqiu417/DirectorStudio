// Run from the editor checkout with node --test tests/sdk-extensions.mjs.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {cp,mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {dirname,join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import test from 'node:test'

const root=fileURLToPath(new URL('..',import.meta.url))
const tsc=join(root,'node_modules/typescript/bin/tsc')
const parts=['music','soundfx','effectkit','mixlab']
const node=(cwd,...args)=>execFileSync(process.execPath,args,{cwd,encoding:'utf8',windowsHide:true})

test('按需加载音乐、音效、特效与混音，无 DOM、工作台和渲染依赖',async t=>{
  const temp=resolve(tmpdir())
  const work=await mkdtemp(join(temp,'skillstudio-sdk-extensions-'))
  t.after(async()=>{
    assert.equal(dirname(work),temp)
    await rm(work,{recursive:true,force:true})
  })
  const modules=join(work,'node_modules'),pkg=join(modules,'@skillstudio/sdk')
  node(root,tsc,'-p','tsconfig.sdk.json','--outDir',pkg)
  node(root,'tools/sdk.mjs',pkg)
  const manifest=JSON.parse(await readFile(join(pkg,'package.json'),'utf8'))
  assert.deepEqual(Object.keys(manifest.dependencies).sort(),['fflate','zod'])
  for(const dep of Object.keys(manifest.dependencies))
    await cp(join(root,'node_modules',dep),join(modules,dep),{recursive:true,dereference:true})
  for(const name of parts){
    const files=await readdir(join(pkg,'contrib',name))
    assert.ok(files.includes('index.js')&&files.includes('index.d.ts'))
    assert.ok(files.every(f=>!/(?:player|worker|host|preview|stage|display|review|test|demo)\./.test(f)))
  }

  // Each import runs in a fresh process. An eager dependency cannot hide in the module cache.
  await writeFile(join(work,'imports.mjs'),`
import {registerHooks} from 'node:module'
const modules=new Set()
registerHooks({load(url,ctx,next){
  const name=url.split('/@skillstudio/sdk/contrib/')[1]?.split('/')[0]
  if(name)modules.add(name)
  return next(url,ctx)
}})
await import(process.argv[2])
console.log(JSON.stringify([...modules]))
`)
  for(const name of ['',...parts]){
    const actual=JSON.parse(node(work,'imports.mjs','@skillstudio/sdk'+(name?'/'+name:'')))
    assert.deepEqual(actual.filter(m=>m!=='movement'),name?[name]:[],name||'root')
  }

  // Type-check public declarations without DOM, @types/node or skipLibCheck.
  await writeFile(join(work,'tsconfig.json'),JSON.stringify({
    compilerOptions:{target:'ES2022',module:'NodeNext',lib:['ES2023'],types:[],strict:true,noEmitOnError:true},
    files:['host.mts']
  }))
  await writeFile(join(work,'host.mts'),`
import {designMusic,renderMusic,type MusicRecipe} from '@skillstudio/sdk/music'
import {renderSfx,designSfx,type SfxRecipe} from '@skillstudio/sdk/soundfx'
import {emptyFx,reviseFx,compileFx,sampleFx,type FxFrame} from '@skillstudio/sdk/effectkit'
import {mixStems,mixTimeline,wav,type MixEvent} from '@skillstudio/sdk/mixlab'
const sampleRate=16000,duration=1
const events:MixEvent[]=[{kind:'contact',time:.4,duration:.3,seed:312}]
const song:MusicRecipe=designMusic('轻盈的三拍子，90 BPM')
const recipe:SfxRecipe=designSfx('轻盈流动，水晶，尾音 590 毫秒')
const music=renderMusic(song,events,duration,sampleRate)
const sfx=events.map(e=>renderSfx(recipe,e,sampleRate))
const options={sampleRate,duration,events,music,sfx}
const stems=mixStems(options)
if(!stems.music.left.some(Boolean)||!stems.sfx.left.some(Boolean))throw Error('silent stem')
if(stems.sfx.left.slice(0,6400).some(Boolean))throw Error('early onset')
if(wav(stems,sampleRate).length!==44+4*sampleRate)throw Error('wav length')
const slice=mixTimeline({...options,start:.5,length:.25})
if(slice.left.length!==4000||slice.left.some((x,i)=>x!==stems.left[i+8000]))throw Error('seek')
const doc=reviseFx(emptyFx(),'三道青色光弧环绕，十二颗金色光点向外散开，紫色光环').document
const frame:FxFrame=sampleFx(compileFx(doc),12)
if(frame.commands.length!==16||!frame.stats.points)throw Error('fx sampling')
`)
  node(work,tsc,'-p','tsconfig.json')
  node(work,'host.mjs')
})
