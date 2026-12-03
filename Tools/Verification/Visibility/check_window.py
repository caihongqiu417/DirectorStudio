"""真实道具属性入口。用不同的测量帧与时间线帧，检查作品和摄影机画面均恢复。"""
from pathlib import Path
import argparse,copy,json,shutil,subprocess,sys,tempfile,time
import win32gui,win32con
from PIL import Image
import numpy as np
root=Path(__file__).resolve().parents[3]
sys.path.insert(0,str(root/'Tools/Verification/DialogueScript'))
from verify_player import start,read,digest,click,close

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('player',type=Path);parser.add_argument('inputs',type=Path);parser.add_argument('out',type=Path)
    args=parser.parse_args();out=args.out.resolve();out.mkdir(parents=True,exist_ok=True)
    program=args.player.resolve()
    with tempfile.TemporaryDirectory(prefix='Director-PropVisibility-') as tmp:
        folder=Path(tmp);game=folder/'game'
        shutil.copytree(program.parent,game);data=game/'DirectorStudio_Data'
        current=data/'globalgamemanagers';blob=current.read_bytes()
        assert blob.count(b'Director Studio')==1
        current.write_bytes(blob.replace(b'Director Studio',b'Director VMask7'))
        (data/'app.info').write_text('Director VMask7\n导演片场\n','utf8')
        source=args.inputs.resolve();scene=read(source);moving=scene['props'][1];moving['name']='前景遮挡物'
        moving['motion']=[dict(frame=f,position=dict(moving['position'],x=x),scale=moving['scale'],rotation=moving['rotation'],curve='Linear') for f,x in [(0,.4),(24,3.)]]
        doc=folder/'visibility.director';doc.write_text(json.dumps(scene,ensure_ascii=False,indent=2),'utf8')
        for prop in scene['props']:
            rel=Path('Models')/(prop['asset'][4:]+'.glb')
            (folder/rel).parent.mkdir(exist_ok=True);shutil.copyfile(source.parent/rel,folder/rel)
        run,win=start(game/program.name,doc,out/'操作.log')
        try:
            click(win,941,29);time.sleep(.3);baseline=digest(doc)
            click(win,92,543);time.sleep(.3);win.capture(out/'01-选中要测的铜饰.png')
            time.sleep(.5);win.capture(out/'01b-静止重复采样.png')
            click(win,1131,132);time.sleep(.5);win.capture(out/'02-第0帧部分遮挡.png')
            # 输入框原有 0；具体值按 Ctrl/Backspace 状态以窗口消息更新，避免系统范围键盘输入。
            click(win,1075,486)
            win32gui.PostMessage(win.window,win32con.WM_KEYDOWN,win32con.VK_END,1);win32gui.PostMessage(win.window,win32con.WM_KEYUP,win32con.VK_END,1)
            win32gui.PostMessage(win.window,win32con.WM_KEYDOWN,win32con.VK_BACK,1);win32gui.PostMessage(win.window,win32con.WM_CHAR,8,1);win32gui.PostMessage(win.window,win32con.WM_KEYUP,win32con.VK_BACK,1)
            time.sleep(.1)
            for ch in '24':win32gui.PostMessage(win.window,win32con.WM_CHAR,ord(ch),1);time.sleep(.1)
            click(win,1194,477);time.sleep(.5);win.capture(out/'03-测24帧仍停在第0帧.png')
            click(win,941,29);time.sleep(.3);after=digest(doc)
            assert baseline==after,'测量后保存改变了作品'
            box=(230,125,994,548)
            def viewport(name):
                with Image.open(out/name) as img:return np.asarray(img.convert('RGB').crop(box)).astype(np.int16)
            before=viewport('01-选中要测的铜饰.png')
            still=np.abs(before-viewport('01b-静止重复采样.png')).max(2)
            delta=np.abs(before-viewport('03-测24帧仍停在第0帧.png')).max(2)
            # 普通实时摄影机在静止时也会有末个 8 位色阶的抖动。记录全量差值并限制数量。
            assert delta.max()<=max(1,still.max()) and (delta>0).sum()<100,'指定帧监看改变了当前摄影机画面'
            # 图中暖色表示被挡部分。第 24 帧前景移走，青色应覆盖原来的暖色区域。
            def warm(path):
                from collections import Counter
                with Image.open(path) as img:return sum(n for (r,g,b),n in Counter(img.convert('RGB').crop((1016,239,1249,367)).get_flattened_data()).items() if r>g+27 and r>b+35 and r>150)
            near=warm(out/'02-第0帧部分遮挡.png');far=warm(out/'03-测24帧仍停在第0帧.png')
            assert near>1200 and far<near*.02,(near,far)
            (out/'保存与视口恢复.json').write_text(json.dumps(dict(assembly=digest(data/'Managed/Assembly-CSharp.dll'),documentSHA256Before=baseline,documentSHA256After=after,viewportComparePixels=(box[2]-box[0])*(box[3]-box[1]),viewportDifferentPixels=int((delta>0).sum()),viewportMaxChannel=int(delta.max()),staticRepeatDifferentPixels=int((still>0).sum()),staticRepeatMaxChannel=int(still.max()),currentFrame=0,measuredFrame=24,hudOccludedPixelsAtFrame0=near,hudOccludedPixelsAtFrame24=far),indent=2),'utf8')
            print('GUI PASS',near,far,after,flush=True)
        finally:close(run,win)
if __name__=='__main__':main()
