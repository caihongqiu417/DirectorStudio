"""从便携包解压启动，检查场次继承、成片帧数与声音以及参考素材。"""
import argparse, hashlib, json, math, shutil, struct, subprocess, sys, tempfile, wave, zipfile
from pathlib import Path

import numpy as np
from PIL import Image

root=Path(__file__).resolve().parents[1]

args=argparse.ArgumentParser()
args.add_argument('archive',type=Path)
a=args.parse_args()
base=root/'Evidence'/'Portable'/a.archive.stem
base.mkdir(parents=True,exist_ok=True)
proof=Path(tempfile.mkdtemp(prefix='check-',dir=base))
with tempfile.TemporaryDirectory(prefix='DirectorPackage-') as session:
    folder=Path(session)
    with zipfile.ZipFile(a.archive) as contents:contents.extractall(folder)
    exe=folder/'DirectorStudio.exe'
    examples=folder/'DirectorStudio_Data'/'StreamingAssets'/'Examples'
    ps=json.loads((examples/'HarborLetter.director').read_text('utf8'))
    reference=ps['look']['reference']
    assert hashlib.sha256((examples/reference).read_bytes()).hexdigest()==Path(reference).stem
    assert len(json.loads(ps['look']['workflowJson']))==4
    def photo(doc,n,frame=0,film=False):
        p=proof/(n+'.director');p.write_text(json.dumps(doc,ensure_ascii=False),'utf8')
        target=proof/(n+('.mp4' if film else '.png'))
        # 每次重开新的 Player。工程只靠随同复制的素材和它自身的数据恢复。
        log=proof/(n+'.log')
        cmd=[str(exe),'-batchmode','-force-d3d11','-logFile',str(log),
             '--trace-movie' if film else '--trace-still',str(p),str(target),
             '--frame',str(frame),'--width','320','--samples','4','--bounces','4']
        proc=subprocess.run(cmd,cwd=folder,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        if proc.returncode!=0 or not target.is_file():raise RuntimeError(log.read_text('utf8',errors='replace')[-1200:])
        if film:return target
        return np.asarray(Image.open(target).convert('RGB')).astype('float32')
    shutil.copytree(examples/'LookMedia',proof/'LookMedia',dirs_exist_ok=True)
    warm=json.loads((root/'Evidence/Looks/全片变暖.director').read_text('utf8'))['look']
    base=ps['look']
    ps['shots'][1].update(beginsScene=True,overrideSceneLook=True,sceneLook=warm)
    after=photo(ps,'场次继承',95)
    ps['shots'][2].update(overrideLook=True,look=base)
    override=photo(ps,'场内单镜',95)
    ps['shots'][1]['overrideSceneLook']=False
    ps['shots'][2]['overrideLook']=False
    original=photo(ps,'重新打开',95)
    ps['look']=warm
    samewarm=photo(ps,'全片暖调',95)
    errs=dict(继承所在场=float(np.abs(after-samewarm).mean()),单镜局部覆盖=float(np.abs(override-original).mean()),
              两种风格差=float(np.abs(after-override).mean()))
    if max(errs['继承所在场'],errs['单镜局部覆盖'])>.03 or errs['两种风格差']<.5:raise RuntimeError(errs)
    # 三机位在第 0、4、8 帧切换，实际录入独立音轨，验证渲染和跨切点求值。
    ps['duration']=12;ps['fps']=24
    for i,s in enumerate(ps['shots']):
        s['start']=4*i;s['keys']=s['keys'][:1];s['keys'][0]['frame']=s['start']
    ps['shots'][1].update(beginsScene=True,overrideSceneLook=True,sceneLook=base)
    media=proof/'Media';media.mkdir(exist_ok=True)
    samples=(.16*np.sin(2*math.pi*330*np.arange(24000)/48000)*32767).astype('<i2')
    with wave.open(str(media/'music.wav'),'wb') as wav:wav.setparams((1,2,48000,len(samples),'NONE',''));wav.writeframes(samples.tobytes())
    ps['dialogue']=[dict(id='声',actor='a',start=0,length=12,text='潮水到了。',audio='Media/music.wav')]
    movie=photo(ps,'便携包三镜导出',film=True)
    ffprobe=subprocess.check_output(['ffprobe','-v','error','-show_streams','-of','json',str(movie)])
    info=json.loads(ffprobe);video=next(s for s in info['streams'] if s['codec_type']=='video')
    sound=next(s for s in info['streams'] if s['codec_type']=='audio')
    assert int(video['nb_frames'])==12 and video['codec_name']=='h264' and sound['codec_name']=='aac'
    raw=subprocess.check_output(['ffmpeg','-v','error','-i',str(movie),'-f','s16le','-ac','1','-ar','48000','-'])
    amplitude=float(np.sqrt(np.square(np.frombuffer(raw,dtype='<i2').astype(float)).mean()))
    assert amplitude>200
    assert '潮水到了' in movie.with_suffix('.srt').read_text('utf-8-sig')
    result=dict(风格差异_8位RGB平均绝对误差=errs,画面帧数=int(video['nb_frames']),声音RMS=amplitude,
                编码=[video['codec_name'],sound['codec_name']],实际运行位置='刚解压的便携包',
                参考图SHA256=Path(reference).stem)
    (proof/'验证.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),'utf8')
    print(proof/'验证.json',json.dumps(result,ensure_ascii=False))
