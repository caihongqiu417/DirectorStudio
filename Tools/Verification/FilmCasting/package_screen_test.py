"""用独立 Player 的作品包接口收集试镜工程并核对重新解包的角色。"""
import os
from pathlib import Path
import runpy
import sys
import tempfile

root=Path(__file__).resolve().parents[3]
source=Path(sys.argv[1]).resolve(strict=True)
package=Path(sys.argv[2]).resolve()
package.parent.mkdir(parents=True,exist_ok=True)
if package.exists():raise FileExistsError(package)
play=runpy.run_path(str(root/'Tools/Verification/PoseTiming/verify.py'))
with tempfile.TemporaryDirectory(prefix='DirectorAudition-') as work:
    player=play['private_player'](root/'Build/Windows/DirectorStudio.exe',Path(work),
                                  Path('D:/ProgramFiles/Unity6.2/Editor/Data'),Path(__file__).with_name('ScreenTestPackage.cs'))
    play['command'](player,[source],package.with_suffix('.log'),
                    dict(os.environ,DIRECTOR_AUDITION_PACKAGE=str(package),DIRECTOR_AUDITION_SOURCE=str(source)))
print(package,package.stat().st_size)
