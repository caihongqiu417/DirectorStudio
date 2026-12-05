"""生成只含参与者页面及两份中性编号视频的离线试用包。"""
from hashlib import sha256
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


GUIDE=Path(__file__).resolve().parent
ROOT=GUIDE.parents[2]
OUT=ROOT/"Evidence/UserStudy/DirectorStudio-06-User-Study.zip"
MOVIES={"media/q7.mp4":"471d9667b3149183b8e523fb55dc452e00f2a0acc3185700f98c039ee3a881e6",
        "media/k4.mp4":"c6fa021ad877a1982b9adfc4727fde4acab067ca6195ad4d8402ea2f76a34c4e"}
if __name__=="__main__":
    OUT.parent.mkdir(parents=True,exist_ok=True)
    with ZipFile(OUT,"w") as archive:
        for name in ["index.html",*MOVIES]:
            source=GUIDE/name
            # Windows 检出源码时可自动改为 CRLF，离线页面统一用 LF，使参与者下载的包可按哈希重建。
            data=source.read_bytes() if name in MOVIES else source.read_text("utf-8").encode("utf-8")
            if name in MOVIES and sha256(data).hexdigest()!=MOVIES[name]:
                raise ValueError("原速片与发行复拍记录不符 "+name)
            info=ZipInfo(name,date_time=(2026,12,6,0,0,0))
            archive.writestr(info,data,compress_type=ZIP_DEFLATED,compresslevel=6)
    print(OUT,sha256(OUT.read_bytes()).hexdigest())
