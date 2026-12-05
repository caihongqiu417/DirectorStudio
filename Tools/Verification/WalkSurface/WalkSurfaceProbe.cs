using System;
using System.Collections;
using System.IO;
using System.Collections.Generic;
using UnityEngine;

public sealed partial class DirectorApp
{
    internal void PhotographWalkSurface(string path)
    {
        var frames=CaptureMonitors(1,640,512,i=>{
            Vector3 at=new Vector3(.08f,.68f,-.15f),eye=new Vector3(2.5f,.96f,2.42f);
            Stage.FilmCamera.transform.SetPositionAndRotation(eye,Quaternion.LookRotation(at-eye));
            Stage.FilmCamera.focalLength=39;
        });
        File.WriteAllBytes(path,frames[0].EncodeToPNG());Destroy(frames[0]);
    }
}

public sealed partial class StagePlayback
{
    internal Func<Vector3> WalkQaSole(string id,int side)
    {
        var feet=actors[id].terrainFeet;
        var field=System.Reflection.BindingFlags.Instance|System.Reflection.BindingFlags.NonPublic;
        var leg=((Array)feet.GetType().GetField("legs",field).GetValue(feet)).GetValue(side);
        var ankle=(Transform)leg.GetType().GetField("ankle",field).GetValue(leg);
        var sole=(Vector3)leg.GetType().GetField("sole",field).GetValue(leg);
        return ()=>ankle.TransformPoint(sole);
    }
}

public sealed class WalkSurfaceProbe : MonoBehaviour
{
    struct Sample { public Vector3 root,foot,pelvis;public string clip; public int source;public float clearance; }
    static void Require(bool condition,string message){if(!condition)throw new Exception(message);}
    static void Near(float a,float b,float tolerance,string message)=>Require(Mathf.Abs(a-b)<=tolerance,message+" "+a+" / "+b);
    IEnumerator Start()
    {
        yield return null;
        try{
            var dir=Environment.GetEnvironmentVariable("DIRECTOR_WALK_SURFACE");var app=GetComponent<DirectorApp>();
            var doc=app.Project;var a=doc.actors[0];var deck=doc.props[0];var scene=GetComponent<SetDesigner>();
            var report=new List<string>();
            var soles=new[]{app.Stage.WalkQaSole(a.id,0),app.Stage.WalkQaSole(a.id,1)};
            Sample Read(int frame){
                app.Seek(frame);app.Stage.GetActorPosition(a.id,out var root);app.Stage.TryGetPoseJoint(a.id,"RightFoot",out var foot,out _);
                app.Stage.TryGetMotionMatch(a.id,out var state);
                float gap=100;
                if(app.Project==doc){
                    var g=new StageWalkGround(doc.StageAt(frame),scene,frame);
                    foreach(var sole in soles){var pos=sole();if(g.Support(pos.x,pos.z,.03f,out float h,out _))gap=Mathf.Min(gap,pos.y-h);}
                }
                return new Sample{clearance=gap,root=root,foot=foot,pelvis=app.Stage.PoseRigForActor(a.id).Bone("Pelvis").position,clip=state.clip,source=state.sourceFrame};
            }
            string stairs=doc.importedMotions.Find(x=>x.locomotion=="steps").name;
            var forward=new List<Sample>();int first=-1;
            for(int f=0;f<49;f++){var s=Read(f);if(first<0 && s.clip==stairs)first=f;forward.Add(s);}
            using(var csv=new StreamWriter(Path.Combine(dir,"支撑逐帧.tsv"))){
                csv.WriteLine("帧\t根 Y/m\t骨盆 Y/m\t右踝 Y/m\t最低鞋底参考点离地/m\t动捕\t源帧");
                for(int f=0;f<forward.Count;f++){var s=forward[f];csv.WriteLine(f+"\t"+s.root.y+"\t"+s.pelvis.y+"\t"+s.foot.y+"\t"+s.clearance+"\t"+s.clip+"\t"+s.source);}
            }
            float maxRise=0,maxPelvis=0;
            for(int i=1;i<forward.Count;i++){maxRise=Mathf.Max(maxRise,Mathf.Abs(forward[i].root.y-forward[i-1].root.y));
                maxPelvis=Mathf.Max(maxPelvis,Mathf.Abs(forward[i].pelvis.y-forward[i-1].pelvis.y));}
            Require(maxPelvis<.08f,"跨阶时骨盆单帧跳动 "+maxPelvis+" 米");
            float maxGap=0;
            for(int i=7;i<forward.Count;i++)maxGap=Mathf.Max(maxGap,forward[i].clearance);
            Require(maxGap<.015f,"两只脚同时离开踏面 "+maxGap+" 米");
            report.Add("第 7–48 帧中，较低鞋底参考点到当前可踩面的最大距离 "+(maxGap*1000).ToString("F2")+" 毫米。");
            Require(maxRise<=.050f,"演员根在跨阶时单帧跳过 "+maxRise+" 米");
            report.Add("跨上 24 厘米木阶时，演员根沿路线单帧最大高差 "+(maxRise*100).ToString("F2")+" 厘米，叠加动捕和 IK 后骨盆关节单帧最大高差 "+(maxPelvis*100).ToString("F2")+" 厘米（24 fps）。");
            Require(first>=0,"没有选用随项目带入的楼梯动捕");Near(forward[28].root.y,.24f,.001f,"根节点未站到实面上");
            for(int f=48;f>=0;f--){var s=Read(f);var old=forward[f];Require(s.clip==old.clip && s.source==old.source,"倒拖改变了动捕取样");
                Near((s.foot-old.foot).magnitude,0,.00002f,"倒拖改变脚踝");}
            app.Seek(28);app.PhotographWalkSurface(Path.Combine(dir,"踏上木阶.png"));
            report.Add("前视在第 "+first+" 帧选中「"+stairs+"」。正倒拖 49 帧的右踝差小于 0.02 毫米。");
            app.Edit("抬高地板",()=>deck.position+=Vector3.up*.13f);
            var higher=Read(28);Near(higher.root.y,.37f,.001f,"抬高平台后根节点高度错误");
            app.Edit("移开地板",()=>deck.position+=Vector3.right*3);
            var removed=Read(28);Near(removed.root.y,0,.001f,"移开平台后未落回片场");
            for(int f=0;f<49;f++)Require(Read(f).clip!=stairs,"移走平台后仍走楼梯");
            app.Seek(28);app.PhotographWalkSurface(Path.Combine(dir,"移开木阶.png"));
            report.Add("演员同一走位根高依次为 0.240、0.370 和 0.000 米；搬开平台后 49 帧均未选择阶梯片段。");

            app.Edit("演员停步与单足测试",()=>{a.path.Clear();a.position=Vector3.zero;a.motionMatching=false;});
            Read(0);var rig=app.Stage.PoseRigForActor(a.id);var ankle=rig.Bone("RightFoot").position;var left=rig.Bone("LeftFoot").position;
            app.Edit("右脚踏台",()=>{deck.position=new Vector3(ankle.x,.13f,ankle.z);deck.scale=new Vector3(.064f,1,.085f);});
            var one=Read(0);var other=rig.Bone("LeftFoot").position;
            report.Add("右脚支撑变化 "+(one.foot.y-ankle.y).ToString("F4")+" 米，左踝变化 "+(other.y-left.y).ToString("F4")+" 米，根高 "+one.root.y.ToString("F4")+" 米。");
            File.WriteAllLines(Path.Combine(dir,"模块实测.txt"),report);
            Near(one.root.y,0,.002f,"单脚踩台时整个人跳起");Require(one.foot.y-ankle.y>.07f,"支撑脚未抬起 "+(one.foot.y-ankle.y));Near(other.y,left.y,.042f,"另一只脚升高");
            app.Edit("板缝和非均匀缩放",()=>{deck.position=new Vector3(0,.37f,0);deck.rotation=Vector3.zero;deck.scale=new Vector3(4,1,1);});
            var ground=new StageWalkGround(doc.stage,scene,0);
            Require(!scene.ModuleHeight(doc.stage,0,0,0,out _,out _),"射线在木板间隙击中了包围盒");
            Require(ground.Support(0,0,.04f,out float seam,out _),"鞋底没有覆盖窄缝");Near(seam,.37f,.001f,"板缝处跌落");
            app.Edit("旋转踏面",()=>{deck.rotation=new Vector3(0,21,17);});
            var tr=scene.PropTransform(deck.id);var mark=tr.TransformPoint(new Vector3(.11f,0,.25f));
            Require(scene.ModuleHeight(doc.stage,0,mark.x,mark.z,out float h,out var n),"斜坡未命中");
            Near(mark.y,h,.001f,"斜面被当成水平包围盒顶");Near(Vector3.Angle(n,tr.up),0,.1f,"斜面法线不符");
            app.Edit("动画台阶",()=>{deck.rotation=Vector3.zero;deck.scale=Vector3.one;
                deck.motion.Add(new PropTransformKey{frame=0,position=new Vector3(0,.18f,0),curve="Linear"});
                deck.motion.Add(new PropTransformKey{frame=20,position=new Vector3(0,.42f,0)});});
            var current=Read(10);Near(current.root.y,.30f,.001f,"移动踏面中间值错误");
            Read(17);var rewind=Read(10);Near((rewind.foot-current.foot).magnitude,0,.00002f,"移动踏面倒拖改变脚踝");
            app.Edit("不再作为行走表面",()=>deck.walkSurface=false);Near(Read(10).root.y,0,.001f,"关闭后仍踩在平台上");
            app.Undo();a=app.Project.actors[0];Require(app.Project.props[0].walkSurface,"撤销没有恢复踏面");Near(Read(10).root.y,.30f,.001f,"撤销后踏面无效");
            app.Save();app.OpenPath(app.ProjectPath);a=app.Project.actors[0];
            Require(app.Project.props[0].walkSurface,"重开后丢失行走表面设置");
            Near(Read(10).root.y,.30f,.001f,"重开移动踏面的高度改变");
            report.Add("板缝的中央射线落空，鞋底边缘仍踩中两边板面。倾斜 17° 的板面取样误差小于 1 毫米，法线误差小于 0.1°。");
            report.Add("台面沿 Y 从 0.18 米移动到 0.42 米，第 10 帧根高 0.30 米；倒拖、关闭、撤销、保存重开均生效。");
            File.WriteAllLines(Path.Combine(dir,"模块实测.txt"),report);Debug.Log("WALK_SURFACE_PASS");Application.Quit(0);
        }catch(Exception e){Debug.LogException(e);Application.Quit(1);}
    }
}
