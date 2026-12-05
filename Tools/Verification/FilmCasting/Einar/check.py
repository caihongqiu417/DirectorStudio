"""Render Einar through the Windows player: neutral face, facial poses, arm and BVH."""
import argparse
import json
import shutil
import subprocess
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--player', type=Path, required=True)
parser.add_argument('--out', type=Path, required=True)
args = parser.parse_args()
root = Path(__file__).resolve().parents[4]
output = args.out.resolve()
output.mkdir(parents=True, exist_ok=True)
examples = root / 'Assets/StreamingAssets/Examples'
cast = root / 'Assets/StreamingAssets/Casting/Einar'
cfg = json.loads((cast / 'Einar.json').read_text(encoding='utf8'))
project = json.loads((examples / 'ElliePerformance.director').read_text(encoding='utf-8-sig'))
motions = json.loads((examples / 'BvhExchange.director').read_text(encoding='utf-8-sig'))['importedMotions']

def copy_asset(kind, source, filename):
    folder = output / kind
    folder.mkdir(exist_ok=True)
    shutil.copyfile(source, folder / filename)

copy_asset('Models', cast / 'Einar.glb', cfg['asset'][8:] + '.glb')
take = motions[0]['asset']
motion_file = take[4:]+'.bvh'
copy_asset('Motions', examples / 'Motions' / motion_file, motion_file)

def vector(x, y, z):
    return dict(x=x, y=y, z=z)

def camera(frame, pos, aim, focal):
    return dict(id='einar-' + str(frame), start=frame, name='Einar',
                keys=[dict(frame=0, position=vector(*pos), aim=vector(*aim), focal=focal, focus=2, aperture=14)])

project.update(title='Einar · 运行时骨架与表情', importedCast=[cfg], importedMotions=motions,
               duration=29, fps=12, stageCues=[], dialogue=[])
actor = project['actors'][0]
actor.update(id='einar', name='Einar', asset=cfg['asset'],
             actions=[dict(clip=take,start=10,length=19,blend=2,speed=1,sourceSeconds=0,upperBody=False)],
             face=[])
project['stage']['intensity'] = .87
for lamp in project['lamps']:
    lamp['intensity'] *= .6
project['shots'] = [camera(0,(.24,1.18,3.2),(0,.95,0),33), camera(2,(.11,1.7,1.02),(0,1.61,0),65),
                    camera(6,(-1.85,1.42,1.15),(0,1.24,0),41), camera(10,(.24,1.18,3.2),(0,.95,0),33)]
channels = ['EyeBlink','JawOpen','BrowRaise','MouthSmile']
for frame, active, weight in [(0,'',0),(2,'',0),(3,'EyeBlink',1),(4,'JawOpen',.72),(5,'',0),
                              (7,'MouthSmile',.8),(8,'BrowRaise',.72),(9,'',0)]:
    face = [dict(name=n,weight=weight if n == active else 0) for n in channels]
    actor['face'].append(dict(frame=frame,sourceShapes=face))

doc = output / 'Einar.director'
movie = output / 'Einar.mp4'
doc.write_text(json.dumps(project,ensure_ascii=False,indent=2), encoding='utf8')
player = args.player.resolve()
si = subprocess.STARTUPINFO()
si.dwFlags |= subprocess.STARTF_USESHOWWINDOW
subprocess.run([player,'-batchmode','-force-d3d11','-logFile',output/'player.log',
                '--render',doc,movie,'--width','800','--height','600'], cwd=player.parent,
               startupinfo=si, check=True, timeout=240)
print(movie)
