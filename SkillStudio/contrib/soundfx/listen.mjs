import {homedir as reviewHome} from 'node:os'
import {build} from 'esbuild'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {createServer} from 'node:http'
import {fileURLToPath} from 'node:url'

const out=resolve(process.argv[2]||reviewHome() + '/Documents/SkillStudioDev/contrib/soundfx')
const entry=fileURLToPath(new URL('./listen.ts',import.meta.url))
const js=await build({entryPoints:[entry],bundle:true,write:false,target:'es2022',format:'iife',minify:true})
const markup=readFileSync(new URL('./listen.html',import.meta.url),'utf8')
  .replace('/* bundle */',()=>js.outputFiles[0].text)
mkdirSync(out,{recursive:true})
writeFileSync(resolve(out,'listen.html'),markup)
console.log(resolve(out,'listen.html'))
if(process.argv.includes('--serve')){
  createServer((req,res)=>{
    if(req.url!=='/'&&req.url!=='/listen.html'){res.writeHead(404);res.end();return}
    res.writeHead(200,{'Content-Type':'text/html;charset=UTF-8','Cache-Control':'no-store'})
    res.end(markup)
  }).listen(49332,'127.0.0.1',()=>console.log('http://127.0.0.1:49332/'))
}
