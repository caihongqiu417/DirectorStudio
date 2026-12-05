using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using UnityEngine;

// 在已有正式工程上验证范围兼容、两种接触及同一动作移开后的落空。仅测试副本挂载。
public sealed class HandContactProbe:MonoBehaviour
{
    [Serializable] sealed class Sample{
        public string name,kind,surface;public int frame;public float ms,rewindMs,reaction;public Vector3 point;
    }
    [Serializable] sealed class Report{public List<Sample> cases=new List<Sample>();}
    IEnumerator Start(){
        yield return null;
        try{
            var app=GetComponent<DirectorApp>();var project=app.Project;var cue=project.combatCues[0];
            var before=JsonUtility.ToJson(project.actors[1]);var folder=Environment.GetEnvironmentVariable("HAND_CONTACT_OUT");
            var report=new Report();
            void Check(string title,string wanted){
                var clock=Stopwatch.StartNew();app.Stage.InvalidateCombat();app.Seek(cue.impact);
                if(!app.Stage.TryGetCombat(cue.id,out var state))throw new Exception("无结果");
                clock.Stop();var row=new Sample{name=title,kind=state.kind,frame=state.impact,surface=state.surface,point=state.point,
                    reaction=state.reactionWeight,ms=(float)clock.Elapsed.TotalMilliseconds};report.cases.Add(row);
                File.WriteAllText(Path.Combine(folder,"candidate.json"),JsonUtility.ToJson(report,true));
                UnityEngine.Debug.Log(title+" "+state.kind+" "+state.impact+" "+clock.ElapsedMilliseconds+"ms");
                if(wanted!=null && state.kind!=wanted)throw new Exception(title+" 预期 "+wanted+" 得到 "+state.kind);
                clock.Restart();app.Seek(cue.start);app.Seek(cue.impact);clock.Stop();row.rewindMs=(float)clock.Elapsed.TotalMilliseconds;
                app.Stage.TryGetCombat(cue.id,out var rewind);
                if(rewind.kind!=state.kind || rewind.point!=state.point || rewind.impact!=state.impact)throw new Exception("倒拖不一致");
                File.WriteAllText(Path.Combine(folder,"candidate.json"),JsonUtility.ToJson(report,true));
            }
            Check("旧工程正行程","Block");
            var actor=project.actors[1];
            var fresh=app.MakeCombat(project.actors[0],actor,0,false);
            if(!fresh.HandContact)throw new Exception("新建近身没有选中表面");
            cue.reach=0;Check("原位徒手","Miss");
            if(JsonUtility.ToJson(actor)!=before)throw new Exception("判定期间站位或作者数据变化");
            void Shift(Vector3 delta){actor.position+=delta;foreach(var k in actor.path)k.position+=delta;}
            // 第 15 帧刚性腕甲的水平交点已在独立导出的三角面上复测。此例单测窗首已接触。
            var forearm=new Vector3(-.32f,0,.35f);
            Shift(forearm);Check("作者把左护臂放到出手表面","Block");
            cue.block=false;Check("同位置关闭防守","Hit");
            Shift(Vector3.right*2);Check("移开两米","Miss");
            Shift(-forearm-Vector3.right*2);cue.block=true;cue.projectile=true;cue.reach=1.1f;
            Check("同场投射物",null);
            TestCrossing();
            UnityEngine.Debug.Log("HAND_CONTACT_DONE");Application.Quit(0);
        }catch(Exception ex){UnityEngine.Debug.LogException(ex);Application.Quit(1);}
    }
    static void TestCrossing(){
        var ids=new[]{0,1,2};
        Vector3[] Plane(float height)=>new[]{new Vector3(0,0,height),new Vector3(.05f,0,height),new Vector3(0,.05f,height)};
        void Check(float first,float last,bool expect){
            var p=Plane(-1);var q=Plane(1);var tree=new PropMeshSurface(p,ids);tree.Refit(q,ids,p);
            var target=new PropMeshSurface.MovingTriangle(0,1,2,Plane(first),Plane(last));
            float t=2;Vector3 point=default,normal=default;
            tree.SweepTriangle(target,ids,p,q,ref t,ref point,ref normal);
            if(expect?Mathf.Abs(t-.5f)>.0001f:t<=1)throw new Exception("两平面的连续交错时刻错误 "+t);
        }
        Check(1,-1,true);Check(-.5f,1.5f,false);
    }
}
