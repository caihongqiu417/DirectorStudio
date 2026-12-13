// Generate an offline playlist for the confirmed ensemble shots. No media copies.
import {readFile,writeFile,access,copyFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
if(!process.argv[2])throw Error('node movies.mjs <review02 目录>')
const dir=resolve(process.argv[2])
const {clips}=JSON.parse(await readFile(join(dir,'result.json'),'utf8'))
const data=[
  ['dock','浅滩通行','演员沿 Z 轴移动 75 厘米。原版碰帘 21 帧，修改后没有碰帘。碰物从 4 帧增至 33 帧。',
    '两版都涉水 124 帧。门按铰链转动，水面采用高度场。脚下铺了局部平底，一段道路缺少可画的碰撞形状。',
    [['看挡板与布帘',30],['看后续动作',80]]],
  ['0','递出罗盘','接收者沿 Z 轴移动 20 厘米。原版第 24 帧换手，修改后抓空，罗盘落地。',
    '道具采用实际三角网格。手指按已采样的关节示意，最终蒙皮的穿插和转腕仍需复查。',
    [['换手',24],['松手',26],['抓空',33]]],
  ['1','递出青釉杯','接收者沿 Z 轴移动 20 厘米。原版第 24 帧换手，修改后抓空。留意杯子落地后的翻转。',
    '手掌和指节用简化几何表示。杯子显示原始网格并按材质编号着色，接触使用碰撞形状。',
    [['换手',24],['松手',27],['抓空',33]]]
]
const playlist=[]
for(const [key,title,note,limit,cues] of data){
  const record=clips.find(c=>c.key===key)
  if(!record?.reopened||record.fps!==24||record.count!==(key==='dock'?124:52))throw Error('请检查实测记录 '+key)
  if(Number.isInteger(record.landing))cues.push(['撞地冲量',record.landing])
  cues.push(['收势',record.count-1])
  const project=key+'.confirmed.take.json'
  await access(join(dir,project))
  for(const [view,angle] of [['front','正面'],['reverse','反面']]){
    const src=key+'-'+view+'.mp4'
    await access(join(dir,src))
    playlist.push({key,src,title,angle,project,note,limit,cues,fps:record.fps,count:record.count})
  }
}
for(const path of ['bench-edit.png','bench-linked.png','bench.confirmed.take.json','../../index.html'])await access(join(dir,path))
let template=await readFile(new URL('./movies.html',import.meta.url),'utf8')
if(process.argv[3]&&process.argv[4]){
  const [bench,walk]=process.argv.slice(3)
  await copyFile(join(bench,'bench-front.mp4'),join(dir,'bench-front.mp4'))
  for(const k of ['original','moved'])await copyFile(join(walk,k+'.mp4'),join(dir,'grade-'+k+'.mp4'))
  template=template.replace('</main>',`</main>
<section class="extra">
<div class="row" style="flex-wrap:wrap;gap:18px;margin:16px 0">
<h2>整段动作对照</h2>
<a target="_blank" rel="noopener" href="bench-front.mp4">坐起 · 三种走位 ↗</a>
<a target="_blank" rel="noopener" href="grade-original.mp4">原路贴坡 · 全身与双脚 ↗</a>
<a target="_blank" rel="noopener" href="grade-moved.mp4">换位贴坡 · 全身与双脚 ↗</a>
</div>
<p class="description">坐空时保留演员原动作。贴坡片单独检查骨架和原地形，上方为平底动作，下方按原三角面调整。含水、挡板和布帘的主镜头仍按平底计算。</p>
</section>`)
}
await writeFile(join(dir,'index.html'),template.replace('/*MOVIES*/',()=>JSON.stringify(playlist).replaceAll('<','\\u003c')))
console.log(join(dir,'index.html'))
