"""在独立 1280×800 Windows D3D11 Player 窗口排视线；只向本次测试的 HWND 发输入。

python Tools/Verification/Gaze/player_direction.py setup <Player.exe> <新的证据目录>
python Tools/Verification/Gaze/player_direction.py <click|field|save|snap|reopen|close> <证据目录> [参数]
"""
import os
import shutil
import sys
import tempfile
import uuid
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "Mocap"))
from player_import import PlayerWindow, click, close, company, digest, field, launch, picker, read, write


def vector(x, y, z):
    return dict(x=x, y=y, z=z)


def setup(exe, out):
    out.mkdir(parents=True, exist_ok=False)
    tmp = Path(tempfile.mkdtemp(prefix="DirectorGaze10-"))
    copy = tmp / "Player"
    shutil.copytree(exe.parent, copy)
    data = copy / "DirectorStudio_Data"
    private = "DirGaze" + os.urandom(4).hex()
    company(data, "Director Studio", private)

    # 演员、道具、机位及其 id 每次重建；验收起始工程没有任何预排视线。
    actors = [dict(id=uuid.uuid4().hex, name=name, asset=asset, position=vector(x, 0, 0))
              for name, asset, x in (("倾听者", "Shino", .53), ("来客", "Sakurada", -.53))]
    scale = vector(.56, .56, .56)
    motion = [dict(frame=f, position=vector(x, .78, .2), scale=scale, rotation=vector(0, yaw, 0))
              for f, x, yaw in ((0, .09, 12), (40, -.12, 43))]
    prop = dict(id=uuid.uuid4().hex, name="转动的木箱", asset="Crate", scale=scale,
                position=motion[0]["position"], motion=motion)
    shots = [dict(id=uuid.uuid4().hex, name=name, start=f, keys=[
        dict(frame=f, position=vector(x, 1.5, 2.9), aim=vector(0, 1.12, 0),
             focal=34, focus=2.87, aperture=8)])
        for f, name, x in ((0, "两人", 0), (48, "侧机位", .45))]
    doc = dict(version=1, title="排一段双人视线", duration=72, fps=24, canvasWidth=1280, canvasHeight=720,
               actors=actors, shots=shots, props=[prop], stage=dict(set="Studio", weather="Clear", intensity=1, hour=12))
    source = tmp / "作品" / "两人一箱.director"
    source.parent.mkdir()
    write(source, doc)
    state = dict(exe=str(copy / exe.name), tmp=str(tmp), company=private, source=str(source),
                 assembly=digest(data / "Managed/Assembly-CSharp.dll"))
    launch(state, source, "作者")
    write(out / "session.json", state)
    window = PlayerWindow(state["pid"])
    click(window, 97, 359)
    click(window, 1182, 166)
    window.capture(out / "表情页.png")


def reopen(state, out):
    close(state)
    data = Path(state["exe"]).parent / "DirectorStudio_Data"
    new_company = "DirGaze" + os.urandom(4).hex()
    company(data, state["company"], new_company)
    state["company"] = new_company
    launch(state, state["source"], "接收端")
    write(out / "session.json", state)
    window = PlayerWindow(state["pid"])
    click(window, 97, 359)
    click(window, 1182, 166)
    window.capture(out / "独立重开.png")


if __name__ == "__main__":
    action = sys.argv[1]
    if action == "setup":
        setup(Path(sys.argv[2]).resolve(), Path(sys.argv[3]).resolve())
        sys.exit()
    out = Path(sys.argv[2]).resolve()
    state = read(out / "session.json")
    window = PlayerWindow(state["pid"])
    args = sys.argv[3:]
    if action == "click":
        for i in range(0, len(args), 2):
            click(window, int(args[i]), int(args[i + 1]))
    elif action == "field":
        field(window, int(args[0]), int(args[1]), args[2], args[3])
    elif action == "snap":
        window.capture(out / (args[0] + ".png"))
    elif action == "save":
        click(window, 943, 29)
        write(out / (args[0] + ".json"), read(state["source"]))
    elif action == "as":
        dest = out / (args[0] + ".director")
        click(window, 1016, 29)
        picker(state["pid"], dest)
    elif action == "reopen":
        reopen(state, out)
    elif action == "close":
        close(state)
