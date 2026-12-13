"""Regression checks on local references, genuine edit captures, and deliberately missing targets."""
import shutil,sys
from time import perf_counter
from detail import Anchor, Paint, Detail, read, rgb, save, np, Path, json, render
from geometry import matrix
from ablation import jobs
from score import mae, same_camera
from review import sheet,labels


def different(a,b):
    return int(np.any(a!=b,axis=-1).sum())


def check(root,shots,dest,review=None):
    dest.mkdir()
    weights=root/'net3/paint.npz'
    material=root/'material-net/paint.npz'
    model=Paint(weights)
    mat=Paint(material)
    data=json.loads((shots/'test/sequence.json').read_text('utf8'))
    keys=data['keys']
    f=read(shots/'test',0)
    seed=rgb(shots/'test/frames/0000/beauty.png')
    anchor=Anchor(f,seed,model(matrix(f))[0])
    ref,alpha=anchor.reproject(f)
    # The reference must not jump across objects or across a surface of the same object.
    solid=f['id']>2
    assert (alpha[solid]>.99).mean()>.95
    for failure in (dict(id=f['id']+10),dict(depth=f['depth']+1),dict(normal=255-f['normal'])):
        _,a=anchor.reproject(dict(f,**failure))
        assert not np.any(a[solid])
    stream=Detail(model)
    expected,empty=stream.step(f,0,'cold',keys)
    assert not empty.any()
    for reason in ('cut','jump','scope','keys','reset'):
        stream.step(f,0,'live',keys,first=seed,cut=True)
        if reason=='reset':
            stream.reset()
        result,mask=stream.step(f,2 if reason=='jump' else 1,'proposal' if reason=='scope' else 'live',
            keys+['new'] if reason=='keys' else keys,cut=reason=='cut')
        assert not mask.any() and np.array_equal(result,expected)
    try:
        stream.step(f,2,'live',keys,first=seed)
    except ValueError:
        pass
    else:
        raise AssertionError('接受了中途插入的成景')
    # Physically omit all future colour and every material draft.
    bare=dest/'bare'
    bare.mkdir()
    (bare/'sequence.json').write_text(json.dumps(dict(data,track=data['track'][:2])),'utf8')
    for j in ('0000','0001'):
        (bare/'frames'/j).mkdir(parents=True)
        for file in ('block.png','depth.png','normal.png','id.png','camera.json'):
            shutil.copyfile(shots/'test/frames'/j/file,bare/'frames'/j/file)
    render(bare,weights,dest/'out',first=shots/'test/frames/0000/beauty.png')
    assert np.array_equal(rgb(dest/'out/0001.png'),rgb(root/'final/reverse/0001.png'))
    # Test both physical channels without any first-frame colour. Simulate proposal scope
    # switches by supplying a reference to the previous revision before processing each edit.
    report={}
    for sample,shot in enumerate((0,9)):
        frames={}
        for case in ('test','swap','dark','undo'):
            index=shot if case=='test' else sample
            source=shots/case
            frame=read(source,index)
            known=read(source,index,material=True)
            if case!='test':
                assert same_camera(frame,frames['test'])
            detail=Detail(model)
            detail.step(f,0,'previous',keys,first=seed)
            t=perf_counter()
            block,mask=detail.step(frame,1,case,keys)
            elapsed=1000*(perf_counter()-t)
            assert not mask.any() and detail.anchor is None
            asset,_=Detail(mat).step(known,0,case,keys)
            beauty=rgb(source/'frames'/f'{index:04d}'/'beauty.png')
            frames[case]=dict(frame,net=block,surface=known['surface'],asset=asset,beauty=beauty)
            for key in ('net','asset'):
                save(dest/f'{case}-{shot}-{key}.png',frames[case][key])
            change={k:different(frames['test'][k],frames[case][k]) for k in ('block','surface','net','asset','beauty')}
            report[f'{case}-{shot}']=dict(changed=change,ms=elapsed,
                depthChanged=int((frames['test']['depth']!=frame['depth']).sum()),
                idChanged=int((frames['test']['id']!=frame['id']).sum()),
                error={k:mae(frames[case][k].astype(np.float32)-beauty) for k in ('net','asset')})
            if case=='undo':
                assert not any(change.values()), change
        tags=['net','asset','beauty']
        for kind,title in (('swap','立柱换位'),('dark','关闭窗灯')):
            labels.update({'net':'几何网络 · 无首帧','asset':'材质网络 · 无首帧','beauty':'原版成景'})
            after={}
            for k in tags:
                labels[k+'2']=title+'  |  '+labels[k]
                after[k+'2']=frames[kind][k]
            sheet(dict(frames['test'],**after),tags+[k+'2' for k in tags],
                  f'{title}    /    机位 {shot}     ·     修改前与修改后').save(dest/f'{kind}-{shot}.png')
    # Verify the same raw inputs can run mirrored (relabelling the X camera axis too).
    def flip(frame):
        m={k:v[:,::-1].copy() for k,v in frame.items() if v.ndim==3 or k in ('id','depth')}
        m['normal'][...,0]=255-m['normal'][...,0]
        m['normal'][m['id']==0]=0
        m['projection']=frame['projection'].copy()
        m['projection'][0,2:]*=-1
        m['cameraToWorld']=frame['cameraToWorld'].copy()
        m['cameraToWorld'][:,0]*=-1
        return m
    mirror={}
    for name,(src,start,end) in jobs(review or root.parent,shots).items():
        one=read(src,start)
        i=(start+end)//2-1
        two=read(src,i)
        first=rgb(src/'frames'/f'{start:04d}'/'beauty.png')
        tables=json.loads((src/'sequence.json').read_text('utf-8-sig'))['keys']
        s=Detail(model)
        s.step(flip(one),0,'turn',tables,first=first[:,::-1].copy())
        candidate,_=s.step(flip(two),1,'turn',tables)
        mirror[name]=dict(index=i,mae=mae(candidate[:,::-1].astype(np.float32)-rgb(root/'final'/name/f'{i:04d}.png')))
    summary=dict(checks=['id','depth','normal','cut','jump','scope','keys','reset','lateFirst','noFuture','undo'],
                 edits=report,mirrored=mirror)
    (dest/'tests.json').write_text(json.dumps(summary,indent=2),'utf8')
    print(json.dumps(summary,indent=2))


if __name__=='__main__':
    check(*map(Path,sys.argv[1:]))
