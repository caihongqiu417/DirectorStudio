"""Compare already audited contact proxy families using identical authored poses."""
import sys,json,tempfile
from pathlib import Path
from render import render,Clip,require,retrieve,camera,C,U,digest,here,np

def study(spec):
    views,records=[],[]
    for take,folder in spec:
        v=Clip(take,folder)
        scan=retrieve(folder,'bounds')
        info=retrieve(folder,'summary')
        meta=v.take['metadata']['routebound']
        require(scan['complete'] and not scan['visibleMismatch'] and
            scan['samples']==len(v.rows) and scan['source']==v.reference['source'] and
            scan['proof']==v.reference['proof'] and scan['visibleMinMM']==info['sampled']['closest']['gapMM'],
            '可见几何报告与动作不符')
        if views:
            a=views[0]
            base=a.take['metadata']['routebound']
            require(a.take['frames']==v.take['frames'] and a.fps==v.fps and a.steps==v.steps and
                np.array_equal(v.body[0],a.body[0]) and np.array_equal(v.floor,a.floor) and
                base['source']==meta['source'] and base['time']==meta['time'] and
                a.take['systems']['rigid']['bodies']==v.take['systems']['rigid']['bodies'] and
                records[0]['mesh']==scan['glb'],'动作、走位、箱子或地面不同')
        m=info['impulses']
        v.phase=meta['time']['phase']
        v.peak=info['sampled']['closest']
        v.gaps=m['directSeparations']
        v.share=sum(x['impulse'] for x in v.gaps)/m['scalarImpulse']
        views.append(v)
        records.append(dict(ref=v.reference,mesh=scan['glb'],profile=meta['mannequin'],peak=v.peak,
            detached=len(v.gaps),loaded=m['proxySteps'],share=v.share,strict=v.strict['longestMS']))
    a,b,c=[entry['profile'] for entry in records]
    require(a.get('knee') and b.get('joint') and c.get('pitch') and not c.get('joint') and
        a['share']==b['share'] and c['share']!=a['share'],'比较条件不符')
    return views,records

def confirm(folder,views,records):
    index=retrieve(folder,'film')
    require(records==index['records'],'重开后的记录不一致')
    watch=retrieve(folder/'watch01','report')
    require(not watch['errors'] and not watch['network'] and watch['completed'],'未完成离线播放')
    for side,name in [(1,'front'),(-1,'reverse')]:
        movie=index['movies'][name]
        filename=name+'.mp4'
        require(digest(folder/filename)==movie['sha'] and
            movie['camera']==[x.tolist() for x in camera(views,side,C,U)],'影片或机位与审核不符')
        q,=[q for q in watch['movies'] if q['file']==filename]
        require(q['ended'] and q['rate']==1 and q['fps']==views[0].fps and q['count']==views[0].n,'缺失原速整段')
    print(watch['summary'])

if __name__=='__main__':
    root,*paths=map(Path,sys.argv[1:])
    require(len(paths)==6,'需要三个工程和对应的整面复核目录')
    if (root/'film.json').exists():
        confirm(root,*study(zip(paths[::2],paths[1::2])))
    else:
        root.mkdir(parents=True,exist_ok=True)
        folder=Path(tempfile.mkdtemp(prefix='profiles-',dir=root))
        print(folder,flush=True)
        views,records=study(zip(paths[::2],paths[1::2]))
        labels=['膝部胶囊','膝部轮廓','整腿轮廓']
        movies={name:render(folder,views,side,name,labels) for side,name in [(1,'front'),(-1,'reverse')]}
        (folder/'film.json').write_text(json.dumps(dict(records=records,movies=movies),ensure_ascii=False),encoding='utf8')
