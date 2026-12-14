import {build} from 'esbuild'
import {readFile,writeFile,mkdir,mkdtemp} from 'node:fs/promises'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {resolve,join} from 'node:path'
import assert from 'node:assert/strict'
import {sample} from './sample.mjs'
import {prepareHold} from './index.mjs'
import {readPack,sha} from '../pack.mjs'
const base=resolve(process.argv[2]),area=join(base,'holdtrack')
await mkdir(area,{recursive:true})
const dir=await mkdtemp(join(area,'editor-'))
console.log(dir)
// Archive of the two combined playblasts and their original ordered scan receipts.
// Reject a swapped master before issuing new hashes for its individual clips.
const archive=join(base,'holdfit','check-RD4J1b')
async function master(name,digest){
  const bytes=await readFile(join(archive,name))
  assert.equal(await sha(bytes),digest,'合片或作品清单已变化，需要重新审片。'+name)
  return bytes
}
const binding=JSON.parse(await master('binding.json','6390e44d5dadd00881b6dfdcd9898c1fe132e43545768d7524523b1d551e0386'))
const sources={
  front:await master('front.mp4','d4ece47dd1f88ac6a14792f79643ce0978697042ddadca974bd929f83153d6a5'),
  back:await master('back.mp4','4560b13abd5848b4afe77749dbbbc8bc29c10a90baa4f76fdb2e44f3f58740d4')
}
const jobs=[],manifest=[]
const encode=bytes=>bytes.toString('base64')
let start=0
for(let i=0;i<Object.keys(binding).length;i++){
  const {receipt,data,bytes}=await sample(base,i)
  for(const [key,value] of Object.entries(binding[i]))assert.equal(receipt[key],value,'合片与采样顺序不匹配')
  const {doc}=await readPack(bytes)
  const {source,token,fps,duration}=(await prepareHold(bytes,receipt,data)).preview()
  const seal={source,token,candidate:receipt.candidate,fps,duration},films={}
  const cue=doc.handoffs[0]
  jobs.push({bytes:encode(bytes),receipt,films,frame:cue.frame,release:cue.frame+cue.release+1,
    title:doc.title.split(' · ')[0],data:Object.fromEntries(Object.entries(data).map(([k,v])=>[k,encode(v)]))})
  for(const [view,input] of Object.entries(sources)){
    const file=join(dir,i+'-'+view+'.mp4')
    execFileSync('ffmpeg',['-n','-v','error','-xerror','-nostdin','-threads','1','-i','pipe:0','-an','-vf',
      "select='between(n,"+start+','+(start+duration-1)+")',setpts=PTS-STARTPTS",
      '-threads','1','-c:v','libx264','-crf','14','-pix_fmt','yuv420p','-movflags','+faststart',file],{input,windowsHide:true})
    const stream=JSON.parse(execFileSync('ffprobe',['-v','error','-threads','1','-count_frames','-select_streams','v:0',
      '-show_entries','stream=r_frame_rate,nb_read_frames','-of','json',file],{windowsHide:true})).streams[0]
    const [num,den]=stream.r_frame_rate.split('/').map(Number)
    assert.equal(num/den,fps,'审片帧率不符')
    assert.equal(+stream.nb_read_frames,duration,'审片帧数不符')
    const clip=await readFile(file)
    seal[view]=await sha(clip)
    films[view]=encode(clip)
  }
  manifest.push(seal)
  start+=duration
}
const bundle=await build({entryPoints:[fileURLToPath(new URL('editor.mjs',import.meta.url))],bundle:true,
  define:{HOLD_MEDIA:JSON.stringify(manifest)},minify:true,platform:'browser',format:'iife',write:false})
const html=(await readFile(new URL('editor.html',import.meta.url),'utf8'))
  .replace('/*DATA*/',()=>JSON.stringify(jobs).replaceAll('<','\\u003c'))
  .replace('/*JS*/',()=>bundle.outputFiles[0].text.replace(/<\/script/ig,'<\\/script'))
await writeFile(join(dir,'index.html'),html,{flag:'wx'})
