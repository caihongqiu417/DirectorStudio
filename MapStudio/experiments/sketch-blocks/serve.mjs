import {createServer} from 'node:http'
import {readFileSync} from 'node:fs'
import {build} from 'esbuild'
import {fileURLToPath,pathToFileURL} from 'node:url'

export async function serve(allowEmbedded=false){
  const here=fileURLToPath(new URL('.',import.meta.url))
  const bundle=await build({entryPoints:[here+'main.ts'],platform:'browser',target:'es2022',bundle:true,write:false,format:'esm'})
  const files=new Map([
    ['/', ['text/html',readFileSync(here+'index.html')]],
    ['/main.js',['text/javascript',bundle.outputFiles[0].contents]],
    ['/style.css',['text/css',readFileSync(here+'style.css')]],
  ])
  const url='http://127.0.0.1:48235/'
  const headers=asset=>({'Content-Type':asset[0]+'; charset=utf-8','Cache-Control':'no-store',
    'Content-Security-Policy':"default-src 'self'; connect-src 'none'; worker-src blob:; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'"})
  const server=createServer((req,res)=>{
    const asset=files.get(req.url)
    if(!asset){res.writeHead(req.url==='/favicon.ico'?204:404);res.end();return}
    res.writeHead(200,headers(asset))
    res.end(asset[1])
  })
  try{
    await new Promise((yes,no)=>server.once('error',no).listen(48235,'127.0.0.1',yes))
    return {url,close:()=>server.close()}
  }catch(e){
    if(!allowEmbedded||e.code!=='EADDRINUSE')throw e
    // Keep the other workbench completely untouched. Fulfil only the
    // three in-memory resources inside this new, isolated browser page.
    console.log('端口已占用，本窗口直接加载内存里的新版本。')
    const route=async r=>{
      const target=new URL(r.request().url())
      if(target.origin!==new URL(url).origin)return r.abort()
      const asset=files.get(target.pathname)
      if(!asset)return r.fulfill({status:204})
      return r.fulfill({headers:headers(asset),body:Buffer.from(asset[1])})
    }
    return {url,route,close(){}}
  }
}
if(pathToFileURL(process.argv[1]).href===import.meta.url)console.log((await serve()).url)
