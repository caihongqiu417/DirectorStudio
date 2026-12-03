using System;
using System.Linq;
using UnityEngine;

public sealed partial class DirectorWorkbench
{
    bool wearPanel;
    string wearActor="",wearJoint="Chest",wearKey="";

    void WearInspector(DirectorDeskColumn c,StageProp p)
    {
        int count=p.wear?.Count??0;
        if(B(c.Row(29),"穿戴与骨骼挂点 · "+count+" 段",wearPanel))wearPanel=!wearPanel;
        if(!wearPanel)return;
        string actorName(string id)=>P.actors.Find(a=>a.id==id)?.name??"演员已移除";
        var active=PropWear.At(p,Frame);
        if(m_App.Stage.HandoffControls(p.id))Small(c,"当前由交接控制；交接结束后再次读取穿戴区间。");
        else if(active!=null)Small(c,m_App.Stage.TryWearAnchor(active.actor,active.joint,out _)?
            "当前穿戴："+actorName(active.actor)+" / "+JointName(active.joint):"当前挂点缺失，显示此帧的道具轨。");
        else Small(c,"当前由道具轨或刚体缓存控制。");

        if(P.actors.Count>0){
            if(!P.actors.Exists(a=>a.id==wearActor))wearActor=P.actors[0].id;
            Choose(c,"新增穿戴 · 演员",wearActor,P.actors.Select(a=>a.id).ToArray(),actorName,x=>wearActor=x);
            var joints=StagePlayback.WearJoints.Where(j=>m_App.Stage.TryWearAnchor(wearActor,j,out _)).ToArray();
            if(joints.Length>0){
                if(Array.IndexOf(joints,wearJoint)<0)wearJoint=joints[0];
                Choose(c,"挂点",wearJoint,joints,JointName,x=>wearJoint=x);
                var buttons=c.Row(29);
                bool snap=B(Part(buttons,0,2),"贴到关节"),keep=B(Part(buttons,1,2),"保留眼前摆法");
                if(snap||keep){
                    int end=Last;
                    if(p.wear!=null)foreach(var later in p.wear)if(later.start>Frame)end=Mathf.Min(end,later.start-1);
                    if(m_App.AddWear(p,wearActor,wearJoint,keep,Frame,end,out string issue)){
                        wearKey=p.wear[p.wear.Count-1].id;m_Drafts.Clear();Remember("已从当前帧挂到演员身上，可调整结束帧及偏移。");
                    }else Remember(issue);
                }
            }else Small(c,"该演员没有已映射的头、胸或手骨。可在演员的模型映射中核查。");
        }else Small(c,"先添加有骨架的演员。");

        if(p.wear==null||p.wear.Count==0)return;
        var cue=p.wear.Find(w=>w.id==wearKey)??active??p.wear[0];
        string label(string id){var k=p.wear.Find(w=>w.id==id);return k==null?"":k.start+"–"+k.end+" 帧 · "+actorName(k.actor)+" / "+JointName(k.joint);}
        Choose(c,"已记录的穿戴区间",cue.id,p.wear.Select(w=>w.id).ToArray(),label,x=>{wearKey=x;m_Drafts.Clear();});
        if(cue.surfaceGrip){
            if(B(c.Row(27),"调整表面握点与握型"))OpenSurfaceGrip(p,cue);
            return;
        }
        string key="wear"+cue.id;
        var range=c.Row(42);
        Int(Part(range,0,2),key+"a","开始帧（含）",cue.start);Int(Part(range,1,2),key+"b","结束帧（含）",cue.end);
        Vector(c,key+"p","挂点局部偏移 / 米",cue.offset);
        Vector(c,key+"r","挂点局部旋转 / 度",cue.rotation);
        if(B(c.Row(28),"应用穿戴区间与校准",false,true)){
            int first=I(key+"a",cue.start,0,Last),last=I(key+"b",cue.end,0,Last);
            if(m_Invalid.Count>0)Remember("请检查 "+m_Invalid[0]);
            else if(first>last || PropWear.Overlaps(p,first,last,cue.id))Remember("起止帧须有序，且同一道具不能重叠穿戴。");
            else Commit("调整道具穿戴区间与校准",()=>{cue.start=first;cue.end=last;cue.offset=ReadVector(key+"p",cue.offset);cue.rotation=ReadVector(key+"r",cue.rotation);});
        }
        var nav=c.Row(28);
        if(B(Part(nav,0,3),"到开始"))m_App.Seek(cue.start);
        if(B(Part(nav,1,3),"到结束"))m_App.Seek(cue.end);
        if(B(Part(nav,2,3),"移除此段"))Commit("移除穿戴区间",()=>p.wear.Remove(cue));
    }
}
