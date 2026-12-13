import {build} from 'esbuild'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {once} from 'node:events'
import {fileURLToPath} from 'node:url'
import {resolve,basename} from 'node:path'

export const dir=fileURLToPath(new URL('.',import.meta.url))
const base=resolve(dir,'../..')
export const url='http://127.0.0.1:49233/'
/** Inject only in memory, leaving the shared workbench and its build untouched. */
export async function preview(){
  const {outputFiles}=await build({absWorkingDir:base,entryPoints:['app/index.tsx'],outfile:'main.js',
    write:false,bundle:true,minify:true,format:'esm',jsx:'automatic',target:'es2022',plugins:[{
      name:'practice-court',
      setup(ctx){
        ctx.onLoad({filter:/[/\\]app[/\\]view\.ts$/},async({path})=>{
          const src=await readFile(path,'utf8')
          if(!src.includes('const r=this.renderer'))throw Error('Update preview instrumentation for this View constructor')
          return {contents:src.replace('const r=this.renderer',
            'if(location.search.includes("review"))window.stageView=this;const r=this.renderer'),loader:'ts'}
        })
      }
    }]})
  const files=new Map(outputFiles.map(f=>['/'+basename(f.path),f.contents]))
  files.set('/',await readFile(resolve(base,'app/index.html')))
  files.set('/api/status',Buffer.from('{}'))
  const server=createServer(async(req,res)=>{
    const path=new URL(req.url,url).pathname
    const type=({'/':'text/html','/main.js':'text/javascript','/main.css':'text/css',
      '/runtime.wasm':'application/wasm','/api/status':'application/json'})[path]
    try{
      const data=files.get(path)??(/^\/(?:actors\/[\w-]+\.glb|blocks\/[\w-]+\.webp|runtime\.wasm)$/.test(path)?
        await readFile(resolve(base,'public',path.slice(1))):undefined)
      if(!data){res.writeHead(404);res.end();return}
      res.writeHead(200,{'Content-Type':type??(path.endsWith('.webp')?'image/webp':'model/gltf-binary'),'Cache-Control':'no-store'})
      res.end(data)
    }catch{res.writeHead(404);res.end()}
  })
  server.listen(49233,'127.0.0.1')
  await once(server,'listening')
  console.log(url+'?pro')
  return server
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await preview()
