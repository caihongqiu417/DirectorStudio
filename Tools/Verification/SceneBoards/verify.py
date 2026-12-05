"""在私有 Windows Player 中将两张图与三句对白排成新场，并重开保存的作品。"""
import json
import os
from pathlib import Path
import runpy
import shutil
import tempfile
import uuid

tool=Path(__file__).resolve().parent
root=tool.parents[2]
out=root/"Evidence/SceneBoards"
out.mkdir(parents=True,exist_ok=True)
def fixture(work,probe):
    lib=runpy.run_path(str(tool.parent/"PoseTiming/verify.py"))
    exe=lib["private_player"](root/"Build/Windows/DirectorStudio.exe",work,Path("D:/ProgramFiles/Unity6.2/Editor/Data"),probe)
    data=exe.parent/"DirectorStudio_Data"
    metadata=data/"globalgamemanagers"
    company=("BoardQA"+uuid.uuid4().hex[:8]).encode("ascii")
    content=metadata.read_bytes()
    assert content.count(b"Director Studio")==1 and len(company)==15
    metadata.write_bytes(content.replace(b"Director Studio",company))
    (data/"app.info").write_text(company.decode()+"\n导演片场\n","utf8")

    examples=root/"Assets/StreamingAssets/Examples"
    doc=json.loads((examples/"BoardStudy.director").read_text("utf-8-sig"))
    doc["dialogue"]=[dict(id="prior-dialogue",actor=doc["actors"][1]["id"],text="导演原有对白",start=48,length=26,audio="")]
    original=work/"导演原片.director"
    original.write_text(json.dumps(doc,ensure_ascii=False),"utf8")
    png=work/"PNG"
    png.mkdir()
    for index,board in enumerate(doc["boards"]):
        media=Path(board["image"])
        (work/media.parent).mkdir(exist_ok=True)
        shutil.copyfile(examples/media,work/media)
        shutil.copyfile(examples/media,png/f"0{index+1}.png")
    return exe,original,lib


if __name__=="__main__":
    with tempfile.TemporaryDirectory(prefix="DirectorBoardQA-") as temporary:
        work=Path(temporary)
        exe,original,lib=fixture(work,tool/"SceneBoardProbe.cs")
        lib["command"](exe,[original],out/"Player.log",dict(os.environ,DIRECTOR_BOARD_QA=str(work)))
        assert (work/"PASS.txt").exists()
        for filename in ("PASS.txt","反打.png"):
            shutil.copyfile(work/filename,out/filename)
        print((work/"PASS.txt").read_text("utf-8-sig"))
