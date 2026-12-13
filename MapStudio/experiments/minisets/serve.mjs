import {build} from 'esbuild'
import {readFile,mkdir,realpath} from 'node:fs/promises'
import {dirname,resolve,extname,relative,isAbsolute} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createServer} from 'node:http'

const here=dirname(fileURLToPath(import.meta.url))
const data=resolve(here,'../../data')
const env=process.env
if(!env.MAP_DIST||!env.TEMP||!env.TMP)throw Error('请先设置 TEMP、TMP 和 MAP_DIST')
const out=resolve(env.MAP_DIST)
const inside=(base,path)=>!relative(base,path).startsWith('..')&&!isAbsolute(relative(base,path))
if(inside(resolve(here,'../..'),out))throw Error('请把输出移出工程目录。')
await mkdir(out,{recursive:true})
await build({entryPoints:[resolve(here,'ui.tsx')],bundle:true,outdir:out,platform:'browser',
  define:{'process.env.NODE_ENV':'"production"'},target:'chrome120',jsx:'automatic',logLevel:'info'})
if(!process.argv.includes('--build')){
  const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css',
    '.jpg':'image/jpeg','.glb':'model/gltf-binary','.hdr':'application/octet-stream'}
  const host='127.0.0.1',port=48233
  createServer(async(req,res)=>{
    try{
      if(req.method!=='GET'||req.headers.host!==host+':'+port)throw Error()
      const path=req.url.split('?')[0]
      let file
      if(path==='/')file=resolve(here,'index.html')
      else if(['/ui.js','/ui.css'].includes(path))file=resolve(out,path.slice(1))
      else if(/^\/data\/(models|textures|skies)\/[\w-]+\.(glb|jpg|hdr)$/.test(path)){
        file=await realpath(resolve(data,path.slice(6)))
        if(!inside(data,file))throw Error()
      }else throw Error()
      const body=await readFile(file)
      res.writeHead(200,{'Content-Type':mime[extname(file)],'Cache-Control':inside(data,file)?'private, max-age=3600':'no-store',
        'Content-Security-Policy':"default-src 'self'; connect-src 'self' blob: data:; img-src 'self' blob: data:; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'"})
      res.end(body)
    }catch{res.writeHead(404).end()}
  }).listen(port,host,()=>console.log('http://'+host+':'+port))
}
