"""从已调好的普通走位工程，在未经修改的发行工作台中创建并保存双右掌接触。"""
import json
import time
import win32con,win32gui
from check_window import capture, click, close, film, make, out, seek, start


def number(win,x,y,value):
    click(win,x,y)
    def key(code):
        win32gui.PostMessage(win.window,win32con.WM_KEYDOWN,code,1)
        win32gui.PostMessage(win.window,win32con.WM_KEYUP,code,1)
    key(win32con.VK_HOME)
    for _ in range(5):key(win32con.VK_DELETE)
    for letter in str(value):win32gui.PostMessage(win.window,win32con.WM_CHAR,ord(letter),1)
    time.sleep(.1)


def apply(x,z):
    title='牵引与抵住-手部复拍';doc=make(title,1,x=x,z=z)
    p=json.loads(doc.read_text('utf8'));p['contacts']=[]
    doc.write_text(json.dumps(p,ensure_ascii=False,indent=2),'utf8')
    run,win=start(film,doc,out/'导演录入.log')
    try:
        click(win,95,398);click(win,1221,165);seek(win,18)
        click(win,1120,277);time.sleep(.4)
        click(win,1230,505) # 目标手从左手换为右手。
        number(win,1051,617,8);number(win,1128,617,61);number(win,1205,617,0)
        click(win,1120,654);click(win,942,27)
        # 初次保存需要顺带写入两份全身 GLB，等待普通工作台把本次接触真正写入目标文件。
        for _ in range(240):
            saved=json.loads(doc.read_text('utf-8-sig'))
            if saved.get('contacts'):break
            time.sleep(.25)
        cue=saved['contacts'][0]
        assert (cue['hand'],cue['targetHand'],cue['start'],cue['fadeIn'],cue['hold'],cue['fadeOut'])==('Right','Right',13,8,61,0),cue
        seek(win,62);time.sleep(.3);capture(win,out/'工作台新建接触.png')
    finally:close(run,win)


if __name__=='__main__':
    import sys
    apply(float(sys.argv[1]),float(sys.argv[2]))
