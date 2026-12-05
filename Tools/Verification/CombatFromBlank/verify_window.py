"""操作正式 Windows 窗口，从空作品选两名演员、排入技能并保存重开。"""
import json
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from PIL import Image

root = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(root / "Tools/Verification/DialogueScript"))
from verify_player import click, close, digest, read, start


def main():
    original = Path(sys.argv[1]).resolve()
    out = (root / "Evidence/CombatFromBlank/工作台")
    out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="DirectorCombatUI-") as temp:
        folder = Path(temp)
        player = folder / "Player"
        shutil.copytree(original.parent, player)
        exe = player / original.name
        data = player / "DirectorStudio_Data"
        config = data / "globalgamemanagers"
        company, private = b"Director Studio", b"Director QA1205"
        raw = config.read_bytes()
        assert raw.count(company) == 1 and len(company) == len(private)
        config.write_bytes(raw.replace(company, private))
        (data / "app.info").write_text(private.decode() + "\n导演片场\n", "utf-8")
        source = folder / "从空片场排武戏.director"
        source.write_text(json.dumps(dict(version=1, title="从空片场排武戏", fps=24, duration=120,
                                          actors=[], shots=[], stage=dict(set="Studio", weather="Clear", hour=12))), "utf-8")
        run, win = start(exe, source, out / "首次打开.log")
        try:
            win.capture(out / "01-空片场.png")
            def saved(field, count):
                for _ in range(20):
                    time.sleep(.5)
                    click(win, 941, 28)
                    for _ in range(12):
                        time.sleep(.15)
                        try:
                            doc = read(source)
                            if len(doc.get(field, [])) == count:
                                return doc
                            break
                        except (PermissionError, json.JSONDecodeError):
                            continue
                raise RuntimeError("保存后未出现预期记录 " + field)

            def pick(index, count):
                click(win, 104, 357)
                chooser = out / "02-选角.png"
                win.capture(chooser)
                with Image.open(chooser) as img:
                    # 找到角色弹窗内浅绿色的导入按钮。片库角色数会改变弹窗布局。
                    bar = [y for y in range(150, 460) if (lambda rgb: rgb[1]>170 and rgb[1]>rgb[0]+15 and rgb[2]>145)(img.getpixel((782, y)))]
                assert bar, "未打开角色库"
                click(win, 620, max(bar) + 24 + 38*index)
                saved("actors", count)

            pick(0, 1)
            pick(1 if (data/"StreamingAssets/Casting/Sintel/Sintel.glb").is_file() else 0, 2)
            click(win, 94, 289)
            win.capture(out / "03-编排.png")
            click(win, 1188, 293)
            click(win, 1074, 364)
            first = saved("combatCues", 1)["combatCues"][0]
            assert first["projectile"] and first["sourceClip"].startswith("bvh:")
            win.capture(out / "04-第一段施法.png")
            # 展开时间线后，发出键在第 11 帧；只移动该键，再通过工作台撤销。
            subprocess.run([sys.executable, str(root/"Tools/Verification/Wrist/window.py"), str(run.pid),
                            "drag", "356", "746", "380", "746"], check=True)
            moved = saved("combatCues", 1)["combatCues"][0]
            assert moved["launch"] > first["launch"]
            assert all(first[k] == moved[k] for k in ("start", "impact", "recover"))
            click(win, 661, 29)
            assert saved("combatCues", 1)["combatCues"][0] == first
            subprocess.run([sys.executable, str(root/"Tools/Verification/Wrist/window.py"), str(run.pid),
                            "drag", "463", "746", "724", "746"], check=True)
            shifted = saved("combatCues", 1)["combatCues"][0]
            shift = shifted["start"] - first["start"]
            assert shifted["start"] > first["recover"] and all(shifted[k] - first[k] == shift for k in ("launch","impact","recover"))
            click(win, 661, 29)
            assert saved("combatCues", 1)["combatCues"][0] == first
            click(win, 1192, 527)
            win.capture(out / "05-第一段接触.png")
            click(win, 1135, 566)
            shot = saved("shots", 1)["shots"][0]
            assert len(shot["keys"]) == 2 and shot["keys"][0]["position"] != shot["keys"][1]["position"]
            click(win, 94, 289)
            click(win, 655, 490)
            click(win, 1188, 365)
            click(win, 1074, 364)
            doc = saved("combatCues", 2)
            second = doc["combatCues"][1]
            assert second["start"] > first["recover"]
            assert first["attacker"] == second["defender"] and first["defender"] == second["attacker"]
            win.capture(out / "06-交换攻守.png")
        finally:
            close(run, win)
        run, win = start(exe, source, out / "重新打开.log")
        try:
            click(win, 94, 289)
            win.capture(out / "07-复开.png")
            assert [c["id"] for c in saved("combatCues", 2)["combatCues"]] == [first["id"], second["id"]]
        finally:
            close(run, win)
        result = dict(actors=[a["name"] for a in doc["actors"]], firstFrame=first["start"],
                      secondFrame=second["start"], swapped=True, cameraKeys=len(shot["keys"]),
                      launchBefore=first["launch"], launchAfter=moved["launch"], undoRestored=True,
                      savedAndReopened=True, assembly=digest(data/"Managed/Assembly-CSharp.dll"))
        (out/"正式窗口复测.json").write_text(json.dumps(result, ensure_ascii=False, indent=2), "utf-8")
        print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
