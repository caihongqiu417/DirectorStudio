"""用正式选角、项目保存与动捕操作验证独立 Windows Player。"""
import os
from pathlib import Path
import runpy
import sys
import tempfile

root=Path(__file__).resolve().parents[3]
out=Path(sys.argv[1]).resolve()
out.mkdir(parents=True,exist_ok=True)
play=runpy.run_path(str(root/'Tools/Verification/PoseTiming/verify.py'))
with tempfile.TemporaryDirectory(prefix='DirectorFilmCasting-') as temp:
    player=play['private_player'](root/'Build/Windows/DirectorStudio.exe',Path(temp),
                                  Path('D:/ProgramFiles/Unity6.2/Editor/Data'),Path(__file__).with_name('CastingProbe.cs'))
    play['command'](player,[],out/'casting.log',dict(os.environ,DIRECTOR_CAST_RESULT=str(out)))
print((out/'verified.txt').read_text())
