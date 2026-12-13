import {fork,spawn,execFileSync} from 'node:child_process'
import {existsSync} from 'node:fs'
import {fileURLToPath} from 'node:url'

process.chdir(fileURLToPath(new URL('..',import.meta.url)))
const [major,minor]=process.versions.node.split('.').map(Number)
if(major<22||major===22&&minor<16)throw Error('请安装 Node.js 22.16 或更新的版本。')
const port=Number(process.env.ZAOJING_PORT??47960)
if(!Number.isInteger(port)||port<0||port>65535)throw Error('请选择有效的本机端口。')
const url='http://127.0.0.1:'+port+'/'
const smoke=process.argv.includes('--check')
const quiet=process.argv.includes('--no-browser')
const windows=process.platform==='win32'
const run={stdio:'inherit',windowsHide:true}
function open(address){
  console.log('造境已就绪　'+address)
  if(quiet||smoke)return
  const launcher=windows?'explorer.exe':process.platform==='darwin'?'open':'xdg-open'
  const app=spawn(launcher,[address],{windowsHide:true,stdio:'ignore'})
  app.on('error',()=>console.log('请用浏览器打开上面的网址。'))
  app.unref()
}
async function verify(address){
  const options={signal:AbortSignal.timeout(8000),redirect:'error'}
  const info=await fetch(address+'api/status',options)
  const page=await fetch(address,options)
  if(!page.ok||!info.ok||typeof (await info.json()).ready!=='boolean'||!(await page.text()).includes('造境'))
    throw Error('这个端口已被其他服务使用。可通过 ZAOJING_PORT 换端口。')
}
let already=false
if(port)try{
  await verify(url);already=true
}catch(e){
  if(e.cause?.code!=='ECONNREFUSED')throw e
}
if(already){
  open(url)
}else{
  if(!existsSync('node_modules/typescript/bin/tsc')||!existsSync('node_modules/esbuild/bin')){
    console.log('正在准备依赖，需要连接 npm。')
    if(windows)execFileSync('cmd.exe',['/d','/c','npm.cmd ci --no-audit --no-fund'],run)
    else execFileSync('npm',['ci','--no-audit','--no-fund'],run)
  }
  console.log('正在准备工作台…')
  execFileSync(process.execPath,['tools/build.mjs'],run)
  const server=fork('server/start.mjs',[],{windowsHide:true})
  const close=()=>{if(server.connected)server.disconnect()}
  process.on('SIGINT',close)
  process.on('SIGTERM',close)
  server.once('exit',code=>{if(code)process.exitCode=code})
  server.once('message',async({url})=>{
    try{
      await verify(url)
      open(url)
      if(smoke)close()
      else console.log('请保留此窗口。按 Ctrl+C 结束本次服务。')
    }catch(e){close();console.error(e.message);process.exitCode=1}
  })
}
