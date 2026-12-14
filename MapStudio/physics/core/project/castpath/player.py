"""Set a free arm track against the unmodified built-in grip solver."""
from pathlib import Path
from types import FunctionType
import sys,json,hashlib
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent))
from casttrial import player as trial
from casttrial.player import BASE,document,read,sha,require,local
AREA=BASE/'castpath'

def pair(fixtures,i,r):
    if r['base']=='castinput':
        return trial.pair(fixtures,i,r)
    require(r['base']=='casttrial' and r['mode']=='free','Unknown binding')
    host=local(BASE/'casttrial',r['host'])
    receipt=host/'receipt.json'
    require(sha(receipt)==r['receipt'],'Receipt mismatch')
    stamp=read(receipt)[i]
    candidate=fixtures/f'{i}.directorpack'
    original=host/candidate.name
    require(sha(original)==r['source']==stamp['copy'] and sha(candidate)==r['copy'],'Wrong input')
    old,new=document(original),document(candidate)
    cue,=new['handoffs']
    text=cue['holdTrack']
    require(not old['handoffs'][0].get('holdTrack'),'Unexpected prior track')
    old['handoffs'][0]['holdTrack']=text
    require(old==new,'Unexpected changes')
    prefix,digest,data=text.split('.',2)
    track=json.loads(data)
    require(prefix=='EX1' and digest==r['token']==hashlib.sha256(data.encode()).hexdigest()
        and track['source']==r['source'] and track['plan']==r['fit']==sha(fixtures/f'{i}.target.json')
        and track['world']==stamp['files']['world.json'] and track['states']==stamp['files']['states.json']
        and r['ticks']==[key['tick'] for key in track['keys']],'Changed arm track')
    for key in track['keys']:
        require(key['tick']!=cue['frame'] and not key['give' if key['tick']<cue['frame'] else 'take']['active'],
            'Changed held hand')
    return original,candidate,cue

def bind(f,**kw):
    require(set(kw)<=set(f.__code__.co_names),'Changed player harness')
    return FunctionType(f.__code__,dict(f.__globals__,**kw),f.__name__,f.__defaults__,f.__closure__)

check=bind(trial.check,AREA=AREA,pair=pair)
prepare=bind(trial.prepare,pair=pair)
run=bind(trial.run,AREA=AREA,prepare=prepare,check=check)
if __name__=='__main__':
    if sys.argv[1]=='verify':check(local(AREA,sys.argv[2]))
    else:run(local(AREA,sys.argv[1]),local(BASE/'terrain',sys.argv[2]))
