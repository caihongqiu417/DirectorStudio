"""Build local review media after evaluation. All images are measured frames."""
from score import picture, jobs, Path, sys, np, cv, json, TITLES
from PIL import Image, ImageDraw, ImageFont
import subprocess, os
from urllib.parse import quote

FONT=os.getenv('REVIEW_FONT','C:/Windows/Fonts/msyh.ttc')
labels = {'block':'白模输入','oldKey':'旧版白模 ＋ 首帧','net':'几何网络 · 无彩色首帧',
          'surface':'已知工程材质稿','surfaceKey':'旧版材质 ＋ 首帧',
          'asset':'新材质版 · 已知贴图 ＋ 首帧','clean':'新白模版 ＋ 首帧',
          'beauty':'原版成景 · 评分用','single':'旧版 · 单帧','mask':'首帧直接取色权重 · 白色为 100%',
          'direct':'只重投首帧','colour':'只校色','white':'仅白模，无几何','noDepth':'去深度',
          'noNormal':'去法线','noId':'去编号','old':'旧版无首帧','hq':'增加程序颗粒'}
tiles=['block','oldKey','net','clean','asset','beauty']
focus={'house':[34,36,46,61],'garden':[3,7,12],'arch':[3,7,12],'reverse':[3,9,16]}
hints={'house':'第 34 帧的两扇亮窗没有首帧像素可用。第 36 帧靠左的暗窗被白模版误点亮，材质版保留了原来的灯色。',
       'garden':'观察叶片和地面。新材质版能分开叶色，白模版仍把部分绿色叶子画红。草丛细节仍少。',
       'arch':'观察铜柱移出后的拱门和天空。无参考时颜色偏暗，有参考时未见过的云层较平。',
       'reverse':'从另一座房子的背面进门。白模版看不到砖纹，材质版沿用工程里的砖墙贴图。'}


def sheet(f,tags,title):
    w,h=512,288
    img=Image.new('RGB',(3*w+32,50+336*(len(tags)//3)),(14,23,34))
    draw=ImageDraw.Draw(img)
    draw.text((12,8),title,(246,240,224),font=ImageFont.truetype(FONT,22))
    for j,k in enumerate(tags):
        x=8+(j%3)*(w+8)
        y=48+(j//3)*336
        c=(137,231,213) if k in ('asset','clean') else (198,214,235)
        draw.text((x+3,y),labels[k],c,font=ImageFont.truetype(FONT,19))
        a=f[k]
        img.paste(Image.fromarray(a).convert('RGB'),(x,y+34))
    return img


def encode(path,items,fps):
    p=None
    try:
        for image in items:
            if p is None:
                p=subprocess.Popen(['ffmpeg','-nostdin','-v','error','-n','-f','rawvideo','-pix_fmt','rgb24',
                    '-s',f'{image.width}x{image.height}','-framerate',str(fps),'-i','-','-an','-c:v','libx264',
                    '-threads','2','-preset','veryfast','-crf','15','-pix_fmt','yuv420p','-movflags','+faststart',
                    str(path)],stdin=subprocess.PIPE)
            p.stdin.write(image.tobytes())
    finally:
        if p:
            p.stdin.close()
            if p.wait():
                raise RuntimeError(path)
    inspect=json.loads(subprocess.check_output(['ffprobe','-v','error','-select_streams','v:0','-show_entries',
        'stream=width,height,nb_frames,avg_frame_rate,duration','-of','json',str(path)]))['streams'][0]
    assert inspect['avg_frame_rate']==f'{fps}/1'
    return inspect


def run(review,shots,base,root):
    root.mkdir()
    html = ['''<!DOCTYPE html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>造境 · 窗灯与回看</title>
<style>body{font:16px/1.65 system-ui;background:#0e1722;color:#d4e0eb;margin:2em auto;max-width:1568px;width:95%}
h1,h2{color:#fff6e3;margin-bottom:0} a,th{color:#89e7d5}video,img{display:block;width:100%;margin:1em auto}
section{margin:3em 0;border-top:1px solid #455568}button{color:#0e1722;border:0;background:#afdbc8;padding:.5em 1em;margin-right:.6em;border-radius:4px;cursor:pointer}
td,th{text-align:right;padding:.32em .9em;border-bottom:1px solid #354253}td:first-child,th:first-child{text-align:left}
table{border-collapse:collapse;white-space:nowrap}div{overflow:auto}summary{cursor:pointer;color:#b0ccf2}</style>
<h1>窗灯与回看 · 四段同机位实测</h1>
<p>每秒 6 帧，按采集速度播放。画面由 CPU 离线计算。每格 512 × 288，首张彩色图仅提供一次。其余成景逐帧留作评分。首张与回到首张机位的末张不计分。</p>
<p>白模版从明暗、法线、深度和对象编号估色。材质版每帧额外读取工程材质稿，保留原有窗灯和贴图。两版都使用首帧校色和可见面重投影。无首帧一格只展示几何网络。</p>
<a href="../scores.csv">全部数据</a>　<a href="../shots/test-built.zaojing">背面穿行工程</a>　''']
    html.append('　'.join(f'<a href="#{k}">{v}</a>' for k,v in TITLES.items()))
    project = Path(os.path.relpath(shots/'test-built.zaojing',root)).as_posix()
    html[0] = html[0].replace('../shots/test-built.zaojing',quote(project))
    runs={}
    for name,(src,start,end) in jobs(review,shots).items():
        out=root/name
        out.mkdir()
        report=json.loads((base/'final'/name/'scores.json').read_text('utf8'))
        times=[t['time'] for t in json.loads((src/'sequence.json').read_text('utf-8-sig'))['track'][start:end]]
        fps=round(1/np.median(np.diff(times)))
        assert np.allclose(np.diff(times),1/fps)
        title=TITLES[name]
        def frames():
            for i in range(start,end):
                f=picture(src,base,name,i)
                tag='已给首帧' if i==start else '回到首帧机位' if i==end-1 else '离线对照'
                caption=f'{title}     /     第 {i:03} 帧      {tag}      ·      {fps} 帧/秒      ·      首帧直接取色权重均值 {f["mask"].mean()/255:.1%}'
                pair=sheet(f,tiles,caption)
                if i in focus[name]:
                    pair.save(out/f'{i}.png')
                    sheet(f,['surface','surfaceKey','asset','net','mask','beauty'],caption).save(out/f'{i}-source.png')
                yield pair
        probe=encode(out/'compare.mp4',frames(),fps)
        assert int(probe['nb_frames'])==end-start
        runs[name]=dict(movie=True,probe=probe,fps=fps,frames=end-start)
        print(name,probe,flush=True)
        html.append(f'<section id="{name}"><h2>{title}</h2><p>{hints[name]}</p><video controls preload="metadata" poster="{name}/{focus[name][0]}.png" src="{name}/compare.mp4"></video>')
        html.append('<button onclick="let v=this.previousElementSibling;v.currentTime=0;v.playbackRate=1;v.play()">原速重看</button>')
        for i in focus[name]:
            html.append(f'<button data-time="{(i-start+.25)/fps}" onclick="let v=this.parentElement.querySelector(\'video\');v.pause();v.currentTime=+this.dataset.time">第 {i} 帧</button>')
        html.append(f'<a href="{name}/compare.mp4">视频文件</a>　<a href="../final/{name}/scores.json">逐帧数据</a>')
        html.append('<p>放大同一帧，播放时保持同步。下方放大图取自上方视频，清晰度以原始像素为限。</p>')
        html.append('<div class="pick">'+''.join(f'<button data-slot="{i}">{labels[k]}</button>' for i,k in enumerate(tiles))+
                    '<button data-slot="-1">收起</button></div><canvas width="512" height="288" hidden></canvas>')
        html.append('<p>误差越低越好，相似度越高越好。近景按相机前方 10 米以内的有效几何统计。</p><div><table><tr><th>输入与处理</th><th>平均误差</th><th>近景误差</th><th>相似度</th><th>帧间误差</th><th>再显露误差</th><th>回看误差</th></tr>')
        for k in ['oldKey','net','clean','surface','surfaceKey','asset']:
            row=report['score'][k]
            html.append('<tr><td>'+labels[k]+'</td>'+''.join(f'<td>{row[t]:.3f}</td>' for t in
                ('mae','nearMAE','ssim','warpResidual','reappearedMAE','returnError'))+'</tr>')
        html.append('</table></div><details><summary>查看材质稿、旧结果与首帧取色范围</summary>')
        html.extend(f'<img loading="lazy" alt="第 {i} 帧来源对照" src="{name}/{i}-source.png">' for i in focus[name])
        html.append('</details></section>')
    html.append('''<style>.pick{display:flex;gap:5px;flex-wrap:wrap}.pick button{margin:0}.pick [aria-pressed=true]{background:#ffd688}
canvas{width:100%;max-width:1024px;margin:1em auto}canvas:not([hidden]){display:block}</style>
<script>
for(const s of document.querySelectorAll('section')){
  const v=s.querySelector('video'),c=s.querySelector('canvas'),ctx=c.getContext('2d')
  let slot=-1,request
  function paint(){
    if(slot>=0 && v.readyState>=2)ctx.drawImage(v,8+520*(slot%3),82+336*Math.floor(slot/3),512,288,0,0,512,288)
  }
  function tick(){
    paint()
    if(!v.paused && slot>=0)request=requestAnimationFrame(tick)
  }
  function start(){
    cancelAnimationFrame(request)
    tick()
  }
  for(const event of ['seeked','loadeddata','pause'])v.addEventListener(event,paint)
  v.addEventListener('play',start)
  for(const b of s.querySelectorAll('[data-slot]'))b.onclick=()=>{
    slot=+b.dataset.slot
    c.hidden=slot<0
    for(const t of s.querySelectorAll('[data-slot]'))t.setAttribute('aria-pressed',t===b)
    if(slot>=0 && v.readyState<2)v.preload='auto'
    start()
  }
}
</script>''')
    (root/'index.html').write_text(''.join(html)+'</html>','utf8')
    (root/'verify.json').write_text(json.dumps(dict(movies=len(runs),runs=runs),indent=2),'utf8')


if __name__=='__main__':
    run(*map(Path,sys.argv[1:]))
