"""Two actual Player poses plus a separate, explicitly linearized replay."""
from search import HERE,BASE,local,folder,load,write,sha,command,sys,os,UNITY,shutil
import json,struct

def views(passed,idx):
    out=folder('views')
    audit=load(passed/(idx+'.audit.json'))
    stage=local(audit['readback'])
    check=local(audit['check'])
    before=load(check/(idx+'.audit.json'))
    private=local(load(stage/'run.json')['engine'])
    sources=[BASE/'early'/before['folder']/('early'+idx+'-after'),stage/('early'+idx)]
    jobs=[]
    for label,source,signature in zip(['before','after'],
            [BASE/'review08'/(idx+'-avoid.directorpack'),sources[1].with_suffix('.directorpack')],
            [audit['source'],audit['copy']],strict=True):
        target=out/(label+'.directorpack')
        shutil.copyfile(source,target)
        assert sha(target)==signature
        jobs.append(dict(label=label,file=str(target),skeleton=True))
    write(out/'input.json',dict(jobs=jobs))
    os.environ['DIRECTOR_CPU_READBACK']=str(out)
    app=private/'player/DirectorStudio.exe'
    command([app,'-batchmode','-nographics','-disable-gpu-skinning','-noaudio','-job-worker-count','1',
        '-logFile',out/'player.log'],app.parent,out/'stdout.log',720)
    logged=(out/'player.log').read_text('utf8',errors='replace')
    assert 'READBACK_COMPLETE' in logged and 'NullGfxDevice' in logged
    raster=(HERE.parent/'player/Raster.cs').read_text('utf8')
    raster=raster.replace('input.ReadSingle();input.ReadSingle();','')
    (out/'Raster.cs').write_text(raster,'utf8')
    dot=UNITY/'NetCoreRuntime/dotnet.exe'
    lib=next((dot.parent/'shared/Microsoft.NETCore.App').glob('6.*'))
    refs=['-r:"'+str(lib/(name+'.dll'))+'"' for name in ['mscorlib','System.Private.CoreLib','System.Runtime',
                'System.Numerics.Vectors','System.IO','System.Collections','System.Text.Encoding']]
    (out/'render.rsp').write_text('\n'.join(['-nologo','-nostdlib+','-target:exe','-langversion:9','-optimize+','-parallel-',
        '-out:Raster.dll','Raster.cs']+refs),'utf8')
    command([dot,UNITY/'DotNetSdkRoslyn/csc.dll','-noconfig','@render.rsp'],out,out/'render.log')
    write(out/'Raster.runtimeconfig.json',dict(runtimeOptions=dict(tfm='net6.0',
        framework=dict(name='Microsoft.NETCore.App',version=lib.name))))
    for i,(label,stem) in enumerate(zip(['before','after'],sources)):
        states=load(stem.with_suffix('.states.json'))['states']
        sample=load(out/(label+'.unity.json'))
        assert sample['duration']==len(states)==before['duration']
        poses=[]
        for n,state in enumerate(states):
            row=state['row']
            pose={}
            for actor in sample['actors']:
                size=len(actor['joint'])
                points=actor['points'][n*size:(n+1)*size]
                joints=dict(zip(actor['joint'],points,strict=True))
                for hand in row['hands']:
                    if hand['actor']==actor['id']:assert hand['wrist']==joints[hand['hand']+'Hand']
                pose[actor['id']]=joints
            poses.append(dict(tick=n,actors=pose,take=state['take']))
        write(out/(label+'.json'),poses)
        if i==0:
            with (out/'anchors.bin').open('xb') as f:
                for state in states:
                    p=state['row']['position']
                    f.write(struct.pack('<fff',*(p[k] for k in 'xyz')))
        command([dot,'Raster.dll','anchors.bin',stem.with_suffix('.bin'),label+'.rgb'],out,out/(label+'.log'))
    write(out/'data.json',dict(passed=passed.name,id=idx,source=audit['source'],copy=audit['copy']))

if __name__=='__main__':views(local(sys.argv[1]),str(int(sys.argv[2])))
