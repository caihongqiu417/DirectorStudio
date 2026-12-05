"""用本机运行的真实模型，在独立 Player 验证局部修改和整段建议预演。"""
import os
from pathlib import Path
import runpy
import subprocess
import sys
import tempfile

from PIL import Image, ImageChops

tool=Path(__file__).resolve().parent
root=tool.parents[2]
out=root/'Evidence/PartnerLoad'
out.mkdir(exist_ok=True)
qa=runpy.run_path(str(tool.parent/'PoseTiming/verify.py'))
with tempfile.TemporaryDirectory(prefix='DirectorPartnerRetake-') as tmp:
    exe=qa['private_player'](root/'Build/Windows/DirectorStudio.exe',Path(tmp),
                            Path('D:/ProgramFiles/Unity6.2/Editor/Data'),tool/'PartnerRetakeProbe.cs')
    subprocess.run([exe,'-batchmode','-force-d3d11','-logFile',out/'retake.log',
                    root/'Assets/StreamingAssets/Examples/MotionPartnerContact.director'],
                   cwd=exe.parent,env=dict(os.environ,DIRECTOR_RETAKE_ENDPOINT=sys.argv[1],DIRECTOR_RETAKE_OUT=str(out)),
                   timeout=600,check=True)
with Image.open(out/'cache-first.jpg') as a, Image.open(out/'cache-later.jpg') as b:
    assert a.size==b.size and ImageChops.difference(a,b).getbbox()
print((out/'ai.txt').read_text('utf-8'))
