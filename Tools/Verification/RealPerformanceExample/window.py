"""包装私有 Player，读取 IMGUI 的绘制坐标，所有编辑从普通 Windows 窗口输入。"""
import json,os,runpy,shutil,subprocess,sys,tempfile,time,uuid
from pathlib import Path
from PIL import Image
import win32api,win32gui,win32con

tool=Path(__file__).resolve().parent
root=tool.parents[2]
out=root/"Evidence/RealPerformanceExample"
out.mkdir(exist_ok=True,parents=True)
lib=runpy.run_path(str(tool.parent/"PoseTiming/verify.py"))
sys.path.insert(0,str(tool.parent/"DialogueScript"))
from verify_player import start,close,click,text_input

def launch(temp):
    unity=Path("D:/ProgramFiles/Unity6.2/Editor/Data")
    exe=lib["private_player"](root/"Build/Windows/DirectorStudio.exe",temp,unity,tool/"ExampleWindowProbe.cs")
    data=exe.parent/"DirectorStudio_Data"
    rsp=temp/"timing.rsp";r=rsp.read_text("utf8")
    for name,needle,repl in [
        ("DirectorWorkbench","=> m_Skin.Hit(r,text,selected,primary,tip);","{ExampleWindowProbe.Seen(r,text);return m_Skin.Hit(r,text,selected,primary,tip);}"),
        ("DirectorWorkbench.Inspector","string before=S(k,value);","ExampleWindowProbe.Seen(new Rect(r.x,r.y+17,r.width,r.height-17),\"field:\"+k);string before=S(k,value);")
    ]:
        source = next((root / "Assets/Runtime").rglob(f"{name}.cs"))
        rel = source.relative_to(root).as_posix()
        content = source.read_text("utf-8-sig")
        assert content.count(needle) == 1
        modified=temp/(name+".cs");content=content.replace(needle,repl)
        if name=="DirectorWorkbench":
            content=content.replace('GUI.Label(r,s??"",style??m_Skin.Label);','ExampleWindowProbe.Seen(r,"label:"+s);GUI.Label(r,s??"",style??m_Skin.Label);')
        modified.write_text(content,"utf8")
        r=r.replace('"'+rel+'"','"'+modified.as_posix()+'"')
    rsp.write_text(r,"utf8")
    subprocess.run([str(unity/"NetCoreRuntime/dotnet.exe"),str(unity/"DotNetSdkRoslyn/csc.dll"),"@"+str(rsp)],cwd=root,check=True,stdout=subprocess.DEVNULL)
    company=("PerfWin"+uuid.uuid4().hex[:8]).encode();f=data/"globalgamemanagers";f.write_bytes(f.read_bytes().replace(b"Director Studio",company))
    (data/"app.info").write_text(company.decode()+"\n导演片场\n","utf8")
    for folder in ["Casting","Examples/Motions","Examples/Previews"]:
        shutil.copytree(root/"Assets/StreamingAssets"/folder,data/"StreamingAssets"/folder,dirs_exist_ok=True)
    for f in (root/"Assets/StreamingAssets/Examples").glob("*.director"):shutil.copyfile(f,data/"StreamingAssets/Examples"/f.name)
    return exe

def read(f):
    for _ in range(200):
        try:return json.loads(f.read_text("utf-8-sig"))
        except (FileNotFoundError,PermissionError,json.JSONDecodeError):time.sleep(.04)
    raise RuntimeError(str(f))
class Desk:
    def __init__(self,win,report):self.win=win;self.report=report
    def boxes(self):return read(self.report)["items"]
    def rows(self,label):return [i for i in self.boxes() if i["label"]==label]
    def hit(self,label,which=0):
        for _ in range(65):
            rows=self.rows(label)
            if rows:break
            time.sleep(.25)
        assert rows,(label,[(i["label"],round(i["y"])) for i in self.boxes()][:65])
        box=rows[which];click(self.win,round(box["x"]),round(box["y"]));return box
    def scroll(self,steps):
        pt=win32gui.ClientToScreen(self.win.window,(1100,400));pos=win32api.MAKELONG(*pt)
        for _ in range(abs(steps)):
            d=120 if steps<0 else -120
            win32gui.PostMessage(self.win.window,win32con.WM_MOUSEWHEEL,win32api.MAKELONG(0,d&65535),pos);time.sleep(.15)
    def capture(self,name):
        f=out/(name+".png");self.win.capture(f)
        with Image.open(f) as im:im.convert("RGB").save(out/(name+".jpg"),quality=94)
    def select(self,label):
        for _ in range(25):
            rows=self.rows(label)
            if not rows:time.sleep(.1);continue
            y=rows[0]["y"]
            if 125<=y<=760:return self.hit(label)
            self.scroll(1 if y>760 else -1)
        raise RuntimeError((label,self.rows(label)))
    def arrow_after(self,label):
        c=self.rows(label)
        if c:return self.hit(label)
        raise RuntimeError(label)
    def input(self,key,value):
        self.select("field:"+key)
        # Unity 的 TextEditor 在三击后选中整行。Home + Shift/End 也可在数字框中使用。
        for code in (win32con.VK_HOME,):
            win32gui.PostMessage(self.win.window,win32con.WM_KEYDOWN,code,1);win32gui.PostMessage(self.win.window,win32con.WM_KEYUP,code,1)
        for _ in range(25):
            win32gui.PostMessage(self.win.window,win32con.WM_KEYDOWN,win32con.VK_DELETE,1);win32gui.PostMessage(self.win.window,win32con.WM_KEYUP,win32con.VK_DELETE,1)
        text_input(self.win,[str(value)])
    def doc(self):return read(Path(str(self.report)+".project"))
    def await_doc(self,predicate):
        for _ in range(250):
            d=self.doc()
            if predicate(d):return d
            time.sleep(.3)
        raise ValueError("No expected workbench result")

def stage(d,work,take='拉扯 · 牵引与抵住',capture_name='双人同期编排'):
    d.hit("＋ 镜头")
    d.hit("片场")
    for model in ["Einar","Sintel"]:
        d.hit("＋ 添加演员");d.capture("选角对话框");print("选取",model,d.rows(model+"  /  片库"),flush=True);d.hit(model+"  /  片库")
        d.await_doc(lambda doc:len(doc["actors"])>=(1 if model=="Einar" else 2))
    cast=d.doc()["actors"];d.hit(cast[0]["name"]);d.hit("表演")
    d.select("双人同期动捕")
    for _ in range(8):
        for tick in range(100):
            available=d.rows("label:双人表演")
            if available:break
            time.sleep(.1)
        title=available[0]
        arrows=[i for i in d.rows("›") if i["y"]>title["y"]-2]
        arrow=min(arrows,key=lambda i:i["y"])
        choices=[i["label"] for i in d.boxes() if i["label"].startswith("label:") and abs(i["y"]-arrow["y"])<3]
        if 'label:'+take in choices:break
        if arrow["y"]>755:d.scroll(1);continue
        print("双人表演",choices,flush=True)
        click(d.win,round(arrow["x"]),round(arrow["y"]))
        for tick in range(50):
            if all(not d.rows(label) for label in choices):break
            time.sleep(.1)
    assert d.rows('label:'+take),[(i["label"],round(i["y"])) for i in d.boxes() if 980<i["x"]]
    d.select("在当前帧给两人排入表演")
    d.await_doc(lambda p:all(len(a.get("actions",[]))==1 for a in p["actors"]))
    d.hit("保存");time.sleep(.55);d.capture(capture_name)
    return cast

def template(source,destination):
    saved=json.loads(source.read_text('utf-8-sig'))
    cast=root/'Assets/StreamingAssets/Casting'
    installed={json.loads(f.read_text('utf-8-sig'))['asset']:f.parent.name for f in cast.glob('*/*.json')}
    # 工作台保存的演员哈希在模板中改用安装名。再次开场会从这同一份片库还原完整骨架和材质配置。
    for actor in saved['actors']:
        actor['asset']='casting:'+installed[actor['asset']]
    saved['importedCast']=[]
    destination.write_text(json.dumps(saved,ensure_ascii=False,indent=2)+'\n','utf8')

def main():
    if len(sys.argv)==4 and sys.argv[1]=='--template':
        template(Path(sys.argv[2]),Path(sys.argv[3]));return
    with tempfile.TemporaryDirectory(prefix="DirectorPerformanceSample-") as folder:
        temp=Path(folder);exe=launch(temp);source=temp/"牵引与抵住.director"
        source.write_text(json.dumps(dict(version=1,title="牵引与抵住 · 双人同期动捕",fps=24,duration=48,actors=[],shots=[],
            stage=dict(set="Studio",weather="Clear",hour=14)),ensure_ascii=False),"utf8")
        report=out/"window.json";os.environ["DIRECTOR_EXAMPLE_WINDOW"]=str(report)
        run,win=start(exe,source,out/"实拍.log");d=Desk(win,report)
        try:
            stage(d,temp)
            snap=json.loads(source.read_text("utf-8-sig"))
            assert len(snap["actors"])==2 and len(snap["shots"])>=1 and len(snap["importedMotions"])==2
            shutil.copy2(source,out/"普通工作台保存.director")
        except Exception:
            d.capture("异常时窗口")
            print([(a["label"],int(a["x"]),int(a["y"])) for a in d.boxes() if a["y"]<850][-120:]);raise
        finally:close(run,win)
if __name__=="__main__":main()
