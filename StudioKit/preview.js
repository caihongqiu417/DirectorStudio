const get=path=>fetch(path).then(r=>r.json())
const $=key=>document.querySelector(key)
for(const [name,url] of Object.entries(await get('/ports'))) $('#'+name).href=url
const [samples,report]=await Promise.all([get('/samples.json'),get('/report.json')])
const ctx=$('canvas').getContext('2d'),seek=$('#seek'),play=$('#start')
const pos=([x,y])=>[560+x*256,363-y*230]
function point(p,r,c){
  ctx.fillStyle=c
  ctx.beginPath();ctx.arc(...pos(p),r,0,Math.PI*2);ctx.fill()
}
function line(points,c,width){
  ctx.strokeStyle=c;ctx.lineWidth=width;ctx.beginPath()
  points.forEach(p=>ctx.lineTo(...pos(p)))
  ctx.stroke()
}
function draw(t){
  const sample=samples[t]
  ctx.clearRect(0,0,1120,410)
  for(let i=-4;i<=4;i++)line([[i/2,0],[i/2,1.5]],'#283636',2)
  for(let i=0;i<4;i++)line([[-2,i/2],[2,i/2]],'#283636',2)
  ctx.font='25px sans-serif';ctx.textAlign='center'
  for(const [i,{joints:{Root,Grip}}] of sample.actors.entries()){
    const color=i?'#9fbcff':'#74dfc6'
    line([Root,Grip],color,3);point(Root,7,color);point(Grip,14,color)
    ctx.fillText(i?'秋水':'阿南',pos(Grip)[0],pos(Grip)[1]-33)
  }
  line(sample.vertices,'#e7a74d',5)
  for(const v of sample.vertices)point(v,4.5,'#ffd490')
  seek.value=t
  $('output').textContent='F '+String(t).padStart(3,'0')+' / '+seek.max
  $('#stats').textContent=report.fps+' fps　·　握点误差 '+(sample.pinError*1000).toFixed(2)+' mm'
}
let raf,begin
function pause(){cancelAnimationFrame(raf);raf=undefined;play.textContent='播放'}
function loop(now){
  const t=Math.max(0,Math.floor((now-begin)*report.fps/1000))
  draw(Math.min(t,samples.length-1))
  if(t>=samples.length-1)pause()
  else raf=requestAnimationFrame(loop)
}
play.onclick=()=>{
  if(raf)return pause()
  begin=performance.now()-(seek.value===seek.max?0:+seek.value)*1000/report.fps
  play.textContent='暂停'
  raf=requestAnimationFrame(loop)
}
seek.max=samples.length-1
seek.oninput=()=>{pause();draw(+seek.value)}
draw(0)
