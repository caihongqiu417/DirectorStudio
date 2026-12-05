"""在独立 Windows Player 中验证内置片段、外部 GLB 与 BVH 的局部叠层。运行目录为仓库根目录。"""
from pathlib import Path
import json
import os
import shutil
import sys
import tempfile

root = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(root/'Tools/Verification/PoseTiming'))
from verify import private_player, command

def main():
    stock=Path(sys.argv[1]).resolve()
    out=Path(sys.argv[2]).resolve()
    out.mkdir(parents=True,exist_ok=True)
    examples=root/'Assets/StreamingAssets/Examples'
    with tempfile.TemporaryDirectory(prefix='DirectorLayers-') as name:
        work=Path(name)
        exe=private_player(stock,work,Path('D:/ProgramFiles/Unity6.2/Editor/Data'),Path(__file__).with_name('ActionLayerProbe.cs'))
        rehearsal='LayerRehearsal.director'
        shutil.copyfile(examples/rehearsal,exe.parent/'DirectorStudio_Data/StreamingAssets/Examples'/rehearsal)
        read=lambda name: json.loads((examples/name).read_text('utf-8-sig'))
        write=lambda path,doc: path.write_text(json.dumps(doc,ensure_ascii=False,indent=2),'utf-8')
        builtin=read('BvhExchange.director')
        actor=builtin['actors'][0]
        actor.update(actions=[],path=[],face=[],poses=[])
        builtin.update(actors=[actor],props=[],contacts=[],handoffs=[],shots=[],dialogue=[])
        builtin.pop('look',None)
        write(work/'builtin.director',builtin)
        shutil.copytree(examples/'Motions',work/'Motions')
        external=read('JointShapeStudy.director')
        actor=external['actors'][0]
        actor.update(actions=[],shapeDrivers=[])
        cfg=external['importedCast'][0]
        cfg.update(idle='(none)',walk='(none)',run='(none)',joints=[
            dict(semantic=role,source=source) for role,source in [('RightUpperArm','Rig/UpperArm'),('RightForearm','Rig/UpperArm/Elbow'),('RightHand','Rig/UpperArm/Elbow/Wrist')]])
        write(work/'external.director',external)
        models=work/'Models';models.mkdir()
        model=cfg['asset'].split(':')[1]+'.glb'
        shutil.copyfile(examples/'Models'/model,models/model)
        env=dict(os.environ,LAYER_GLTF_PROJECT=str(work/'external.director'),LAYER_RESULT=str(out/'angles.json'))
        command(exe,[work/'builtin.director'],out/'player.log',env)
        print((out/'angles.json').read_text('utf-8-sig'))

if __name__=='__main__':main()
