// node tests/playability/district-report.mjs <before> <after> <connect>
import assert from 'node:assert/strict'
import { readFile, stat, writeFile } from 'node:fs/promises'
import { dirname, join, relative, resolve, sep } from 'node:path'

const args=process.argv.slice(2)
assert.equal(args.length,3,'请依次提供旧街、新街和连接街道的实录目录。')
const [before,after,connect]=args.map(name=>resolve(name))
assert.ok(dirname(before)===dirname(after)&&dirname(connect)===dirname(after),'实录目录须在同一文件夹下。')
const views=[['05-district','街区'],['05-overview','俯瞰'],['02-blocked','街上'],['03-close','近看']]
const links=[
  [after,'06-lanes.png','绕后街','M5 20V9a4 4 0 0 1 4-4h10m-4-4 4 4-4 4M9 20h10v-7'],
  [after,'session.mp4','试走','M6 3l14 9-14 9Z'],
  [connect,'session.mp4','接街与抬坡','M6 3l14 9-14 9Z'],
  [after,'street.zaojing','移箱前工程','M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4'],
  [after,'cleared.zaojing','移箱后工程','M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4'],
]
const href=(dir,file)=>relative(after,join(dir,file)).split(sep).map(encodeURIComponent).join('/')
const shots=async dir=>JSON.parse(await readFile(join(dir,'shots.json'),'utf8'))
const [oldShots,newShots]=await Promise.all([shots(before),shots(after)])

// Match the on-screen projection. Map extent changes the depth row only.
for(const [name] of views){
  const a=oldShots.find(s=>s.name===name)?.camera,b=newShots.find(s=>s.name===name)?.camera
  assert.ok(a&&b,'缺少机位记录 '+name)
  for(const key of ['eye','target','up','fov','near','aspect'])assert.deepEqual(a[key],b[key],name+' 机位不同 '+key)
  assert.ok(a.viewProjection.length===16&&a.viewProjection.every((v,i)=>
    i%4===2||Math.abs(v-b.viewProjection[i])<.0001),name+' 画面投影不同')
}
const images=views.flatMap(([id])=>[[before,id+'.png'],[after,id+'.png']])
await Promise.all([...images,...links].map(async ([dir,file])=>{
  const info=await stat(join(dir,file))
  assert.ok(info.isFile()&&info.size>0,'文件缺失或为空 '+file)
}))

const buttons=views.map(([id,label],i)=>
  `<button aria-pressed="${i===0}" aria-controls="${id}">${label}</button>`).join('')
const panes=views.map(([id,label],i)=>
  `<div id="${id}" ${i?'hidden':''}><img src="${href(before,id+'.png')}" alt="改前，${label}"><img class="new" src="${id}.png" alt="改后，${label}"></div>`).join('')
const actions=links.map(([dir,file,label,path])=>
  `<a href="${href(dir,file)}"${file.endsWith('.zaojing')?' download':''}><svg aria-hidden="true" viewBox="0 0 24 24"><path d="${path}"/></svg>${label}</a>`).join('')

const html=`<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>造境 · 街区前后对照</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#141411;color:#f5eee2;font:14px/1.45 "Microsoft YaHei UI",system-ui,sans-serif}
main{max-width:min(1440px,max(640px,calc((100svh - 120px)*1.6)));margin:auto}
header,nav,footer,a{display:flex;align-items:center;justify-content:center}
header{justify-content:space-between;gap:8px;padding:10px 8px}strong{color:#eac796;letter-spacing:.1em}
nav{background:#292824;border-radius:10px;padding:3px}button,a{font:inherit;color:#d9d5cd;cursor:pointer;border:0;background:none;border-radius:7px;padding:7px 14px}
button[aria-pressed=true]{background:#ebd3b0;color:#1a1713}button:hover,a:hover{color:#eac796;background:#39362e}
button:focus-visible,a:focus-visible,figure:focus-within{outline:2px solid #edc995}
figure{margin:0;position:relative;overflow:hidden;--cut:50%}
img{display:block;width:100%}.new{position:absolute;inset:0;clip-path:inset(0 0 0 var(--cut))}
.bar{position:absolute;inset:0 auto 0 var(--cut);width:2px;background:#fff2d5;box-shadow:0 0 4px #0007}
.bar:before{content:'‹  ›';white-space:pre;position:absolute;top:50%;transform:translate(-50%,-50%);background:#fae6c6;color:#221d15;border-radius:20px;padding:2px 10px;font-size:21px;box-shadow:0 2px 12px #0004}
small{position:absolute;top:50%;left:10px;transform:translateY(-50%);background:#171611d9;border-radius:6px;padding:4px 10px;font-size:13px}
small+small{left:auto;right:10px}
input{position:absolute;inset:0;margin:0;width:100%;height:100%;opacity:0;cursor:ew-resize;touch-action:pan-y}
footer{flex-wrap:wrap;padding:10px 0}a{gap:6px;text-decoration:none}svg{width:16px;height:16px;fill:none;stroke:#e4bf8b;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
@media(max-width:550px){button,a{padding:7px 9px}strong{font-size:12px}header{flex-wrap:wrap}small{font-size:11px;padding:3px 6px}}
</style></head><body>
<main><header><strong>造境</strong><nav aria-label="选择视角">${buttons}</nav></header>
<figure>${panes}<small>改前</small><small>改后</small><span class="bar" aria-hidden="true"></span>
<input type="range" min="0" max="100" value="50" aria-label="拖动对比改前与改后，或用左右方向键"></figure>
<footer>${actions}</footer></main>
<script>
const controls=document.querySelectorAll('button')
for(const button of controls)button.onclick=()=>{
  for(const item of controls){
    const selected=item===button
    item.setAttribute('aria-pressed',String(selected))
    document.getElementById(item.getAttribute('aria-controls')).hidden=!selected
  }
}
const slider=document.querySelector('input')
slider.oninput=()=>{
  slider.parentElement.style.setProperty('--cut',slider.value+'%')
  const [left,right]=document.querySelectorAll('small')
  left.hidden=slider.value<10
  right.hidden=slider.value>90
}
</script></body></html>`
const index=join(after,'index.html')
await writeFile(index,html,{flag:'wx'})
console.log(index)
