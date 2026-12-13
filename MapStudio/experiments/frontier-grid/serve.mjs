import {build} from 'esbuild'
import {createServer} from 'node:http'
import {access,mkdir,readFile,writeFile} from 'node:fs/promises'
import {join,resolve,dirname,sep,extname} from 'node:path'
import {fileURLToPath} from 'node:url'
const here=dirname(fileURLToPath(import.meta.url)),root=resolve(here,'../..')
if(!process.env.MAP_DIST)throw Error('请在专属输出目录设置 MAP_DIST')
const dist=resolve(process.env.MAP_DIST)
if(dist.toLowerCase().startsWith(root.toLowerCase()))throw Error('请将构建放在工程外')
export const out=dirname(dist),base='http://127.0.0.1:48245/'
export async function bundle(){
 await mkdir(dist,{recursive:true})
 const opt={bundle:true,target:'es2022',minify:false,legalComments:'eof',define:{'process.env.NODE_ENV':'"production"'}}
 await build({...opt,absWorkingDir:root,entryPoints:{index:'app/index.tsx','road-worker':'app/road-worker.ts','traversal-worker':'app/traversal-worker.ts'},format:'esm',splitting:true,outdir:dist})
 await writeFile(join(dist,'index.html'),await readFile(join(root,'app/index.html')))
 try{await access(join(here,'ui.ts'))}catch{return}
 const built=await build({...opt,format:'iife',entryPoints:[join(here,'ui.ts')],write:false})
 const html=(await readFile(join(here,'editor.html'),'utf8')).replace('/*script*/',()=>built.outputFiles[0].text.replace(/<\/script/gi,'<\\/script'))
 await writeFile(join(dist,'editor.html'),html)
 await writeFile(join(out,'editor.html'),html)
}
export async function start(){
 const types={'.html':'text/html; charset=utf-8','.js':'application/javascript','.css':'text/css','.jpg':'image/jpeg','.png':'image/png','.json':'application/json','.glb':'model/gltf-binary'}
 const server=createServer(async(req,res)=>{
  try{
   const path=decodeURIComponent(new URL(req.url,base).pathname)
   if(path==='/api/status'){res.setHeader('Content-Type','application/json');res.end('{"ready":false,"provider":"offline"}');return}
   const folder=path.startsWith('/data/')?join(root,'data'):dist
   const file=resolve(folder,path.startsWith('/data/')?path.slice(6):path==='/'?'index.html':path.slice(1))
   if(!file.startsWith(folder+sep))throw Error()
   const data=await readFile(file)
   res.setHeader('Content-Type',types[extname(file)]||'application/octet-stream')
   res.end(data)
  }catch{res.writeHead(404);res.end()}
 })
 await new Promise((ok,no)=>server.once('error',no).listen(48245,'127.0.0.1',ok))
 return server
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 await bundle()
 if(!process.argv.includes('--build')){await start();console.log(base+'editor.html')}
}
