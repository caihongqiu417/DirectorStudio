"""从 Windows 窗口拖道具给一名演员，再点接收者，检查取消和按一次撤销。"""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import time

root=Path(__file__).resolve().parents[3]
sys.path.insert(0,str(root/"Tools/Verification/DialogueScript"))
from verify_player import start,close,click,read

out=root/"Evidence/HandoffAuthor"
out.mkdir(exist_ok=True,parents=True)
with tempfile.TemporaryDirectory(prefix="DirectorGiftWindow-") as tmp:
    source=Path(tmp)/"scene.director"
    scene=read(root/"Assets/StreamingAssets/Examples/TwoHands.director")
    scene["contacts"],scene["handoffs"]=[],[]
    scene["props"]=[v for v in scene["props"] if v["id"]=="parcel"]
    source.write_text(json.dumps(scene,ensure_ascii=False),"utf-8")
    run,win=start(Path(sys.argv[1]).resolve(),source,out/"窗口拖放.log")
    try:
        def open_draft():
            subprocess.run([sys.executable,str(root/"Tools/Verification/Wrist/window.py"),str(run.pid),
                            "drag","92","651","93","399"],check=True)
            click(win,229,310)
            time.sleep(.5)
        open_draft();win.capture(out/"从层级拖给演员.png")
        click(win,1105,652);click(win,940,29)
        assert not read(source)["handoffs"],"取消后出现交接"
        open_draft();click(win,970,651);click(win,940,29)
        added=read(source);cue,=added["handoffs"]
        assert cue["giver"]=="giver" and cue["receiver"]=="receiver" and cue["prop"]=="parcel"
        click(win,666,29);click(win,940,29);assert not read(source)["handoffs"]
        click(win,730,29);click(win,940,29);assert read(source)==added
        print("HANDOFF_WINDOW_PASS")
    finally:close(run,win)
