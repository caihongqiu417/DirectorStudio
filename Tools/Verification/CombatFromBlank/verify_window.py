"""操作正式 Windows 窗口，从空作品选两名演员、排入技能并保存重开。"""
import json
import shutil
import subprocess
import sys
import tempfile
import time
import uuid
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
        company, private = b"Director Studio", ("Test" + uuid.uuid4().hex[:11]).encode()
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
            def saved(field, count, matches=lambda rows: True):
                deadline = time.monotonic() + 60
                while time.monotonic() < deadline:
                    time.sleep(.5)
                    click(win, 941, 28)
                    for _ in range(12):
                        time.sleep(.15)
                        try:
                            doc = read(source)
                            rows = doc.get(field, [])
                            if len(rows) == count and matches(rows):
                                return doc
                            break
                        except (FileNotFoundError, PermissionError, json.JSONDecodeError):
                            continue
                win.capture(out / ("未保存-" + field + ".png"))
                shutil.copy2(source, out / "未通过的工作台保存.director")
                raise RuntimeError(f"等待工作台写入指定的 {count} 项 {field} 超时")

            def pick(index, count):
                with Image.open(out / "01-空片场.png") as workspace:
                    fill = workspace.getpixel((1168, 19))
                click(win, 104, 357)
                chooser = out / "02-选角.png"
                for _ in range(60):
                    win.capture(chooser)
                    with Image.open(chooser) as img:
                        # 弹窗和高质量导出按钮使用同一填色。横跨弹窗的整条色带可与摄影棚的浅色天空区分。
                        bar = [y for y in range(120, 440) if all(img.getpixel((x, y)) == fill for x in (473, 782))]
                    if len(bar) >= 18:
                        break
                    time.sleep(.25)
                assert len(bar) >= 18, "未打开角色库"
                # 冷启动载入两名演员时实机可能慢于输入。只在同一个选角窗仍可见时重试选角。
                for _ in range(4):
                    click(win, 620, max(bar) + 24 + 34*index)
                    time.sleep(1.3)
                    check=out/"选角响应.png";win.capture(check)
                    with Image.open(check) as image:
                        if image.getpixel((473,min(bar)+4))!=fill:break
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
            moved = saved("combatCues", 1, lambda q: q[0]["launch"] > first["launch"])["combatCues"][0]
            assert moved["launch"] > first["launch"]
            assert all(first[k] == moved[k] for k in ("start", "impact", "recover"))
            click(win, 661, 29)
            assert saved("combatCues", 1, lambda q: q[0] == first)["combatCues"][0] == first
            subprocess.run([sys.executable, str(root/"Tools/Verification/Wrist/window.py"), str(run.pid),
                            "drag", "463", "746", "724", "746"], check=True)
            shifted = saved("combatCues", 1, lambda q: q[0]["start"] > first["recover"])["combatCues"][0]
            shift = shifted["start"] - first["start"]
            assert shifted["start"] > first["recover"] and all(shifted[k] - first[k] == shift for k in ("launch","impact","recover"))
            click(win, 661, 29)
            assert saved("combatCues", 1, lambda q: q[0] == first)["combatCues"][0] == first
            click(win, 1192, 560)  # 看接触帧
            win.capture(out / "05-第一段接触.png")
            click(win, 1135, 632)  # 将横移镜头写入时间线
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
            click(win, 1188, 435)  # 攻守连排
            win.capture(out / "07-攻守连排.png")
            click(win, 1190, 364)  # 从收势接，对手接演
            click(win, 1128, 491)
            doc = saved("combatCues", 3)
            third = doc["combatCues"][2]
            assert third["start"] == second["recover"] and third["attacker"] == second["defender"]
            assert third["sourceClip"] != second["sourceClip"]
            click(win, 1190, 591)  # 攻守连排里的整段全身素排
            for _ in range(48):
                win.capture(out / "08-连排素排.png")
                with Image.open(out / "08-连排素排.png") as screen:
                    # 等素排的转角按钮实际绘出。蒙皮初次测量时窗口有可能暂时保留上一幅画面。
                    r, g, b = screen.convert("RGB").getpixel((350, 116))
                    if g < 85 and r < 85 and b < 85:
                        break
                time.sleep(.25)
            click(win, 730, 490)  # 停在同一帧，检查反面
            time.sleep(.65)
            win.capture(out / "08-连排素排.png")
            with Image.open(out / "08-连排素排.png") as screen:
                before = screen.crop((385, 160, 862, 395)).tobytes()
                heading = screen.crop((227, 65, 420, 99)).tobytes()
                timecode = screen.crop((355, 445, 512, 478)).tobytes()
            click(win, 469, 124)
            for _ in range(48):
                win.capture(out / "09-素排反面.png")
                with Image.open(out / "09-素排反面.png") as screen:
                    if heading != screen.crop((227, 65, 420, 99)).tobytes() and before != screen.crop((385, 160, 862, 395)).tobytes():
                        assert timecode == screen.crop((355, 445, 512, 478)).tobytes()
                        break
                time.sleep(.25)
            else:
                raise AssertionError("未在暂停帧看到角度和演员投影同时改变")
            assert saved("combatCues", 3)["shots"] == doc["shots"]
        finally:
            close(run, win)
        run, win = start(exe, source, out / "重新打开.log")
        try:
            click(win, 94, 289)
            win.capture(out / "10-复开.png")
            assert [c["id"] for c in saved("combatCues", 3)["combatCues"]] == [first["id"], second["id"], third["id"]]
        finally:
            close(run, win)
        result = dict(actors=[a["name"] for a in doc["actors"]], firstFrame=first["start"],
                      secondFrame=second["start"], thirdFrame=third["start"], queuedFromRecovery=True,
                      reverseAngleSameFrame=True, swapped=True, cameraKeys=len(shot["keys"]),
                      launchBefore=first["launch"], launchAfter=moved["launch"], undoRestored=True,
                      savedAndReopened=True, assembly=digest(data/"Managed/Assembly-CSharp.dll"))
        (out/"正式窗口复测.json").write_text(json.dumps(result, ensure_ascii=False, indent=2), "utf-8")
        print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
