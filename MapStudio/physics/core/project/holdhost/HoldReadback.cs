using System;
using System.IO;
using UnityEngine;

// Private player preview, after evaluating the source animation and grip.
// The next seek must restore the original pose without an accumulated offset.
public sealed partial class ReadbackProbe
{
    [Serializable] class FitRow {
        public int tick;
        public Vector3 before,delta;
    }
    [Serializable] class FitClip {
        public string prop;
        public FitRow[] frames;
    }
    FitClip fit;
    bool shifted;

    void PreviewFit(int tick,string id,Transform prop) {
        var row=fit.frames[tick];
        if(fit.prop!="prop:"+id || row.tick!=tick || (row.before-prop.position).sqrMagnitude>1e-10f)
            throw new InvalidDataException("Unmatched source pose "+id+" F"+tick+" "+prop.position+" "+row.before);
        shifted=row.delta.sqrMagnitude>0;
        if(shifted)prop.position+=row.delta;
    }

    void RestoreFit(string id,Transform prop){
        int count=0;
        foreach(var row in fit.frames){
            if(row.delta.sqrMagnitude==0)continue;
            app.Seek(row.tick);
            if((prop.position-row.before).sqrMagnitude>1e-10f)
                throw new InvalidDataException("Failed to restore "+id+" F"+row.tick);
            count++;
        }
        Debug.Log("RESTORED_PREVIEW "+id+" "+count);
    }
}
