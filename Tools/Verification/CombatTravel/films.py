from pathlib import Path
import subprocess
d=Path(__file__).resolve().parent
exe=Path.home()/'Videos/DirectorStudio/Releases/导演片场-performance-preview-07/DirectorStudio.exe'
for filename,label in [('tail.director','01-原走位'),('补出手走位.director','02-动捕补走位')]:
    subprocess.run([exe,'-batchmode','-force-d3d11','-screen-width','640','-screen-height','360','-logFile',d/(label+'.log'),'--render',d/'input'/filename,d/(label+'.mp4'),'--width','640'],cwd=exe.parent,check=True,timeout=420)
subprocess.run(['ffmpeg','-loglevel','error','-y','-i',d/'01-原走位.mp4','-i',d/'02-动捕补走位.mp4','-filter_complex','hstack=inputs=2','-an','-c:v','libx264','-pix_fmt','yuv420p','-crf','17',d/'03-同机位原速对照.mp4'],check=True)
