import {createServer} from 'node:http'
import {readFile, mkdir} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {join,resolve} from 'node:path'
import {build} from 'esbuild'

const dir=fileURLToPath(new URL('.',import.meta.url))
const out=join(process.env.USERPROFILE,'Documents','ZaojingReview','SurfacePlay-1213')
const dist=join(out,'dist')
await mkdir(dist,{recursive:true})
Object.assign(process.env,{TEMP:out,TMP:out,MAP_DIST:dist})
const target=join(dist,'surface.js')
async function bundle(){
  await build({entryPoints:[join(dir,'main.ts')],outfile:target,platform:'browser',bundle:true,format:'esm',target:'es2022'})
}
await bundle()
const mime={js:'text/javascript',html:'text/html',css:'text/css',jpg:'image/jpeg',glb:'model/gltf-binary',hdr:'application/octet-stream'}
const port=48234
createServer(async(req,res)=>{
  if(req.headers.host!=='127.0.0.1:'+port||req.method!=='GET'){res.writeHead(403);return res.end()}
  try{
    const path=new URL(req.url,'http://127.0.0.1').pathname
    if(path==='/favicon.ico'){res.writeHead(204);return res.end()}
    let file
    if(path==='/')file=join(dir,'index.html')
    if(path==='/ui.css')file=join(dir,'ui.css')
    if(path==='/surface.js'){await bundle();file=target}
    if(/^\/data\/(textures|models|skies)\/[\w-]+\.(jpg|hdr|glb)$/.test(path))file=resolve(dir,'../..',path.slice(1))
    if(!file){res.writeHead(404);return res.end()}
    const bytes=await readFile(file)
    res.writeHead(200,{'cache-control':'no-store','content-type':mime[file.split('.').pop()]+'; charset=utf-8',
      'content-security-policy':"default-src 'self' blob: data:; connect-src 'self' blob: data:; object-src 'none'; frame-ancestors 'none'"})
    res.end(bytes)
  }catch(e){console.error(e);res.writeHead(500);res.end()}
}).listen(port,'127.0.0.1',()=>console.log('http://127.0.0.1:'+port))
