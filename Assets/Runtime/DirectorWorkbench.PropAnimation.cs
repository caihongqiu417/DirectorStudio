using System.Collections.Generic;
using System.Linq;
using UnityEngine;

public sealed partial class DirectorWorkbench
{
    bool propMotionOpen;
    string motionOwner;
    int motionFrame=-1;

    void PropMotionInspector(DirectorDeskColumn c,StageProp p)
    {
        int count=p.motion?.Count??0;
        if(B(c.Row(29),"物件动效 · "+count+" 个关键帧",propMotionOpen))propMotionOpen=!propMotionOpen;
        if(!propMotionOpen)return;
        if(motionOwner!=p.id||motionFrame!=Frame){
            motionOwner=p.id;motionFrame=Frame;
            foreach(string k in m_Drafts.Keys.Where(x=>x.StartsWith("animProp")).ToArray())m_Drafts.Remove(k);
        }
        if(B(c.Row(28),"从当前帧排两秒转台")){
            int end=Frame+P.fps*2;
            if(p.motion!=null && p.motion.Any(k=>k.frame>Frame && k.frame<=end)){Remember("这两秒已有物件关键帧，可以选空闲时段。");return;}
            PropAnimation.SampleEuler(p,Frame,out var from,out var euler,out var size);
            Commit("排两秒整圈转台",()=>{
                if(p.motion==null)p.motion=new List<PropTransformKey>();
                var begin=p.motion.Find(k=>k.frame==Frame);
                if(begin==null){begin=new PropTransformKey{frame=Frame,position=from,rotation=euler,scale=size};p.motion.Add(begin);}
                begin.curve="Linear";
                p.motion.Add(new PropTransformKey{frame=end,position=from,rotation=euler+Vector3.up*360,scale=size});
                P.duration=Mathf.Max(P.duration,end+1);
            });
        }
        var keys=p.motion;
        var key=keys?.Find(k=>k.frame==Frame);
        var nav=c.Row(27);
        var prev=keys?.Where(k=>k.frame<Frame).OrderByDescending(k=>k.frame).FirstOrDefault();
        var next=keys?.Where(k=>k.frame>Frame).OrderBy(k=>k.frame).FirstOrDefault();
        if(B(Part(nav,0,2),"上一关键帧")&&prev!=null)m_App.Seek(prev.frame);
        if(B(Part(nav,1,2),"下一关键帧")&&next!=null)m_App.Seek(next.frame);
        if(p.physics?.enabled==true && p.bake!=null && Frame>=p.bake.start)
            Small(c,"当前画面使用已烘焙的物理位置。");
        PropAnimation.SampleEuler(p,Frame,out var position,out var rotation,out var scale);
        Vector(c,"animPropP","第 "+Frame+" 帧 · 位置 / 米",position);
        Vector(c,"animPropR","旋转 / 度，可写 360° 整圈",rotation);
        Vector(c,"animPropS","尺寸 / 倍率",scale);
        if(B(c.Row(30),key==null?"在此帧写入变换":"更新此关键帧",false,true)){
            if(m_Invalid.Count>0){Remember("请检查 "+m_Invalid[0]);return;}
            Commit("记录 "+p.name+" 的第 "+Frame+" 帧",()=>{
                if(p.motion==null)p.motion=new List<PropTransformKey>();
                if(key==null){key=new PropTransformKey{frame=Frame};p.motion.Add(key);}
                key.position=ReadVector("animPropP",position);key.rotation=ReadVector("animPropR",rotation);key.scale=ReadVector("animPropS",scale);
            });
        }
        if(key==null)return;
        string Label(string val)=>val=="Smooth"?"缓入缓出":val=="Hold"?"保持":val=="Bezier"?"贝塞尔":"匀速";
        Choose(c,"到下一关键帧",key.curve,new[]{"Smooth","Linear","Hold","Bezier"},Label,s=>Commit("更改物件插值",()=>{
            key.curve=s;
            if(s=="Bezier"&&next!=null&&key.outHandle==Vector3.zero && next.inHandle==Vector3.zero){
                key.outHandle=(next.position-key.position)/3;next.inHandle=-key.outHandle;
            }
        }));
        if(key.curve=="Bezier"&&next!=null){
            Vector(c,"animPropOut","出控制点 / 米",key.outHandle);Vector(c,"animPropIn","下一帧的入控制点 / 米",next.inHandle);
            Apply(c,"调整物件空间路径",()=>{key.outHandle=ReadVector("animPropOut",key.outHandle);next.inHandle=ReadVector("animPropIn",next.inHandle);});
        }
        if(B(c.Row(26),"移除此关键帧"))Commit("移除物件关键帧",()=>p.motion.Remove(key));
    }

    void PropMotionLane(Rect lane,StageProp p)
    {
        if(p.motion==null)return;
        foreach(var k in p.motion){
            var r=Marker(lane,k.frame,MoveColor,k.frame==Frame);
            if(GUI.enabled&&Down(r)){
                Select(View.Prop,p.id);propMotionOpen=true;m_App.Seek(k.frame);
                SetGrip(Track.Prop,k.frame,Previous(p.motion.Select(x=>x.frame),k.frame,0),Next(p.motion.Select(x=>x.frame),k.frame,Last),f=>k.frame=f);
            }
        }
    }
}
