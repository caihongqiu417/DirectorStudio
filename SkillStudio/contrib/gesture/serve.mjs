import {build} from 'esbuild'
import {readFile,copyFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {createServer} from 'node:http'
import {homedir} from 'node:os'
export const output=join(homedir(),'Documents/SkillStudioDev/contrib/gesture')
await mkdir(output,{recursive:true})
await build({entryPoints:['contrib/gesture/demo.ts'],outfile:join(output,'demo.js'),bundle:true,format:'esm'})
await build({entryPoints:['contrib/gesture/ink-demo.ts'],outfile:join(output,'ink.js'),bundle:true,format:'esm'})
await copyFile('contrib/gesture/ink.html',join(output,'ink.html'))
for(const [src,name] of [['contrib/gesture/index.html','index.html'],['public/runtime.wasm','runtime.wasm']])await copyFile(src,join(output,name))
createServer(async(req,res)=>{
  const name=req.url==='/'?'index.html':req.url.slice(1)
  const mime={'index.html':'text/html;charset=utf-8','ink.html':'text/html;charset=utf-8','ink.js':'text/javascript','runtime.wasm':'application/wasm','demo.js':'text/javascript'}
  if(!Object.hasOwn(mime,name)){res.writeHead(404).end();return}
  res.setHeader('Content-Type',mime[name]);res.end(await readFile(join(output,name)))
}).listen(49162,'127.0.0.1',()=>console.log('http://127.0.0.1:49162/'))
