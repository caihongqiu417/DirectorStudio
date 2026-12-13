"""CPU contact review from the sampled triangle surfaces and measured poses."""
from inspect_skin import out, load, write, read_case, skin, transform, np
from compare import samples
from film import Image, ImageDraw, text, encode, INK, DIM, A, B, WARN

labels = {"reference":"原动作","original":"刚体接管","moved":"道具平移 20 厘米"}
colors = [[247,179,109],[91,226,203],[213,225,253]]


def prop_samples(tri):
    # Flat caps have long fan triangles. Use a denser sampling grid there.
    longest = np.linalg.norm(tri-np.roll(tri,1,axis=1),axis=2).max(1)
    levels = np.ceil(longest/.002).astype(int).clip(1,128)
    points,shading = [],[]
    for n in np.unique(levels):
        a,b,c = np.moveaxis(tri[levels==n],1,0)
        normal = np.cross(b-a,c-a)
        normal /= np.maximum(np.linalg.norm(normal,axis=1,keepdims=True),1e-12)
        light = .50+.5*np.abs(normal@np.array([-.4,.75,-.52]))
        u,v = np.triu_indices(n+1)
        grid = a[:,None]+(b-a)[:,None]*(u/n)[:,None]+(c-a)[:,None]*(1-v/n)[:,None]
        points.append(grid.reshape(-1,3))
        shading.append(np.repeat(light,len(u)))
    return np.vstack(points),(np.concatenate(shading)[:,None]*colors[2]).astype("uint8")


def panel(clouds,center,camera):
    w,h = 400,218
    pixels = np.empty((h,w,3),dtype="uint8")
    pixels[:] = [24,34,49]
    pixels[:,::30] = [32,44,61]
    pixels[::30,:] = [32,44,61]
    depth = np.full((h,w),-np.inf)
    for points,rgb in clouds:
        projected = (points-center)@camera
        coords = np.rint(projected[:,:2]*600+[w/2,h/2]).astype(int)
        keep = np.flatnonzero((coords[:,0]>=0)&(coords[:,1]>=0)&(coords[:,0]<w-1)&(coords[:,1]<h-1))
        order = keep[np.argsort(projected[keep,2])]
        x,y = coords[order].T
        z = projected[order,2]
        for dx,dy in [(0,0),(1,0),(0,1),(1,1)]:
            xp,yp = x+dx,y+dy
            nearer = z>depth[yp,xp]
            pixels[yp[nearer],xp[nearer]] = rgb[order[nearer]]
            depth[yp[nearer],xp[nearer]] = z[nearer]
    return Image.fromarray(pixels)


def summary(take):
    output = dict(name=take["name"],choice="reference",automaticCommit=False)
    for key in labels:
        output[key] = [r["tick"] for r in take["rows"]
                       if any(s["pairs"] for s in r["variants"][key]["handToObject"])]
    output["newCrossingFrames"] = sorted(set(output["original"])-set(output["reference"]))
    output["resolvedFrames"] = sorted(set(output["reference"])-set(output["original"]))
    return output


def frames(tests):
    for test in tests:
        seq,order,active,_,tri = read_case(test)
        index = test["index"]
        audit = load(out/f"{index}-skin.json")
        points,rgb = prop_samples(tri)
        assert test["fps"]==24 and test["variants"]["original"]["hash"]==test["variants"]["undo"]["hash"]
        cameras = [np.array([[-1,0,0],[0,-.8,.6],[0,-.6,-.8]]),
                   np.array([[1,0,0],[0,-.8,.6],[0,.6,.8]])]
        for t,parts,vertices in skin(test,order):
            hands = []
            for number,i in enumerate(active):
                p = np.concatenate([xyz[ix] for (_,_,ix),xyz in zip(parts[i],vertices[i])])
                hands.append(samples(p.reshape(-1,3),np.arange(p.size//3).reshape(-1,3),colors[number]))
            hands = tuple(np.concatenate(x) for x in zip(*hands))
            im = Image.new("RGB",(1280,720),"#101722")
            d = ImageDraw.Draw(im)
            text(d,(25,20),audit["name"]+"  /  双人交接",INK,26,True)
            text(d,(356,27),"掌部蒙皮采样    ·    上排正面，下排反打    ·    每格 5 厘米",DIM,17)
            text(d,(1036,26),f"F {t:02d} / 51    24 fps    1×",B,19,True)
            center = np.array(seq["reference"][t]["position"])+[0,.018,.037]
            for column,(key,title) in enumerate(labels.items()):
                x = 26+414*column
                frame = seq[key][t]
                hand = frame["owner"]
                owner = "未持有" if not hand else ("递出者" if hand==test["cue"]["giver"]["actor"] else "接收者")
                text(d,(x,75),title,INK,21,True)
                text(d,(x+324,77),owner,DIM if not hand else A if owner=="递出者" else B,18,True)
                prop = transform(points,frame),rgb
                for row,view in enumerate(cameras):
                    im.paste(panel([hands,prop],center,view),(x,110+222*row))
                stats = audit["rows"][t]["variants"][key]
                count = sum(s["pairs"] for s in stats["handToObject"])
                text(d,(x,571),"手与道具相交",DIM,17)
                text(d,(x+128,568),f"{count} 对",WARN if count else INK,21,True)
                text(d,(x+226,571),f"位移  {frame['deltaMm']:.2f} 毫米",DIM,17)
                a,b = [p["padMm"] for p in stats["palmToGrip"]]
                text(d,(x,611),"掌垫到握点",DIM,17)
                text(d,(x+128,609),f"{a:.2f}",A,19,True)
                text(d,(x+224,609),f"{b:.2f}",B,19,True)
                text(d,(x+324,611),"毫米",DIM,17)
            text(d,(26,672),"橙色递出，绿色接收。镜头跟随原道具。位移按原轨道计算，三角面相交对数不表示穿透深度。",DIM,17)
            if t in (19,24,30):
                im.save(out/f"{index}-F{t}.png")
            yield im


if __name__=="__main__":
    tests = load(out/"report.json")["tests"]
    if any("reference" not in test["variants"] for test in tests):
        raise ValueError("The three-way video requires a full run.mjs suite")
    summaries = [summary(load(out/(str(t["index"])+"-skin.json"))) for t in tests]
    write("crossings.json",summaries)
    print(summaries,flush=True)
    encode("contact-24fps.mp4",frames(tests))
