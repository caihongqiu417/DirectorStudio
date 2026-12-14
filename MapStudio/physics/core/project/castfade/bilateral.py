"""Compare the nearer separating side while preserving full contact and authored tracks."""
import sys
from pathlib import Path
import player

def nearer(text):
    line='if(lift>0)ShiftWrist((lift+.0005f)*outward,1);'
    player.require(text.count(line)==1,'Unexpected clearance evaluation')
    return text.replace(line,'''bool transition=weight<1 && string.IsNullOrEmpty(q.holdTrack);
        if(transition && lift>0){
            float opposite=grip.OuterClearance(prop,-outward);
            if(opposite<lift){lift=opposite;outward=-outward;}
        }
        if(lift>0)ShiftWrist((lift+.0005f)*outward,transition?Mathf.Clamp01(weight):1);''')

if __name__=='__main__':
    player.replace=nearer
    if sys.argv[1]=='verify':player.check(player.local(player.AREA,sys.argv[2]))
    else:player.run(player.local(player.trial.AREA,sys.argv[1]),player.local(player.BASE/'terrain',sys.argv[2]))
