import {homedir as reviewHome} from 'node:os'
import {createServer} from 'node:http'
import {blindStudy} from './blind.mjs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
export const out=reviewHome() + '/Documents/SkillStudioDev/contrib/avcheck'
const assets=new Set(['original.wav','accepted.wav','masked.wav','late.wav','music-loop.wav','preview.json','accepted.skillproject','accepted.score.json'])
const vendor={ '/wave.js':'dist/wavesurfer.esm.js', '/regions.js':'dist/plugins/regions.esm.js','/wave-license':'LICENSE' }
export function previewServer() {
  const blind=blindStudy(join(out,'quality'))
  return createServer(async (req,res)=>{
    try{
      if(req.method==='POST'&&['/api/listen','/blind/start','/blind/score'].includes(req.url)){
        if(req.headers.origin && req.headers.origin!=='http://127.0.0.1:'+req.socket.localPort){res.writeHead(403);res.end();return}
        let size=0;const chunks=[]
        for await(const part of req){size+=part.length;if(size>1e6)throw Error('配方过大');chunks.push(part)}
        const body=JSON.parse(Buffer.concat(chunks).toString('utf8'))
        let result
        if(req.url==='/blind/start')result=await blind.open()
        else if(req.url==='/blind/score')result=blind.score(body.session,body.responses)
        else result=await (await import('./player-api.ts')).audition(body)
        res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(result));return
      }
      if(req.method!=='GET'){res.writeHead(405);res.end();return}
      if(req.url==='/capabilities'){
        const {available}=await import('./assist.ts')
        res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({localModel:available()}));return
      }
      if(req.url==='/catalog'){
        const {catalog}=await import('./reference-catalog.ts')
        res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(catalog));return
      }
      const track=req.url?.match(/^\/blind\/audio\/([\da-f-]+)\/([\da-f-]+)\/(A|B)$/)
      if(track){
        const data=await blind.clip(track[1],track[2],track[3])
        res.writeHead(200,{'Content-Type':'audio/wav','Cache-Control':'no-store','Content-Length':data.length});res.end(data);return
      }
      const file=req.url?.slice(1)
      let path,mime
      if(['/', '/blind','/checks'].includes(req.url)){path=new URL(req.url==='/'?'listen.html':req.url==='/blind'?'blind.html':'preview.html',import.meta.url);mime='text/html; charset=utf-8'}
      else if(Object.hasOwn(vendor,req.url)){path=join(out,'wavesurfer-7.9.9/package',vendor[req.url]);mime=req.url==='/wave-license'?'text/plain':'text/javascript'}
      else if(assets.has(file)){path=join(out,file);mime=file.endsWith('.wav')?'audio/wav':'application/json'}
      else {res.writeHead(404);res.end();return}
      const data=await readFile(path)
      res.writeHead(200,{'Content-Type':mime,'Cache-Control':'no-store'});res.end(data)
    }catch(e){
      res.writeHead(req.method==='POST'?400:404,{'Content-Type':'application/json'})
      res.end(JSON.stringify({error:e.message}))
    }
  })
}
if(process.argv[1] && (await import('node:url')).pathToFileURL(process.argv[1]).href===import.meta.url)
  previewServer().listen(49336,'127.0.0.1',()=>console.log('http://127.0.0.1:49336/'))
