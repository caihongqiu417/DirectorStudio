"""量读本回归三个眼裂内深色虹膜，并生成由正式摄影机实拍裁切的对照。"""
import argparse, json
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont
parser=argparse.ArgumentParser(description=__doc__);parser.add_argument("folder",type=Path);args=parser.parse_args();folder=args.folder
eyes={63:{"Shino":[(137,26),(147,22),(167,24),(166,37),(158,46),(151,46),(142,40)]},
      31:{"Shino":[(263,263),(267,260),(277,261),(277,266),(271,271),(265,268)],"Sakurada":[(510,136),(516,135),(524,137),(524,141),(520,145),(514,143)]}}
def measure(file,poly):
    a=np.asarray(Image.open(file).convert("RGB"));m=Image.new("L",(960,540))
    ImageDraw.Draw(m).polygon(poly,fill=1)
    y,x=np.nonzero((a[:,:,0]<145)&(a[:,:,1]<125)&(a[:,:,2]<140)&(np.asarray(m)>0))
    return dict(pixels=len(x),center=[round(x.mean(),2),round(y.mean(),2)] if len(x) else None)
result={}
for frame,actors in eyes.items():
    for actor,poly in actors.items():
        row={}
        for version in ["before","after"]:
            for variant in ["authored","neutral","target","pitch","smile","left","right"]:
                file=folder/f"{version}-{variant}-{frame}.png"
                if file.is_file():row[version+"-"+variant]=measure(file,poly)
        row["after-pt"]=measure(folder/f"after-pt-{frame}.png",poly)
        assert row["before-authored"]["pixels"]<=2
        assert row["after-authored"]["pixels"]>.55*row["after-neutral"]["pixels"]
        result[f"{frame}f {actor}"]=row
x=result["63f Shino"]
assert abs(x["after-left"]["center"][0]-x["after-right"]["center"][0])>0.8
result["contours"]=eyes
result["measurement"]="960×540 固定原有灯光，BT.709 视频解码为 RGB8。眼裂多边形内 R<145、G<125、B<140，用于本机位前后比较。"
result["source"]="两份 pixiv VRM 0 均为 90° 输入、内转8°、外转12°、向上/向下10°；原版 VRM0 曲线与 FBX 实测数据见相邻 JSON。"
(folder/"眼神回归.json").write_text(json.dumps(result,ensure_ascii=False,indent=2),"utf8")
font=ImageFont.truetype("C:/Windows/Fonts/msyh.ttc",19)
sheet=Image.new("RGB",(850,418),(29,30,34));draw=ImageDraw.Draw(sheet)
for i,(prefix,title) in enumerate([("before-neutral","中性"),("before-authored","旧版注视"),("after-authored","源映射注视"),("after-pt","修复后光追")]):
    x=10+i*210;draw.text((x,7),title,font=font,fill="white")
    for y,fr,box in [(38,63,(120,4,224,70)),(165,31,(244,236,324,288)),(291,31,(484,112,552,152))]:
        img=Image.open(folder/f"{prefix}-{fr}.png").convert("RGB").crop(box)
        sheet.paste(img.resize((200,115),Image.Resampling.LANCZOS),(x,y))
sheet.save(folder/"眼神同帧实拍.jpg",quality=96)
print("交接近景",x if isinstance(x,dict) else result["63f Shino"])
