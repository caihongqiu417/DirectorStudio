"""从独立 Player 打开每份示例，直接拍摄该工程的缩略图。"""
from pathlib import Path
import os,subprocess
from PIL import Image,ImageOps
root=Path(__file__).resolve().parents[1]
out=root/'Evidence/Gallery';out.mkdir(exist_ok=True)
examples=root/'Assets/StreamingAssets/Examples'
exe=Path(os.environ.get('DIRECTOR_TEST_PLAYER',root/'Build/Windows/DirectorStudio.exe'))
for src in sorted(examples.glob('*.director')):
    shot={'TwoHands':27,'MotionTiming':16,'PropPhysics':30,'PairedCast':16,'HarborLetter':52}.get(src.stem,0)
    img=out/(src.stem+'.png');log=out/(src.stem+'.log')
    r=subprocess.run([str(exe),'-batchmode','-force-d3d11','-logFile',str(log),'--trace-still',str(src),str(img),'--frame',str(shot),'--width','480','--samples','10'],cwd=exe.parent)
    if r.returncode:raise RuntimeError(log.read_text('utf8',errors='replace')[-1400:])
    im=ImageOps.contain(Image.open(img).convert('RGB'),(360,200),Image.Resampling.LANCZOS)
    card=Image.new('RGB',(360,200),(24,28,33));card.paste(im,((360-im.width)//2,(200-im.height)//2))
    card.save(examples/'Previews'/(src.stem+'.jpg'),quality=89,optimize=True)
    print(src.stem,flush=True)
