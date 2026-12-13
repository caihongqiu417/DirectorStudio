// Invoked from MapStudio. All generated files are on the review drive.
import {build} from 'esbuild'
import {createServer} from 'node:http'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {createReadStream} from 'node:fs'
import {resolve,relative,extname,join} from 'node:path'
import {fileURLToPath} from 'node:url'
export const root=resolve(process.env.MAP_DIST||'')
export const review=resolve(root,'..')
const src=fileURLToPath(new URL('.',import.meta.url))
const cwd=resolve(src,'../..')
if(!process.env.MAP_DIST||!/^C:/i.test(root)||!review.endsWith('WorksLoop-1213'))throw Error('请指定 WorksLoop-1213/dist')
export const url='http://127.0.0.1:48242'
export async function serve(full=false){
  await mkdir(root,{recursive:true})
  const entryPoints={loop:join(src,'ui.ts')}
  if(full)Object.assign(entryPoints,{index:'app/index.tsx','road-worker':'app/road-worker.ts','traversal-worker':'app/traversal-worker.ts'})
  await build({absWorkingDir:cwd,entryPoints,target:'es2022',outdir:root,bundle:true,format:'esm',minify:false,
    define:{'process.env.NODE_ENV':'"production"'}})
  await writeFile(join(root,'index.html'),await readFile(join(cwd,'app/index.html')))
  await writeFile(join(root,'loop.html'),await readFile(join(src,'loop.html')))
  const types={'.js':'text/javascript','.css':'text/css','.html':'text/html; charset=utf-8','.jpg':'image/jpeg','.glb':'model/gltf-binary','.json':'application/json','.png':'image/png'}
  const server=createServer((req,res)=>{
    const p=new URL(req.url,url).pathname
    if(req.headers.host!=='127.0.0.1:48242'||req.method!=='GET'||p.includes('..')||p.includes('%'))return res.writeHead(403).end()
    if(p==='/api/status')return res.writeHead(200,{'Content-Type':'application/json'}).end('{}')
    const base=p.startsWith('/data/')?cwd:root
    const file=resolve(base,'.'+(p==='/'?'/loop.html':p))
    if(relative(base,file).startsWith('..'))return res.writeHead(403).end()
    const s=createReadStream(file)
    s.on('error',()=>res.writeHead(404).end())
    res.setHeader('Content-Type',types[extname(file)]||'application/octet-stream')
    s.pipe(res)
  })
  await new Promise((ok,no)=>server.once('error',no).listen(48242,'127.0.0.1',ok))
  console.log(url)
  return server
}
if(resolve(process.argv[1])===fileURLToPath(import.meta.url))await serve(true)
