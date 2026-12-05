"""经工作台配方、另存、重开和全身排练比对同一条交锋。"""
import argparse
import json
import math
import os
from pathlib import Path
import runpy
import subprocess
import tempfile
from zipfile import ZipFile

import numpy as np
from PIL import Image, ImageDraw, ImageFont

root=Path(__file__).resolve().parents[3]
qa=runpy.run_path(str(root/'Tools/Verification/PoseTiming/verify.py'))
out=root/'Evidence/CombatStyleReview'
cue_index=0
font=ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',18)
def read(path):
    return json.loads(path.read_text('utf-8-sig'))

def compare_view(view,variant):
    labels={'shot':'原摄影轨','body':'全身原速 · 关闭特效'}
    a,b=(out/mode/view for mode in ['practical',variant])
    left,right=(read(p/'body.json') for p in [a,b])
    assert (left['start'],left['end'],left['fps'])==(right['start'],right['end'],right['fps'])
    def position(v):return np.array([v[k] for k in 'xyz'])
    def angle(q,w):return math.degrees(2*math.acos(min(1,abs(sum(q[k]*w[k] for k in 'xyzw')))))
    def metrics(rows):
        return {'kind':rows['kind'],'impact':rows['impact'],'actor':rows['other'],'point':rows['contact'],
                'cameraTravelM':max(np.linalg.norm(position(row['camera'])-position(rows['samples'][0]['camera'])) for row in rows['samples']),
                'cameraTurnDeg':max(angle(row['cameraRotation'],rows['samples'][0]['cameraRotation']) for row in rows['samples'])}
    result={'practical':metrics(left),'storm':metrics(right),'maxPalmMM':0.,'maxChestDeg':0.}
    visible={phase:[0,0] for phase in ['charge','flight','impact']}
    data=read(out/(variant+'.director'))['combatCues'][cue_index];launch=data['launch']
    title=('调整打点-' if variant=='storm-timed' else '')+labels[view]
    video=out/(title+'.mp4')
    args=['ffmpeg','-hide_banner','-loglevel','error','-y','-framerate',str(left['fps']),'-f','rawvideo',
          '-pix_fmt','rgb24','-s','1280x396','-i','pipe:0','-an','-c:v','libx264','-preset','fast','-crf','16','-pix_fmt','yuv420p','-movflags','+faststart',str(video)]
    with subprocess.Popen(args,stdin=subprocess.PIPE) as movie:
        for ls,rs in zip(left['samples'],right['samples']):
            f=ls['frame'];assert f==rs['frame']
            palm=np.linalg.norm(position(ls['attackerPalm'])-position(rs['attackerPalm']))*1000
            result['maxPalmMM']=max(result['maxPalmMM'],palm)
            result['maxChestDeg']=max(result['maxChestDeg'],angle(ls['chest'],rs['chest']))
            with Image.open(a/(f'{f:04}.png')) as i, Image.open(b/(f'{f:04}.png')) as j:
                if view=='shot' and launch-7<=f<=right['impact']+8:
                    phase='charge' if f<launch else 'flight' if f<right['impact'] else 'impact'
                    # 本工程使用堇紫调色。只在排练常规机位数紫色像素，作为效果是否真正画出的单场回归。
                    for n,img in enumerate([i,j]):
                        rgb=np.asarray(img).astype(np.int16)
                        purple=np.count_nonzero((rgb[:,:,2]-rgb[:,:,0]>28)&(rgb[:,:,2]-rgb[:,:,1]>28))
                        visible[phase][n]=max(visible[phase][n],int(purple))
                sheet=Image.new('RGB',(1280,396),(24,24,27));sheet.paste(i,(0,0));sheet.paste(j,(640,0))
            text=ImageDraw.Draw(sheet)
            for x,label in [(12,'近身武戏'),(652,'幻想技能 · 霆闪')]:
                text.text((x,365),f'{label}    {labels[view]}    F{f}    24 fps',font=font,fill=(242,243,244))
            movie.stdin.write(sheet.tobytes())
            if f in [launch+8,left['impact']-4,left['impact']+3]:
                sheet.save(out/(title+f'-{f}.png'))
        movie.stdin.close()
        if movie.wait()!=0:raise RuntimeError('ffmpeg 未写成连续对照')
    if view=='shot':
        result['purplePixels640x360']=visible
        # 此机位中发起手有时被躯干遮住，记录蓄力颜色；用飞行与命中的画面检查可见性。
        sampled=['flight','impact'] if right['impact']-launch>=3 else ['impact']
        if right['kind']=='Miss':sampled.remove('impact')
        assert all(visible[part][1]>visible[part][0]+12 for part in sampled),visible
    return result

def main():
    global out,cue_index
    parser=argparse.ArgumentParser()
    parser.add_argument('--package',type=Path,default=root/'Evidence/CombatStage/踏面版/潮台.directorpack')
    parser.add_argument('--cue',type=int,choices=[0,1],default=1,help='0 复查远程，1 复查近身格挡')
    parser.add_argument('--only-correction',action='store_true',help='基于已经验过的实感与原雷暴工程补一次打点、重开复演')
    parser.add_argument('--check-existing',action='store_true',help='只核对已从客户端保存的两份工程与逐帧记录')
    options=parser.parse_args()
    cue_index=options.cue
    if cue_index==1:out=root/'Evidence/CombatStyleReviewClose'
    out.mkdir(exist_ok=True)
    modes=['practical','storm']+(['storm-timed'] if cue_index==1 else [])
    if not options.check_existing:
        with ZipFile(options.package) as pack:pack.extractall(out)
        with tempfile.TemporaryDirectory(prefix='DirectorStyleReview-') as tmp:
            player=qa['private_player'](root/'Build/Windows/DirectorStudio.exe',Path(tmp),
                Path('D:/ProgramFiles/Unity6.2/Editor/Data'),Path(__file__).with_name('CombatStyleProbe.cs'))
            for mode in (['storm-timed'] if options.only_correction else modes):
                for view in ['edit','shot','body']:
                    base={'practical':'project','storm':'practical','storm-timed':'storm'}[mode]
                    doc=out/((base if view=='edit' else mode)+'.director')
                    env=dict(os.environ,DIRECTOR_STYLE_TEST=str(out),DIRECTOR_CUE_STYLE=mode,DIRECTOR_CUE_VIEW=view,DIRECTOR_CUE_INDEX=str(cue_index))
                    qa['command'](player,[doc],out/(mode+'-'+view+'.log'),env)
    for mode in modes:
        for view in ['edit','shot','body']:
            log=(out/(mode+'-'+view+'.log')).read_text('utf-8-sig',errors='replace')
            assert 'abnormal mesh bounds' not in log and 'Exception:' not in log,(mode,view)
    a,b=(read(out/(m+'.director')) for m in ['practical','storm'])
    other=lambda cues:[c for i,c in enumerate(cues) if i!=cue_index]
    assert other(a['combatCues'])==other(b['combatCues'])
    ac,bc=a['combatCues'][cue_index],b['combatCues'][cue_index]
    keys=['attacker','defender','sourceJoint','targetJoint','guardJoint','start','launch','impact','recover','sourceClip','reactionClip','aimOffset','projectile']
    assert all(ac[k]==bc[k] for k in keys)
    unchanged=lambda d:{k:v for k,v in d.items() if k!='combatCues'}
    assert unchanged(a)==unchanged(b)
    # 新版重开旧作品可能写入新增字段；原片已经保存的每个值仍应逐项相同。
    def preserves(original,saved):
        if isinstance(original,dict):return all(k in saved and preserves(v,saved[k]) for k,v in original.items())
        if isinstance(original,list):return len(original)==len(saved) and all(preserves(v,w) for v,w in zip(original,saved))
        return original==saved
    source=read(out/'project.director')
    assert preserves(unchanged(source),unchanged(a))
    assert preserves(other(source['combatCues']),other(a['combatCues']))
    assert not ac['effects']['trail'] and not ac['effects']['impact']
    assert bc['effects']['trail'] and bc['effects']['impact'] and bc['effects']['charge']
    report={'styleFields':[k for k in ac if ac[k]!=bc[k]],'shot':compare_view('shot','storm'),'body':compare_view('body','storm')}
    if cue_index==1:
        corrected=read(out/'storm-timed.director')
        # 只移动一枚曲线点，复原该点以后整份工程与刚落空的版本逐项相同。
        authored=corrected['combatCues'][cue_index]['attackTiming']['timing'][0]
        original=bc['attackTiming']['timing'][0]
        report['timingPoint']={'from':original['time'],'to':authored['time'],'source':authored['source']}
        authored['time']=original['time']
        assert preserves(b,corrected)
        report['corrected']={v:compare_view(v,'storm-timed') for v in ('shot','body')}
        assert report['shot']['storm']['kind']=='Miss'
        assert report['corrected']['shot']['storm']['kind']=='Block'
        assert report['corrected']['body']['storm']['cameraTravelM']<.002
    (out/'复演.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),'utf-8')
    print(json.dumps(report,ensure_ascii=False,indent=2))
    assert report['shot']['maxPalmMM']>1 or report['shot']['maxChestDeg']>.25
    for variant in ['practical','storm']:
        assert report['body'][variant]['cameraTravelM']<.002
        assert report['body'][variant]['cameraTurnDeg']<.15

if __name__=='__main__':main()
