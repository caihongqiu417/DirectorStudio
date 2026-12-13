import {build} from 'esbuild'
import {copyFileSync,existsSync,readFileSync,mkdirSync,writeFileSync} from 'node:fs'
import {createServer} from 'node:http'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {fileURLToPath} from 'node:url'

const root=join(homedir(),'Documents/SkillStudioDev/contrib/music')
const bundle=async(file,define={})=>(await build({
  entryPoints:[fileURLToPath(new URL(file,import.meta.url))],bundle:true,format:'iife',
  platform:'browser',target:'es2022',minify:true,write:false,define
})).outputFiles[0].text
const worker=await bundle('worker.ts')
const manifest=join(root,'intro/final/clips.json')
const pairs=existsSync(manifest)?JSON.parse(readFileSync(manifest,'utf8')):
  JSON.parse(readFileSync(new URL('baseline.json',import.meta.url),'utf8')).pairs.map(({axis,promptA,promptB},i)=>({
    axis,promptA,promptB,id:String(i+1).padStart(2,'0'),gainA:0,gainB:0
  }))
const player=await bundle('player.ts',{WORKER_JS:JSON.stringify(worker),PAIRS:JSON.stringify(pairs)})
const license=readFileSync(new URL('../../node_modules/zod/LICENSE',import.meta.url),'utf8')
const html=readFileSync(new URL('./player.html',import.meta.url),'utf8')
  .replace('等响度原曲',existsSync(manifest)?'等响度原曲':'未配平原曲')
  .replace('/*ENTRY*/',()=>player.replaceAll('</script','<\\/script'))
  .replace('</html>',()=>'<!-- Zod\n'+license+'\n-->\n</html>')
const cross=join(root,'cross')
mkdirSync(cross,{recursive:true})
if(existsSync(join(cross,'index.html'))&&!existsSync(join(cross,'previous.html'))&&
   !readFileSync(join(cross,'index.html'),'utf8').includes('data-comparison'))
  copyFileSync(join(cross,'index.html'),join(cross,'previous.html'))
for(const name of ['index.html','studio.html'])writeFileSync(join(cross,name),html.replace('<main>','<main data-comparison>'))
writeFileSync(join(root,'index.html'),html)
console.log(join(root,'index.html'))
const verify=process.argv.includes('--test')
if(process.argv.includes('--serve')||verify){
  const server=createServer((req,res)=>{
    if(req.url!=='/'&&req.url!=='/index.html'){res.writeHead(404);res.end();return}
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'})
    res.end(html)
  })
  await new Promise((resolve,reject)=>server.once('error',reject).listen(49333,'127.0.0.1',resolve))
  console.log('http://127.0.0.1:49333/')
  if(verify){
    process.env.MUSIC_URL='http://127.0.0.1:49333/'
    try{await import('./player.test.mjs')}finally{server.close()}
  }
}
