"""Check completed streams and extract a few rows from the encoded frames."""
from pathlib import Path
from hashlib import sha256
import json,subprocess,tempfile,sys
from PIL import Image

base=Path(sys.argv[1])
manifest=json.loads((base/'film.json').read_bytes())
folder=Path(tempfile.mkdtemp(prefix='review-',dir=base.parent))
print(folder)
seen={}
for index,record in enumerate(manifest['sources']):
    before,after=record['inputs']
    metrics=record['metrics']
    assert before['source']==metrics['before'] and after['source']==metrics['after']
    assert before['fps']==after['fps'] and before['hz']==after['hz']
    sheet=Image.new('RGB',(1600,1446))
    for v,side in enumerate(('side','other')):
        name=str(index)+'-'+side
        movie=base/(name+'.mp4')
        entry=manifest['movies'][name]
        assert sha256(movie.read_bytes()).hexdigest()==entry['sha256']
        stream=entry['stream']
        count=metrics['frames']
        assert int(stream['nb_read_frames'])==count and stream['avg_frame_rate']==str(after['fps'])+'/1'
        picks=[round(.48*count),round(.58*count),round((.88 if index==2 else .81)*count)]
        decode=subprocess.Popen(['ffmpeg','-v','error','-nostdin','-threads','1','-filter_threads','1',
            '-i',movie,'-vf','scale=800:482','-pix_fmt','rgb24','-threads','1','-f','rawvideo','pipe:1'],
            stdout=subprocess.PIPE)
        frames=[]
        for tick in range(count):
            pixels=decode.stdout.read(800*482*3)
            if len(pixels)!=800*482*3:raise ValueError('丢帧')
            frames.append(sha256(pixels).hexdigest())
            if tick in picks:
                sheet.paste(Image.frombytes('RGB',(800,482),pixels),(v*800,picks.index(tick)*482))
        if decode.stdout.read() or decode.wait() or len(set(frames))!=count:raise ValueError('片长异常或有重复帧')
        seen[name]=dict(count=count,picks=picks,digest=frames)
    sheet.save(folder/(str(index)+'.png'))
(folder/'decoded.json').write_text(json.dumps(seen),encoding='utf8')
