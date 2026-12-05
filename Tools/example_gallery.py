"""用真正的客户端帧制作工程选择卡和动作对照图。运行于项目根目录。"""
from pathlib import Path
import json,shutil
from PIL import Image,ImageDraw,ImageFont,ImageOps
root=Path(__file__).resolve().parents[1]
ex=root/'Assets/StreamingAssets/Examples'
frames=ex/'Previews'
frames.mkdir(exist_ok=True)
rows=[
('HarborLetter','Evidence/DirectorCut/Einar-path.png',None,None),
('PairedCast','Assets/Resources/Cast/Source~/Verification/Hands/HarborScholar-palm.png',None,None),
('WallStudy','Evidence/Modules/WindowStudy.png','Evidence/Modules/WindowStudy.director','窗边的桌子 · 模块布景'),
('AntiqueCamera','Evidence/Art/旧相机.png',None,None),
('PainterPortrait','Evidence/Art/灯下的绘师.png',None,None),
('Tidewatch','Evidence/Stage/Tidewatch.png',None,None),
('RainShelter','Evidence/Stage/RainShelter.png',None,None),
('MotionTiming','Evidence/Motion/蓄力与释放.png','Evidence/Motion/蓄力与释放.director','蓄力与释放 · 动作时间曲线'),
('PropPhysics','Evidence/Physics/碰撞范围.png','Evidence/Physics/落桌与推箱.director','桌边落物与推箱'),
('TwoHands','Assets/Resources/Cast/Source~/Verification/Hands/HarborScholar-exchange.png','Assets/Resources/Cast/Source~/Verification/Hands/HarborScholar.director','伸手与交接'),
('BoardStudy','Evidence/Boards/board-ui.png','Evidence/Boards/两幅分镜.director','两幅分镜与演员脚点')]
for id,still,project,title in rows:
    if project:
        doc=json.loads((root/project).read_text('utf-8-sig'));doc['title']=title
        for board in doc.get('boards',[]):
            source=Path(project).parent/board['image']
            dest=ex/board['image'];dest.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(root/source,dest)
        (ex/(id+'.director')).write_text(json.dumps(doc,ensure_ascii=False,indent=2),'utf8')
    im=Image.open(root/still).convert('RGB')
    # 宽画幅保持全幅；竖幅作品保留头脚，左右留暗边。
    im=ImageOps.contain(im,(360,200),Image.Resampling.LANCZOS)
    card=Image.new('RGB',(360,200),(24,28,33));card.paste(im,((360-im.width)//2,(200-im.height)//2))
    card.save(frames/(id+'.jpg'),quality=89,optimize=True)
font=ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',19)
cases=[('动作匀速','匀速 · 时间线第 16 帧'),('蓄力与释放','蓄力 · 同一帧'),('移动角色-冻结','移动角色 · 冻结快门'),('移动角色-180度','移动角色 · 180° 快门')]
panel=Image.new('RGB',(960,612),(25,29,33));draw=ImageDraw.Draw(panel)
for n,(img,label) in enumerate(cases):
    p=root/'Evidence/Motion'/(img+'.png')
    im=ImageOps.contain(Image.open(p).convert('RGB'),(480,265))
    x=(n%2)*480;y=(n//2)*306
    panel.paste(im,(x+(480-im.width)//2,y+(265-im.height)//2))
    draw.text((x+16,y+270),label,fill=(229,233,235),font=font)
panel.save(root/'Evidence/Motion/时间曲线与快门.png',optimize=True)
