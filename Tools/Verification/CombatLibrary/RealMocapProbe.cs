using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEngine;

public sealed class RealMocapProbe : MonoBehaviour
{
    DirectorApp app;
    string folder;
    readonly List<string> report=new List<string>();
    void Check(bool ok,string reason){if(!ok)throw new Exception(reason+" "+app.Status);}

    IEnumerator Start()
    {
        Debug.Log("REAL_PHASE fixture");
        folder=Environment.GetEnvironmentVariable("DIRECTOR_COMBAT_LIBRARY");
        if(string.IsNullOrEmpty(folder))yield break;
        yield return null;
        app=GetComponent<DirectorApp>();
        var test=Cases();
        while(true){
            bool more;
            try{more=test.MoveNext();}
            catch(Exception e){Debug.LogException(e);Application.Quit(1);yield break;}
            if(!more)break;
            yield return test.Current;
        }
        File.WriteAllLines(Path.Combine(folder,"真人表演复测.txt"),report);
        Debug.Log("REAL_PERFORMANCE_PASS");Application.Quit(0);
    }

    IEnumerator Cases()
    {
        string source=app.ProjectPath;
        var a=app.Project.actors[0];var b=app.Project.actors[1];
        ProjectMotion[] prepared=null;
        Debug.Log("REAL_PHASE read libraries");
        app.PrepareCombatMoves("strike",m=>prepared=m);
        while(app.ImportingBvh)yield return null;
        Check(prepared!=null&&prepared[0].name.Contains("拳击")&&prepared[1].name.Contains("防守"),"近身实际默认动作");
        Debug.Log("REAL_PHASE add event");
        var combat=app.MakeCombat(a,b,8,false);
        DirectorApp.SetCombatStyle(combat,"practical");app.AddCombat(combat,true,prepared);
        Check(combat.attackTiming.enabled&&Math.Abs(combat.attackTiming.sourceIn-215/120f)<.001f&&
            Math.Abs(combat.attackTiming.sourceOut-365/120f)<.001f,"来源窗口与普通时间线不符");
        Check(combat.attackTiming.shoulderDelay==0&&combat.attackTiming.timing.Count==0,"真人原始时机带有程序肩臂延迟");
        report.Add("在近身交锋入口创建片段："+prepared[0].name+" 215—365；"+prepared[1].name+" 1—67。");
        app.Edit("导演单独剪裁出手与接招",()=>{
            combat.attackTiming.sourceIn=2.125f;combat.attackTiming.sourceOut=2.8f;
            combat.reactionTiming.sourceIn=.1f;combat.reactionTiming.sourceOut=.44f;
        });
        foreach(string style in new[]{"crescent","storm","practical"}){
            Debug.Log("REAL_PHASE change style "+style);
            app.StyleCombat(combat,style);
            Check(combat.sourceClip==prepared[0].asset&&combat.reactionClip==prepared[1].asset&&
                combat.attackTiming.sourceIn==2.125f&&combat.attackTiming.sourceOut==2.8f&&
                combat.reactionTiming.sourceIn==.1f&&combat.reactionTiming.sourceOut==.44f,"更换 "+style+" 遗失手剪来源/区间");
        }
        report.Add("导演手剪出手 2.125—2.800 s、接招 0.100—0.440 s 后，依次切换月弧、霆闪、近身；两条稳定源素材和四个剪裁值全部一致。");
        app.OpenPath(source);
        var box=CombatMotionLibrary.Installed.Single(e=>e.role=="cmuBoxing");
        for(int i=0;i<2;i++){
            var actor=app.Project.actors[i];int first=box.firstSample+60*i,last=box.lastSample-10*i;
            Debug.Log("REAL_PHASE crop "+actor.name);
            app.PlaceCombatMove(actor,box.motion,5,first,last);
            while(app.ImportingBvh)yield return null;
            var cue=actor.actions.Last();
            Check(cue.clip==box.motion.asset&&cue.start==5&&Mathf.Abs(cue.sourceSeconds-first/120f)<.001f&&
                Mathf.Abs(cue.sourceEndSeconds-last/120f)<.001f,"裁剪未生效");
            var binding=app.Stage.BindRehearsal(actor,box.motion);
            float maxWrist=Span(actor,"RightHand",cue),maxFoot=Span(actor,"LeftFoot",cue);
            Check(maxWrist>.05f&&maxFoot>.01f&&binding.HasWalkingLegs,"双骨架采样缺少手脚运动");
            report.Add(actor.name+" 裁剪 "+first+"—"+last+" 源采样 → "+cue.length+" 工程帧；右腕相对首帧最大位移 "+
                (maxWrist*1000).ToString("F1")+" mm，左踝 "+(maxFoot*1000).ToString("F1")+" mm；"+binding.summary);
            for(int col=0;col<4;col++){
                int f=cue.start+(cue.length-1)*col/3;
                var image=app.PhotographBody(actor.id,false,null,f,12,6,1.13f);
                File.WriteAllBytes(Path.Combine(folder,"真人-"+i+"-"+col+".png"),image.EncodeToPNG());Destroy(image);
            }
        }
        for(int pass=0;pass<2;pass++){
            app.OpenPath(source);a=app.Project.actors[0];b=app.Project.actors[1];
            app.Edit("验证不同的入场站位",()=>{
                a.actions.Clear();b.actions.Clear();a.path.Clear();b.path.Clear();
                a.position=new Vector3(.2f,0,0);b.position=new Vector3(-2.2f,0,.5f);a.yaw=-87;b.yaw=87;
            });
            string original=JsonUtility.ToJson(app.Project);
            var pair=PairedPerformance.Installed.Single(t=>t.name.StartsWith(pass==0?"拉扯":"争执",StringComparison.Ordinal));
            const int start=8;
            Debug.Log("REAL_PHASE pair "+pair.name);
            app.RehearsePair(a,b,pair,start,true,true,true);
            while(app.ImportingBvh)yield return null;
            Check(a.actions.Count==1&&b.actions.Count==1,"同录未写进两位演员");
            var qa=a.actions[0];var qb=b.actions[0];
            Check(qa.start==qb.start&&qa.length==qb.length&&Mathf.Abs(qa.sourceSeconds-1f/120)<.0001f,"时间基准丢失");
            StagePlayback.Route(a,start,out var p0,out _);StagePlayback.Route(b,start,out var p1,out _);
            StagePlayback.Route(b,start-1,out var prior,out _);
            float distance=Vector3.Distance(p0,p1);
            float expected=pass==0?1.2366f:1.2404f;
            Check(Mathf.Abs(distance-expected)<.003f&&(prior-new Vector3(-2.2f,0,.5f)).sqrMagnitude<.00001f,"同录间距/前一帧走位错误："+distance);
            int mid=start+qa.length/2;
            app.Seek(mid);Quaternion saved=Rot(b,"Chest");app.Seek(start+qa.length-1);app.Seek(mid);
            Check(Quaternion.Angle(saved,Rot(b,"Chest"))<.12f,"倒拖后身体姿态不一致");
            string final=JsonUtility.ToJson(app.Project);
            app.Undo();Check(JsonUtility.ToJson(app.Project)==original,"撤销未恢复导演现有站位");
            app.Redo();Check(JsonUtility.ToJson(app.Project)==final,"重做未复原");
            string file=Path.Combine(folder,"同期"+pass+".director");app.SavePath(file);app.OpenPath(file);
            Check(app.Project.actors[1].actions.Last().clip==qb.clip&&app.Project.actors[0].path.Count>1,"重开丢失片或走位");
            report.Add(pair.name+" "+qa.length+" 作品帧，两条轨道起点 "+start+" f，入场根间距 "+distance.ToString("F4")+" m；第7帧保持原站位；两条源引用、走位、倒拖、撤销、重做、保存重开通过。");
            // 另测演员互换，导演保留自己设定的站位。
            app.OpenPath(source);a=app.Project.actors[0];b=app.Project.actors[1];
            app.Edit("清空试镜走位",()=>{a.path.Clear();b.path.Clear();a.actions.Clear();b.actions.Clear();});
            StagePlayback.Route(a,start,out var oldA,out _);StagePlayback.Route(b,start,out var oldB,out _);
            app.RehearsePair(b,a,pair,start,false,true,true);
            while(app.ImportingBvh)yield return null;
            Check(a.actions[0].clip==pair.b.asset&&b.actions[0].clip==pair.a.asset&&a.path.Count+b.path.Count==0,"换角或保留走位错误");
            report.Add("交换 "+a.name+" 与 "+b.name+" 的 A/B 角色后，原两人走位保留。");
        }
    }
    Quaternion Rot(CastActor actor,string joint)
    {
        if(!app.Stage.TryGetPoseJoint(actor.id,joint,out _,out var r))throw new Exception("缺失 "+joint);
        return r;
    }
    float Span(CastActor actor,string joint,ActionCue cue)
    {
        Vector3 initial=default;float max=0;
        for(int f=0;f<cue.length;f++){
            app.Seek(cue.start+f);
            if(!app.Stage.TryGetPoseJoint(actor.id,joint,out var p,out _))throw new Exception("缺失 "+joint);
            if(f==0)initial=p;max=Mathf.Max(max,Vector3.Distance(p,initial));
        }
        return max;
    }
}
