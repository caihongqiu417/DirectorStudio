from pathlib import Path
import argparse,os,shutil,subprocess,tempfile,runpy
cli=argparse.ArgumentParser()
home=Path.home()/'Videos/DirectorStudio'
cli.add_argument('--repo',type=Path,default=Path(__file__).resolve().parents[3])
cli.add_argument('--revision',default='3abf9c8')
cli.add_argument('--input',type=Path,default=home/'Settle-07-check-1/tail.director')
cli.add_argument('--player',type=Path,default=home/'Releases/导演片场-performance-preview-07/DirectorStudio.exe')
cli.add_argument('--unity-data',type=Path,default=Path('D:/ProgramFiles/Unity6.2/Editor/Data'))
cli.add_argument('--anchors',action='store_true')
cli.add_argument('--out',type=Path,default=Path(__file__).resolve().parent)
args=cli.parse_args()
out=args.out.resolve();out.mkdir(parents=True,exist_ok=True)
target=out/'input';target.mkdir(exist_ok=True)
for sub in ('Models','Motions','Credits'):
    dest=target/sub;dest.mkdir(exist_ok=True)
    for item in (args.input.parent/sub).iterdir():
        if (dest/item.name).exists():continue
        try:os.link(item,dest/item.name)
        except OSError:shutil.copyfile(item,dest/item.name)
if args.input.resolve()!=(target/'tail.director').resolve():shutil.copyfile(args.input,target/'tail.director')
tool=Path(__file__).resolve().parent
q=runpy.run_path(str(args.repo/'Tools/Verification/PoseTiming/verify.py'))
probe='RouteAnchorsProbe' if args.anchors else 'HipRouteProbe'
with tempfile.TemporaryDirectory(prefix='route-player-',dir=out) as temp:
    exe=q['private_player'](args.player,Path(temp),args.unity_data,tool/(probe+'.cs'),revision=args.revision)
    subprocess.run([exe,'-batchmode','-force-d3d11','-screen-width','640','-screen-height','360','-logFile',out/(probe+'.log')],cwd=exe.parent,env=dict(os.environ,HIP_TRACE=str(out)),check=True,timeout=900)
