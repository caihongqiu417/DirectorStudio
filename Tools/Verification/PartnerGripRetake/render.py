"""从已经过普通窗口保存的复拍工程，逐个运行同一份发行程序，实拍原机位与反侧机位。"""
from copy import deepcopy
import argparse
import json
from pathlib import Path
import subprocess
import sys

from check_window import film, out, root, source, tool


def save(name,doc,directory=out):
    path=directory/(name+'.director');path.write_text(json.dumps(doc,ensure_ascii=False,indent=2),'utf8');return path


def render(doc,name,angle,exe=film,fixed_reverse=True,directory=out):
    timeline=deepcopy(doc)
    if angle=='反侧' and fixed_reverse:
        key=timeline['shots'][0]['keys'][0]
        key['position']=dict(x=-5.15,y=1.85,z=2.45);key['aim']=dict(x=.6,y=.97,z=.2)
    project=save(name+'-'+angle,timeline,directory)
    movie=directory/(name+'-'+angle+'.mp4');log=directory/(name+'-'+angle+'.log')
    subprocess.run([exe,'-batchmode','-force-d3d11','-logFile',log,'--render',project,movie,'--width','960','--height','540'],cwd=exe.parent,check=True,timeout=600)


def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('do',choices=['windows','movies','measure'])
    ap.add_argument('--release', help='只复拍保存的接触工程，使用版本名标记两条实拍')
    ap.add_argument('--exe', type=Path, default=film)
    ap.add_argument('--project', type=Path, default=out/'牵引与抵住-手部复拍.director')
    args=ap.parse_args()
    new=json.loads(args.project.read_text('utf-8-sig'))
    if args.do=='windows':
        for name,w in [('同走位无接触',0),('同走位有接触',1)]:
            p=deepcopy(new);p['contacts'][0]['weight']=w
            subprocess.run([sys.executable,'-X','utf8',tool/'check_window.py',name,'--open',save(name,p),'--film','--all'],check=True)
        return
    if args.do=='measure':
        for name,doc in [('复拍实测',new),('原站位实测',json.loads(source.read_text('utf8')))]:
            if name=='原站位实测':
                doc['contacts']=deepcopy(new['contacts']);doc['contacts'][0]['weight']=.00001
            subprocess.run([sys.executable,'-X','utf8',tool/'check_window.py',name,'--open',save(name,doc),'--all'],check=True)
            subprocess.run([sys.executable,'-X','utf8',tool/'read_panel.py',out/name,'--glob','帧*.png','--csv',out/name/'掌心厘米.csv'],check=True,stdout=subprocess.DEVNULL)
        return
    recordings = [(args.release,new)] if args.release else [('复拍',new),('原片',json.loads(source.read_text('utf8')))]
    for name,doc in recordings:
        for angle in ['原机位','反侧']:render(doc,name,angle,args.exe.resolve())


if __name__=='__main__':main()
