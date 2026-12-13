// 在 SkillStudio 目录运行 node --import tsx contrib/music/deliver.mjs。
// 只用实际 SDK 和原始 18 对文字。原始 PCM 与等响度试听均保留整段，不加事件。
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {planMusic,musicDuration,musicSchema,renderMusic,wave} from './index.ts'

const out=join(homedir(),'Documents/SkillStudioDev/contrib/music/intro/final')
const input=JSON.parse(readFileSync(new URL('./baseline.json',import.meta.url)))
const sampleRate=48000,scoreSeed=10207
assert.equal(input.pairs.length,18)
mkdirSync(out,{recursive:true})
const save=(file,value)=>writeFileSync(join(out,file),JSON.stringify(value,null,2)+'\n')
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
function sources(){
  return Object.fromEntries(['baseline.json','arrange.ts','design.ts','intro.ts','inflection.ts','scores.ts','render.ts','types.ts','instruments.ts','wav.ts']
    .map(name=>[name,sha(readFileSync(new URL(name,import.meta.url)))]))
}
const version=sources()

function run(...args){
  const result=spawnSync('ffmpeg',['-hide_banner','-nostdin','-nostats',...args],{encoding:'utf8',windowsHide:true})
  if(result.error)throw result.error
  assert.equal(result.status,0,result.stderr)
  return result.stderr
}
function meter(file){
  const log=run('-i',file,'-af','loudnorm=print_format=json','-f','null','-')
  const values=JSON.parse(log.slice(log.lastIndexOf('{'),log.lastIndexOf('}')+1))
  const lufs=Number(values.input_i),tp=Number(values.input_tp)
  assert.ok(Number.isFinite(lufs)&&Number.isFinite(tp),'无声或无效样本 '+file)
  return {lufs,tp}
}
function verifyWave(file,bits,n){
  // 24 位 WAVE 可能含 LIST 或扩展格式块，按实际数据块核验左右声道与采样长度。
  const bytes=readFileSync(file)
  assert.equal(bytes.toString('ascii',0,4),'RIFF')
  assert.equal(bytes.toString('ascii',8,12),'WAVE')
  let format=false,frames=0
  for(let i=12;i+8<=bytes.length;){
    const type=bytes.toString('ascii',i,i+4),size=bytes.readUInt32LE(i+4)
    assert.ok(i+8+size<=bytes.length)
    if(type==='fmt '){
      assert.equal(bytes.readUInt16LE(i+10),2)
      assert.equal(bytes.readUInt32LE(i+12),sampleRate)
      assert.equal(bytes.readUInt16LE(i+22),bits)
      format=true
    }
    if(type==='data')frames+=size/(2*bits/8)
    i+=8+size+(size&1)
  }
  assert.ok(format)
  assert.equal(frames,n)
  return sha(bytes)
}

const clips=input.pairs.map(({axis,promptA,promptB},i)=>({id:String(i+1).padStart(2,'0'),axis,promptA,promptB}))
const levels=[]
for(const clip of clips)for(const side of ['A','B']){
  const id=clip.id+side.toLowerCase()
  const {recipe:r,unresolved}=planMusic(clip['prompt'+side])
  const doc={recipe:{...r,seed:scoreSeed},events:[]}
  save(id+'.music.json',doc)
  const file=join(out,id+'.music.json')
  const recipe=musicSchema.parse(JSON.parse(readFileSync(file)).recipe)
  assert.deepEqual(recipe,doc.recipe)
  const seconds=musicDuration(recipe),samples=Math.round(seconds*sampleRate)
  const pcm=renderMusic(recipe,[],seconds,sampleRate)
  assert.equal(pcm.left.length,samples);assert.equal(pcm.right.length,samples)
  assert.ok(pcm.left.every(Number.isFinite)&&pcm.right.every(Number.isFinite))
  const rawFile=join(out,id+'-raw.wav')
  writeFileSync(rawFile,wave(pcm,sampleRate))
  const raw=meter(rawFile),rawSha256=verifyWave(rawFile,16,samples)
  levels.push({id,seconds,samples,unresolved,raw,rawSha256})
  console.log(id,'原始',seconds,'s',raw.lufs,'LUFS')
}

// 与 match.mjs 相同的全组目标和复核门限。FFmpeg 只施加一次常量增益。
const target=Math.min(-22,...levels.map(x=>x.raw.lufs-1.5-x.raw.tp))
for(const entry of levels){
  const {id,samples,raw}=entry
  const file=join(out,id+'.wav')
  const gain=Number((target-raw.lufs).toFixed(5))
  run('-y','-i',join(out,id+'-raw.wav'),'-af','volume='+gain.toFixed(5)+'dB','-c:a','pcm_s24le',file)
  const after=meter(file),sha256=verifyWave(file,24,samples)
  assert.ok(Math.abs(after.lufs-target)<=.15&&after.tp<=-1,'配平失败 '+id+' '+JSON.stringify(after))
  Object.assign(entry,{gain,after,sha256})
  const clip=clips.find(item=>item.id===id.slice(0,-1))
  clip['gain'+id.at(-1).toUpperCase()]=gain
}
assert.deepEqual(version,sources(),'合成过程源码变更，请重新生成')
for(const row of clips)assert.ok(Number.isFinite(row.gainA)&&Number.isFinite(row.gainB))
save('levels.json',{sampleRate,scoreSeed,target,sourceSha256:version,levels})
save('clips.json',clips)
console.log({out,count:levels.length,target,
  min:Math.min(...levels.map(x=>x.after.lufs)),max:Math.max(...levels.map(x=>x.after.lufs)),
  tp:Math.max(...levels.map(x=>x.after.tp)),unresolved:levels.filter(x=>x.unresolved.length).map(x=>x.id)})
