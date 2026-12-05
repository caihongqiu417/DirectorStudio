"""通过真实的 Windows Player 从空白工程排演、换位、回退、保存并检验随包动作。"""
from pathlib import Path
import json
import hashlib
import os
import runpy
import shutil
import tempfile
import zipfile

root=Path(__file__).resolve().parents[3]
out=root/"Evidence/CombatFromBlank"
out.mkdir(parents=True,exist_ok=True)
harness=runpy.run_path(str(root/"Tools/Verification/PoseTiming/verify.py"))
with tempfile.TemporaryDirectory(prefix="DirectorCombatBlank-") as temp:
    exe=harness["private_player"](root/"Build/Windows/DirectorStudio.exe",Path(temp),
            Path("D:/ProgramFiles/Unity6.2/Editor/Data"),Path(__file__).with_name("CombatBlankProbe.cs"))
    library=Path("Examples/Motions")
    shutil.copytree(root/"Assets/StreamingAssets"/library,exe.parent/"DirectorStudio_Data/StreamingAssets"/library,dirs_exist_ok=True)
    harness["command"](exe,[],out/"Player.log",dict(os.environ,COMBAT_BLANK=str(out)))
with zipfile.ZipFile(out/"从零编排.directorpack") as package:
    assert package.testzip() is None
    doc=json.loads(package.read("project.director").decode("utf-8-sig"))
    assert len(doc["actors"])==len(doc["combatCues"])==2
    for cue in doc["combatCues"]:
        for key in (cue["sourceClip"],cue["reactionClip"]):
            assert key.startswith("bvh:") and "Motions/"+key[4:]+".bvh" in package.namelist()
with zipfile.ZipFile(out/"自调金霆.directorskill") as recipe:
    assert recipe.testzip() is None
    doc=json.loads(recipe.read("project.director").decode("utf-8-sig"))
    cue=doc["combatCues"][0]
    assert not doc["actors"] and not doc["props"] and not cue["attacker"] and not cue["defender"]
    assert cue["start"]==0 and cue["effects"]["palette"]=="E9A356" and len(doc["shots"])==1
    for key in (cue["sourceClip"],cue["reactionClip"]):
        name=key.removeprefix("bvh:")
        assert hashlib.sha256(recipe.read("Motions/"+name+".bvh")).hexdigest()==name
print("两个空工程、跨演员与跨帧率技能复用、相对机位、素排及随包动捕通过")
