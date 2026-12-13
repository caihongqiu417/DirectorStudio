"""核对本次复现的实验组。生成一个不依赖服务的本地回放页。"""
from pathlib import Path
from fractions import Fraction
import hashlib
import json
import subprocess
import sys


def digest(file):
    return hashlib.sha256(file.read_bytes()).hexdigest()


def read(file):
    return json.loads(file.read_text('utf-8-sig'))


def check(folder):
    doc, rows = read(folder/'report.json'), read(folder/'frames.json')
    meta = doc['input']
    assert meta['kernelSHA256']==digest(Path(__file__).with_name('history.ts'))
    assert len(rows)==doc['allFrames']['scores']['frames']
    for r in rows:
        assert sum(r['reasons'].values())==meta['width']*meta['height']
        if r['reset']:
            assert r['resetMismatch']==0 and r['reasons']['used']==0
        if 'motion' in r:
            assert r['motion']['acceptedFresh']==r['motion']['changedFresh']==0
    m = doc['selected']
    assert m['fresh']['requiredFresh']>0 and m['fresh']['screenChangedFresh']>0
    assert m['motion']['guarded']['warpResidual']<m['motion']['raw']['warpResidual']
    if 'variant' in meta:
        assert m['resets']=={'0':'first','4':'revision','107':'gap','112':'cut','130':'turn'}
        for i in (82,87,92,97,102):
            assert rows[i]['motion']['edited']>0 and rows[i]['reasons']['used']>0
        assert m['motion']['revealed']>0
    else:
        assert m['motion']['pairs']==47 and m['returnPairs']==24
        assert m['motion']['reappeared']>0
    movie = folder/'compare.mp4'
    result = dict(frames=len(rows),first=rows[0]['index'],fps=meta['fps'],selected=m['scores']['frames'],
                  fresh=m['fresh'],resets=m['resets'],scores={},jsonSHA256=digest(folder/'frames.json'))
    for name in ('raw','guarded','screen'):
        result['scores'][name] = [m['motion'][name]['warpResidual'], m['roundTrip'][name],
            m['motion'][name]['revealedMAE'], m['scores'][name]['ssimY']]
    if movie.exists():
        stream = json.loads(subprocess.check_output(['ffprobe','-v','error','-select_streams','v:0','-count_frames',
            '-show_entries','stream=codec_name,avg_frame_rate,nb_read_frames,duration','-of','json',str(movie)]))['streams'][0]
        assert int(stream['nb_read_frames'])==len(rows)
        assert abs(float(Fraction(stream['avg_frame_rate']))-meta['fps'])<.001
        assert abs(float(stream['duration'])-len(rows)/meta['fps'])<.001
        result.update(movie=stream,mp4SHA256=digest(movie))
    return result


def main(root):
    names = {'return-surface':'材质 · SD-Turbo','case-main':'换色、换位与切镜 · 合成',
             'return-block':'白模 · SD-Turbo','return-network':'白模 · 逐像素网络'}
    if (root/'stream-still').exists():
        names['stream-still']='白模 · 独立单帧模型'
    runs = {name:check(root/name) for name in [*names,'case-mirror','case-large','case-small']}
    assert all('movie' in runs[name] for name in names)
    assert all(runs['case-'+k]['fresh']['requiredFresh']==runs['case-main']['fresh']['requiredFresh']
               for k in ('mirror','large','small'))
    scene = read(root/'scenes'/'audit.json')
    assert digest(Path(scene['input']))==scene['original']
    for f in scene['files']:
        assert digest(root/'scenes'/(f['name']+'.zaojing'))==f['sha256']
    result = dict(tests=len(runs),frames=sum(r['frames'] for r in runs.values()),movies=len(names),runs=runs)
    (root/'verify.json').write_text(json.dumps(result,indent=2,ensure_ascii=False),'utf8')
    panels = []
    for name,title in names.items():
        r = runs[name]
        marks = {82:'换色',97:'换位',107:'缺帧',112:'切到背面',130:'急转'} if name=='case-main' else {
            24:'正面',33:'门框',42:'露出树木',62:'回到门框'}
        buttons = ''.join(f'<button data-time="{(i-r["first"]+.25)/r["fps"]:.5f}">{title} · {i}</button>'
                          for i,title in marks.items())
        tab = ''
        for key,c in [('raw','当帧输出'),('guarded','几何重投影'),('screen','直接叠帧')]:
            tab+=f'<tr><th>{c}</th>'+''.join(f'<td>{v:.3f}</td>' for v in r['scores'][key])+'</tr>'
        panels.append(f"""<section><h2>{title}</h2>
        <video preload="metadata" controls playsinline src="{name}/compare.mp4"></video>
        <nav>{buttons}</nav>
        <p>视频 {r['frames']} 帧 · 每秒 {r['fps']:g} 帧 · 评分 {r['selected']} 帧 · 显露或编辑区误用旧帧
        {r['fresh']['acceptedFresh']} / {r['fresh']['requiredFresh']:,} 像素次</p>
        <table><thead><tr><th>方法</th><th>帧间残差 ↓</th><th>回看误差 ↓</th>
        <th>再显露误差 ↓</th><th>亮度相似度 ↑</th></tr></thead><tbody>{tab}</tbody></table>
        <nav><a href="{name}/compare.mp4">原速视频</a><a href="{name}/frames.json">逐帧记录</a>
        <a href="{name}/report.json">整段报告</a></nav></section>""")
    page = """<!doctype html><html lang="zh-CN"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1"><title>造境 · 镜头回看</title>
    <style>
    body{margin:auto;padding:3vw;max-width:1152px;background:#0d1620;color:#e1eaf1;
    font:16px/1.65 "Microsoft YaHei",sans-serif}h1,h2{font-weight:550;letter-spacing:.03em}
    h2{margin:0 0 16px}section{padding-top:28px;margin-top:32px;border-top:1px solid #415267}
    video{display:block;width:100%;background:#080f14;max-height:78vh}
    a{color:#8fddca}nav{display:flex;gap:16px;flex-wrap:wrap;margin:16px 0;align-items:center}
    button{background:#1a2e3b;border:1px solid #375269;color:#e6f4f7;border-radius:6px;padding:7px 14px;
    font:inherit;cursor:pointer}button:hover{background:#244450}table{width:100%;text-align:right;
    font-variant-numeric:tabular-nums;border-collapse:collapse}th,td{font-weight:400;padding:8px 0;
    border-bottom:1px solid #243748}th:first-child{text-align:left}tbody tr:nth-child(2){color:#92e6cf}
    p{color:#b8cad8} @media(max-width:650px){table{font-size:12px}nav{gap:5px}}</style>
    <main><h1>造境 · 镜头回看</h1>
    <p>先查门框和换位后的旧影。上排从左到右为输入、本帧输出、几何重投影。下排为参考、直接叠帧和历史使用区域。
    绿色位置允许复用。点击下面的帧号可以暂停定位。</p>
    <p>CPU 离线处理已有结果。镜头移动时帧间残差变小，但实景同机位往返的误差增大。
    模型画错门窗时，几何重投影仍可能保留错画的结构。合成片段使用人工噪声，独立计分。</p>
    <a href="verify.json">全部验证记录</a> · <a href="scenes/built.zaojing">可编辑几何工程</a>""" + ''.join(panels) + """
    </main><script>
    for (const s of document.querySelectorAll('section')) {
      const v=s.querySelector('video')
      v.onplay=()=>document.querySelectorAll('video').forEach(o=>{if(o!==v)o.pause()})
      for(const b of s.querySelectorAll('button')) b.onclick=()=>{v.pause(); v.currentTime=Number(b.dataset.time)}
    }
    </script></html>"""
    (root/'index.html').write_text(page,'utf8')
    print(result['tests'],'组通过',result['frames'],'帧',result['movies'],'个视频')


if __name__=='__main__':
    main(Path(sys.argv[1]))
