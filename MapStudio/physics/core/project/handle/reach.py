"""Check both performers' native controls in the isolated test runtime."""
from shoulder import *
from contextlib import contextmanager

def rebuild(machine):
    out=fresh('control')
    source=machine/'sources'
    before=read(machine/'binding.json')
    assert machine.parent==AREA and machine.name.startswith('engine-')
    rsp=(machine/'build.rsp').read_text('utf8').replace(str(source/'NativeScan.cs'),str(out/'NativeScan.cs'))
    target=machine/'player/DirectorStudio_Data/Managed/Assembly-CSharp.dll'
    assert digest(target)==before['assembly']
    assert str(target) in rsp
    rsp=rsp.replace(str(target),str(out/'Assembly-CSharp.dll'))
    assert all(str(out) in line for line in rsp.splitlines() if line.strip().startswith('-out:'))
    shutil.copyfile(HERE/'NativeScan.cs',out/'NativeScan.cs')
    (out/'build.rsp').write_text(rsp,'utf8')
    command([UNITY/'NetCoreRuntime/dotnet.exe',UNITY/'DotNetSdkRoslyn/csc.dll','-noconfig','@build.rsp'],out,out/'build.log')
    record=dict(before,assembly=digest(out/'Assembly-CSharp.dll'),scan=digest(out/'NativeScan.cs'),runtime=machine.name,prior=before['assembly'])
    write(out/'binding.json',record)
    return out

@contextmanager
def control(machine,module):
    # Switch only our own private test assembly. The frozen Player, the project
    # and unrelated probing binaries are never touched. Hash-check both copies.
    binding=read(module/'binding.json')
    assert module.parent==machine.parent==AREA and module.name.startswith('control-')
    assert machine.name==binding['runtime'] and machine.name.startswith('engine-')
    binary=machine/'player/DirectorStudio_Data/Managed/Assembly-CSharp.dll'
    meta=machine/'binding.json'
    assert digest(binary)==binding['prior'] and digest(module/binary.name)==binding['assembly']
    previous=read(meta)
    assert previous['assembly']==binding['prior']
    scratch=fresh('restore')
    for f in (binary,meta):
        assert f.resolve().is_relative_to(machine) and not f.is_symlink()
        shutil.copyfile(f,scratch/f.name)
    try:
        for f in (binary,meta):shutil.copyfile(module/f.name,f)
        yield
    finally:
        for f in (binary,meta):shutil.copyfile(scratch/f.name,f)
        assert digest(binary)==binding['prior'] and read(meta)==previous

def reach_trials(d):
    cue,=d['handoffs']
    t=cue['frame']
    r=min(round(.19*d['fps']),cue['approach']//2,(cue['carryEnd']-1-t)//2)
    ticks=list(range(t-2*r,t+3))+[cue['carryEnd']-2,cue['carryEnd']-1]
    tests=[dict(tag='raw',keys=[],ticks=ticks)]
    a,b=axes(d)
    for theta in [125,165]:
        axis=np.cos(np.deg2rad(theta))*a+np.sin(np.deg2rad(theta))*b
        base=dict(balance=True,angle=30,axis=point(axis),ticks=ticks)
        tests.append(dict(tag=f'{theta}_base',keys=[],**base))
        for joint in ['Shoulder','UpperArm','Forearm','Hand']:
            for j in range(3):
                for deg in [-20,20]:
                    x=[0,0,0];x[j]=deg
                    moved=dict(cue,frame=t-r,giverHand=cue['receiverHand'],id=cue['id']+'receive')
                    key=pose(moved,d['fps'],{joint:x},r)
                    tests.append(dict(tag=f'{theta}_{joint}_{"xyz"[j]}{deg}',keys=[],other=[key],**base))
    return tests
if __name__=='__main__':
    machine=local(sys.argv[1])
    module=local(sys.argv[2]) if len(sys.argv)>2 else rebuild(machine)
    with control(machine,module):out=run(machine,{k:reach_trials(d) for k,d in originals().items()},'reach')
    write(out/'control.json',read(module/'binding.json'))
    evaluate(out)
