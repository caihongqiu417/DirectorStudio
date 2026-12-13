// Bundle an offline HTML review and editor. No localhost server or live SDK is
// required on the editing machine. Resolve optional build tools outside source.
import {readFile,writeFile} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {dirname,join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {gzipSync} from 'node:zlib'
import {createTake} from '../../index.mjs'
import {bake,forViewport} from './bake.mjs'
import {inspectIntervals} from '../project/intervals.mjs'
import {inspectSkin} from '../project/motionfit/inspect.mjs'

const [input,to,...extras]=process.argv.slice(2)
if(!to)throw Error('node core/studio/build.mjs <input.take.json> <output.html> [<additional.take.json> ...]')
const folder=dirname(fileURLToPath(import.meta.url))
const target=resolve(to),dir=dirname(target)
const env=createRequire(target)
let build
try{({build}=env('esbuild'))}catch{({build}=createRequire(import.meta.url)('esbuild'))}
const from=name=>join(folder,name)
const common={write:false,minify:true,platform:'browser',format:'iife',target:'chrome120',
  bundle:true,nodePaths:[join(dir,'node_modules')],legalComments:'inline'}
const worker=await build({...common,entryPoints:[from('worker.mjs')],inject:[from('compat.mjs')],
  plugins:[{name:'embedded-scene',setup(build){
    build.onResolve({filter:/^node:crypto$|^\.\/load\.mjs$/},({path,importer})=>{
      if(path==='node:crypto'||dirname(importer)===join(folder,'../../scene'))return {path:from('compat.mjs')}
    })
  }}]})
const ui=await build({...common,entryPoints:[from('app.mjs')],plugins:[{name:'read-only-scene',setup(build){
  build.onResolve({filter:/^node:crypto$|^\.\/load\.mjs$/},({path,importer})=>{
    if(path==='node:crypto'||dirname(importer)===join(folder,'../../scene'))return {path:from('compat.mjs')}
  })
}}]})
const project=JSON.parse(await readFile(input,'utf8'))
const cache=bake(createTake(forViewport(project)),undefined,project)
await inspectIntervals(project,cache)
await inspectSkin(project,cache)
const library=[]
for(const path of extras){
  const take=JSON.parse(await readFile(path,'utf8'))
  if(take.format!=='cine/take@1'||!take.frames?.length)throw Error('无效镜头 '+path)
  library.push(take)
}
const data=gzipSync(JSON.stringify({project,cache,library}),{level:5}).toString('base64')
const script=worker.outputFiles[0].contents
const payload=gzipSync(script,{level:5}).toString('base64')
const html=(await readFile(from('app.html'),'utf8')).replace('/*SCENE*/',data)
  .replace('/*WORKER*/',payload).replace('/*APP*/',()=>ui.outputFiles[0].text.replaceAll('</script','<\\/script'))
await writeFile(target,html,{flag:'wx'})
console.log(JSON.stringify({target,bytes:Buffer.byteLength(html),frames:cache.frames.length,ms:cache.ms,
  library:library.map(t=>t.metadata?.origin??t.frames.length),diagnostics:cache.diagnostics}))
