import argparse
import os
from pathlib import Path
import runpy
import subprocess
import tempfile
from zipfile import ZipFile

TOOL = Path(__file__).resolve().parent
ROOT = TOOL.parents[2]
private_player = runpy.run_path(str(TOOL.parent / 'PoseTiming/verify.py'))['private_player']


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('label', help='Evidence/PartnerPalmContact 下的输出目录名')
    parser.add_argument('--archive', type=Path, default=TOOL.parent / 'PartnerGripRetake/牵引与抵住-手部复拍.directorpack')
    parser.add_argument('--geometry', action='store_true', help='对照手套原顶点与 Unity BakeMesh')
    args = parser.parse_args()
    output = ROOT / 'Evidence/PartnerPalmContact' / args.label
    output.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory(prefix='DirectorPalmRuntime-') as tmp:
        work = Path(tmp)
        document = work / 'fixture'
        with ZipFile(args.archive) as package:
            package.extractall(document)
        probe = 'MeshAudit.cs' if args.geometry else 'PartnerPalmProbe.cs'
        player = private_player(ROOT / 'Build/Windows/DirectorStudio.exe', work,
                                Path('D:/ProgramFiles/Unity6.2/Editor/Data'), TOOL / probe)
        subprocess.run([player, '-batchmode', '-nographics', '-logFile', output / 'player.log', document / 'project.director'],
                       cwd=player.parent, env=dict(os.environ, DIRECTOR_PALM_SOLVE=str(output / 'poses.json')),
                       check=True, timeout=500)


if __name__ == '__main__':
    main()
