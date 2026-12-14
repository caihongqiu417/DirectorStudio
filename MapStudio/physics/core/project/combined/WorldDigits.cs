using System;
using System.Collections.Generic;
using UnityEngine;

internal sealed partial class ActorHandGrip {
    internal ReadbackProbe.DigitPoints WorldJoints(int tick){
        var result=new ReadbackProbe.DigitPoints {tick=tick};
        for(int i=0;i<fingers.Length;i++){
            var f=fingers[i];
            if(f==null)continue;
            for(int j=0;j<f.joints.Length;j++){
                var pos=f.joints[j].position;
                result.joints.Add(new ReadbackProbe.WorldDigit{id=i+"."+j,x=pos.x,y=pos.y,z=pos.z});
            }
        }
        return result;
    }
}
public sealed partial class ReadbackProbe {
    [Serializable] public class WorldDigit {
        public string id;
        public float x,y,z;
    }
    [Serializable] public class DigitPoints {
        public int tick;
        public List<WorldDigit> joints=new List<WorldDigit>();
    }
    [Serializable] public class HandPoints {
        public List<DigitPoints> frames=new List<DigitPoints>();
    }
}
