import {execFileSync} from 'node:child_process'
import {writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'

const out=process.env.RIDGE_OUT
assert.match(out,/^C:[\\/]/i)
// Read-only decode. Y' is a display-referred code value, not illuminance.
// The crop list belongs solely to this evaluation and never affects rendering.
function extract(file,width,height){
  const raw=execFileSync('ffmpeg',['-v','error','-threads','1','-i',join(out,file+'.jpg'),
    '-frames:v','1','-pix_fmt','gray','-f','rawvideo','pipe:1'],{maxBuffer:width*height*2})
  assert.equal(raw.length,width*height)
  return ([x,y,w,h])=>{
    const a=[]
    for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)a.push(raw[j*width+i])
    return a
  }
}
function stats(values){
  const a=[...values].sort((x,y)=>x-y)
  const quantile=p=>a[Math.floor((a.length-1)*p)]
  const mean=a.reduce((x,y)=>x+y,0)/a.length
  return {mean,p05:quantile(.05),p50:quantile(.5),p95:quantile(.95),p95minus05:quantile(.95)-quantile(.05)}
}
function compare(name,before,after,w,h,areas){
  const source=extract(before,w,h),target=extract(after,w,h)
  return {name,before,after,width:w,height:h,crops:areas.map(([label,rect])=>{
    const a=source(rect),b=target(rect),delta=a.map((x,i)=>Math.abs(x-b[i]))
    return {label,rect,a:stats(a),b:stats(b),delta:stats(delta),fractionOver8:delta.filter(d=>d>8).length/delta.length}
  })}
}
const result=[
  compare('雾气单项，界面截图有风动','ui/04-source','ui/03-haze',1184,666,[
    ['北峰塔',[620,95,85,156]],['西侧钟阁',[100,174,113,122]],['门匾上方瓦檐',[318,427,265,47]]]),
  compare('正午与斜阳，固定时钟','views/step4','views/step5',1600,900,[
    ['门楼',[485,520,563,327]],['报时塔',[995,83,166,269]],['整幅',[0,0,1600,900]]]),
  compare('风动，原机位第 1 和第 2 秒','views/wind1','views/wind2',1600,900,[
    ['路边草',[0,678,406,222]],['门上匾心',[730,194,84,88]],['远天空',[789,0,201,48]]])
]
await writeFile(join(out,'appearance.json'),JSON.stringify(result,null,2))
for(const p of result)for(const r of p.crops)console.log(r.label,r.a.p95minus05,r.b.p95minus05,r.a.p50,r.b.p50,r.fractionOver8.toFixed(4))
