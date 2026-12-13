"""Render the unchanged paired camera from the captured triangles on CPU."""
from experiment import HERE,UNITY,local,load,write,folder,sys,command
from metrics import surface,integer,pairs,narrow,np,identity,gap
import struct


def intersection_marks(file,frames):
    marks={}
    with file.open("rb") as f:
        stride=file.stat().st_size//len(frames)
        for item in frames:
            t=item["row"]["tick"]
            if not item["pairs"]:continue
            f.seek(stride*t)
            assert integer(f)==t
            hands=[surface(f)[0] for i in range(4)]
            b=surface(f)[0]
            points=[]
            for a in hands:
                if np.any(a.min((0,1))>b.max((0,1))) or np.any(b.min((0,1))>a.max((0,1))):continue
                for i,j in pairs(a,b,1e-8):
                    _,hit=narrow(a[i],b[j])
                    points.extend(a[i[hit]].mean(1).tolist())
            assert len(points)==item["pairs"]
            marks[t]=points
    return marks


def hand_marks(file,frames,partner):
    marks,distances,materials={},{},{}
    with file.open("rb") as f:
        for item in frames:
            t=item["row"]["tick"]
            assert integer(f)==t
            hands={identity(h):surface(f) for h in item["row"]["hands"]}
            surface(f)
            left,right=(hands[k] for k in partner)
            stat=gap(left,right,.01)
            distances[t]=stat["gapMm"]
            count=sum(item["handPairs"].values())
            assert stat["pairs"]==count
            if not count:continue
            points=[]
            a,b=left[0],right[0]
            material={}
            for i,j in pairs(a,b,1e-8):
                _,hit=narrow(a[i],b[j])
                points.extend(a[i[hit]].mean(1).tolist())
                for u,v in zip(i[hit],j[hit]):
                    name=left[1][u]+" | "+right[1][v]
                    material[name]=material.get(name,0)+1
            assert len(points)==count
            marks[t]=points
            materials[t]=material
    return marks,distances,materials


if __name__=="__main__":
    motion=local(sys.argv[1]);audit=local(sys.argv[2])
    validation=local(load(motion/"source.json")["validation"])
    out=folder("views")
    print(out,flush=True)
    src=(HERE.parent/"player/Raster.cs").read_text("utf8")
    assert src.count("input.ReadSingle();input.ReadSingle();")==1
    (out/"Raster.cs").write_text(src.replace("input.ReadSingle();input.ReadSingle();",""),"utf8")
    dot=UNITY/"NetCoreRuntime/dotnet.exe"
    sdk=next((dot.parent/"shared/Microsoft.NETCore.App").glob("6.*"))
    options=["-nologo","-nostdlib+","-target:exe","-langversion:9","-optimize+","-parallel-","-out:Raster.dll","Raster.cs"]
    options+=['-r:"'+str(sdk/(name+".dll"))+'"' for name in
            ("mscorlib","System.Private.CoreLib","System.Runtime","System.Numerics.Vectors",
             "System.IO","System.Collections","System.Text.Encoding")]
    (out/"render.rsp").write_text("\n".join(options),"utf8")
    command([dot,UNITY/"DotNetSdkRoslyn/csc.dll","-noconfig","@render.rsp"],out,out/"compile.log")
    write(out/"Raster.runtimeconfig.json",dict(runtimeOptions=dict(tfm="net6.0",
          framework=dict(name="Microsoft.NETCore.App",version=sdk.name))))
    withdrawal=sorted(audit.glob("early*.json"))
    write(out/"input.json",dict(motion=motion.name,audit=audit.name,withdraw=bool(withdrawal)))
    for record in withdrawal or [audit/"0.json",audit/"1.json"]:
        analysis=load(record)
        index=record.stem.removeprefix("early")
        base=analysis["before"] if withdrawal else analysis["before"]["frames"]
        if withdrawal:
            partners={pair for frame in base for pair,count in frame["handPairs"].items() if count}
            pair,=partners
        path=out/(index+".center")
        center=[list(row["row"]["position"].values()) for row in base]
        with path.open("xb") as stream:
            for p in center:stream.write(struct.pack("<fff",*p))
        for mode in ("before","after"):
            label=index+"-"+mode
            file=validation/("early"+label+".bin")
            if withdrawal:
                marks,gaps,materials=hand_marks(file,analysis[mode],pair.split("|"))
                write(out/(label+".gaps.json"),gaps)
                write(out/(label+".materials.json"),materials)
            else:
                marks=intersection_marks(file,analysis[mode]["frames"])
            write(out/(label+".markers.json"),marks)
            command([dot,"Raster.dll",path,file,out/(label+".rgb")],out,out/(label+".log"))
            print(label,flush=True)
