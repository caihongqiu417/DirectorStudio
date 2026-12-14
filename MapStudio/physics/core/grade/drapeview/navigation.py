"""Bind all six decoded movies, source meshes and review events to a local page."""
import json
from evidence import sys,Path,HERE,CLIPS,VERSIONS,sha,read,save,need,subprocess,source

def video(path):
    raw=subprocess.check_output(['ffprobe','-v','error','-threads','1','-count_frames','-show_entries',
        'stream=codec_type,codec_name,width,height,pix_fmt,r_frame_rate,avg_frame_rate,nb_read_frames,duration',
        '-of','json',str(path)])
    stream,=json.loads(raw)['streams']
    need(stream['codec_type']=='video'and stream['codec_name']=='h264' and stream['pix_fmt']=='yuv420p'
         and stream['width']==1440 and stream['height']==800 and stream['avg_frame_rate']=='24/1'
         and stream['r_frame_rate']=='24/1' and int(stream['nb_read_frames'])==124
         and abs(float(stream['duration'])-124/24)<1e-5,'unexpected movie')
    return dict(file=path.name,sha=sha(path),bytes=path.stat().st_size)

def manifest(root,out):
    clips=[]
    for index,study in enumerate(CLIPS):
        rep,take,meta,xyz,versions,audit=source(root,index)
        event_file=out/f'{index}.events.json'
        event=read(event_file)
        need(rep['input']==event['source'] and rep['binary']==event['actor'] and study==event['study'],'stale events')
        record=dict(index=index,study=study,source=rep['input'],actor=rep['binary'],report=sha(audit.parent/'report.json'),
            project=rep['file'],audit=audit.name,auditReport=sha(audit/'report.json'),fps=24,frames=124,
            events=dict(file=event_file.name,sha=sha(event_file)),views={},variants=[])
        for name in ['front','close','back']:
            record['views'][name]=video(out/f'{index}-{name}.mp4')
            record['views'][name]['camera']=sha(out/f'{index}-{name}.camera.json')
        for key,v in zip(VERSIONS,event['versions'],strict=True):
            need(v['key']==key and v['proof']==rep['versions'][key]['proof'] and v['audit']==sha(audit/(key+'.json')),
                 'changed version')
            summary={n:v[n]for n in ['key','token','proof','audit','delta','firstProxy','firstMesh','firstIntervalEnd',
                                        'nearest','peakFrame','peakMm','settled','unresolved']}
            summary['pending']=[dict(tick=r['tick'],interval=r['pending'],exact=r['unsure'])for r in v['rows']
                                if r['pending']or r['unsure']]
            summary['crossings']=[r['tick']for r in v['rows']if r['cross']]
            record['variants'].append(summary)
        clips.append(record)
    return dict(schema='cine/drape-view@1',fps=24,frames=124,clips=clips)

def publish(root,out):
    data=manifest(root,out)
    path=out/'navigation.json'
    if path.exists():need(read(path)==data,'refuse to replace navigation')
    else:save(path,data)
    print(path,sha(path),flush=True)
    template=HERE/'review.html'
    if template.exists():
        inline=json.dumps(data,ensure_ascii=False,allow_nan=False,separators=(',',':')).replace('<',r'\u003c')
        html=template.read_text('utf8').replace('/*INLINE_DATA*/',inline)
        with (out/'index.html').open('x',encoding='utf8')as f:f.write(html)

if __name__=='__main__':publish(*(Path(p).resolve(strict=True) for p in sys.argv[1:3]))
