import {build} from 'esbuild'
import {readFile,mkdir,copyFile} from 'node:fs/promises'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {createServer} from 'node:http'

const output=join(homedir(),'Documents/SkillStudioDev/contrib/intent')
await mkdir(output,{recursive:true})
await build({entryPoints:['contrib/intent/preview.ts'],outfile:join(output,'preview.js'),bundle:true,format:'esm'})
await copyFile('contrib/intent/preview.html',join(output,'index.html'))
await copyFile('public/runtime.wasm',join(output,'runtime.wasm'))
if(process.argv.includes('--build-only'))process.exit(0)
createServer(async(req,res)=>{
  const file=({'/':'index.html','/preview.js':'preview.js','/runtime.wasm':'runtime.wasm'})[req.url]
  if(!file){res.writeHead(404).end();return}
  const type={'index.html':'text/html;charset=utf-8','preview.js':'text/javascript','runtime.wasm':'application/wasm'}
  res.setHeader('Content-Type',type[file])
  res.end(await readFile(join(output,file)))
}).listen(49161,'127.0.0.1',()=>console.log('http://127.0.0.1:49161/','当前 SDK'))
