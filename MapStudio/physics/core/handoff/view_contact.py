"""Same camera pair as review.py. Render the solver result at authored speed."""
from check_contact import read_solution
from inspect_skin import out, load, read_case, skin, transform, np
from review import colors, prop_samples, panel
from compare import samples
import film
from film import Image, ImageDraw, text, INK, DIM, A, B, WARN


def frames(tests,dest,half,radius):
    for test in tests:
        seq,order,active,_,tri = read_case(test)
        index = test["index"]
        audit = load(dest/f"{index}-audit.json")
        points,rgb = prop_samples(tri)
        assert test["fps"]==24
        cameras = [np.array([[-1,0,0],[0,-.8,.6],[0,-.6,-.8]]),
                   np.array([[1,0,0],[0,-.8,.6],[0,.6,.8]])]
        for t,parts,vertices in skin(test,order):
            row = audit["rows"][t]
            hands = []
            for number,i in enumerate(active):
                p = np.concatenate([xyz[ix] for (_,_,ix),xyz in zip(parts[i],vertices[i])])
                hands.append(samples(p.reshape(-1,3),np.arange(p.size//3).reshape(-1,3),colors[number]))
            hands = tuple(np.concatenate(x) for x in zip(*hands))
            im = Image.new("RGB",(1280,720),"#101722")
            d = ImageDraw.Draw(im)
            text(d,(25,20),audit["summary"]["name"]+"  /  局部避让",INK,26,True)
            text(d,(356,27),"同一段手部蒙皮    ·    上排正面，下排反打    ·    每格 5 厘米",DIM,17)
            text(d,(1036,26),f"F {t:02d} / 51    24 fps    1×",B,19,True)
            center = np.array(seq["reference"][t]["position"])+[0,.018,.037]
            rejected = t in audit["summary"]["rejected"]
            columns = [("reference","原动作"),("original","刚体接管"),("corrected",f"限制在 {radius:g} 毫米内" if not rejected else "未解开，保留刚体位置")]
            for column,(key,title) in enumerate(columns):
                x = 26+414*column
                frame = row if key=="corrected" else seq[key][t]
                hand = frame["owner"]
                owner = "未持有" if not hand else ("递出者" if hand==test["cue"]["giver"]["actor"] else "接收者")
                text(d,(x,75),title,WARN if rejected and key=="corrected" else INK,20,True)
                text(d,(x+324,77),owner,DIM if not hand else A if owner=="递出者" else B,18,True)
                prop = transform(points,frame),rgb
                for j,view in enumerate(cameras):
                    im.paste(panel([hands,prop],center,view),(x,110+222*j))
                stats = row[key]
                count = sum(s["pairs"] for s in stats["handToObject"])
                text(d,(x,571),"手与道具相交",DIM,17)
                text(d,(x+128,568),f"{count} 对",WARN if count else INK,21,True)
                if key=="corrected":
                    text(d,(x+226,571),f"修正  {np.linalg.norm(row['offset'])*1000:.2f} 毫米",DIM,17)
                elif key=="original":
                    text(d,(x+226,571),f"偏离原轨  {frame['deltaMm']:.2f} 毫米",DIM,17)
                else:
                    text(d,(x+226,571),f"双手相交  {row['handPairs']} 对",DIM,17)
                a,b = [p["padMm"] for p in stats["palmToGrip"]]
                text(d,(x,611),"掌垫到握点",DIM,17)
                text(d,(x+128,609),f"{a:.2f}",A,19,True)
                text(d,(x+224,609),f"{b:.2f}",B,19,True)
                text(d,(x+324,611),"毫米",DIM,17)
            text(d,(26,672),"橙色递出，绿色接收。只改道具位置。相交对数按四手三角面计算，不能表示穿透深度。",DIM,17)
            if t in (19,20,24,30):
                im.save(dest/f"{index}-F{t}.png")
            if abs(t-test["cue"]["tick"])<=8:
                slow = im.copy()
                draw = ImageDraw.Draw(slow)
                draw.rectangle((1010,10,1279,62),fill="#101722")
                text(draw,(1020,26),f"F {t:02d} / 51    24 fps    0.5×",B,19,True)
                half.append(slow)
            yield im


if __name__=="__main__":
    dest,settings = read_solution()
    film.OUT = dest
    if (dest/"contact-24fps.mp4").exists():
        raise FileExistsError("Choose a new solve directory for a new review")
    tests = load(out/"report.json")["tests"]
    half = []
    film.encode("contact-24fps.mp4",frames(tests,dest,half,settings["radiusMm"]))
    film.encode("contact-half.mp4",(im for im in half for _ in range(2)))
