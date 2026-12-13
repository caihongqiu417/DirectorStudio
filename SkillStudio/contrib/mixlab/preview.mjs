import {build} from 'esbuild'
import {createServer} from 'node:http'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createRuntime} from '../../sdk/runtime.ts'
import {prepare,command,baseline} from './sources.ts'
import {editExample} from './example.ts'

const out=join(homedir(),'Documents/SkillStudioDev/contrib/mixlab')
await mkdir(out,{recursive:true})
const bundle=async file=>(await build({entryPoints:[fileURLToPath(new URL(file,import.meta.url))],
  platform:'browser',bundle:true,format:'esm',target:'es2022',minify:true,write:false})).outputFiles[0].text
const runtime=await createRuntime(await readFile(new URL('../../public/runtime.wasm',import.meta.url)))
const encode=a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength).toString('base64')
const {hit,miss}=editExample()
const takes={}
for(const [id,p] of Object.entries({hit,miss,hold:hit})){
  const {options}=id==='hold'?prepare(p,runtime,'沉稳蓄势','命中改用青铜'):prepare(p,runtime)
  const {duration,events,music,sfx}=options
  takes[id]={duration,events,left:encode(music.left),right:encode(music.right),sfx:sfx.map(encode)}
}
const code=await bundle('player.ts')
const html=(await readFile(new URL('./player.html',import.meta.url),'utf8'))
  .replace('/*PROGRAM*/',()=>code)
  .replace('/*DATA*/',()=>JSON.stringify({takes,base:baseline,command}).replaceAll('<','\\u003c'))
await writeFile(join(out,'index.html'),html)
console.log(join(out,'index.html'))
const verify=process.argv.includes('--test')
if(verify||process.argv.includes('--serve')){
  const bridge=await bundle('transport.ts')
  const mixer=await bundle('index.ts')
  const server=createServer((req,res)=>{
    const testFile=verify&&['/transport.js','/mix.js'].includes(req.url)
    if(!testFile&&req.url!=='/'){res.writeHead(404);res.end();return}
    res.setHeader('Content-Type',(testFile?'text/javascript':'text/html')+'; charset=utf-8')
    res.end(testFile?req.url==='/mix.js'?mixer:bridge:html)
  })
  await new Promise((resolve,reject)=>server.once('error',reject).listen(49335,'127.0.0.1',resolve))
  const url='http://127.0.0.1:49335/'
  console.log(url)
  if(verify)try{
    const {verifyPage}=await import('./webcheck.mjs')
    await verifyPage(url,out)
  }finally{server.close()}
}
