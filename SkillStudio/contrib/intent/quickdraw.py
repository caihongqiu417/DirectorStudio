"""Fetch a reproducible slice of the CC BY 4.0 Quick, Draw! simplified vectors.
Store only the category, drawing identifier and strokes in the local review set.
"""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import json
import urllib.request
from PIL import Image, ImageDraw

out = Path.home() / "Documents/SkillStudioDev/contrib/intent"
out.mkdir(parents=True, exist_ok=True)
labels = ["sword", "circle", "hammer", "key", "lollipop", "zigzag", "face"]

def fetch(label):
    url = f"https://storage.googleapis.com/quickdraw_dataset/full/simplified/{label}.ndjson"
    request = urllib.request.Request(url, headers={"Range": "bytes=0-524287"})
    with urllib.request.urlopen(request,timeout=25) as stream:
        rows = [json.loads(stream.readline()) for _ in range(96)]
    return [{"id":r["key_id"], "label":label,"strokes":r["drawing"]} for r in rows]

with ThreadPoolExecutor(4) as pool:
    rows = [item for group in pool.map(fetch,labels) for item in group]
(out/"quickdraw.json").write_text(json.dumps(rows,separators=(",",":")),encoding="utf8")
sheet=Image.new("RGB",(720,720),"#f7f1df")
pen=ImageDraw.Draw(sheet)
for row, label in enumerate(["sword","circle","hammer","key","lollipop","face"]):
    group=[item for item in rows if item["label"]==label]
    for col,item in enumerate(group[64:70]):
        for xs,ys in item["strokes"]:
            xy=[(col*120+10+x*.37,row*120+7+y*.37) for x,y in zip(xs,ys)]
            if len(xy)>1:pen.line(xy,fill="#322f32",width=2)
        pen.text((col*120+4,row*120+102),label+" "+str(64+col),fill="#564e49")
sheet.save(out/"human-samples.png")
print(len(rows),out)
