"""从海港示例生成的独立工程，在正式窗口给画外角色试装并撤销。"""
from pathlib import Path
import shutil
import sys
import tempfile
import time

root=Path(__file__).resolve().parents[3]
sys.path.insert(0,str(root/'Tools/Verification/DialogueScript'))
from verify_player import click,close,read,start

out=Path(sys.argv[1]).resolve()
with tempfile.TemporaryDirectory(prefix='DirectorCastingWindow-') as temp:
    temp=Path(temp)
    film=temp/'选角.director'
    shutil.copyfile(out/'海港来信.director',film)
    for name in ('Models','LookMedia'):
        if (out/name).exists():shutil.copytree(out/name,temp/name)
    run,window=start(root/'Build/Windows/DirectorStudio.exe',film,out/'片库窗口.log')
    try:
        click(window,90,392)
        click(window,1128,164)
        window.capture(out/'演员片库.png')
        # 1280 × 800；窗口随片库容量居中。两位日系演员之后是本次试装用的骑士。
        scale=1280/1130
        slots=list((root/'Build/Windows/DirectorStudio_Data/StreamingAssets/Casting').glob('*/*.glb'))
        imported=len(read(film)['importedCast'])
        dialog_height=157+36*(5+imported+len(slots))
        first_row=(800/scale-dialog_height)/2+49+36+36
        click(window,640,round((first_row+34*(len(slots)+2)+15)*scale))
        time.sleep(.8)
        click(window,943,29)
        fitted=read(film)
        original=read(out/'海港来信.director')
        original_role=original['actors'][1]
        fitted_role=fitted['actors'][1]
        assert fitted_role['asset']=='Knight'
        assert fitted_role==dict(original_role,asset='Knight')
        assert fitted['dialogue']==original['dialogue']
        click(window,667,29)
        click(window,943,29)
        assert read(film)['actors'][1]==original_role
        window.capture(out/'海图绘师选角.png')
    finally:close(run,window)
