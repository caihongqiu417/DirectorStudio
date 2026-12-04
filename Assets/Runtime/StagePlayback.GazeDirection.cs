using System;
using System.Collections.Generic;
using UnityEngine;

/* 监看使用求值后的关节。位置和朝向均在世界空间，骨骼旋转保留原模型父节点局部坐标。 */
[Serializable]
public struct GazeFrameSample
{
    public string cueId,target;
    public int cueFrame;
    public float eyeProgress,headProgress;
    public bool hasTargetPoint,hasHead,hasLeftEye,hasRightEye;
    public Vector3 targetPoint,headPosition,headForward,leftEyePosition,leftEyeForward,rightEyePosition,rightEyeForward;
    public Quaternion headLocalRotation,leftEyeLocalRotation,rightEyeLocalRotation;
}

public sealed partial class StagePlayback
{
    public bool TryGetGazeSample(string actorId,out GazeFrameSample sample)
    {
        sample=default;
        if(!actors.TryGetValue(actorId??"",out var view))return false;
        sample=view.ReadGaze();return true;
    }

    struct GazeStep
    {
        public GazeCue cue;
        public float eyes,head;
        public Vector3? point;
    }

    void ApplyGazeDirections(DirectorProject project,int frame,Func<string,Transform> propRoot)
    {
        bool active=false;
        foreach(var actor in project.actors)
            if(actors.TryGetValue(actor.id,out var view))
                active|=view.PrepareGaze(actor.gaze,frame);
        if(!active)return;

        // 手部 IK、交接和穿戴已摆到本帧的位置。先同时取双方的瞄点，演员列表顺序不会改变互看。
        SnapshotGazeTargets(project,propRoot);
        foreach(var actor in project.actors)
            if(HasActiveGaze(actor,out var view))view.TurnHead();

        // 头戴物的位置随刚求得的头部姿势更新。单独放头戴物，避免再次变更手部接触和握姿。
        if(propRoot!=null)foreach(var prop in project.props){
            var wear=PropWear.At(prop,frame);
            if(wear==null || wear.joint!="Head" || wear.surfaceGrip || HandoffControls(prop.id))continue;
            if(!actors.TryGetValue(wear.actor,out var holder) || !holder.TurnedHead)continue;
            if(!TryWearAnchor(wear.actor,wear.joint,out var anchor))continue;
            var root=propRoot(prop.id);
            if(root!=null)root.SetPositionAndRotation(anchor.position+anchor.rotation*wear.offset,
                                                      anchor.rotation*Quaternion.Euler(wear.rotation));
        }

        // 转头会移动两眼和头戴物。眼球根据最终点重新求收敛角，道具在手里时读取的仍是本帧掌心。
        SnapshotGazeTargets(project,propRoot);
        foreach(var actor in project.actors)
            if(HasActiveGaze(actor,out var view))view.TurnEyes();
    }

    bool HasActiveGaze(CastActor actor,out ActorView view)
    {
        view=null;
        return actor.gaze!=null && actor.gaze.Count>0 && actors.TryGetValue(actor.id,out view) && view.HasSteps;
    }

    void SnapshotGazeTargets(DirectorProject project,Func<string,Transform> propRoot)
    {
        foreach(var actor in project.actors)
            if(actors.TryGetValue(actor.id,out var view))gazeTargets[actor.id]=view.AimPoint;
        foreach(var actor in project.actors)
            if(HasActiveGaze(actor,out var view))view.ResolveGaze(actor.id,gazeTargets,propRoot);
    }

    sealed partial class ActorView
    {
        readonly List<GazeCue> orderedGaze=new List<GazeCue>();
        readonly List<GazeStep> gazeSteps=new List<GazeStep>();
        int firstHead,firstEye;
        public bool HasSteps=>gazeSteps.Count>0;
        public bool TurnedHead {get;private set;}

        static float GazeProgress(long elapsed,int duration)
        {
            if(elapsed<0)return 0;
            if(duration<=0 || elapsed>=duration)return 1;
            float t=(float)elapsed/duration;
            return t*t*(3-2*t);
        }
        static int CueOrder(GazeCue a,GazeCue b)
        {
            int frames=a.frame.CompareTo(b.frame);
            return frames!=0?frames:String.CompareOrdinal(a.id,b.id);
        }
        public bool PrepareGaze(List<GazeCue> cues,int frame)
        {
            orderedGaze.Clear();gazeSteps.Clear();firstHead=firstEye=0;TurnedHead=false;
            if(cues==null)return false;
            foreach(var cue in cues)if(cue!=null && cue.frame<=frame)orderedGaze.Add(cue);
            orderedGaze.Sort(CueOrder);
            for(int i=0;i<orderedGaze.Count;i++){
                var cue=orderedGaze[i];
                int stop=i+1<orderedGaze.Count?orderedGaze[i+1].frame:frame;
                if(i+1<orderedGaze.Count && stop==cue.frame)continue;
                // 下一拍拍入时分别截断眼和头的旧混合，短拍不会突然跳到尚未到达的目标。
                long elapsed=(long)stop-cue.frame;
                float eyes=GazeProgress(elapsed,cue.shiftFrames);
                float head=GazeProgress(elapsed-Math.Max(0,cue.headDelayFrames),cue.headFrames);
                if(eyes==1)firstEye=gazeSteps.Count;
                if(head==1)firstHead=gazeSteps.Count;
                gazeSteps.Add(new GazeStep{cue=cue,eyes=eyes,head=head});
            }
            return HasSteps;
        }

        public void ResolveGaze(string actorId,Dictionary<string,Vector3> actorsAndCamera,Func<string,Transform> propRoot)
        {
            for(int i=Math.Min(firstHead,firstEye);i<gazeSteps.Count;i++){
                var step=gazeSteps[i];string target=step.cue.target;step.point=null;
                if(!string.IsNullOrEmpty(target) && target!=actorId){
                    if(actorsAndCamera.TryGetValue(target,out var point))step.point=point;
                    else{
                        var prop=propRoot?.Invoke(target);
                        if(prop!=null)step.point=prop.TransformPoint(step.cue.localPoint);
                    }
                }
                gazeSteps[i]=step;
            }
        }

        public void TurnHead()
        {
            if(head!=null)TurnedHead=TurnGazeJoint(head,headAxis,true,false);
        }
        public void TurnEyes()
        {
            if(!HasEyes)return;
            if(leftEye!=null)TurnGazeJoint(leftEye,leftEyeAxis,false,true);
            if(rightEye!=null)TurnGazeJoint(rightEye,rightEyeAxis,false,false);
        }
        public GazeFrameSample ReadGaze()
        {
            var sample=new GazeFrameSample{cueId="",target="",cueFrame=-1};
            if(HasSteps){
                var step=gazeSteps[gazeSteps.Count-1];
                sample.cueId=step.cue.id;sample.target=step.cue.target;sample.cueFrame=step.cue.frame;
                sample.eyeProgress=step.eyes;sample.headProgress=step.head;
                sample.hasTargetPoint=step.point.HasValue;sample.targetPoint=step.point.GetValueOrDefault();
            }
            sample.hasHead=ReadJoint(head,headAxis,out sample.headPosition,out sample.headForward,out sample.headLocalRotation);
            sample.hasLeftEye=ReadJoint(HasEyes?leftEye:null,leftEyeAxis,out sample.leftEyePosition,out sample.leftEyeForward,out sample.leftEyeLocalRotation);
            sample.hasRightEye=ReadJoint(HasEyes?rightEye:null,rightEyeAxis,out sample.rightEyePosition,out sample.rightEyeForward,out sample.rightEyeLocalRotation);
            return sample;
        }
        static bool ReadJoint(Transform joint,Quaternion basis,out Vector3 position,out Vector3 forward,out Quaternion local)
        {
            position=Vector3.zero;forward=Vector3.zero;local=Quaternion.identity;
            if(joint==null)return false;
            position=joint.position;forward=joint.rotation*basis*Vector3.forward;local=joint.localRotation;
            return true;
        }
        bool TurnGazeJoint(Transform joint,Quaternion axis,bool isHead,bool left)
        {
            var basis=joint.rotation*axis;
            var rotation=Quaternion.identity;
            float share=isHead && HasEyes ? .62f : 1;
            for(int i=isHead?firstHead:firstEye;i<gazeSteps.Count;i++){
                var step=gazeSteps[i];
                float t=isHead?step.head:step.eyes;
                if(t<=0)continue;
                var desired=Quaternion.identity;
                if(step.point.HasValue && !(isHead && step.cue.eyesOnly))
                    desired=LookRotation(joint.position,basis,step.point,0,0,share,isHead?55:32,isHead?25:21,isHead?null:eyeLook,left);
                rotation=t==1?desired:Quaternion.Slerp(rotation,desired,t);
            }
            if(rotation.x==0 && rotation.y==0 && rotation.z==0)return false;
            joint.rotation=basis*rotation*Quaternion.Inverse(axis);
            return true;
        }
    }
}
