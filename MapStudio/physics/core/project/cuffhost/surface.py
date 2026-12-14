"""Reuse the preceding arm and hand scan with the EX3 residual source."""
from pathlib import Path
import shutil,sys,subprocess,tempfile
HERE=Path(__file__).resolve().parent.parent

def scan(before,after,target):
    with tempfile.TemporaryDirectory(prefix='surface-',dir=target) as temp:
        root=Path(temp)
        for name in ['gripcheck/Distance.cs','sweep/Linear.cs','palmcheck/run.ps1','armcover/run.ps1']:
            dst=root/name
            dst.parent.mkdir(exist_ok=True)
            shutil.copyfile(HERE/name,dst)
        for file,changes in [('armcover/Inspect.cs',[('tape[0]=="EX2"','tape[0]=="EX3"'),
            ('(tape[2]).S("parent")','(tape[2]).GetProperty("residual").S("copy")')]),
            ('palmcheck/Palm.cs',[('pieces[0]=="EX1"','pieces[0]=="EX3"'),
            ('.Text("source")==original','.GetProperty("residual").Text("copy")==original')])]:
            text=(HERE/file).read_text('utf-8-sig')
            for old,new in changes:
                if text.count(old)!=1:raise ValueError('Surface scanner changed')
                text=text.replace(old,new)
            (root/file).write_text(text,'utf8')
        for tool,args in [('armcover',[]),('palmcheck',['-First','19','-Last','34'])]:
            script=root/tool/'run.ps1'
            subprocess.run(['pwsh','-NoProfile','-File',script,'-Before',before,'-After',after,
                '-Target',target,*args],check=True)
if __name__=='__main__':scan(*[Path(s).resolve(strict=True) for s in sys.argv[1:]])
