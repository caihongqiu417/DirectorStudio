"""Compare two UI-authored works with their original tree and actor measurements."""
import json
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parents[2]/"Review/VegetationScale"
PAIRS = [
    ("潮岸交锋", "01 海岛", "CommonTree_2", 4.5, 4.5),
    ("新排演", "02 峡谷", "Pine_3", 3., 5.),
]


def read(path):
    return json.loads(path.read_text(encoding="utf8"))


def main():
    results = []
    for old, current, model, low, high in PAIRS:
        first = read(HERE/"Legacy"/(old+".json"))
        second = read(HERE/"Reopened"/(current+".json"))
        assert first["authoredTypes"] == 0 and second["authoredTypes"] == 1
        original, edited = first["trees"], second["trees"]
        assert len(original) == len(edited)
        changed, fixed = [], []
        for before, after in zip(original, edited):
            assert before["prototype"] == after["prototype"] and before["basePoint"] == after["basePoint"]
            assert after["trunkHit"] and abs(after["trunkHeight"]/.72 - after["worldHeight"]) < .001
            assert after["groundError"] < .01
            if after["prototype"] == model:
                assert low-.001 <= after["worldHeight"] <= high+.001
                changed.append((before["worldHeight"],after["worldHeight"]))
            else:
                assert abs(before["worldHeight"]-after["worldHeight"]) < .001
                fixed.append(after["worldHeight"])
        assert changed and fixed
        results.append({
            "map":current,"prototype":model,"editedTrees":len(changed),"untouchedTrees":len(fixed),
            "oldWorldMeters":[min(v[0] for v in changed),max(v[0] for v in changed)],
            "authoredMeters":[low,high],"newWorldMeters":[min(v[1] for v in changed),max(v[1] for v in changed)],
            "trunksHit":len(edited),"maxGroundErrorMeters":max(t["groundError"] for t in edited),
            "actorMeterReference":second["actors"][0]})
    (HERE/"comparison.json").write_text(json.dumps(results,indent=2,ensure_ascii=False),encoding="utf8")
    font=ImageFont.truetype("C:/Windows/Fonts/msyh.ttc",22)
    sheet=Image.new("RGB",(1360,856),(23,32,38))
    draw=ImageDraw.Draw(sheet)
    for row,(key,title) in enumerate((("island","海岛 · Einar"),("canyon","峡谷 · 六人排演"))):
        for col,phase in enumerate(("before","after")):
            shot=Image.open(HERE/"PlayerUI"/(key+"-"+phase+".png")).convert("RGB")
            viewport=shot.crop((430,126,1352,645)).resize((680,383),Image.Resampling.LANCZOS)
            x,y=col*680,row*428
            draw.text((x+15,y+5),title+"  /  "+("原树高" if col==0 else ("阔叶 A  4.50 m" if row==0 else "松树  3–5 m")),font=font,fill=(235,239,235))
            sheet.paste(viewport,(x,y+40))
    sheet.save(HERE/"树高同机位对照.jpg",quality=91)


if __name__=="__main__":
    main()
