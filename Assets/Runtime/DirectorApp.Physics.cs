using UnityEngine;

public sealed partial class DirectorApp
{
    DirectorPropBaker propBaker;
    internal bool BakingProp=>propBaker!=null&&propBaker.Busy;
    internal string PhysicsProgress=>propBaker==null?"":propBaker.Progress;
    internal void PhysicsNote(string message){Status=message;}
    internal void BakeProp(StageProp p)
    {
        if(Exporting||Tracing||p==null)return;
        StopPlayback();
        if(propBaker==null)propBaker=gameObject.AddComponent<DirectorPropBaker>();
        propBaker.Begin(this,p,scenery);
    }
    internal void CancelPropBake(){if(BakingProp)propBaker.Cancel();}
    internal bool PropGuide(StageProp p,out Bounds box,out Transform root)
    {
        root=scenery.PropTransform(p.id);box=default;
        if(root==null)return false;
        try{box=PropPhysics.Shape(p,scenery);return true;}
        catch(System.IO.InvalidDataException){return false;}
    }
}
