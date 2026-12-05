"""用正式客户端逐帧环绕观察，复核检查前后导演镜头与作品文件。"""
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image, ImageChops, ImageStat

root = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(root / "Tools/Verification/DialogueScript"))
from verify_player import click, close, read, start


def difference(first, second, box):
    with Image.open(first) as a, Image.open(second) as b:
        delta = ImageChops.difference(a.convert("RGB").crop(box), b.convert("RGB").crop(box))
        return sum(ImageStat.Stat(delta).mean) / 3


def main():
    exe = Path(sys.argv[1]).resolve()
    out = Path(sys.argv[2]).resolve()
    out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="DirectorBodyReview-") as work:
        project = Path(work) / "蓄力.director"
        shutil.copyfile(exe.parent / "DirectorStudio_Data/StreamingAssets/Examples/MotionTiming.director", project)
        run, window = start(exe, project, out / "review.log")
        try:
            click(window, 655, 658)  # 第 24 帧
            click(window, 94, 360)   # 闻绫
            click(window, 943, 29)   # 建立客户端正常保存后的比较基线
            original = read(project)
            window.capture(out / "演出镜头.png")
            click(window, 1190, 130)
            window.capture(out / "正面.png")
            for name in ["侧面", "背面", "另一侧", "回到正面"]:
                click(window, 640, 750)
                window.capture(out / (name + ".png"))
            film = (130, 115, 1150, 695)
            for name in ["侧面", "背面", "另一侧"]:
                assert difference(out / "正面.png", out / (name + ".png"), film) > 2, name
            assert difference(out / "正面.png", out / "回到正面.png", film) < 0.1

            subprocess.run([sys.executable, str(root / "Tools/Verification/Wrist/window.py"),
                            str(run.pid), "drag", "600", "360", "667", "415"], check=True)
            window.capture(out / "自由环绕.png")
            assert difference(out / "回到正面.png", out / "自由环绕.png", film) > 2
            click(window, 880, 750)
            window.capture(out / "俯看.png")
            click(window, 640, 84)
            window.capture(out / "右手.png")
            assert difference(out / "俯看.png", out / "右手.png", film) > 2
            click(window, 391, 750)
            window.capture(out / "右手下一帧.png")
            assert difference(out / "右手.png", out / "右手下一帧.png", film) > 0.1

            click(window, 1195, 40)
            window.capture(out / "返回片场.png")
            assert difference(out / "演出镜头.png", out / "返回片场.png", (222, 125, 991, 550)) < 0.1
            click(window, 943, 29)
            assert read(project) == original, "观察机位或逐帧检查改写了作品"
        finally:
            close(run, window)


if __name__ == "__main__":
    main()
