"""Pure string wiring into a private host build, never the shared editor."""
from pathlib import Path

SOURCE=Path(__file__).with_name('HoldTrack.cs')


def integrate(contact, playback):
    start='public class PropHandoff'
    if contact.count(start)!=1 or 'holdTrack' in contact or 'ApplyHoldTrack(' in playback:
        raise ValueError('Unexpected or previously modified source')
    index=contact.index('{',contact.index(start))+1
    contact=contact[:index]+'\n    public string holdTrack="";\n    internal PropHandoff HoldBinding(){var copy=(PropHandoff)MemberwiseClone();copy.holdTrack="";return copy;}'+contact[index:]
    reset='contactsNow.Clear();fingerContacts.Clear();'
    run='foreach(var item in activeTransfers.Values)Carry(frame,item,exchanges[item],propRoot(item.prop),project.props.Find(p=>p.id==item.prop));'
    if playback.count(reset)!=1 or playback.count(run)!=1:
        raise ValueError('Contact evaluation order changed')
    playback=playback.replace(reset,'holdStates.Clear();'+reset)
    playback=playback.replace(run,run+'''
        foreach(var item in activeTransfers.Values)
            if(!String.IsNullOrEmpty(item.holdTrack))
                ApplyHoldTrack(project,frame,item,project.props.Find(p=>p.id==item.prop),propRoot(item.prop));''')
    return contact,playback
