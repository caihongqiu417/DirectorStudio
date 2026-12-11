using System;
using System.Collections.Generic;
using UnityEngine;

public sealed partial class DirectorApp
{
    public List<Vector3>[] SampleMotionTrails(string actor,string[] joints,int first,int end,int step)
    {
        var result=new List<Vector3>[joints.Length];for(int i=0;i<joints.Length;i++)result[i]=new List<Vector3>();
        if(Exporting||Tracing)return result;
        StopPlayback();
        try
        {
            for(int f=first;f<=end;f+=step)
            {
                EvaluateScene(Project,f);
                for(int i=0;i<joints.Length;i++)
                    if(Stage.TryGetPoseJoint(actor,joints[i],out var pos,out _))result[i].Add(pos);
            }
        }
        finally{EvaluateScene(Project,Frame);}
        return result;
    }
}

