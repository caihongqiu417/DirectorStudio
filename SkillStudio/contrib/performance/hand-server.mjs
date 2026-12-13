import {bundle} from './build.mjs'
import {readFile} from 'node:fs/promises'
import {createServer} from 'node:http'
import {once} from 'node:events'
const {outputFiles}=await bundle('contrib/performance/hand.mjs','after',{write:false})
const server=createServer(async(req,res)=>{
  const path=req.url.split('?')[0]
  try{
    if(path==='/'){
      res.setHeader('content-type','text/html;charset=utf-8')
      return res.end(await readFile('contrib/performance/hand.html'))
    }
    if(path==='/hand.js'){
      res.setHeader('content-type','text/javascript')
      return res.end(outputFiles[0].contents)
    }
    if(/^\/(runtime\.wasm|actors\/[\w-]+\.glb)$/.test(path)){
      res.setHeader('content-type',path.endsWith('.wasm')?'application/wasm':'model/gltf-binary')
      return res.end(await readFile('public'+path))
    }
    res.writeHead(404);res.end()
  }catch{res.writeHead(500);res.end()}
})
server.listen(49234,'127.0.0.1')
await once(server,'listening')
console.log('http://127.0.0.1:49234/')
export default server
