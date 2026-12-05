"""从独立 Windows 工作台平移整条表演：核对保存的工程、单次撤销、空路线和视口点地。"""
import json
import os
from pathlib import Path
import runpy
import shutil
import sys
import tempfile
import time

import numpy as np
from PIL import Image

tool=Path(__file__).resolve().parent;root=tool.parents[2]
out=root/'Evidence/RouteTranslation';out.mkdir(parents=True,exist_ok=True)
api=runpy.run_path(str(tool.parent/'RealPerformanceExample/window.py'))
Desk,start,close,click=[api[name] for name in ('Desk','start','close','click')]


def read(path):return json.loads(path.read_text('utf-8-sig'))

def capture(d,name):
    p=out/(name+'.png');d.win.capture(p)
    with Image.open(p) as img:img.convert('RGB').save(tool/(name+'.jpg'),quality=90)

def vec(p):return np.array([p[k] for k in ('x','y','z')])

def assert_shift(before,after,index,delta):
    # 整个工程逐项对照，只排除正在核对的起点坐标和指定演员每个路点的三项坐标。
    copy=json.loads(json.dumps(after));a=before['actors'][index];b=copy['actors'][index]
    pairs=[(a,b),*zip(a['path'],b['path'])]
    for original,moved in pairs:
        np.testing.assert_allclose(vec(moved['position']),vec(original['position'])+delta,rtol=0,atol=4e-7)
        moved['position']=original['position']
    assert before==copy

def fields(d,x,y,z):
    for axis,v in zip('xyz',[x,y,z]):
        if v:d.input('routeShift'+axis,v)
    d.select('应用整条走位偏移')

def actor_panel(d,a):
    d.hit(a['name']);d.hit('走位')
    if not d.rows('field:routeShiftx'):d.select('平移整条走位')

def save(d,path,before,index):
    expected=d.doc()['actors'][index]['position'];d.hit('保存')
    for _ in range(350):
        stored=read(path)
        if stored['actors'][index]['position']==expected:return stored
        time.sleep(.2)
    raise RuntimeError('工作台尚未保存新的演员位置')

def route_point(keys,frame):
    s=max((k for k in keys if k['frame']<=frame),key=lambda k:k['frame']);e=min((k for k in keys if k['frame']>frame),key=lambda k:k['frame'])
    t=(frame-s['frame'])/(e['frame']-s['frame']);t=t*t*(3-2*t) if e['ease'] else t
    return vec(s['position'])*(1-t)+vec(e['position'])*t

def check(exe,temp):
    examples=root/'Assets/StreamingAssets/Examples';target=temp/'牵引的整条路线.director'
    shutil.copy2(examples/'MotionPartnerRehearsal.director',target)
    motions=temp/'Motions';motions.mkdir()
    for m in read(target)['importedMotions']:
        f=m['asset'][4:]+'.bvh';shutil.copy2(examples/'Motions'/f,motions/f)
    report=out/'窗控.json';os.environ['DIRECTOR_EXAMPLE_WINDOW']=str(report)
    run,win=start(exe,target,out/'平移.log');d=Desk(win,report)
    try:
        before=d.await_doc(lambda v:len(v['actors'])==2);actor=before['actors'][1];assert len(actor['path'])==17
        actor_panel(d,actor);fields(d,.74,0,.04)
        changed=d.await_doc(lambda v:v['actors'][1]['position']!=actor['position']);assert_shift(before,changed,1,np.array([.74,0,.04]))
        capture(d,'一次平移17个路点');d.hit('撤销');d.await_doc(lambda v:v==before)
        d.hit('重做');d.await_doc(lambda v:v==changed);saved=save(d,target,before,1)
        # 非路点帧的视口点击以正在显示的站位为锚点，而不是最早的路点。
        actor_panel(d,changed['actors'][1]);frame=40
        assert not any(k['frame']==frame for k in actor['path'])
        d.select('平移整条走位');click(win,int(292+700*(frame+.5)/82),653)
        d.select('＋ 点选路点');click(win,689,475)
        single=d.await_doc(lambda p:any(k['frame']==frame for k in p['actors'][1]['path']))
        target_floor=vec(next(k for k in single['actors'][1]['path'] if k['frame']==frame)['position'])
        d.hit('撤销');d.await_doc(lambda v:v==changed)
        actor_panel(d,changed['actors'][1]);click(win,int(292+700*(frame+.5)/82),653);d.select('在地面点此帧的新位置')
        click(win,689,475);clicked=d.await_doc(lambda v:v['actors'][1]['position']!=changed['actors'][1]['position'])
        delta=vec(clicked['actors'][1]['position'])-vec(changed['actors'][1]['position']);assert_shift(changed,clicked,1,delta)
        position=route_point(clicked['actors'][1]['path'],frame)
        np.testing.assert_allclose(position[[0,2]],target_floor[[0,2]],rtol=0,atol=1e-5)
        assert abs(delta[1])<1e-6;d.hit('撤销');d.await_doc(lambda v:v==changed)
        save(d,target,before,1)
    finally:close(run,win)
    report=out/'重开窗控.json';os.environ['DIRECTOR_EXAMPLE_WINDOW']=str(report)
    run,win=start(exe,target,out/'重开.log');d=Desk(win,report)
    try:d.await_doc(lambda v:v==changed);capture(d,'重开已移动的路线')
    finally:close(run,win)
    return dict(actor=actor['name'],keys=len(actor['path']),delta=[.74,0,.04],wholeProjectUndo=True,wholeProjectReopen=True,
                clickedAtFrame=frame,clickedPixel=[689,475],singleKeyAtSamePixel=target_floor.tolist(),actualGround=position.tolist())

def empty_cast(exe,temp):
    source=temp/'空片场.director';source.write_text(json.dumps(dict(version=1,title='新的站位',fps=24,duration=48,actors=[],shots=[]),ensure_ascii=False),'utf8')
    report=out/'空工程窗控.json';os.environ['DIRECTOR_EXAMPLE_WINDOW']=str(report)
    run,win=start(exe,source,out/'空工程.log');d=Desk(win,report)
    try:
        d.await_doc(lambda v:v['title']=='新的站位');d.hit('＋ 添加演员');d.hit('Einar  /  片库');before=d.await_doc(lambda v:len(v['actors'])==1)
        a=before['actors'][0];assert a['path']==[];actor_panel(d,a);fields(d,.42,.13,-.18)
        after=d.await_doc(lambda v:v['actors'][0]['position']!=a['position']);assert_shift(before,after,0,np.array([.42,.13,-.18]))
        d.hit('撤销');d.await_doc(lambda v:v==before)
        return dict(keys=0,delta=[.42,.13,-.18],singleUndo=True)
    finally:close(run,win)

def main():
    with tempfile.TemporaryDirectory(prefix='RouteShiftQA-') as folder:
        tmp=Path(folder);exe=api['launch'](tmp);result=dict(paired=check(exe,tmp),empty=empty_cast(exe,tmp))
        (tool/'实际操作.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),'utf8');print(json.dumps(result,ensure_ascii=False))

if __name__=='__main__':main()
