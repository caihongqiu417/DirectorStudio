import {build} from 'esbuild'
import {readFile,writeFile,mkdir,mkdtemp} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {sha} from '../pack.mjs'
import {prepare} from './data.mjs'

const [home]=process.argv.slice(2)
const {buffer,digest}=await prepare(home)
const js=await build({entryPoints:[fileURLToPath(new URL('editor.mjs',import.meta.url))],bundle:true,minify:true,
  define:{REVIEW_HASH:JSON.stringify(digest)},platform:'browser',format:'iife',write:false})
const html=(await readFile(new URL('editor.html',import.meta.url),'utf8'))
  .replace('/*DATA*/',()=>buffer.toString('base64'))
  .replace('/*SCRIPT*/',()=>js.outputFiles[0].text.replace(/<\/script/ig,'<\\/script'))
const area=join(home,'castdesk')
await mkdir(area,{recursive:true})
const out=await mkdtemp(join(area,'editor-'))
console.log(out)
await writeFile(join(out,'index.html'),html,{flag:'wx'})
console.log(await sha(Buffer.from(html)))
