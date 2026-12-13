import {start,reports} from './driver.mjs'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {createHash} from 'node:crypto'

// Assemble a contact sheet from unretouched editor captures. The label strip is
// separate from every screen, so no part of the UI is hidden or reconstructed.
const files={}
async function photo(name){
  const bytes=await readFile(join(reports,name))
  files[name]=createHash('sha256').update(bytes).digest('hex')
  return '<img src="data:image/'+(name.endsWith('.png')?'png':'jpeg')+';base64,'+bytes.toString('base64')+'">'
}
const chapter=async (n,label,note,file)=>'<figure>'+await photo(file)+'<figcaption><b>'+n+'</b>'+label+'<small>'+note+'</small></figcaption></figure>'
const story=process.argv[2]??'autumn'
const expanded=story!=='workshop'
const cards=await Promise.all([
  ['从空地图开始','新建工程','01-blank.jpg'],
  ['照着草图画路','手绘路线','03-sketch.jpg'],
  ['说出想铺的路','输入指令','04-command.jpg'],
  ['看过再决定','预览石板路','05-route.jpg'],
  ['搭起房屋','检查布局','06-block.jpg'],
  ['在墙上涂选','试换墙面','08-brush.jpg'],
  ['圈出林地','回到草图','09-loop.jpg'],
  ['种树和林下植物','分层摆放',expanded?'10-understory.jpg':'10-grove.jpg'],
].map(([title,note,file],i)=>chapter(String(i+1).padStart(2,'0'),title,note,story+'/'+file)))
const rows=await Promise.all([
  chapter('09','转到背面','检查后门',story+'/reverse.png'),
  expanded?chapter('10','把油灯放在茶桌上','室内陈设',story+'/room.png'):chapter('10','走出后门','第一人称',story+'/15-walk.jpg'),
  expanded?chapter('11','走出后门','第一人称',story+'/15-walk.jpg'):chapter('11','量一条可走的路','往返试走',story+'/16-traversal.jpg'),
  expanded?chapter('12','量一条可走的路','往返试走',story+'/16-traversal.jpg'):chapter('＋','换到方格地图','独立测试工程','navigation/workbench/square-route.jpg')
])
const html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><style>
*{box-sizing:border-box}body{margin:0;background:#171b1b;color:#f3eee1;font:32px "Microsoft YaHei UI","Microsoft YaHei",sans-serif;width:3840px}
main{padding:84px 112px 66px}header,footer,figcaption{display:flex;align-items:center}
header{border-top:4px solid #e9aa69;padding:42px 0 52px}
header strong{font-size:76px;letter-spacing:9px}header span{margin-left:64px;font-size:42px;color:#dfd6c2;letter-spacing:6px}
header em{margin-left:auto;color:#f0b477;letter-spacing:9px;font:normal 38px "Microsoft YaHei"}
section{display:grid;grid-template-columns:repeat(4,1fr);gap:36px 32px}
figure{margin:0;min-width:0}img{width:100%;height:auto;display:block}figure img{aspect-ratio:16/9;object-fit:contain;background:#101416}
figcaption{padding:20px 0 12px;font-size:38px;font-weight:600;letter-spacing:2px}
b{font:32px Consolas,monospace;letter-spacing:1px;color:#feb76d;margin-right:26px}
small{margin-left:auto;font-size:28px;color:#abaea6;font-weight:400}
article{display:grid;grid-template-columns:1.26fr 1fr;gap:42px;align-items:center;margin:38px 0;padding:46px 0;border-top:2px solid #56564f;border-bottom:2px solid #56564f}
aside{display:grid;grid-template-columns:1fr 1fr;gap:26px 30px}aside figcaption{font-size:34px}
footer{font-size:30px;letter-spacing:1px;color:#bebfb8;justify-content:space-between}footer strong{color:#f8c68c;font-weight:400}
</style><main>
<header><strong>造境</strong><span>山路来信　 /　 从草图到可走的山间驿站</span><em>实机创作记录</em></header>
<section>${cards.join('')}</section>
<article><div>${await photo(story+'/front.png')}</div><aside>${rows.join('')}</aside></article>
<footer><strong>黄昏的山路　 ·　 调整光线，摆好门前的行李</strong><span>${expanded?'从空白到林间驿站　 /　 同一份可继续编辑的地图':'前景、后门与林地来自同一份可编辑工程　 /　 右下为另一份地图'}</span></footer>
</main></html>`
const {page,browser}=await start(3840,2160)
try{
  await page.setContent(html)
  await page.evaluate(()=>Promise.all(Array.from(document.images,img=>img.decode())))
  const size=await page.locator('main').boundingBox()
  const scale=1600/3840
  await page.screenshot({path:join(reports,'从零到成景.png'),fullPage:true})
  await page.setViewportSize({width:1600,height:Math.ceil(size.height*scale)})
  await page.addStyleTag({content:'body{transform:scale('+scale+');transform-origin:top left;overflow:hidden}'})
  await page.screenshot({path:join(reports,'过程预览.jpg'),quality:95})
  await writeFile(join(reports,'process.json'),JSON.stringify({size,files},null,2))
  console.log(size)
}finally{await browser.close()}
