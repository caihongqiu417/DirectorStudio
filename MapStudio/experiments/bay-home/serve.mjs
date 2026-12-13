import {build} from 'esbuild'
import {createServer} from 'node:http'
import {readFile,mkdir,realpath,copyFile} from 'node:fs/promises'
import {resolve,dirname,extname,relative,isAbsolute} from 'node:path'
const here=import.meta.dirname,root=resolve(here,'../..'),host='127.0.0.1',port=48241
if(!process.env.MAP_DIST||!process.env.TEMP||!process.env.TMP)throw Error('先设置独立输出目录和临时目录')
const web=resolve(process.env.MAP_DIST),out=dirname(web),data=resolve(root,'data')
const inside=(a,b)=>!isAbsolute(relative(a,b))&&!relative(a,b).startsWith('..')
if(inside(root,web)||inside(out,root))throw Error('请指定项目外的专属输出目录')
await mkdir(web,{recursive:true})
const entryPoints={bay:resolve(here,'bay.mjs'),index:'app/index.tsx','road-worker':'app/road-worker.ts','traversal-worker':'app/traversal-worker.ts'}
await build({absWorkingDir:root,entryPoints,bundle:true,platform:'browser',format:'esm',outdir:web,jsx:'automatic',target:'es2022',
  minify:true,define:{'process.env.NODE_ENV':'"production"'}})
await copyFile(resolve(root,'app/index.html'),resolve(web,'index.html'))
if(!process.argv.includes('--build')){
  const mime={'.html':'text/html;charset=utf-8','.js':'text/javascript','.css':'text/css','.jpg':'image/jpeg'}
  createServer(async(req,res)=>{
    try{
      if(req.method!=='GET'||req.headers.host!==host+':'+port)throw Error()
      const url=req.url.split('?')[0]
      if(url==='/api/status')return res.writeHead(200,{'Content-Type':'application/json'}).end('{}')
      const [base,path]=url==='/'?[web,'index.html']:url==='/bay.html'?[here,'bay.html']:
        /^\/data\/(models|textures|skies)\/[\w-]+\.(glb|jpg|hdr)$/.test(url)?[data,url.slice(6)]:
        /^\/(scene|drafts\/[\w-]+)\.zaojing$/.test(url)?[out,url.slice(1)]:
        /^\/[\w-]+\.(js|css)$/.test(url)?[web,url.slice(1)]:[]
      const file=await realpath(resolve(base,path))
      if(!inside(base,file))throw Error()
      const bytes=await readFile(file)
      res.writeHead(200,{'Content-Type':mime[extname(file)]??'application/octet-stream','Cache-Control':base===data?'private, max-age=7200':'no-store',
        'Content-Security-Policy':"default-src 'self'; script-src 'self' blob:; connect-src 'self' blob: data:; img-src 'self' blob: data:; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'"}).end(bytes)
    }catch{res.writeHead(404).end()}
  }).listen(port,host,()=>console.log('http://'+host+':'+port+'/bay.html'))
}
