"""对同一导演工程的两次实际 Player 采样，量世界位移和跨帧速度变化。"""
import json
import argparse
import math
from pathlib import Path
import subprocess
from PIL import Image, ImageDraw, ImageFont

root=Path(__file__).resolve().parents[3]
out=root/'Evidence/CombatBlend'
def xyz(row):return tuple(row[k] for k in 'xyz')
def diff(a,b):return tuple(x-y for x,y in zip(a,b))
def mag(v):return math.sqrt(sum(n*n for n in v))
def joint_stats(rows,start,end,joints):
    steps=[];changes=[]
    for frame in range(start,end+1):
        for j in joints:
            prev,cur,prior=(xyz(rows[f]['joint'][j]) for f in [frame-1,frame,frame-2])
            step=diff(cur,prev)
            steps.append(mag(step)*100)
            changes.append(mag(diff(step,diff(prev,prior)))*100)
    return dict(peakStepCM=max(steps),peakStepChangeCM=max(changes),rmsStepCM=math.sqrt(sum(s*s for s in steps)/len(steps)))

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--after',default='blended')
    current=parser.parse_args().after
    report={}
    for version,folder in [('baseline','baseline'),('blended',current)]:
        data=json.loads((out/folder/'poses.json').read_text('utf-8-sig'))
        row=dict(results=data['results'],moved=data['moved'],reverseMM=data['reverseMM'],actors={})
        for actor in ['Einar','Sintel']:
            poses=[r for r in data['poses'] if r['actor']==actor]
            actorResult={}
            for cut in [48,81]:
                actorResult[str(cut)]={
                    'cut':joint_stats(poses,cut,cut,[2,3]),
                    'wrists':joint_stats(poses,cut-5,cut+6,[2,3]),
                    'ankles':joint_stats(poses,cut-5,cut+6,[4,5]),
                    'pelvis':joint_stats(poses,cut-5,cut+6,[0])}
            row['actors'][actor]=actorResult
        report[version]=row
    evidence=dict(fps=24,frames=126,window='交界前5帧至后6帧；位移量为世界厘米，倒拖误差为毫米',routeShiftZMetres=.10,**report)
    (out/'接缝对照.json').write_text(json.dumps(evidence,ensure_ascii=False,indent=2),'utf-8')
    assert report['blended']['reverseMM']<.05
    for actor in ['Einar','Sintel']:
        for cut in ['48','81']:
            a=report['baseline']['actors'][actor][cut];b=report['blended']['actors'][actor][cut]
            print(actor,cut,'腕部全窗最大位移 cm',a['wrists']['peakStepCM'],b['wrists']['peakStepCM'],
                  '逐帧位移向量最大变化 cm',a['wrists']['peakStepChangeCM'],b['wrists']['peakStepChangeCM'])
            assert b['wrists']['peakStepChangeCM']<a['wrists']['peakStepChangeCM']
    for version in report:print(version,report[version]['results'],report[version]['moved'])
    assert any('Block' in item for item in report['blended']['results'])
    assert report['blended']['results']!=report['blended']['moved']
    movie('连续攻防-原速对照',[('baseline','调整前'),(current,'调整后')])
    movie('侧移十厘米-原速对照',[(current+'/original','原走位'),(current+'/moved','侧移十厘米')],
          [report['blended']['results'],report['blended']['moved']])

def movie(name,variants,events=None):
    cues=json.loads((out/'连续攻防.director').read_text('utf-8-sig'))['combatCues']
    words={'Block':'格挡','Miss':'擦过','Hit':'命中','Environment':'场景接触'}
    font=ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',18)
    video=out/(name+'.mp4')
    args=['ffmpeg','-hide_banner','-loglevel','error','-y','-framerate','24','-f','rawvideo','-pix_fmt','rgb24',
          '-s','1280x396','-i','pipe:0','-an','-c:v','libx264','-preset','fast','-crf','16','-pix_fmt','yuv420p','-movflags','+faststart',str(video)]
    with subprocess.Popen(args,stdin=subprocess.PIPE) as movie:
        for frame in range(126):
            sheet=Image.new('RGB',(1280,396),(25,25,28));label=ImageDraw.Draw(sheet)
            for i,(version,caption) in enumerate(variants):
                with Image.open(out/version/f'{frame:04}.png') as photo:sheet.paste(photo,(i*640,0))
                stage=''
                if events:
                    for cue,event in zip(cues,events[i]):
                        if cue['start']<=frame<=cue['recover']:
                            action,kind,impact=event.split('/')
                            phase=f'{words[kind]} · 第 {impact} 帧' if frame>=int(impact) else '出手中'
                            stage=f'    {action} / {phase}'
                label.text((i*640+12,365),f'{caption}    第 {frame} 帧    24 fps{stage}',font=font,fill=(242,243,244))
            movie.stdin.write(sheet.tobytes())
            if frame==48 and name=='连续攻防-原速对照':sheet.save(out/'交接帧.png')
        movie.stdin.close()
        if movie.wait()!=0:raise RuntimeError('连续视频导出失败')

if __name__=='__main__':main()
