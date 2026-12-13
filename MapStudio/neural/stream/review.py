"""Build a portable, local-only review page in the run directory."""
from pathlib import Path
import json
import sys

root = Path(sys.argv[1])
read = lambda name: json.loads((root/name).read_text(encoding='utf8'))
scenes = [('林道','garden'),('穿门','house'),('拱廊','arch')]
tabs = []
for name, key in scenes:
    for anchor in [True, False]:
        folder = key+'-key' if anchor else 'house4' if key=='house' else key
        data = read(folder+'/report.json')
        r = data['report']
        image = data['frames'][len(data['frames'])//5]['index']
        names = [('白模','block'),('白模试色','blockTime'),('材质稿','surface'),('材质试色','surfaceTime'),
                 ('材质试色 · 关闭记忆','surfaceStill')]
        if anchor:
            names.append(('材质试色 · 仅首帧初始化','surfaceSeed'))
        rows = []
        for label,k in names:
            s,m = r['scores'][k],r['motion'][k]
            vals = (s['mae'],s['ssimY'],m['warpResidual'],m['reappearedMAE'],r['roundTrip'][k])
            rows.append([label]+[f'{v:.3f}' for v in vals])
        texts = {'garden':'看树干与草地。材质输入保留了树叶轮廓，白模试色会把多种树染成相似的红色。',
                 'house':'看门洞、灯罩和室内地面。材质稿能保留灯，白模试色丢失光源，地面偏红。',
                 'arch':'看铜柱和拱门。换工程后，不给彩色首帧时，普通材质稿的平均颜色误差更小。'}
        note = '彩色首帧参与校色，已从视频和评分排除首帧和同机位末帧。' if anchor else '没有使用彩色参考。'
        tabs.append(dict(name=name+(' · 校色' if anchor else ' · 无参考'),folder=folder,
                         poster=f'{folder}/compare-{image:04d}.png',rows=rows,frames=r['scores']['frames'],
                         fps=6,text=texts[key]+note,count=r['motion']['reappeared']))
for name, folder in [('漫游 · 校色','passage-key'),('漫游 · 只给首帧','passage')]:
    r = read(folder+'/clip.json')['report']
    tabs.append(dict(name=name,folder=folder,poster=folder+'/0120.png',frames=r['frames'],fps=24,
                     text='同一白模视频。第一张是给定的彩色参考，从第二张开始推理。没有逐帧成景，不能按短片分数估计这段的画质。'))
live = read('ui4/edit.json')
cache = read('ui4/surface.json')['stats']
template = """<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>造境 · 时序试色复看</title>
<style>
*{box-sizing:border-box}body{margin:0 auto;padding:34px 4vw 80px;max-width:1560px;background:#101619;color:#edf2ee;font:16px/1.65 "Microsoft YaHei",sans-serif}
h1{font-weight:600;font-size:clamp(28px,3vw,44px);letter-spacing:1px;margin:4px 0 10px}h2{font-weight:500;margin:30px 0 6px}
small,a{color:#89ddce}p{color:#becdce;margin:10px 0 16px}nav{display:flex;flex-wrap:wrap;gap:8px;margin:24px 0 14px}
button{font:inherit;cursor:pointer;border:1px solid #3e5357;border-radius:6px;background:#202d32;padding:6px 14px;color:inherit}
button[aria-pressed=true]{background:#91e3cf;color:#132a2d;border-color:#91e3cf}
video{width:100%;max-height:68vh;display:block;background:#080d0e}#foot{display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap;margin:12px 0}
section{overflow:auto}table{width:100%;white-space:nowrap;text-align:right;border-collapse:collapse;font-variant-numeric:tabular-nums}
td,th{padding:9px 13px;border-bottom:1px solid #354448}td:first-child,th:first-child{text-align:left}
tbody tr:nth-child(4){background:#1c3837;color:#a6f1d9}th{font-size:14px;color:#adbdc2;font-weight:500}
article{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:10px}img{width:100%;display:block}figure{margin:0}figcaption{font-size:14px;padding:7px 0}
</style>
<small>造境　/　神经预览　/　CPU 实测</small>
<h1>转身回来，颜色还一样吗？</h1>
<p>六格短片的中列是神经网络输出。漫游长片左侧为输入，右侧为试色。材质试色保留更多细节，回看时仍会偏色。所有画面只供预览。</p>
<nav></nav><video controls playsinline preload="auto"></video>
<div id="foot"><small id="meta"></small><a id="open">单独播放</a></div>
<p id="note"></p>
<section><table><thead><tr><th>同段对照</th><th>颜色误差 ↓</th><th>亮度相似度 ↑</th><th>相邻变化误差 ↓</th><th>再显露误差 ↓</th><th>回看误差 ↓</th></tr></thead><tbody></tbody></table>
<p id="count"></p></section>
<h2>从空白到换位</h2>
<p>新建拱廊，在独立预览中把铜柱从左边移到右边，再放弃。上排是材质输入，下排是试色。放弃后，两排画面均逐像素恢复。另测了确认、撤销、保存和重开。</p>
<article>FIGURES</article>
<p><a href="ui4/arch.zaojing">可编辑拱廊工程</a>　<a href="ui4/edit.json">编辑实测记录</a>　<a href="ui4/surface.json">缓存画面实测记录</a></p>
<h2>播放速度与现场速度</h2>
<p>视频按采样时间播放。512 × 288 材质稿走本机浏览器往返为 CACHE 帧/秒，连同 SwiftShader 软件绘制拱廊为 LIVE 帧/秒。移动铜柱到第一次试色完成用时 EDIT 秒。当前设备在这个条件下无法流畅交互。</p>
<script>
const clips=RECORDS,nav=document.querySelector('nav'),video=document.querySelector('video')
function select(i){
 const x=clips[i]
 Array.from(nav.children).forEach((btn,j)=>btn.setAttribute('aria-pressed',String(i===j)))
 video.pause();video.poster=x.poster;video.src=x.folder+'/compare.mp4'
 document.querySelector('#open').href=video.src
 document.querySelector('#note').textContent=x.text
 document.querySelector('#meta').textContent=x.fps+' 帧/秒　·　'+x.frames+' 帧　·　原速离线录制'
 document.querySelector('section').hidden=!x.rows
 document.querySelector('tbody').replaceChildren()
 for(const row of x.rows||[]){
  const tr=document.querySelector('tbody').insertRow()
  for(const t of row)tr.insertCell().textContent=t
 }
 document.querySelector('#count').textContent='再显露统计了 '+x.count+' 个像素。误差按 8 位 RGB 计算，亮度相似度采用 SSIM。回看取同一机位往返的颜色变化，扣除成景本身的变化。'
}
clips.forEach((x,i)=>{const b=document.createElement('button');b.textContent=x.name;b.onclick=()=>select(i);nav.append(b)})
select(0)
</script></html>"""
figures = ''.join(f'<figure><figcaption>{title}</figcaption><img src="ui4/{key}-source.png" alt="材质稿"><img src="ui4/{key}-output.png" alt="试色"></figure>'
                  for title,key in [('01　空白','empty'),('02　预览拱廊','candidate'),('03　铜柱换位','moved'),('04　放弃换位','restored')])
html = template.replace('FIGURES',figures).replace('RECORDS',json.dumps(tabs,ensure_ascii=False))
html = html.replace('CACHE',f"{cache['fps']:.2f}").replace('LIVE',f"{live['stats']['fps']:.3f}").replace('EDIT',f"{live['editMs']/1000:.2f}")
(root/'review.html').write_text(html,encoding='utf8')
