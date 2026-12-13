"""Software depth pass on the measured BakeMesh output, no game rendering."""
from sample import local,load,create,write,sys,BASE,HERE,UNITY,command,sha
import struct

def build(out):
    code=(HERE.parent/'player/Raster.cs').read_text('utf8')
    for src,dst in [
      ('static V Read(BinaryReader r)', '''static byte[][] fingers=new byte[4][];
        static V[] inks={new V(235,146,83),new V(240,103,127),new V(244,197,71),new V(103,220,176),
            new V(100,173,240),new V(182,142,243)};
        static V Read(BinaryReader r)'''),
      ('int count=r.ReadInt32();','int baseTriangle=0;int count=r.ReadInt32();'),
      ('colors.Add(c);','colors.Add(channel==0?inks[fingers[channel][baseTriangle+i]]:c);'),
      ('vertices.Add(Read(r));colors.Add(channel==0?inks[fingers[channel][baseTriangle+i]]:c);\n                }',
       'vertices.Add(Read(r));colors.Add(channel==0?inks[fingers[channel][baseTriangle+i]]:c);\n                }\n                baseTriangle+=triangles;'),
      ('var camera=new Raster();','''var camera=new Raster();
        using var digits=new BinaryReader(File.OpenRead(args[3]));
        for(int c=0;c<4;c++)fingers[c]=digits.ReadBytes(digits.ReadInt32());'''),
      ('input.ReadSingle();input.ReadSingle();',''),
      ('scale=close?1560:310;','scale=close?2050:310;'),
      ('int grid=close?78:62;', 'int grid=close?102:62;'),
      ('rgb[idx*3]=(byte)face.X;rgb[idx*3+1]=(byte)face.Y;rgb[idx*3+2]=(byte)face.Z;',
       '''float line=scale>1000&&Math.Min(u,Math.Min(v,1-u-v))<.027f?.7f:1f;
       rgb[idx*3]=(byte)(face.X*line);rgb[idx*3+1]=(byte)(face.Y*line);rgb[idx*3+2]=(byte)(face.Z*line);''')]:
        assert code.count(src)==1,src
        code=code.replace(src,dst)
    (out/'Raster.cs').write_text(code,'utf8')
    exe=UNITY/'NetCoreRuntime/dotnet.exe'
    sdk=next((exe.parent/'shared/Microsoft.NETCore.App').glob('6.*'))
    refs=['-r:"'+str(sdk/(n+'.dll'))+'"' for n in ('mscorlib','System.Private.CoreLib','System.Runtime',
      'System.Numerics.Vectors','System.IO','System.Collections','System.Text.Encoding')]
    (out/'render.rsp').write_text('\n'.join(['-nologo','-nostdlib+','-target:exe','-langversion:9','-optimize+',
      '-parallel-','-out:Raster.dll','Raster.cs']+refs),'utf8')
    command([exe,UNITY/'DotNetSdkRoslyn/csc.dll','-noconfig','@render.rsp'],out,out/'compile.log')
    write(out/'Raster.runtimeconfig.json',dict(runtimeOptions=dict(tfm='net6.0',
        framework=dict(name='Microsoft.NETCore.App',version=sdk.name))))
    return exe

def render(report):
    out=create('views')
    exe=build(out)
    refs=[BASE/'early/replay-e8dp_dkn/0-after',BASE/'sweep/views-5_8sb_zm/after']
    for i,ref in enumerate(refs):
        name=str(i)
        body=load(ref.with_suffix('.unity.json'))
        for tag in ['source','sdk']:
            metrics=load(report/(name+'.'+tag+'.json'))
            assert sha(ref.with_suffix('.directorpack'))==metrics['copy']
            path=local(metrics['source'])/name
            states=load(path.with_suffix('.states.json'))['states']
            actors=[]
            anchors=out/(name+'.bin')
            if tag=='source':
                with anchors.open('xb') as stream:
                    for state in states:
                        p=state['row']['hands'][metrics['giving']]['palm']
                        stream.write(struct.pack('<fff',*(p[k] for k in 'xyz')))
            for t,state in enumerate(states):
                bones={}
                for actor in body['actors']:
                    count=len(actor['joint'])
                    points=actor['points'][count*t:count*(t+1)]
                    joints=dict(zip(actor['joint'],points,strict=True))
                    for hand in state['row']['hands']:
                        if hand['actor']==actor['id']:assert joints[hand['hand']+'Hand']==hand['wrist']
                    bones[actor['id']]=joints
                actors.append(bones)
            if tag=='source':write(out/(name+'.joints.json'),actors)
            else:assert actors==load(out/(name+'.joints.json'))
            outfile=out/(name+'.'+tag+'.rgb')
            command([exe,'Raster.dll',anchors,path.with_suffix('.bin'),outfile,path.with_suffix('.digits.bin')],out,
                out/(outfile.name+'.log'))
            print(outfile.name,flush=True)
    write(out/'input.json',dict(report=report.name))

if __name__=='__main__':render(local(sys.argv[1]))
