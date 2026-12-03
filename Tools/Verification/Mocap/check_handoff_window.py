"""在隔离的 1280×800 正式客户端上复查交接点。只投递到登记的 HWND，全程不激活窗口。"""
from pathlib import Path
import json, os, sys, time, hashlib
from collections import Counter
import psutil, win32api, win32con, win32gui
from PIL import Image
root=Path(__file__).resolve().parents[3]
sys.path.insert(0,str(root/'Tools/Verification/DialogueScript'))
from verify_player import click, read, digest
from player_window import PlayerWindow

def differences(a,b,path=''):
    if isinstance(a,dict) and isinstance(b,dict):
        return [change for key in sorted(a.keys()|b.keys()) for change in (differences(a[key],b[key],path+'.'+key) if key in a and key in b else [path+'.'+key])]
    if isinstance(a,list) and isinstance(b,list) and len(a)==len(b):
        return [change for i,(x,y) in enumerate(zip(a,b)) for change in differences(x,y,f'{path}[{i}]')]
    return [] if a==b else [path.lstrip('.')]

def main():
    out=Path(sys.argv[1]).resolve()
    record=read(out/'窗口.json');source=Path(record['source']).resolve();proc=psutil.Process(record['pid'])
    exe=Path(proc.exe()).resolve()
    if source.parent.parent!=Path(os.environ['TEMP']).resolve() or exe.parent.parent!=source.parent or str(source) not in proc.cmdline():
        raise RuntimeError('PID 或文件路径与登记的隔离目录不符')
    win=PlayerWindow(proc.pid)
    assert win32gui.GetClientRect(win.window)==(0,0,1280,800)
    report=dict(pid=proc.pid,hwnd=int(win.window),source=source.name,assembly=digest(exe.parent/'DirectorStudio_Data/Managed/Assembly-CSharp.dll'),states={},inputs=[])
    gold=(229,187,126)
    def image(name):
        time.sleep(.27);p=out/(name+'.png');win.capture(p);return p
    def shot(label):return image(label)
    def hit(label,x,y):
        click(win,x,y);report['inputs'].append([label,x,y])
    def save(name,compare=None):
        hit('保存',942,29);time.sleep(.25);doc=read(source);data=doc['handoffs'][0]
        report['states'][name]=dict(sha256=digest(source),point=data['worldPoint'],fixed=data['fixedPoint'],changes=differences(compare,doc) if compare else [])
        return doc
    def marker(p,x,y):
        with Image.open(p) as screen:
            rgb=screen.convert('RGB');square=rgb.crop((x-8,y-8,x+8,y+8));return Counter(square.get_flattened_data()).most_common(1)[0]
    def statePanel(label):
        # 点滚动条轨道，检测屏幕上实际显示的 IK 残差和所有者。再回滚到注册的按钮位置。
        hit('属性滚到底',1261,780);shot(label)
        hit('属性滚回顶部',1261,122)
    def postEsc():
        key=win32con.VK_ESCAPE;scan=win32api.MapVirtualKey(key,0);payload=1|(scan<<16)
        win32gui.PostMessage(win.window,win32con.WM_KEYDOWN,key,payload);time.sleep(.10)
        win32gui.PostMessage(win.window,win32con.WM_KEYUP,key,payload|(3<<30));time.sleep(.25)
    raw=read(source)
    base=save('客户端保存基线',raw)
    normalization=report['states']['客户端保存基线'].pop('changes')
    report['firstSaveNormalizedFieldCount']=len(normalization)
    shot('操作基线')
    try:
        near=(635,390);far=(955,163)
        hit('选择交接位置',1130,606);shot('交接点选模式')
        hit('近点',*near);p=shot('近点实拍')
        nearDoc=save('可达近点',base);changed=differences(base,nearDoc)
        assert changed and all(n.startswith('handoffs[0].worldPoint.') or n=='handoffs[0].fixedPoint' for n in changed),changed
        color,n=marker(p,*near);report['nearMarkerRGB']=color;report['nearMarkerPixelCount']=n
        assert color==gold and n>=24,(color,n)
        statePanel('可达近点误差')
        hit('撤销',668,29);undo=save('撤销近点',base);shot('撤销近点之后')
        assert undo==base,differences(base,undo)
        hit('重做',733,29);redo=save('重做近点',nearDoc);shot('重做近点之后')
        assert redo==nearDoc,differences(nearDoc,redo)
        hit('选择交接位置',1130,606);hit('远点',*far);p=shot('远点实拍');farDoc=save('超出臂长的远点',nearDoc)
        changed=differences(nearDoc,farDoc);assert changed and all(n.startswith('handoffs[0].worldPoint.') for n in changed),changed
        color,n=marker(p,*far);report['farMarkerRGB']=color;report['farMarkerPixelCount']=n
        assert color[0]>240 and color[1]<120 and color[2]<100 and n>=24,(color,n)
        statePanel('超过臂长误差')
        hit('撤销远点',668,29);assert save('恢复可达近点',nearDoc)==nearDoc
        hit('选择交接位置',1130,606);shot('取消前点选模式');postEsc();shot('Esc取消之后')
        hit('取消后再点远处',*far);cancel=save('Esc后点击与保存',nearDoc);assert cancel==nearDoc,differences(cancel,nearDoc)
        report['success']=True
    except Exception as exc:
        report['failure']=str(exc);image('失败时窗口')
        (out/'交接点操作.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),'utf8')
        raise
    report.pop('inputs');report['viewportClicks']={'near':near,'far':far,'frame':63}
    win32gui.PostMessage(win.window,win32con.WM_CLOSE,0,0);report['exitCode']=proc.wait(timeout=30)
    (out/'交接点操作.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),'utf8')
    print(json.dumps(report,ensure_ascii=False))
if __name__=='__main__':main()
