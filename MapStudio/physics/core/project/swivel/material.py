"""Run the existing material tests against the EX1 parent named by the EX2 track."""
from pathlib import Path
import shutil,sys,subprocess,tempfile
here=Path(__file__).resolve().parent

def material(before,after,target):
    with tempfile.TemporaryDirectory(prefix='material-',dir=target) as temp:
        root=Path(temp)
        for file in ['gripcheck/Distance.cs','sweep/Linear.cs','palmcheck/run.ps1']:
            dest=root/file
            dest.parent.mkdir(exist_ok=True)
            shutil.copyfile(here.parent/file,dest)
        text=(here.parent/'palmcheck/Palm.cs').read_text('utf-8-sig')
        for old,new in [('pieces[0]=="EX1"','pieces[0]=="EX2"'),
                        ('.Text("source")==original','.Text("parent")==original')]:
            if text.count(old)!=1:raise ValueError('Material source changed')
            text=text.replace(old,new)
        (root/'palmcheck/Palm.cs').write_text(text,'utf8')
        command=['pwsh','-NoProfile','-File',root/'palmcheck/run.ps1','-Before',before,'-After',after,
                 '-Target',target,'-First','19','-Last','31']
        subprocess.run(command,check=True)
if __name__=='__main__':material(*[Path(s).resolve(strict=True) for s in sys.argv[1:]])
