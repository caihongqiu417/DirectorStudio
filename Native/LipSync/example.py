"""从 DirectorStudio 根目录运行。两段人声来自 Shtooka Project，署名随工程、WAV 与版权文件交付。"""
import hashlib,json,math,pathlib,subprocess,tempfile,uuid,wave
root=pathlib.Path(__file__).resolve().parents[2];evidence=root/'Evidence/LipSync/发行示例'
base=json.loads((root/'Evidence/LipSync/演示/普通话对白.director').read_text(encoding='utf-8-sig'))
out=root/'Assets/StreamingAssets/Examples';(out/'Media').mkdir(exist_ok=True);base['title']='临别 · 普通话口型校对';base['duration']=84;base['dialogue']=[]
base['importedCast']=[]  # 示例只用内置 Sakurada；原测试场的其他四位演员并未出镜。
sources=[('Zh-xièxie.ogg','MandarinThanks','谢谢。',7,'https://commons.wikimedia.org/wiki/File:Zh-xi%C3%A8xie.ogg'),
         ('Zh-zàijiàn.ogg','MandarinGoodbye','再见。',44,'https://commons.wikimedia.org/wiki/File:Zh-z%C3%A0iji%C3%A0n.ogg')]
record=[]
for raw,key,words,start,url in sources:
    src=evidence/'来源'/raw;uri=f'Media/{key}.wav';dest=out/uri
    subprocess.run(['ffmpeg','-y','-loglevel','error','-i',str(src),'-map_metadata','-1','-ac','1','-ar','24000','-c:a','pcm_s16le','-metadata','artist=Wei Gao, Vion Nicolas / Shtooka Project','-metadata','copyright=Copyright 2006 Wei Gao, Vion Nicolas; CC BY 2.0 France','-metadata',f'comment={url} ; https://creativecommons.org/licenses/by/2.0/fr/ ; converted to PCM WAV, 24 kHz mono',str(dest)],check=True)
    with tempfile.TemporaryDirectory() as tmp:
        timing=pathlib.Path(tmp)/'times.json'
        subprocess.run([str(root/'Assets/StreamingAssets/LipSync/rhubarb.exe'),'-q','--threads','2','-r','phonetic','-f','json','-o',str(timing),str(dest)],check=True)
        values=json.loads(timing.read_text(encoding='utf-8'))['mouthCues']
    segs=[dict(id=uuid.uuid5(uuid.NAMESPACE_DNS,f'{key}/{i}').hex,shape=s['value'],start=s['start'],end=s['end'],weight=1) for i,s in enumerate(values)]
    with wave.open(str(dest),'rb') as w:n=w.getnframes();rate=w.getframerate()
    base['dialogue'].append(dict(id=key,actor='v',text=words,audio=uri,start=start,length=math.ceil(n/rate*24),lips=dict(source='Rhubarb 1.14 · phonetic',audio=uri,enabled=True,segments=segs),
        audioCredit=f'{raw} · © 2006 Wei Gao、Vion Nicolas / The Shtooka Project。朗读 Wei Gao，北京普通话。CC BY 2.0 France。已转为 24 kHz 单声道 PCM WAV。\n{url}\nhttps://creativecommons.org/licenses/by/2.0/fr/'))
    record.append(dict(original=raw,source=url,sha256=hashlib.sha256(src.read_bytes()).hexdigest(),wav=uri,wavSHA256=hashlib.sha256(dest.read_bytes()).hexdigest(),sampleRate=rate,audioFrames=n,visemes=len(segs)))
(out/'MandarinLipStudy.director').write_text(json.dumps(base,ensure_ascii=False,indent=2),encoding='utf-8')
(evidence/'audio.json').write_text(json.dumps(record,ensure_ascii=False,indent=2),encoding='utf-8')
print([(r['original'],r['visemes'],r['audioFrames']) for r in record])
