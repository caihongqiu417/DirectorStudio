using UnityEngine;

/* 从当前动作的双脚姿势，求它们在真实地形网格上的高度和坡向。双腿共用一次骨盆调整。 */
internal sealed class ActorTerrainFeet
{
    readonly Transform pelvis,actor;
    readonly Leg[] legs;
    Vector3 originalPelvis;
    bool movedPelvis;

    sealed class Leg
    {
        internal readonly Transform thigh,knee,ankle;
        internal readonly Vector3 sole;
        internal readonly float length;
        internal Vector3 goal,pole;
        internal Quaternion rotation;
        internal bool changed;

        internal Leg(Transform actor,Transform thigh,Transform knee,Transform ankle){
            this.thigh=thigh;this.knee=knee;this.ankle=ankle;
            length=Vector3.Distance(thigh.position,knee.position)+Vector3.Distance(knee.position,ankle.position);
            // 根节点平面是素材的落脚基准。把踝下参考点存为踝局部坐标，抬脚时跟随原动作。
            var point=ankle.position;point.y=actor.position.y;sole=ankle.InverseTransformPoint(point);
        }
        internal void Plan(StageTerrainGrid grid,float ground,Transform actor){
            goal=ankle.position;rotation=ankle.rotation;changed=false;
            var ray=(ankle.position-thigh.position).normalized;
            pole=Vector3.ProjectOnPlane(knee.position-thigh.position,ray);
            if(pole.sqrMagnitude<length*length*.000016f)pole=actor.forward;

            var point=ankle.TransformPoint(sole);
            if(!grid.Sample(point.x,point.z,out float y))return;
            // 在一只脚的支撑范围取四个高度，避免踩到三角面边界时踝关节突然改变方向。
            float r=length*.075f;
            Vector3 normal=Vector3.up;
            if(grid.Sample(point.x+r,point.z,out float east) && grid.Sample(point.x-r,point.z,out float west) &&
               grid.Sample(point.x,point.z+r,out float north) && grid.Sample(point.x,point.z-r,out float south))
                normal=new Vector3(west-east,2*r,south-north).normalized;
            float delta=y-ground;
            if(Mathf.Abs(delta)<.00001f && normal.y>.999999f)return;
            // 离地时逐渐减弱坡向修正，仍保留源步态的抬脚幅度和脚掌滚动。
            float clearance=point.y-actor.position.y;
            float stance=1-Mathf.SmoothStep(0,1,Mathf.InverseLerp(length*.04f,length*.22f,clearance));
            var tilt=Quaternion.Slerp(Quaternion.identity,Quaternion.FromToRotation(Vector3.up,normal),stance);
            goal=point+Vector3.up*delta-tilt*(point-ankle.position);
            rotation=tilt*ankle.rotation;changed=true;
        }
        internal float NeededDrop(){
            var delta=goal-thigh.position;
            float reach=Vector3.Distance(thigh.position,knee.position)+Vector3.Distance(knee.position,ankle.position);
            float horizontal=delta.x*delta.x+delta.z*delta.z;
            return Mathf.Max(0,-delta.y-Mathf.Sqrt(Mathf.Max(0,reach*reach-horizontal)));
        }
        internal void Solve(Vector3 forwardAxis){
            var hip=thigh.position;var delta=goal-hip;
            float a=Vector3.Distance(hip,knee.position),b=Vector3.Distance(knee.position,ankle.position);
            if(a<=.00001f || b<=.00001f || delta.sqrMagnitude<1e-10f)return;
            var direction=delta.normalized;
            float d=Mathf.Clamp(delta.magnitude,Mathf.Abs(a-b)+.00001f,a+b-.00001f);
            var bend=Vector3.ProjectOnPlane(pole,direction);
            if(bend.sqrMagnitude<1e-10f)bend=Vector3.ProjectOnPlane(forwardAxis,direction);
            float along=(a*a+d*d-b*b)/(2*d);
            var targetKnee=hip+direction*along+bend.normalized*Mathf.Sqrt(Mathf.Max(0,a*a-along*along));
            thigh.rotation=Quaternion.FromToRotation(knee.position-hip,targetKnee-hip)*thigh.rotation;
            knee.rotation=Quaternion.FromToRotation(ankle.position-knee.position,goal-knee.position)*knee.rotation;
            ankle.rotation=rotation;
        }
    }

    internal ActorTerrainFeet(Transform actor,ActorPoseRig rig){
        this.actor=actor;pelvis=rig.Bone("Pelvis");
        if(!pelvis)return;
        var mapped=new Leg[2];
        for(int i=0;i<mapped.Length;i++){
            string side=i==0?"Left":"Right";
            var thigh=rig.Bone(side+"Thigh");var knee=rig.Bone(side+"Shin");var ankle=rig.Bone(side+"Foot");
            if(!thigh || !knee || !ankle || !thigh.IsChildOf(pelvis) || !knee.IsChildOf(thigh) || !ankle.IsChildOf(knee))return;
            mapped[i]=new Leg(actor,thigh,knee,ankle);
        }
        legs=mapped;
    }
    internal bool Available=>legs!=null;

    internal void Restore(){
        if(!movedPelvis)return;
        pelvis.localPosition=originalPelvis;movedPelvis=false;
    }
    internal void AlignWalkingSupport(float weight,bool planted)
    {
        if(legs==null || weight<=0)return;
        // 重定向后腿长和鞋底厚度不同。用两只目标脚的实际落脚基准补上髋高差，腾空阶段只修入地。
        float sole=Mathf.Min(legs[0].ankle.TransformPoint(legs[0].sole).y,legs[1].ankle.TransformPoint(legs[1].sole).y);
        float delta=actor.position.y-sole;
        if(!planted && delta<0)return;
        float limit=.25f*Mathf.Min(legs[0].length,legs[1].length);
        MovePelvis(Mathf.Clamp(delta,-limit,limit)*weight);
    }
    void MovePelvis(float metres)
    {
        if(!movedPelvis){originalPelvis=pelvis.localPosition;movedPelvis=true;}
        pelvis.position+=Vector3.up*metres;
    }
    internal void Apply(StageTerrainGrid grid){
        if(legs==null || grid==null || !grid.Sample(actor.position.x,actor.position.z,out float ground))return;
        float drop=0;
        foreach(var leg in legs){leg.Plan(grid,ground,actor);if(leg.changed)drop=Mathf.Max(drop,leg.NeededDrop());}
        if(drop>0){
            // 下沉上限取短腿长度的四分之一。更大的高差需要改变步态或路径。
            MovePelvis(-Mathf.Min(drop,.25f*Mathf.Min(legs[0].length,legs[1].length)));
        }
        foreach(var leg in legs)if(leg.changed || movedPelvis)leg.Solve(actor.forward);
    }
}
