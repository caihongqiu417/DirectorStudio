"""Recheck the actual rehearsal and retain remaining glove intersections."""
from pathlib import Path
import hashlib,json,sys


def need(ok,label):
    if not ok:raise ValueError(str(label))


def read(file):
    return json.loads(file.read_bytes())


def sha(file):
    with file.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()


def check(host,results):
    manifest=read(host/'receipt.json')
    log=(host/'player.log').read_text('utf8',errors='replace')
    need('READBACK_COMPLETE' in log and 'NullGfxDevice' in log and log.count('WORLD_REVERSE_OK')==2 and
         log.count('RESTORED_PREVIEW')==2,'Incomplete history')
    for name,digest in manifest['files'].items():
        need(Path(name).name==name and sha(host/name)==digest,'Different run '+name)
    need(sha(host/'Assembly-CSharp.dll')==read(host/'build.json')['assembly'],'Unexpected assembly')
    for i in ['0','1']:
        k=i+'.'
        native=results/(k+'native.json')
        values=read(native)
        world=read(results/(k+'worldcheck.json'))
        plan=read(host/(k+'target.json'))
        need(sha(native)==world['measurement'] and sha(host/'receipt.json')==world['receipt'],'Unbound report')
        for name,key in [('mesh.gz','mesh'),('directorpack','copy'),('states.json','states'),('target.json','target')]:
            need(values[key]==manifest['files'][k+name],'Source changed')
        need(not values['issues'] and values['flagged']==0 and values['minimumMm']>0 and values['padShiftMm']==0,
             'Hand-to-object check')
        need(values['vertexMaxMm']<.001 and values['localMaxDegrees']<.001 and values['patchMaxErrorMm']<.001,'Pose precision')
        need(world['worldMaxMm']<.001 and world['worldMaxDegrees']<.001,'Bone displacement')
        need(world['checkedReverse']==len(plan['frames'])==len(values['rows']),'Truncated playback')
        need(world['adjustedJoints']==sum(len(f['joints']) for f in plan['frames']),'Missing joints')
        need(values['skinPeak']==0 and values['maxOtherLineIncreaseMm']<=0,'Increased self crossings')
        for t,row in enumerate(values['rows']):
            need(row['tick']==t and not row['flags'] and len(row['closest'])==10,'Incomplete scan')
            if t in plan['active']:
                need(len(row['fingers'])==2 and all(0<f['actual']['patch']<min(f['before']['patch'],2.5)
                    for f in row['fingers']),'Unverified fingertip gap')
        print(i,'verified for preview only, peak new glove pairs',values['peakNewOtherPairs'])


if __name__=='__main__':
    check(*(Path(p).resolve(strict=True) for p in sys.argv[1:]))
