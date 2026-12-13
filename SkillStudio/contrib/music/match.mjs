// 附加等响度副本，保留原测量 WAV、指纹和判定。沿用 avcheck/quality.ts 的静态增益和门限。
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
const root=join(homedir(),'Documents/SkillStudioDev/contrib/music/cross')
const dst=join(root,'matched')
mkdirSync(dst,{recursive:true})
const {pairs}=JSON.parse(readFileSync(join(root,'comparison.json')))
function run(...args){
  const p=spawnSync('ffmpeg',['-hide_banner','-nostdin','-nostats',...args],{encoding:'utf8',windowsHide:true})
  assert.equal(p.status,0,p.stderr)
  return p.stderr
}
function meter(path){
  const text=run('-i',path,'-af','loudnorm=print_format=json','-f','null','-')
  const obj=JSON.parse(text.slice(text.lastIndexOf('{'),text.lastIndexOf('}')+1))
  return {lufs:Number(obj.input_i),tp:Number(obj.input_tp)}
}
const input=pairs.flatMap(p=>['a','b'].map(side=>{
  const id=p.id+side,file=join(root,'after',id+'.wav')
  return {id,file,raw:meter(file)}
}))
const target=Math.min(-22,...input.map(x=>x.raw.lufs-1.5-x.raw.tp))
const matched=input.map(({id,file,raw})=>{
  const path=join(dst,id+'.wav'),gain=target-raw.lufs
  run('-y','-i',file,'-af','volume='+gain.toFixed(5)+'dB','-c:a','pcm_s24le',path)
  const after=meter(path)
  assert.ok(Math.abs(after.lufs-target)<=.15&&after.tp<=-1,id)
  return {id,raw,gain,after}
})
writeFileSync(join(root,'levels.json'),JSON.stringify({target,matched},null,2))
const html='<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>星织 · 配乐复听</title><style>body{font:16px/1.6 system-ui;background:#121a22;color:#eef4f1;max-width:960px;margin:auto;padding:24px}section{border-top:1px solid #46545f;padding:16px 0;display:grid;gap:20px;grid-template-columns:repeat(auto-fit,minmax(300px,1fr))}audio{width:100%;margin-top:12px}a,h2{color:#83e3c9}h2{font-size:16px;margin-bottom:0}a{font-size:14px;margin-right:16px}</style><h1>星织 · 配乐复听</h1><p>每组只换一项意图。整曲用固定增益配至 '+target.toFixed(2)+' LUFS。下方可打开原始音轨及可编辑乐谱。</p>'+
  pairs.map(p=>'<h2>'+p.id+' · '+p.axis+'</h2><section>'+['a','b'].map(side=>{
    const key=p.id+side,prompt=side==='a'?p.promptA:p.promptB
    const label=prompt.replaceAll('&','&amp;').replaceAll('<','&lt;')
    return '<div>'+side.toUpperCase()+' · '+label+'<audio controls preload="none" src="matched/'+key+'.wav"></audio><a href="after/'+key+'.wav">原始 WAV</a><a download href="after/'+key+'.music.json">下载乐谱</a></div>'
  }).join('')+'</section>').join('')+
  '<script>document.addEventListener("play",e=>{for(const a of document.querySelectorAll("audio"))if(a!==e.target)a.pause()},true)</script>'
writeFileSync(join(root,'previous.html'),html)
console.log({count:matched.length,target,min:Math.min(...matched.map(x=>x.after.lufs)),max:Math.max(...matched.map(x=>x.after.lufs)),tp:Math.max(...matched.map(x=>x.after.tp))})
