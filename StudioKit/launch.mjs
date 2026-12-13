import { createServer } from 'node:http'
import { readFile, access } from 'node:fs/promises'
import { gateway } from './gateway.mjs'
import { spawn, execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

const root = fileURLToPath(new URL('../', import.meta.url))
const win = process.platform === 'win32'
const args = new Set(process.argv.slice(2))
const at = path => resolve(root, path)
const host = '127.0.0.1'
const children = []
const ports = {}
const entries = [
  ['map','MapStudio','server/start.mjs','ZAOJING_PORT',47960],
  ['npc','NpcSandbox','server.mjs','NPC_PORT',47972],
  ['skill','SkillStudio','server/start.mjs','SKILL_PORT',48937]
]
function npm(dir, ...cmd) {
  const options = {cwd:at(dir),stdio:'inherit',windowsHide:true}
  if(win) execFileSync(process.env.ComSpec||'cmd.exe',['/d','/c','npm.cmd',...cmd],options)
  else execFileSync('npm',cmd,options)
}
if(args.has('--setup')) {
  for(const dir of [...entries.map(e=>e[1]),'MapStudio/physics']) npm(dir,'ci','--no-audit','--no-fund')
  for(const dir of ['MapStudio','SkillStudio']) npm(dir,'run','build')
  npm('SkillStudio','run','build:sdk')
  npm('MapStudio/physics','run','build:studio')
  execFileSync(process.execPath,[at('StudioKit/avatars.build.mjs')],{cwd:root,stdio:'inherit',windowsHide:true})
  execFileSync(process.execPath,[at('StudioKit/sdk/build.mjs')],{cwd:root,stdio:'inherit',windowsHide:true})
  if(args.has('--build-only')) process.exit(0)
}
async function listen(server, preferred) {
  const attempt=port=>new Promise((resolve,reject)=>{
    const failed=e=>reject(e)
    server.once('error',failed)
    server.listen(port,host,()=>{server.off('error',failed);resolve(server.address().port)})
  })
  try{return await attempt(preferred)}
  catch(e){if(e.code!=='EADDRINUSE')throw e;return attempt(0)}
}
async function boot([key,dir,script,variable,preferred]){
  const probe=createServer()
  const port=await listen(probe,preferred)
  await new Promise(done=>probe.close(done))
  const env={...process.env,[variable]:String(port)}
  if(key==='map'&&!env.ZAOJING_WORKS&&existsSync(at('StudioKit/gallery/index.json')))env.ZAOJING_WORKS=at('StudioKit/gallery')
  const child=spawn(process.execPath,[script],{cwd:at(dir),env,
    windowsHide:true,stdio:'inherit'})
  children.push(child)
  for(let i=0;i<150;i++){
    if(child.exitCode!==null)break
    await wait(150)
    const url='http://'+host+':'+port
    try {
      const status=await fetch(url+'/api/status',{signal:AbortSignal.timeout(3000)})
      if(status.ok && (await fetch(url+'/')).ok){ports[key]=url;return}
    } catch {}
  }
  throw Error(dir+' 启动失败，请检查依赖及控制台上面的错误')
}
const startPlay=args.has('--play')
const file=startPlay?process.argv[process.argv.indexOf('--play')+1]:undefined
const gamePath=file&&!file.startsWith('--')?resolve(file):null
if(gamePath){
  if(!gamePath.toLowerCase().endsWith('.directorproject'))throw Error('请选择 .directorproject 文件')
  await access(gamePath)
}
const hub=createServer(gateway(root,ports,gamePath))
function close(){
  for(const child of children)if(child.exitCode===null&&!child.killed)child.kill()
  hub.close()
  hub.closeAllConnections()
}
process.once('exit',close)
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>process.exit(0))
try{
  await Promise.all(['MapStudio/dist/web/index.html','SkillStudio/dist/index.html',
    'NpcSandbox/node_modules/three/package.json','MapStudio/physics/node_modules/@dimforge/rapier3d-compat/package.json'].map(f=>access(at(f))))
  const port=await listen(hub,47950)
  await Promise.all(entries.map(boot))
  const url='http://'+host+':'+port+'/'+(startPlay?(gamePath?'?play=file':'?play'):'')
  console.log('DIRECTOR_READY '+url)
  if(args.has('--check')){
    for(const path of ['', 'workspace.js','project.mjs','player.js','player.css','avatars.js','play-runtime.js','runtime.wasm',
      'theme.css','embed.js','shell.css','studio/timeline/',...['map','npc','skill','physics'].flatMap(id=>['studio/'+id+'/','demo/'+id])]){
      const result=await fetch(url+path)
      if(!result.ok)throw Error('缺少 '+path)
      await result.arrayBuffer()
    }
    const summary=JSON.parse(await readFile(at('StudioKit/showcase/report.json')))
    const samples=JSON.parse(await readFile(at('StudioKit/showcase/samples.json')))
    if(!samples.length||samples.length!==summary.frames)throw Error('示例帧数不一致')
    console.log('PASS',ports,'physics',samples.length)
    close()
  }else if(!args.has('--no-browser')){
    const browser=spawn(win?'explorer.exe':process.platform==='darwin'?'open':'xdg-open',[url],{windowsHide:true,stdio:'ignore'})
    browser.on('error',()=>console.log('请打开 '+url))
    browser.unref()
  }
}catch(e){
  console.error(e.message,'\n源码首次使用请在仓库根目录运行 node StudioKit/launch.mjs --setup')
  close()
  process.exitCode=1
}
