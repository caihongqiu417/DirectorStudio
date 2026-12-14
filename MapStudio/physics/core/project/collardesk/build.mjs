import {build} from 'esbuild'
import {readFile,writeFile,mkdir,mkdtemp,stat} from 'node:fs/promises'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {sha} from '../pack.mjs'
import {prepare} from './data.mjs'

const [home]=process.argv.slice(2)
const jobs=await prepare(home)
const payload=Buffer.from(JSON.stringify(jobs)),digest=await sha(payload)
const src=name=>readFile(new URL('../swiveldesk/'+name,import.meta.url),'utf8')
function once(text,find,value){
  if(text.split(find).length!==2)throw Error('审片模板已更新，请重新核对 '+find)
  return text.replace(find,()=>value)
}

// Specialise the local preview without changing the existing EX2 desk or writing
// temporary source files. The build stops on renamed or ambiguous template slots.
let code=await src('editor.mjs')
for(const [key,value] of [
  ['../swivel/review.mjs','../clavicle/review.mjs'],
  ["fit:'移肘并缓转',plain:'只移肘'","shoulder:'肩带跟随'"],
  ['左栏第三版是退手版。','左栏为缓转版。'],
  ['部分材质增交于 ','袖口相交对数增加于 '],
  ['旧播放器需要支持 EX2','播放器需要支持 EX3'],
  ["if(near())landmarks.set(job.focus,'袖边')",`landmarks.set(job.focus,'伸肘')
  landmarks.set(job.focus+1,'下一帧')
  for(const alert of job.evidence.alerts)landmarks.set(alert.tick,'袖边')`],
  ["metric('腕弯','bend')",`if(before==='parent'){
    const change=native.proof.data.change
    row('肩点移动量','基准',fixed(change.shoulderMm[tick])+' mm')
    row('肘点移动量','基准',fixed(change.elbowMm[tick])+' mm')
  }
  metric('腕弯','bend')`],
  ["let job,kind='source'","let job,kind='parent'"]
])code=once(code,key,value)
code=code.replaceAll('退手版','缓转版')
const compiled=await build({stdin:{contents:code,resolveDir:fileURLToPath(new URL('.',import.meta.url))},
  bundle:true,minify:true,write:false,platform:'browser',format:'iife',define:{REVIEW_HASH:JSON.stringify(digest)}})
let html=await src('editor.html')
const variants=html.match(/<nav id="variants"[^\n]*?<\/nav>/)
if(!variants)throw Error('缺少试拍选择')
html=once(html,variants[0],'<strong>肩带跟随</strong><small>右栏试拍</small>')
html=html.replaceAll('退手版','缓转版').replaceAll('交接审片','退手与伸肘')
html=once(html,'<nav><a href="../../exchangedesk',
  '<nav><a href="../../swiveldesk/editor-PU88Nm/index.html" target="_blank" rel="noopener">移肘与缓转 ↗</a><a href="../../exchangedesk')
html=html.replaceAll('legclearview/film-xwd57zui','legmarginview/film-l_4ge3pc')
html=once(html,'每个方案独立记忆。旧播放器需接入交接轨才能还原试拍。','每件作品独立记忆。还原试拍需接入 EX3 轨道。')
html=once(html,'</style>','#jumps{gap:4px}#jumps button{padding:4px 7px}#savebox .actions{row-gap:8px}</style>')
html=once(html,'/*DATA*/',payload.toString('base64'))
html=once(html,'/*JS*/',compiled.outputFiles[0].text.replace(/<\/script/ig,'<\\/script'))
const area=join(home,'collardesk')
await mkdir(area,{recursive:true})
const out=await mkdtemp(join(area,'editor-'))
for(const m of html.matchAll(/href="([^"]+)"/g)){
  if(m[1].startsWith('../')&&!(await stat(join(out,m[1]))).isFile())throw Error('未找到相关对照')
}
const receipt={digest,html:await sha(Buffer.from(html)),seals:jobs.map(j=>j.seal)}
await writeFile(join(out,'index.html'),html,{flag:'wx'})
await writeFile(join(out,'review.json'),JSON.stringify(receipt),{flag:'wx'})
console.log(out)
console.log(receipt.html)
