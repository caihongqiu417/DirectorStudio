"""在 1280×800 的独立 Windows 客户端拖动演员和道具，回读实际保存的关键帧。"""
import json
from pathlib import Path
import subprocess
import sys
import tempfile

root = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(root / "Tools/Verification/DialogueScript"))
from verify_player import click, close, read, start


def xyz(x, y, z):
    return dict(x=x, y=y, z=z)


def fixture():
    return dict(version=1, title="变换手柄复测", duration=96, fps=24, stage=dict(set="Studio"),
                actors=[dict(id="a", name="测试演员", asset="Shino", position=xyz(-.5, 0, 0),
                             path=[], actions=[])],
                props=[dict(id="p", name="箱子", asset="Crate", position=xyz(.5, .4, 0),
                            rotation=xyz(0, 0, 0), scale=xyz(.65, .65, .65))],
                shots=[dict(id="s", start=0, name="同一机位", keys=[dict(frame=0, position=xyz(1, 1.5, 3.6),
                            aim=xyz(0, .8, 0), focal=35, focus=3.6, aperture=9)])])


def main():
    exe = Path(sys.argv[1]).resolve()
    evidence = Path(sys.argv[2]).resolve()
    evidence.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="DirectorTransform-") as tmp:
        project = Path(tmp) / "test.director"
        project.write_text(json.dumps(fixture(), ensure_ascii=False), encoding="utf8")
        process, window = start(exe, project, evidence / "workbench.log")

        def drag(x, y, tx, ty):
            subprocess.run([sys.executable, str(root / "Tools/Verification/Wrist/window.py"),
                            str(process.pid), "drag", *map(str, [x, y, tx, ty])], check=True)

        def save():
            click(window, 943, 29)
            return read(project)

        try:
            click(window, 95, 360)
            baseline = save()
            window.capture(evidence / "演员位移轴.png")
            click(window, 469, 658)
            drag(650, 330, 607, 330)
            moved = save()
            first, new = moved["actors"][0]["path"]
            assert first["frame"] == 0 and first["position"] == baseline["actors"][0]["position"]
            assert new["frame"] == 24 and new["position"]["x"] > first["position"]["x"] + .15
            assert new["position"]["y"] == new["position"]["z"] == 0
            click(window, 665, 29)
            assert save() == baseline, "一次拖动应对应一次撤销"
            click(window, 728, 29)
            assert save() == moved
            click(window, 342, 141)
            drag(655, 321, 672, 321)
            turned = save()["actors"][0]["path"][-1]
            assert turned["position"] == new["position"] and abs(turned["yaw"]) > 10

            click(window, 508, 385)  # 点击真实画面中的箱子
            click(window, 413, 139)
            drag(510, 352, 510, 328)
            resized = save()["props"][0]["motion"][0]
            assert resized["frame"] == 24 and resized["scale"]["y"] > .8
            assert resized["scale"]["x"] == resized["scale"]["z"] == baseline["props"][0]["scale"]["x"]
            click(window, 343, 138)
            window.capture(evidence / "箱子三轴旋转.png")
            drag(470, 469, 453, 449)
            result = save()
            key, = result["props"][0]["motion"]
            assert key["rotation"]["x"] == key["rotation"]["y"] == 0 and abs(key["rotation"]["z"]) > 15
            assert key["position"] == resized["position"] and key["scale"] == resized["scale"]
            assert result["shots"] == baseline["shots"], "演员或道具拖动改写了摄影机"
            (evidence / "保存的作品.director").write_bytes(project.read_bytes())
        finally:
            close(process, window)


if __name__ == "__main__":
    main()
