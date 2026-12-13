import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {resolve,join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {chromium} from 'playwright-core'
import {zipSync,strToU8,strFromU8,unzipSync} from 'fflate'
import {hash} from './geometry.mjs'
import assert from 'node:assert/strict'

const root=resolve(process.argv[2]),out=join(root,process.argv[3]||'run')
const json=f=>JSON.parse(readFileSync(f,'utf8'))
const manifest=json(join(root,'manifest.json')),audit=json(join(root,'audit.json'))
const review=json(join(out,'review.json')),walk=json(join(out,'walk.json'))
assert.ok(audit.ok&&walk.ok&&review.steps.at(-1).what==='passed'&&!review.errors.length)
const esc=t=>String(t).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const fmt=dims=>dims.map(v=>+v.toFixed(4)).join(' × ')
const pic=name=>'data:image/jpeg;base64,'+readFileSync(join(out,name+'.jpg')).toString('base64')
const wrap=(title,html)=>'<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>'+title+
  '</title><style>body{margin:0;padding:42px;background:#f3f2ed;font:20px/1.55 "Microsoft YaHei",sans-serif;color:#153934}'+
  'h1,h2,p{margin:0 0 12px}article{background:white;padding:17px;border-radius:10px;margin-bottom:16px;overflow-wrap:anywhere}'+
  '.grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px}.pair{display:flex;gap:1%;margin-bottom:10px}'+
  'img{display:block;width:100%}.pair img{width:49.5%}small,a{color:#39736a}small{font-size:17px}code{font-size:15px}'+
  '</style><body>'+html+'</body></html>'
function book(doc,full){
  let html='<h1>造境　/　'+(full?'部件来源与使用说明':'拼装图册')+'</h1>'+
    '<p>每件左图看正面，右图看背面　 ·　 尺寸按宽、高、深排列，单位为米　 ·　 +Y 向上，+Z 朝前</p>'
  if(full)html+='<p>几何为本次项目独立创作，原稿在包内 tools/packs/。'+esc(doc.items[0].redistribution)+
    ' <a href="https://polyhaven.com/license">贴图许可</a>　<a href="https://creativecommons.org/publicdomain/zero/1.0/">CC0 1.0</a></p>'+
    '<p>顶点按米制作，仅平移至水平居中、最低点为零，比例与朝向不变。贴图缩至最长 512 像素，GLB 内嵌底色、法线与 ORM。完整输入文件指纹和坐标见 manifest.json。</p>'
  for(const [key,profile] of Object.entries(doc.profiles)){
    html+='<h2>'+esc(profile.label)+'　/　'+profile.count+' 件　 ·　 '+profile.triangles.toLocaleString('en')+' 个三角形</h2><div class="grid">'
    for(const item of doc.items.filter(i=>i.pack===key)){
      html+='<article id="'+item.key+'"><div class="pair">'+['front','back'].map(s=>'<img src="'+pic('atlas/'+item.key+'-'+s)+'">').join('')+
        '</div><b>'+esc(item.name)+'</b>　'+fmt(item.size)+' m<br><small>'+item.file+'　·　'+item.triangles+' 面</small>'
      if(full){
        html+='<p>'+esc(item.author)+'　'+esc(item.license)+'</p><code>'+esc(item.source)+'<br>GLB SHA-256　'+item.sha256+
          '</code><p>原始尺寸 '+fmt(item.originalSize)+' m<br>平移向量 ['+item.correction.translationM.map(n=>+n.toFixed(5)).join(', ')+'] m</p>'
        if(item.portal)html+='<p>门洞可用宽高 '+fmt(item.portal)+' m</p>'
        for(const texture of item.textures){
          const m=doc.materials[texture]
          assert.ok(new URL(m.source).protocol==='https:'&&m.license==='CC0-1.0')
          html+='<div><a href="'+esc(m.source)+'">'+esc(m.name)+'</a>　'+esc(m.authors.join(' / '))+' · CC0</div>'
        }
      }
      html+='</article>'
    }
    html+='</div>'
  }
  return wrap('造境 · 素材图册',html)
}
const bundle={}
for(const pack of Object.keys(manifest.profiles)){
  const doc=json(join(root,pack+'.json'))
  assert.deepEqual(doc.items,manifest.items.filter(i=>i.pack===pack))
  for(const [id,m] of Object.entries(doc.materials))assert.deepEqual(m,manifest.materials[id])
  const code='tools/packs/'+pack+'.mjs'
  const files={'manifest.json':strToU8(JSON.stringify(doc,null,2)),'sources.html':strToU8(book(doc,true)),
    [code]:readFileSync(new URL('./'+pack+'.mjs',import.meta.url))}
  for(const item of doc.items){
    const row=audit.items.find(a=>a.key===item.key)
    const bytes=readFileSync(join(root,item.file))
    assert.ok(!row.errors.length&&!row.warnings.length&&row.sha256===item.sha256&&hash(bytes)===row.sha256)
    assert.equal(hash(files[code]),item.sourceHash)
    files[item.file]=bytes
  }
  const data=zipSync(files,{level:4})
  const check=unzipSync(data)
  for(const item of doc.items)assert.equal(hash(check[item.file]),item.sha256)
  writeFileSync(join(root,pack+'.zip'),data)
  bundle[pack]={bytes:data.length,sha256:hash(data),items:doc.items.length}
}
writeFileSync(join(root,'release.json'),JSON.stringify(bundle,null,2))
writeFileSync(join(root,'sources.html'),book(manifest,true))
const executablePath=[process.env.ZAOJING_BROWSER,'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p=>p&&existsSync(p))
const browser=await chromium.launch({headless:true,executablePath,args:['--disable-gpu']})
try{
  const page=await browser.newPage({viewport:{width:1920,height:1080}})
  async function output(name,html){
    const path=join(out,name+'.html')
    writeFileSync(path,html)
    await page.goto(pathToFileURL(path).href)
    await page.screenshot({path:join(out,name+'.jpg'),quality:95,fullPage:true})
  }
  await output('atlas',book(manifest,false))
  let html='<h1>造境　/　从空地到两处可进入的空间</h1><p>同一套 36 件分件　 ·　 本机独立工坊视口　 ·　 软件渲染</p>'
  html+='<div class="grid">'+[['empty','01　打开空工程'],['import','02　核对分件尺寸'],['one','03　试放单件，再放弃']].map(([file,label])=>
    '<article><img src="'+file+'.jpg"><b>'+label+'</b></article>').join('')+'</div>'
  for(const [filename,route] of Object.entries(walk.routes)){
    const key=filename.slice(0,-'.zaojing'.length)
    const archive=unzipSync(readFileSync(join(out,filename)),{filter:f=>f.name==='world.json'})
    const world=JSON.parse(strFromU8(archive['world.json']))
    html+='<h2>'+esc(world.title)+'　/　'+world.nodes.length+' 个独立物件　·　入口路线最小净高 '+route.tightest.clearanceM+' m</h2>'+
      '<div class="grid" style="grid-template-columns:2fr 1fr 1fr"><article><img src="'+key+'-front.jpg"></article>'+
      '<article><img src="'+key+'-near.jpg"><img src="'+key+'-rear.jpg"></article>'+
      '<article><img src="'+key+'-frames/42.jpg"><img src="'+key+'-frames/88.jpg"></article></div>'
  }
  await output('process',wrap('造境 · 从空地到成景',html))
}finally{await browser.close()}

// CDP only sends changed frames. Preserve their real presentation intervals.
const times=review.frames
assert.ok(times.length>1&&times.every((n,i)=>!i||n>=times[i-1]))
let list='ffconcat version 1.0\n'
for(let i=0;i<times.length;i++){
  list+='file live/'+i+'.jpg\noption framerate 1000\n'
  if(i+1<times.length)list+='duration '+(times[i+1]-times[i]).toFixed(6)+'\n'
}
writeFileSync(join(out,'wallclock.ffconcat'),list)
execFileSync('ffmpeg',['-loglevel','error','-y','-f','concat','-safe','0','-i','wallclock.ffconcat','-vf','fps=25',
  '-c:v','libx264','-threads','3','-crf','17','-pix_fmt','yuv420p','-movflags','+faststart','edit.mp4'],{cwd:out})
console.log(bundle,'Original operation time (s)',times.at(-1)-times[0])
