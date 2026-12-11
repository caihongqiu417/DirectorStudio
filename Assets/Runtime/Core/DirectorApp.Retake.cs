using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using UnityEngine;


public sealed partial class DirectorApp
{
    internal void AcceptRetake(DirectorRetake scope,DirectorRetake.Change change)
    {
        string issue=scope.Problem(Project,change);
        if(!string.IsNullOrEmpty(issue))throw new InvalidOperationException(issue);
        Edit("采用改演 · "+change.field.title,()=>scope.Write(change));change.accepted=true;
    }
    internal List<Texture2D> CompareRetake(DirectorRetake scope,DirectorRetake.Change change)
    {
        string issue=scope.Problem(Project,change);
        if(!string.IsNullOrEmpty(issue))throw new InvalidOperationException(issue);
        int frame=Mathf.Clamp(scope.PreviewFrame(Frame,change),0,Project.duration-1);
        Action restore=scope.SaveField(change);
        try{
            return CaptureMonitors(2,420,320,i=>{
                if(i==1)scope.Write(change);
                EvaluateScene(Project,frame);
            });
        }finally{restore();EvaluateScene(Project,Frame);}
    }
}
