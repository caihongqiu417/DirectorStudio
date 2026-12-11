using System.Linq;
using System.Collections.Generic;
using UnityEngine;


public sealed partial class DirectorApp
{
    internal List<Texture2D> CaptureJointProof(string actorId,string poseId,int[] frames)
    {
        // 比较工程只替换该姿势的关节定时。原工程仍拥有全部编辑结果，摄影机和其余表演一致。
        var baseline=JsonUtility.FromJson<DirectorProject>(JsonUtility.ToJson(Project));
        var pose=baseline.actors.Find(a=>a.id==actorId).poses.Find(p=>p.id==poseId);
        foreach(var joint in pose.joints){joint.delayFrames=0;joint.curve=null;}
        return CaptureMonitors(frames.Length*2,448,380,i=>
            EvaluateScene(i<frames.Length?baseline:Project,frames[i%frames.Length]));
    }
}
