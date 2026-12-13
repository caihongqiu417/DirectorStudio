import {homedir as reviewHome} from 'node:os'
// Bundle a file:// workbench and its local, dependency-free compute worker.
// Only sampled reference joints are embedded. The source motion stays on disk.
import {build} from 'esbuild'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {join,resolve} from 'node:path'
import {shot} from './model.mjs'

const here=fileURLToPath(new URL('.',import.meta.url))
const folder=resolve(process.env.ACTOR_HOME??reviewHome() + '/Documents/ZaojingReview/CinePhysics-1213/actors')
const out=join(folder,'production')
mkdirSync(out,{recursive:true})
function load(label,name,credit){
  const reports=process.env.ACTOR_REPORTS??join(folder,'final')
  const {fps,raw,config:{surfaces},rig}=JSON.parse(readFileSync(join(reports,label+'.json')))
  return shot({name,credit:credit+' · CMU Graphics Lab Motion Capture Database · NSF EIA-0196217 · mocap.cs.cmu.edu · 不得单独转售动作数据',fps,raw,surfaces,rig})
}
const clips=[
  load('original','转身坐下与起身','CMU 14_31'),
  load('back','靠背与换向','CMU 14_31'),
  load('walk','站立起步','CMU 82_08 · EntVista Studio BVH'),
  load('jump','助跑腾空','CMU 49_04 · 片场已裁剪 BVH')
]
const pack=async(name,define={})=>(await build({
  entryPoints:[join(here,name+'.mjs')],bundle:true,format:'iife',target:'es2022',
  legalComments:'inline',write:false,minify:true,define
})).outputFiles[0].text
const worker=await pack('worker')
const app=await pack('app',{WORKER_SOURCE:JSON.stringify(worker)})
const text=name=>readFileSync(join(here,name),'utf8')
const html=text('index.html')
  .replace('/*sheet*/',()=>text('screen.css'))
  .replace('/*source*/',()=>JSON.stringify(clips).replaceAll('<','\\u003c'))
  .replace('/*app*/',()=>app.replace(/<\/script/gi,'<\\/script'))
writeFileSync(join(out,'ActorStudio.html'),html)
writeFileSync(join(out,'Seated.actor.json'),JSON.stringify(clips[0]))
console.log('Offline package',html.length,'characters',clips.map(x=>x.raw.length))
