"""用交付的示例和独立客户端核对三帧蒙皮轮廓、静态叠合与透明背景。"""
import json
import os
import subprocess
from pathlib import Path
import numpy as np
from PIL import Image

root = Path(__file__).resolve().parents[1]
player = Path(os.environ.get('DIRECTOR_TEST_PLAYER', root/'Build/Windows/DirectorStudio.exe'))
source = player.parent/'DirectorStudio_Data/StreamingAssets/Examples/MotionTiming.director'
out = root/'Evidence/Motion'
out.mkdir(parents=True, exist_ok=True)

def draw(project, name, frame):
    target = out/(name+'.png')
    target.unlink(missing_ok=True)
    subprocess.run([str(player), '-batchmode', '-force-d3d11', '-logFile', str(out/(name+'.log')),
                    '--pose-contours', str(project), str(target), '--frame', str(frame), '--spacing', '6',
                    '--actor', 'a'], cwd=player.parent, check=True, timeout=90)
    return np.asarray(Image.open(target).convert('RGBA'))

def counts(image):
    return [int(np.all(image == ink, axis=2).sum()) for ink in
            [(79,226,209,255), (244,246,239,255), (250,157,82,255)]]

moving = draw(source, '三帧剪影', 22)
frozen = json.loads(source.read_text('utf8'))
actor = frozen['actors'][0]
actor['actions'] = []
freeze = out/'静止剪影.director'
freeze.write_text(json.dumps(frozen, ensure_ascii=False), 'utf8')
still = draw(freeze, '静止剪影', 22)
moving_counts, still_counts = counts(moving), counts(still)
assert min(moving_counts)>10 and still_counts[1]>50, (moving_counts, still_counts)
assert still_counts[0]+still_counts[2]<moving_counts[0]+moving_counts[2], (moving_counts,still_counts)
assert (moving[:,:,3]==0).mean()>.85
facts=dict(示例=source.name,帧=22,前后间距=6,动态三色像素=moving_counts,静止三色像素=still_counts,
           透明比例=float((moving[:,:,3]==0).mean()))
(out/'剪影实测.json').write_text(json.dumps(facts,ensure_ascii=False,indent=2),'utf8')
print(facts)
