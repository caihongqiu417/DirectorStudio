// Recut only the audited, loudness-matched masters. No synthesis, mixing or resampling.
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'

const base = process.env.MUSIC_DIR || join(homedir(),'Documents/SkillStudioDev/contrib/music')
const src = join(base, 'intro', 'final'), dest = join(base, 'earcheck')
mkdirSync(dest, {recursive:true})
const read = name => JSON.parse(readFileSync(join(src,name),'utf8'))
const prompts = read('clips.json'), levels = read('levels.json')
const sr=48000, sec=5, frames=sr*sec, edge=240, stride=6
const programs = [
  ['six-intros','六种风格的前两小节','两个人聊天，心情悠闲自在。每五秒换一种风格。',[
    ['01a','摇摆爵士','先听低音逐步上行，约 0.41 秒铜管接入。'],
    ['01b','蓝调','先听钢琴上行的两个音，约 0.98 秒电吉他接入。'],
    ['02a','指弹民谣','前 0.23 秒拨开三个音，鼓声等到 3.44 秒才进入。'],
    ['15a','摇滚','约 0.47 秒手鼓、电吉他与低音接连进入。'],
    ['10a','电子乐','约 0.15 秒合成器进入，短句从高音折回。'],
    ['10b','古典室内乐','低弦起句，0.61 秒弦乐主声部接入，两小节都没有鼓。']
  ]],
  ['08-ab','08  ·  等朋友回来','摇滚。听电吉他何时开口，然后听第二小节的鼓。',[
    ['08a','A  ·  不安','电吉他主奏约 1.57 秒进入，2.50 秒和 2.81 秒有两下打击乐。'],
    ['08b','B  ·  舒缓','电吉他主奏约 1.87 秒才开口，前两小节都没有鼓。']
  ]],
  ['17-ab','17  ·  两个人聊天','摇摆爵士。留意圆号的停顿和旋律的方向。',[
    ['17a','A  ·  不安','圆号在约 0.41 秒开口，停一下，约 1.04 秒落到更低的音。'],
    ['17b','B  ·  开心','钢琴连续上行。圆号从 0.41 秒开始，三个音逐级升高。']
  ]]
]
const hash = b=>createHash('sha256').update(b).digest('hex')
function pcm(wav){
  assert.equal(wav.toString('ascii',0,4),'RIFF')
  assert.equal(wav.toString('ascii',8,12),'WAVE')
  assert.equal(wav.readUInt32LE(4)+8,wav.length)
  let fmt=false
  for(let i=12; i+8<=wav.length;){
    const name=wav.toString('ascii',i,i+4), size=wav.readUInt32LE(i+4), j=i+8
    if(name==='fmt '){
      const codec=wav.readUInt16LE(j)
      assert.equal(codec===65534 ? wav.readUInt16LE(j+24) : codec,1)
      assert.equal(wav.readUInt16LE(j+2),2)
      assert.equal(wav.readUInt32LE(j+4),sr)
      assert.equal(wav.readUInt16LE(j+12),stride)
      assert.equal(wav.readUInt16LE(j+14),24)
      fmt=true
    }
    if(name==='data'){
      assert(fmt && size>=frames*stride && j+size<=wav.length)
      return wav.subarray(j,j+size)
    }
    i=j+size+(size&1)
  }
  throw new Error('No PCM data')
}
function wave(data){
  const header=Buffer.alloc(44)
  header.write('RIFF');header.writeUInt32LE(36+data.length,4);header.write('WAVEfmt ',8)
  header.writeUInt32LE(16,16);header.writeUInt16LE(1,20);header.writeUInt16LE(2,22)
  header.writeUInt32LE(sr,24);header.writeUInt32LE(sr*stride,28)
  header.writeUInt16LE(stride,32);header.writeUInt16LE(24,34)
  header.write('data',36);header.writeUInt32LE(data.length,40)
  return Buffer.concat([header,data])
}
function excerpt(data){
  const clip=Buffer.from(data.subarray(0,frames*stride))
  for(let i=0;i<edge;i++){
    const gain=(1-Math.cos(Math.PI*i/(edge-1)))/2
    for(const n of [i,frames-i-1])for(const channel of [0,3]){
      const at=n*stride+channel
      clip.writeIntLE(Math.round(clip.readIntLE(at,3)*gain),at,3)
    }
  }
  for(const n of [0,frames-1]) assert.equal(clip.readUIntLE(n*stride,6),0)
  assert(clip.subarray(edge*stride,(frames-edge)*stride).equals(data.subarray(edge*stride,(frames-edge)*stride)))
  return clip
}
const report={sampleRate:sr,bits:24,channels:2,seed:10207,bpm:96,beatsPerBar:4,rangeSec:[0,sec],
  gainDb:0,edgeFadeMs:1000*edge/sr,gapMs:0,overlapMs:0,sourceTargetLUFS:levels.target,programs:[]}
for (const [name,title,description,entries] of programs) {
  const timeline=[],file=name+'.wav', path=join(dest,file)
  const clips=entries.map(([id,label,listenFor],index)=>{
    const level=levels.levels.find(t=>t.id===id), source=readFileSync(join(src,id+'.wav'))
    const {recipe:r,events}=read(id+'.music.json')
    assert.equal(hash(source),level.sha256,id)
    assert.equal(r.bpm,report.bpm);assert.equal(r.beatsPerBar,report.beatsPerBar)
    assert.equal(r.seed,report.seed);assert.equal(events.length,0)
    const question=prompts.find(c=>c.id===id.slice(0,2))['prompt'+id.at(-1).toUpperCase()]
    timeline.push({id,label,start:index*sec,end:(index+1)*sec,listenFor,question,
      master:'../intro/final/'+id+'.wav',score:'../intro/final/'+id+'.music.json',
      masterSha256:level.sha256,masterLUFS:level.after.lufs})
    return excerpt(pcm(source))
  })
  const output=wave(Buffer.concat(clips))
  writeFileSync(path,output)
  const check=pcm(readFileSync(path))
  assert.equal(check.length,entries.length*frames*stride)
  clips.forEach((clip,i)=>assert(check.subarray(i*clip.length,(i+1)*clip.length).equals(clip)))
  const measured=spawnSync('ffmpeg',['-nostdin','-hide_banner','-nostats','-i',path,
    '-af','loudnorm=print_format=json','-f','null','-'],{encoding:'utf8',windowsHide:true})
  assert.equal(measured.status,0,measured.error?.message||measured.stderr)
  const stats=JSON.parse(measured.stderr.slice(measured.stderr.lastIndexOf('{'),measured.stderr.lastIndexOf('}')+1))
  const item={file,title,description,timeline,sha256:hash(output),seconds:check.length/stride/sr,
    lufs:Number(stats.input_i),truePeakDb:Number(stats.input_tp)}
  assert(Number.isFinite(item.lufs)&&item.truePeakDb<0)
  report.programs.push(item)
  console.log(file,item.seconds,'s',item.lufs,'LUFS',item.truePeakDb,'dBTP')
}
writeFileSync(join(dest,'listen.json'),JSON.stringify(report,null,2)+'\n')
const clock = s=>'0:'+String(s).padStart(2,'0')
function program(p){
  return `<section>
    <h2>${p.title}</h2><p>${p.description}</p>
    <audio controls preload="metadata" aria-label="${p.title}" src="${p.file}"></audio>
    ${p.timeline.map(t=>`<div class="part">
      <button type="button" data-sec="${t.start}"><span>${clock(t.start)} – ${clock(t.end)}</span>${t.label}</button>
      <div class="hint">${t.listenFor}</div>
      <div class="links"><a href="${t.master}">${t.id} 原曲</a> <a href="${t.score}" download>乐谱</a></div>
    </div>`).join('')}
    <footer><a href="${p.file}" download>下载这段 WAV</a> <span>${p.seconds} 秒 · ${p.lufs} LUFS</span></footer>
  </section>`
}
const html=`<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>听前两小节 · 星织技能工坊</title>
<style>
:root{color-scheme:dark;font:16px/1.65 system-ui,"Microsoft YaHei",sans-serif;background:#101a22;color:#eef5fb}
body{max-width:860px;padding:32px 16px 50px;margin:auto}
h1,h2,p{margin:0 0 .5em}h1{font-size:clamp(28px,5vw,40px)}h2{font-size:22px}
p,footer,.hint{color:#c2d2de}.eyebrow{font-size:14px;color:#8bdfc9;letter-spacing:.08em}
section{background:#192935;border-radius:20px;padding:clamp(14px,3vw,28px);margin:22px auto;border:1px solid #304654}
audio{width:100%;display:block;margin:16px 0}a{color:#92e3cf;text-underline-offset:4px}a:hover{color:#fff}
.part{display:grid;grid-template-columns:148px 1fr auto;gap:14px;align-items:center;padding:9px 0;border-top:1px solid #324957}
button{font:inherit;font-weight:650;background:#253e50;color:#e2f1ff;text-align:left;border:1px solid transparent;border-radius:10px;padding:6px 14px;cursor:pointer}
button span{display:block;font-size:13px;font-variant-numeric:tabular-nums;font-weight:450}
button[aria-current],button:hover{background:#8bdfc9;color:#102b2c}
:focus-visible{outline:3px solid #ffd07d;outline-offset:3px}
footer,.links{font-size:14px;display:flex;gap:.9em;align-items:center;justify-content:space-between}
footer{margin-top:14px}
@media(max-width:650px){.part{grid-template-columns:1fr auto;gap:7px}.hint{grid-row:2;grid-column:1/-1;font-size:15px}.links{display:grid;gap:.5em}}
</style></head><body>
<p class="eyebrow">星织技能工坊　/　配乐试听</p>
<h1>听前两小节</h1>
<p>按播放键连续听，或点时间跳到想比较的片段。键盘可用 Tab 选择，回车播放。每条提示中的秒数都从该片段开头算起。</p>
${report.programs.map(program).join('')}
<p>所有原曲均为 96 BPM、4/4 拍，使用同一种子 10207，整曲响度目标为 −22 LUFS。截取前五秒时保留原音量，因此片段之间的实际响度会有差异。首尾各有 5 毫秒淡变，没有叠加音效。</p>
<script>
const players=[...document.querySelectorAll('audio')]
for(const player of players){
  const buttons=[...player.closest('section').querySelectorAll('button')]
  function update(){
    for(const b of buttons){
      const a=Number(b.dataset.sec)
      if(!player.ended && player.currentTime>=a && player.currentTime<a+5 && player.currentTime>0) b.setAttribute('aria-current','true')
      else b.removeAttribute('aria-current')
    }
  }
  for(const b of buttons)b.onclick=()=>{player.currentTime=Number(b.dataset.sec);player.play()}
  player.onplay=()=>players.forEach(other=>{if(other!==player)other.pause()})
  player.ontimeupdate=update
  player.onseeked=update
  player.onended=update
}
</script></body></html>`
writeFileSync(join(dest,'listen.html'),html+'\n')
if(process.argv.includes('--play')){
  const plays=[]
  for (const p of report.programs){
    const start=performance.now()
    const run=spawnSync('ffplay',['-hide_banner','-loglevel','error','-nostats','-nodisp','-autoexit',
      '-volume','12',join(dest,p.file)],{encoding:'utf8',windowsHide:true,timeout:(p.seconds+15)*1000})
    const seconds=Number(((performance.now()-start)/1000).toFixed(3))
    assert.equal(run.status,0,run.error?.message||run.stderr)
    assert(seconds>=p.seconds-0.2 && !run.stderr.trim(),run.stderr)
    plays.push({file:p.file,sha256:p.sha256,exit:run.status,elapsedSec:seconds})
    console.log('ffplay',p.file,run.status,seconds)
  }
  writeFileSync(join(dest,'listen-ffplay.json'),JSON.stringify(plays,null,2)+'\n')
}
