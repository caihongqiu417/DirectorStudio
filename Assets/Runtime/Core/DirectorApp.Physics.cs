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
    internal void TakeHandoffRelease(StageProp p,PropHandoff cue)
    {
        int release=cue.carryEnd;
        if(release<2 || release>=Project.duration || release<=cue.carryStart+1)return;
        var prop=scenery.PropTransform(p.id);
        if(prop==null)return;
        Vector3 position,velocity,angles,angular;
        try{
            // 两个真正由手控制的相邻采样提供离手速度，连同角速度向前推进到松手帧。
            EvaluateScene(Project,release-2);var before=new Pose(prop.position,prop.rotation);
            EvaluateScene(Project,release-1);var last=new Pose(prop.position,prop.rotation);
            velocity=(last.position-before.position)*Project.fps;
            var turn=last.rotation*Quaternion.Inverse(before.rotation);
            turn.ToAngleAxis(out float degrees,out var axis);
            angular=degrees<.0001f?Vector3.zero:axis*(Mathf.DeltaAngle(0,degrees)*Mathf.Deg2Rad*Project.fps);
            position=last.position+velocity/Project.fps;angles=(turn*last.rotation).eulerAngles;
        }finally{EvaluateScene(Project,Frame);}
        Edit("从持物动作取松手姿态",()=>{
            if(p.terrainFollow && StageTerrainGrid.Read(Project.StageAt(release)) is StageTerrainGrid terrain &&
               terrain.Sample(position.x,position.z,out float surfaceHeight))position.y-=surfaceHeight;
            var cfg=p.physics;cfg.start=release;cfg.end=Mathf.Clamp(Mathf.Max(release+Project.fps,cfg.end),release,Project.duration-1);
            cfg.velocity=velocity;cfg.angularVelocity=angular;
            PropAnimation.Sample(p,release,out _,out _,out var scale);
            var key=p.motion.Find(k=>k.frame==release);
            if(key==null){key=new PropTransformKey{frame=release};p.motion.Add(key);}
            key.position=position;key.rotation=angles;key.scale=scale;
        });
    }
    internal bool PropGuide(StageProp p,out Bounds box,out Transform root)
    {
        root=scenery.PropTransform(p.id);box=default;
        if(root==null)return false;
        try{box=PropPhysics.Shape(p,scenery);return true;}
        catch(System.IO.InvalidDataException){return false;}
    }
}
