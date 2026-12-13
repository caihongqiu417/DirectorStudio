"""Software-rasterize the same two views for every hand and prop variant."""
import json
import os
from pathlib import Path
import struct
import sys
import tempfile
from run import HERE, OUT, UNITY, command, write

source = Path(sys.argv[1]).resolve()
assert source.parent==OUT and source.name.startswith("surface-")
work = Path(tempfile.mkdtemp(prefix="views-", dir=source))
print(work,flush=True)
os.environ.update(TEMP=str(work),TMP=str(work),MAP_DIST=str(work),DOTNET_PROCESSOR_COUNT="1",
                  DOTNET_CLI_HOME=str(work),DOTNET_CLI_TELEMETRY_OPTOUT="1")
dot = UNITY/"NetCoreRuntime/dotnet.exe"
sdk = next((dot.parent/"shared/Microsoft.NETCore.App").glob("6.*"))
options = ["-nologo","-nostdlib+","-target:exe","-langversion:9","-optimize+","-parallel-","-out:Raster.dll"]
options += ['"'+str(HERE/"Raster.cs")+'"']
options += ['-r:"'+str(sdk/(name+".dll"))+'"' for name in
            ("mscorlib","System.Private.CoreLib","System.Runtime","System.Numerics.Vectors",
             "System.IO","System.Collections","System.Text.Encoding")]
(work/"render.rsp").write_text("\n".join(options),"utf8")
command([dot,UNITY/"DotNetSdkRoslyn/csc.dll","-noconfig","@render.rsp"],work,work/"compile.log")
write(work/"Raster.runtimeconfig.json",dict(runtimeOptions=dict(tfm="net6.0",
      framework=dict(name="Microsoft.NETCore.App",version=sdk.name))))
for index in ("0","1"):
    poses=[json.loads((source/(index+"-"+mode+".json")).read_text("utf8")) for mode in ("author","soft")]
    target=work/(index+".center")
    with target.open("xb") as out:
        # Frame all three trials identically, including the original reach
        # which can depart by 17 cm vertically during withdrawal.
        points=[]
        for frames in zip(*(pose["forward"] for pose in poses),strict=True):
            palms=[next(x for x in f["hands"] if (x["actor"],x["hand"])==
                (pose["giver"],pose["giverHand"]))["palm"] for pose,f in zip(poses,frames)]
            points.append([(a+b)*.5 for a,b in zip(*(tuple(p[k] for k in "xyz") for p in palms))])
        for t,p in enumerate(points):
            x,y,z=[.2*a+.6*b+.2*c for a,b,c in zip(points[max(0,t-1)],p,points[min(len(points)-1,t+1)])]
            out.write(struct.pack("<fff",x,y-.018,z+.026))
    for mode in ("author","direct","soft"):
        name=index+"-"+mode
        command([dot,"Raster.dll",target,source/(name+".bin"),work/(name+".rgb")],work,work/(name+".log"))
        print(name,flush=True)
