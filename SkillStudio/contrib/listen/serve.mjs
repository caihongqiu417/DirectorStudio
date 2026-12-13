import {homedir as reviewHome} from 'node:os'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
const page=reviewHome() + '/Documents/SkillStudioDev/contrib/listen/试听.html'
await readFile(page)
createServer(async (req,res)=>{
  if (req.method!=='GET' || req.url!=='/') {res.writeHead(404).end();return}
  try {
    const html=await readFile(page)
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}).end(html)
  } catch {res.writeHead(503).end()}
}).listen(49331,'127.0.0.1',()=>console.log('http://127.0.0.1:49331/'))
