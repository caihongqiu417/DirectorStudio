"""Read Zstandard mesh streams in order; never write expanded triangles to disk."""
from lab import *
from compression import zstd
import struct
RASTER=BASE/'gripcheck/views-3zxu75yd'
RUNTIME=UNITY/'NetCoreRuntime/dotnet.exe'
SIZE=480*276*3
def build_renderer(out):
    text=(RASTER/'Raster.cs').read_text('utf8')
    for before,after in [('File.OpenRead(args[1])','Console.OpenStandardInput()'),
        ('while(input.BaseStream.Position<input.BaseStream.Length)','while(index<int.Parse(args[1]))'),
        ('camera.View(result,mesh.points,mesh.colors,target,false,sign);',''),
        ('scale=close?2050:310','scale=close?1320:310'),
        ('channel==0?inks','channel==selected?inks'),
        ('static byte[][] fingers','static int selected;static byte[][] fingers'),
        ('var camera=new Raster();','selected=int.Parse(args[4]);var camera=new Raster();')]:
        assert text.count(before)==1
        text=text.replace(before,after)
    (out/'Raster.cs').write_text(text,'utf8')
    rsp=(RASTER/'render.rsp').read_text('utf8')
    assert '-out:Raster.dll' in rsp
    reference=next(s for s in rsp.splitlines() if 'System.IO.dll' in s)
    (out/'render.rsp').write_text(rsp+'\n'+reference.replace('System.IO.dll','System.Console.dll')+'\n','utf8')
    shutil.copyfile(RASTER/'Raster.runtimeconfig.json',out/'Raster.runtimeconfig.json')
    cmd([RUNTIME,UNITY/'DotNetSdkRoslyn/csc.dll','-noconfig','@render.rsp'],out,out/'build.log')
def raster(out,report,k):
    _,ref,d=baseline(k)
    idx=report['receiverIndex']
    source=HANDLE/ref['mesh']
    target=local(report['mesh'])
    frames=read(source/(k+'.states.json'))['states']
    anchor=out/(k+'.anchor')
    with anchor.open('xb') as stream:
        for row in frames:
            p=row['row']['hands'][idx]['palm']
            stream.write(struct.pack('<fff',p['x'],p['y'],p['z']))
    for label,mesh in [('before',source),('after',target)]:
        binary=mesh/(k+'.bin.zst')
        pixels=out/(k+'.'+label+'.rgb')
        args=[RUNTIME,out/'Raster.dll',anchor,str(len(frames)),pixels,mesh/(k+'.digits.bin'),str(idx)]
        with zstd.open(binary,'rb') as raw,subprocess.Popen(args,stdin=subprocess.PIPE,cwd=out,
                creationflags=subprocess.CREATE_NO_WINDOW|subprocess.BELOW_NORMAL_PRIORITY_CLASS) as proc:
            shutil.copyfileobj(raw,proc.stdin,1024*1024)
            proc.stdin.close()
            assert proc.wait()==0
        assert pixels.stat().st_size==SIZE*2*len(frames)
        print(k,label,pixels.stat().st_size,flush=True)
if __name__=='__main__':
    audit=local(sys.argv[1])
    out=fresh('views')
    build_renderer(out)
    for k,report in read(audit/'report.json').items():raster(out,report,k)
    write(out/'report.json',dict(audit=audit.name,renderer=sha(out/'Raster.dll')))
