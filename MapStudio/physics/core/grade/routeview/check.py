"""Resample the three measured versions and verify the exact two local film files."""
from pathlib import Path
import sys,json
from render import digest,study,require,camera,C,U

def check(folder,paths):
    actual=json.loads((folder/'film.json').read_bytes())
    require(len(paths)==6,'需要三组工程与审核')
    views,records=study(zip(paths[::2],paths[1::2]))
    require(records==actual['records'],'影片对应的工程或指标已改变')
    require(set(actual['movies'])=={'front','reverse'},'缺少反面或正面')
    play=json.loads((folder/'watch01/report.json').read_bytes())
    require(play['completed'] and not play['network'] and not play['errors'],'原速检查未完成')
    require(len(play['movies'])==2,'原速记录数量不符')
    for name,side in [('front',1),('reverse',-1)]:
        b=actual['movies'][name]
        clip=name+'.mp4'
        require(digest(folder/clip)==b['sha'],'原速影片改变')
        require(b['camera']==[x.tolist() for x in camera(views,side,C,U)],'固定机位改变')
        q,=[q for q in play['movies'] if q['file']==clip]
        require(q['ended'] and q['rate']==1 and q['fps']==views[0].fps and
                q['count']==q['observed']==max(v.n for v in views)==int(b['stream']['nb_read_frames'])
                and not q['dropped'] and not q['lateFrames'],'原速片漏帧或迟帧')
    print('Verified',play['summary'])
if __name__=='__main__':
    check(Path(sys.argv[1]),list(map(Path,sys.argv[2:])))
