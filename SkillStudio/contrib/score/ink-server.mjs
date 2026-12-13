import {build} from 'esbuild'
import {readFile} from 'node:fs/promises'
import {createServer} from 'node:http'
import {fileURLToPath} from 'node:url'

const file=name=>fileURLToPath(new URL(name,import.meta.url))
export async function serveInk(){
  // 复用画笔及画面对比面板，内存构建时只替换 playback 模块。不写入合作目录。
  const result=await build({entryPoints:[file('../gesture/ink-demo.ts')],format:'esm',bundle:true,write:false,
    plugins:[{name:'score-preview',setup(b){
      b.onResolve({filter:/^\.\/ink-playback(\.js)?$/},()=>({path:file('./ink-bridge.ts')}))
    }}]})
  const html=(await readFile(file('../gesture/ink.html'),'utf8')).replace('在预览上画下一笔','圈出要亮的地方 · 独立预览')
  const files=new Map([['/',['text/html; charset=utf-8',html]],['/ink.js',['text/javascript',result.outputFiles[0].contents]],
    ['/runtime.wasm',['application/wasm',await readFile(file('../../public/runtime.wasm'))]]])
  const server=createServer((request,response)=>{
    const f=files.get(request.url)
    if(!f){response.writeHead(404);response.end();return}
    response.setHeader('Content-Type',f[0]);response.end(f[1])
  })
  await new Promise((resolve,reject)=>server.once('error',reject).listen(49231,'127.0.0.1',resolve))
  return server
}
if(process.argv[1]===file('./ink-server.mjs')){
  await serveInk()
  console.log('http://127.0.0.1:49231/')
}
