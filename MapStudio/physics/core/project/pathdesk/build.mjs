import {build} from 'esbuild'
import {readFile,writeFile,mkdir,mkdtemp} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {sha} from '../pack.mjs'
import {prepare} from './data.mjs'

const [home]=process.argv.slice(2)
const {buffer,digest}=await prepare(home)
const base=new URL('../castdesk/',import.meta.url)
const source=name=>readFile(new URL(name,base),'utf8')
function adapt(text,changes){
  for(const [a,b] of changes){
    if(text.split(a).length!==2)throw Error('原审片页有变化，请核对 '+a)
    text=text.replace(a,()=>b)
  }
  return text
}
// Keep the validated session and controls identical. Adapt only the local captions,
// the comparison metrics and the two extra frame bookmarks.
const editor=adapt(await source('editor.mjs'),[
  ['补上两侧握面方向','提前绕行，稳定肘弯'],
  ['退手时出现腕部跳动，仍有穿插，手腕也更弯。保留此版供排查。',
   '左栏为上一轮握面版。绕行改善了退手，持物期间仍有穿插，暂留试拍。'],
  ['道具位置和方向逐帧一致。','与握面版相比，道具位置和方向逐帧一致。'],
  ["compare('腕点单帧最大位移'", "compare('退手肘部最大步长',r=>r.retreat.value.toFixed(1)+' mm'),\n    compare('腕点单帧最大位移'"],
  ["get('loop').onclick=", "get('approach').onclick=()=>seek(current.before.wrist.angle.tick)\n  get('elbow').onclick=()=>seek(current.after.retreat.tick)\n  get('loop').onclick="],
  ['当前保留原作','当前保留握面版'],['已恢复原作','已恢复握面版'],['另存原作','另存握面版'],
  ["original?'-原作':'-试排'","original?'-握面版':'-绕行版'"]
])
const js=await build({stdin:{contents:editor,resolveDir:fileURLToPath(base),loader:'js'},bundle:true,minify:true,
  define:{REVIEW_HASH:JSON.stringify(digest)},platform:'browser',format:'iife',write:false})
const html=adapt(await source('editor.html'),[
  ['<h1>交接审片</h1>','<h1>接手与退手</h1>'],
  ['左侧为原动作，右侧为试排。','片中左侧“原动作”为握面试排，右侧为绕行版。'],
  ['左侧原作与右侧试排','左侧握面版与右侧绕行版'],
  ['<button id="speed">','<button id="approach">看原突变</button><button id="elbow">看退手</button><button id="speed">'],
  ['<th>原作</th><th>试排</th></tr></thead><tbody id="all">','<th>握面</th><th>绕行</th></tr></thead><tbody id="all">'],
  ['<th>原作</th><th>试排</th></tr></thead><tbody id="hands">','<th>握面</th><th>绕行</th></tr></thead><tbody id="hands">'],
  ['撤销恢复本页原作','撤销恢复握面版'],['padding:8px 13px','padding:7px 9px'],
  ['/*DATA*/',buffer.toString('base64')],['/*SCRIPT*/',js.outputFiles[0].text.replace(/<\/script/ig,'<\\/script')]
])
const area=join(home,'pathdesk')
await mkdir(area,{recursive:true})
const out=await mkdtemp(join(area,'editor-'))
console.log(out)
await writeFile(join(out,'index.html'),html,{flag:'wx'})
console.log(await sha(Buffer.from(html)))
