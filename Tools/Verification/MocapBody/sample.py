"""同一 BVH、帧率、摄影机，独立启动两份演员工程，保留源、裸重定向及场景约束。"""
import argparse,json,os,runpy,shutil,subprocess,tempfile
from pathlib import Path
from zipfile import ZipFile
root=Path(__file__).resolve().parents[3];qa=runpy.run_path(str(root/'Tools/Verification/PoseTiming/verify.py'))
def main():
    ap=argparse.ArgumentParser();ap.add_argument('label');ap.add_argument('--take',default='18_08');ap.add_argument('--seconds',type=float,default=0.6)
    ap.add_argument('--frames',type=int,default=96);ap.add_argument('--pictures',action='store_true')
    ap.add_argument('--reopen-packs',action='store_true')
    ap.add_argument('--mode',choices=['raw','supported','both'],default='both')
    ap.add_argument('--actor',choices=['Einar','Sintel']);ap.add_argument('--yaw',type=float)
    ap.add_argument('--baseline-revision',help='用指定提交的完整运行时代码重编临时 Player')
    args=ap.parse_args();out=root/'Evidence/MocapBody'/args.label;out.mkdir(parents=True,exist_ok=True)
    source=root/'Assets/StreamingAssets/Examples/Motions';library=json.loads((source/'paired.json').read_text('utf-8-sig'))['takes']
    motion=next(m for row in library for m in [row['a'],row['b']] if args.take+',' in m['credit'])
    with ZipFile(next((root/'Tools/Guide/练习作品').glob('*Sintel*.directorpack'))) as pack:pack.extractall(out)
    d=json.loads((out/'project.director').read_text('utf-8-sig'));actors=d['actors']
    clip=motion['asset'][4:]+'.bvh';(out/'Motions').mkdir(exist_ok=True);shutil.copyfile(source/clip,out/'Motions'/clip)
    v=qa['v'];d.update(duration=args.frames,fps=24,importedMotions=[motion],canvasWidth=720,canvasHeight=720,
        stage=dict(set='Studio',hour=13,intensity=1),props=[dict(id='floor',asset='FloorTile',walkSurface=True,position=v(-1.4,.035,0),scale=v(5,1,5))],
        lamps=[],shots=[dict(id='cam',start=0,keys=[dict(frame=0,position=v(1.3,1.65,5.10),aim=v(-1.04,1.00,-.26),focal=39,focus=5.8,aperture=11)])])
    with tempfile.TemporaryDirectory(prefix='DirectorMotionBody-') as tmp:
        exe=qa['private_player'](root/'Build/Windows/DirectorStudio.exe',Path(tmp),Path('D:/ProgramFiles/Unity6.2/Editor/Data'),
                                 Path(__file__).with_name('MocapBodyProbe.cs'),revision=args.baseline_revision)
        if args.reopen_packs:
            folder=Path(__file__).parent.resolve()
            subprocess.run([exe,'-batchmode','-screen-width','640','-screen-height','480','-force-d3d11','-logFile',out/'packs.log'],
                cwd=exe.parent,env=dict(os.environ,DIRECTOR_MOCAP_PACKS=str(folder)),check=True,timeout=250)
            return
        for actor in actors:
            if args.actor and actor['id']!=args.actor:continue
            d['actors']=[actor]
            actor.update(position=v(0,0,0),yaw=args.yaw if args.yaw is not None else (67 if args.take=='18_08' else 0),face=[],gaze=[],actions=[dict(clip=motion['asset'],start=0,length=args.frames,
                        blend=0,speed=1,sourceSeconds=args.seconds)],poses=[],path=[],terrainFollow=True,motionMatching=False)
            for mode in (['raw','supported'] if args.mode=='both' else [args.mode]):
                actor['keepSourceFeet']=mode=='raw'
                folder=out/(actor['id']+'-'+mode);folder.mkdir(exist_ok=True)
                doc=out/(folder.name+'.director');qa['write'](doc,d)
                env=dict(os.environ,DIRECTOR_MOCAP_BODY=str(folder),DIRECTOR_MOCAP_PICTURES='1' if args.pictures else '0')
                subprocess.run([exe,'-batchmode','-screen-width','640','-screen-height','480','-force-d3d11','-logFile',folder/'player.log',doc],
                    cwd=exe.parent,env=env,check=True,timeout=400)
if __name__=='__main__':main()
