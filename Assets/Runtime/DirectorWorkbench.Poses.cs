using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;

public sealed partial class DirectorWorkbench
{
    string m_PoseId="",m_PoseJoint="Spine";
    static readonly Dictionary<string,string> PoseLabels=new Dictionary<string,string>{
        {"Pelvis","骨盆"},{"Spine","脊柱"},{"Chest","胸椎"},{"Neck","颈"},{"Head","头"},
        {"LeftShoulder","左肩"},{"RightShoulder","右肩"},{"LeftUpperArm","左上臂"},{"RightUpperArm","右上臂"},
        {"LeftForearm","左前臂"},{"RightForearm","右前臂"},{"LeftHand","左手"},{"RightHand","右手"},
        {"LeftThigh","左大腿"},{"RightThigh","右大腿"},{"LeftShin","左小腿"},{"RightShin","右小腿"},{"LeftFoot","左脚"},{"RightFoot","右脚"}
    };
    static string JointName(string id)=>PoseLabels.TryGetValue(id??"",out var name)?name:id;
    void SelectPose(CastActor actor,ActorPoseKey key)
    {
        if(m_PoseId!=key.id)timingPoseId=null;
        Select(View.Cast,actor.id);m_Tab="姿势";m_PoseId=key.id;
        m_PoseJoint=key.joints!=null && key.joints.Count>0?key.joints[0].joint:"Spine";m_Drafts.Clear();
    }
    void PoseInspector(DirectorDeskColumn c,CastActor actor)
    {
        if(WristControls(c,actor))return;
        var available=m_App.Stage.PoseJointsForActor(actor.id);
        if(available.Length==0){Small(c,"该演员没有可调关节。");return;}
        if(B(c.Row(29),"＋ 在当前帧定姿",false,true)){
            var key=new ActorPoseKey{id=DirectorProject.Id(),name="姿势 "+((actor.poses?.Count??0)+1)};
            key.fadeIn=Mathf.Min(4,Frame);key.start=Frame-key.fadeIn;key.hold=Mathf.Min(12,Last-Frame+1);
            key.fadeOut=Mathf.Min(5,Last-Frame-key.hold+1);key.joints.Add(new JointOffset{joint=available.Contains("Spine")?"Spine":available[0]});
            Commit("已添加姿势关键帧",()=>{if(actor.poses==null)actor.poses=new List<ActorPoseKey>();actor.poses.Add(key);});
            SelectPose(actor,key);
        }
        if(actor.poses==null)return;
        foreach(var pose in actor.poses){
            if(B(c.Row(25,3),pose.start+"–"+(pose.start+pose.Length-1)+" f　"+pose.name,m_PoseId==pose.id)){
                SelectPose(actor,pose);m_App.Seek(Mathf.Min(Last,pose.start+pose.fadeIn));
            }
        }
        var q=actor.poses.Find(x=>x.id==m_PoseId);if(q==null)return;
        if(JointTimingInspector(c,q))return;
        Str(c,"poseName","姿势名",q.name);var r=c.Row(44);
        Int(Part(r,0,2),"poseStart","开始帧",q.start);Num(Part(r,1,2),"poseWeight","峰值权重 0–1",q.weight);
        r=c.Row(44);Int(Part(r,0,3),"poseIn","淡入帧",q.fadeIn);Int(Part(r,1,3),"poseHold","保持帧",q.hold);Int(Part(r,2,3),"poseOut","淡出帧",q.fadeOut);
        Small(c,"当前影响 "+q.WeightAt(Frame).ToString("P0")+"　·　平滑淡入淡出");
        if(B(c.Row(25),"定位到保持段"))m_App.Seek(Mathf.Min(Last,q.start+q.fadeIn));
        if(!available.Contains(m_PoseJoint))m_PoseJoint=available[0];
        Choose(c,"骨骼",m_PoseJoint,available,s=>JointName(s)+(q.joints!=null&&q.joints.Any(j=>j.joint==s)?" · 已定姿":""),s=>{m_PoseJoint=s;m_Drafts.Clear();});
        var joint=q.joints?.Find(j=>j.joint==m_PoseJoint);
        Vector(c,"poseAngle","局部转角（度）",joint?.degrees??Vector3.zero);
        Apply(c,"应用姿势与关节",()=>{
            q.name=S("poseName",q.name);q.start=I("poseStart",q.start,0,Last);q.weight=F("poseWeight",q.weight,0,1);
            int availableFrames=Mathf.Max(1,Last-q.start+1-q.LastJointDelay);
            q.fadeIn=Mathf.Min(availableFrames-1,I("poseIn",q.fadeIn,0,Last));
            q.hold=Mathf.Min(availableFrames-q.fadeIn,I("poseHold",q.hold,1,Last+1));
            q.fadeOut=Mathf.Min(availableFrames-q.fadeIn-q.hold,I("poseOut",q.fadeOut,0,Last));
            if(m_Drafts.ContainsKey("poseAnglex") || m_Drafts.ContainsKey("poseAngley") || m_Drafts.ContainsKey("poseAnglez")){
                if(q.joints==null)q.joints=new List<JointOffset>();
                if(joint==null){joint=new JointOffset{joint=m_PoseJoint};q.joints.Add(joint);}
                joint.degrees=ReadVector("poseAngle",joint.degrees);
            }
        });
        if(joint!=null && B(c.Row(25),"移除当前关节"))Commit("已移除姿势中的关节",()=>q.joints.Remove(joint));
        if(B(c.Row(25),"删除此姿势"))Commit("已删除姿势",()=>{actor.poses.Remove(q);m_PoseId="";});
    }
    void DrawPoseLane(Rect lane,CastActor actor)
    {
        if(actor?.poses==null)return;
        foreach(var q in actor.poses){
            var r=Bar(lane,q.start,q.start+q.Length);
            Segment(r,q.name,m_Tab=="姿势" && m_PoseId==q.id?DirectorWorkbenchSkin.Active:ActColor);
            if(GUI.enabled && Down(r)){
                SelectPose(actor,q);m_App.Seek(q.start+q.fadeIn);
                SetGrip(Track.Pose,q.start,0,Mathf.Max(0,P.duration-q.Length),f=>q.start=f);
            }
        }
    }
}

