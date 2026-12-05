"""用独立 Windows Player 检查表演的收藏、导出、换人、跨帧率粘贴与复开。"""
import os
from pathlib import Path
import runpy
import sys
import tempfile
import zipfile

root = Path(__file__).resolve().parents[3]
play = runpy.run_path(str(root / 'Tools/Verification/PoseTiming/verify.py'))
out = Path(sys.argv[1]).resolve()
out.mkdir(parents=True, exist_ok=True)
with tempfile.TemporaryDirectory(prefix='DirectorBodyTakes-') as work:
    player = play['private_player'](root/'Build/Windows/DirectorStudio.exe', Path(work),
                                    Path('D:/ProgramFiles/Unity6.2/Editor/Data'), Path(__file__).with_name('BodyTakeProbe.cs'))
    play['command'](player, [root/'Assets/StreamingAssets/Examples/BvhExchange.director'], out/'player.log',
                    dict(os.environ, DIRECTOR_TAKE_DIR=str(out)))
with zipfile.ZipFile(out/'turn.directoract') as package:
    assert sum(x.endswith('.bvh') for x in package.namelist()) == 1
print((out/'verified.txt').read_text())
