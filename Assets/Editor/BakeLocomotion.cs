using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;

/* 在工程准备时从导入的真实骨骼曲线采样两踝。原地动作的行进速度与转速另作标注。 */
public static class BakeLocomotion
{
    public static void Sample(CastActorAsset actor)
    {
        var instance=UnityEngine.Object.Instantiate(actor.model);
        instance.hideFlags=HideFlags.HideAndDontSave;
        try {
            var bones=instance.GetComponentsInChildren<Transform>(true);
            Transform Foot(string side,string suffix) {
                return bones.FirstOrDefault(b=>b.name.Equals("foot."+side,StringComparison.OrdinalIgnoreCase) ||
                    b.name.EndsWith(suffix,StringComparison.OrdinalIgnoreCase));
            }
            var left=Foot("L","_L_Foot");var right=Foot("R","_R_Foot");
            var result=new List<MotionCandidate>();
            if(left!=null && right!=null){
                for(int index=0;index<actor.clips.Length;index++){
                    var clip=actor.clips[index];
                    if(clip.name!="Idle" && !clip.name.StartsWith("Walking") && !clip.name.StartsWith("Running"))continue;
                    BakeClip(instance,actor.modelYaw,left,right,clip,index,result);
                }
            }
            int idleIndex=result.FindIndex(c=>actor.clips[c.clipIndex].name=="Idle");
            for(int i=0;i<result.Count && idleIndex>=0;i++){
                var c=result[i];
                if(c.next==i && actor.clips[c.clipIndex].name=="Walking_Stop"){c.next=idleIndex;result[i]=c;}
            }
            actor.locomotion=result.ToArray();
            Debug.Log("MOTION_BANK "+actor.actorKey+" candidates="+actor.locomotion.Length);
        }
        finally { UnityEngine.Object.DestroyImmediate(instance); }
    }
    static void BakeClip(GameObject model,float yaw,Transform left,Transform right,AnimationClip clip,int clipIndex,List<MotionCandidate> bank)
    {
        bool stop=clip.name=="Walking_Stop",idle=clip.name=="Idle";
        int count=Math.Max(1,Mathf.RoundToInt(clip.length*24)+(stop?1:0)),first=bank.Count;
        var l=new Vector3[count];var r=new Vector3[count];
        var orientation=Quaternion.Euler(0,yaw,0);
        for(int f=0;f<count;f++){
            clip.SampleAnimation(model,f/24f);
            l[f]=orientation*(left.position-model.transform.position);
            r[f]=orientation*(right.position-model.transform.position);
        }
        float minL=l.Min(p=>p.y),minR=r.Min(p=>p.y);
        // 各 FBX 的动作都原地播放。下面是片段的参考地速与转速，不是从根位移反推的动捕。
        float speed=idle?0:clip.name.StartsWith("Running")?3.1f:1.35f;
        float turn=clip.name.EndsWith("TurnLeft")?-90:clip.name.EndsWith("TurnRight")?90:0;
        Vector2 dir=clip.name.Contains("Backwards")?Vector2.down:clip.name.Contains("Strafe_Left")?Vector2.left:
            clip.name.Contains("Strafe_Right")?Vector2.right:Vector2.up;
        for(int f=0;f<count;f++){
            int next=stop?Math.Min(count-1,f+1):(f+1)%count;
            var lv=(l[next]-l[f])*24;var rv=(r[next]-r[f])*24;
            float groundSpeedAtFrame=speed*(stop?Mathf.Clamp01(1-f/(float)Math.Max(1,count-1)):1);
            bool Planted(Vector3 foot,Vector3 velocity,float floor){
                // 加上原地动作的参考地速和转弯的切向速度，筛掉虽低但仍向前摆的脚。
                var sliding=new Vector2(velocity.x,velocity.z)+dir*groundSpeedAtFrame+
                    new Vector2(foot.z,-foot.x)*(turn*Mathf.Deg2Rad);
                return foot.y-floor<.045f && Mathf.Abs(velocity.y)<.45f &&
                    sliding.sqrMagnitude<Mathf.Pow(Mathf.Max(.54f,groundSpeedAtFrame*.57f),2);
            }
            var sample=new MotionCandidate{clipIndex=clipIndex,sourceFrame=f,next=first+next,left=l[f],right=r[f],
                stopping=stop,speed=groundSpeedAtFrame,leftVelocity=lv,rightVelocity=rv,
                leftContact=Planted(l[f],lv,minL),rightContact=Planted(r[f],rv,minR)};
            Vector2 future=Vector2.zero;
            for(int j=1;j<=12;j++){
                float time=(j-.5f)/24,theta=turn*time*Mathf.Deg2Rad;
                float groundSpeed=speed*(stop?Mathf.Clamp01(1-(f+j-.5f)/Math.Max(1,count-1)):1);
                future+=new Vector2(dir.x*Mathf.Cos(theta)+dir.y*Mathf.Sin(theta),dir.y*Mathf.Cos(theta)-dir.x*Mathf.Sin(theta))*(groundSpeed/24);
                if(j==6)sample.near=future;
            }
            sample.far=future;sample.turn=turn*.5f;bank.Add(sample);
        }
    }
}

