import {build} from 'esbuild'
import {readFile,writeFile,mkdir,mkdtemp,stat} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {sha} from '../pack.mjs'
import {prepare} from './data.mjs'

const [home,selection='both']=process.argv.slice(2)
const jobs=await prepare(home,selection)
const payload=Buffer.from(JSON.stringify(jobs))
const digest=await sha(payload)
const js=await build({entryPoints:[fileURLToPath(new URL('editor.mjs',import.meta.url))],bundle:true,minify:true,
  define:{REVIEW_HASH:JSON.stringify(digest)},platform:'browser',format:'iife',write:false})
const html=(await readFile(new URL('editor.html',import.meta.url),'utf8'))
  .replace('/*DATA*/',()=>payload.toString('base64'))
  .replace('/*JS*/',()=>js.outputFiles[0].text.replace(/<\/script/ig,'<\\/script'))
const area=join(home,'exchangedesk')
await mkdir(area,{recursive:true})
const out=await mkdtemp(join(area,'editor-'))
console.log(out)
for(const m of html.matchAll(/href="([^"]+)"/g)){
  if(m[1].startsWith('../')&&!(await stat(join(out,m[1]))).isFile())throw Error('缺少本地审片资料')
}
await writeFile(join(out,'index.html'),html,{flag:'wx'})
const receipt={selection,digest,html:await sha(Buffer.from(html)),seals:jobs.map(j=>j.seal)}
await writeFile(join(out,'review.json'),JSON.stringify(receipt),{flag:'wx'})
console.log(receipt.html)
