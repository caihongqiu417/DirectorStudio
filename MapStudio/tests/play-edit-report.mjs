/** Create a self-contained local index of the screenshots and editable worlds.
 * No client-side code or network resources. */
import { readFile, writeFile, access } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import {edits} from './play-edit-cases.mjs'

const root=process.env.EDIT_REPORTS||join(tmpdir(),'Zaojing-dev','reports','play-edit')
const list=JSON.parse(await readFile(join(root,'report.json'),'utf8'))
assert.deepEqual(list.map(c=>c.id),edits.map(c=>c.id))
const drag=JSON.parse(await readFile(join(root,'drag/result.json'),'utf8'))
const h=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const names=['河湾集市','三线野区','采石场','阶梯展厅','试车环线','断栈道','解谜地库','高地勘探区']
const stages=['空工作台','打开工程','俯视画线','铺路预览','对照原版','道路初测','三维圈画','预览抬高后放弃','地形原版','摆柱堵路','只改 X 与 Z','路肩预览','位置原版','光照预览','光照原版','重开试走','步行视角']
let cards=''
for(const [i,c] of list.entries()){
  assert.ok(c.ok&&c.walkable&&c.reopened&&c.detected&&!c.modelRequests.length&&!c.errors.length)
  assert.equal(c.screens.length,stages.length)
  const link=(path,title)=>'<a href="'+c.id+'/'+path+'">'+title+'</a>'
  const files=['route.zaojing','blocked.zaojing','edited.zaojing','reopened.zaojing','04-clear.json','07-blocked.json','10-reopened.json','result.json']
  const captions=['初铺道路','阻塞工程','精修工程','重开另存','初测数据','阻塞数据','复测数据','编辑记录']
  await Promise.all([...files,...c.screens].map(file=>access(join(root,c.id,file))))
  const frame=index=>'<figure>'+link(c.screens[index],'<img loading="lazy" alt="'+stages[index]+'" width="1366" height="840" src="'+c.id+'/'+c.screens[index]+'">')+'<figcaption>'+stages[index]+'</figcaption></figure>'
  cards+='<section id="'+c.id+'"><h2><small>0'+(i+1)+'</small> '+names[i]+'</h2><p>'+h(c.goal)+'</p><div class="metrics">'+
    '<span>原路 <strong>'+c.clear.length.toFixed(2)+' 米</strong></span><span>立柱放上去 <strong>双向中断</strong></span>'+
    '<span>移开重测 <strong>'+c.final.length.toFixed(2)+' 米</strong></span><span>最窄 <strong>'+c.final.minWidth.toFixed(2)+' 米</strong></span>'+
    '<span>相对地面高度 <strong>'+c.originalLift.toFixed(3)+' → 0 米</strong></span></div>'+
    '<div class="gallery">'+[2,9,15].map(frame).join('')+'</div><nav>'+files.map((p,j)=>link(p,captions[j])).join('')+'</nav>'+
    '<details><summary>展开全程 '+stages.length+' 张画面</summary><div class="gallery">'+c.screens.map((_,j)=>frame(j)).join('')+'</div></details></section>'
}
const html='<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'+
  '<title>造境 · 8 组关卡手动精修</title><style>body{margin:0 auto;padding:28px clamp(16px,4vw,64px) 64px;max-width:1500px;color:#e7edeb;background:#111719;font:16px/1.7 system-ui,sans-serif}h1,h2{line-height:1.35;margin:0 0 .5em}h1{font-size:clamp(26px,3vw,44px)}section{padding:28px 0;border-top:1px solid #344647;margin-top:28px}p{margin:.4em 0 1.1em}small,summary{color:#efc077}summary{cursor:pointer;padding-top:14px}nav,.metrics{display:flex;flex-wrap:wrap;gap:6px 14px}a{color:#91d6c6;text-underline-offset:4px}.metrics{color:#b4c4c2}strong{color:#eaf3ef}.gallery{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,350px),1fr));gap:12px;margin:14px 0}figure{margin:0}img{width:100%;height:auto;display:block}figcaption{font-size:14px;color:#c6d1d0;padding:4px 0}</style>'+
  '<main><small>造境　／　手动编辑实测</small><h1>同一条路，在摆放前后都走一次</h1>'+
  '<p>8 个独立关卡从空白工作台打开已有可编辑工程。指令框仅记录本轮目标，操作由浏览器逐项完成，没有提交模型。每次写入都经过预览。点击任一画面可看原图。</p>'+
  '<nav>'+list.map((c,i)=>'<a href="#'+c.id+'">'+names[i]+'</a>').join('')+'<a href="#drag">桥面拖动</a></nav>'+cards+
  '<section id="drag"><h2>把桥上的标柱拖到路旁</h2><p>原位置相对地面高 '+drag.original[1].toFixed(3)+' 米。手动指定 Y='+drag.explicit[1]+' 米时按输入保存。撤销后，第一次拖动放弃，第二次拖动确认，最终相对地面高 '+drag.actual[1]+' 米。</p>'+
  '<nav><a href="drag/explicit.zaojing">指定高度</a><a href="drag/discarded.zaojing">放弃后</a><a href="drag/drag.zaojing">拖动后</a><a href="drag/result.json">拖动记录</a><a href="report.json">八组总记录</a></nav>'+
  '<p>通行结果按所画道路的中心线测量，不代表完整游戏规则。步行视角只做近距离观察，双向全程数据见各组复测记录。</p></section></main></html>'
await writeFile(join(root,'index.html'),html)
console.log(list.length+' projects, '+list.reduce((n,c)=>n+c.screens.length,0)+' frames')
