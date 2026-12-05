using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using UnityEngine;

internal sealed partial class PropMeshSurface
{
    // 相同中心与相同法向的面常见于重叠手套。即使窗首已相交，按编号排序也要保留旧树访问面的先后。
    internal static void CompareHandTreeOrder(){
        var ctor=typeof(PropMeshSurface).GetConstructor(BindingFlags.NonPublic|BindingFlags.Instance,null,
            new[]{typeof(Vector3[]),typeof(int[]),typeof(bool)},null);
        if(ctor==null)return;
        const int count=2048;
        var vertices=new Vector3[count*3];var ids=new int[vertices.Length];
        for(int i=0;i<count;i++){
            var p=new Vector3((i%8)*.1f,((i/8)%4)*.1f,(i%3)*.1f);
            vertices[i*3]=p;vertices[i*3+1]=p+Vector3.right*.1f;vertices[i*3+2]=p+Vector3.up*.1f;
        }
        for(int i=0;i<ids.Length;i++)ids[i]=i;
        var original=(PropMeshSurface)ctor.Invoke(new object[]{vertices,ids,false});
        var indexed=(PropMeshSurface)ctor.Invoke(new object[]{vertices,ids,true});
        for(int i=0;i<count;i++)if(original.triangles[i].first!=indexed.triangles[i].first)
            throw new Exception("相同中心的面被重新排序");

        var frame=typeof(PropMeshSurface).GetMethod("MotionFrame",BindingFlags.NonPublic|BindingFlags.Instance);
        var interval=typeof(PropMeshSurface).GetMethod("MotionInterval",BindingFlags.NonPublic|BindingFlags.Instance);
        var window=typeof(MovingTriangle).GetMethod("ContactWindow",BindingFlags.NonPublic|BindingFlags.Instance);
        int[] corners={0,1,2};
        Vector3[] Plane(float z)=>new[]{new Vector3(0,0,z),new Vector3(.05f,0,z),new Vector3(0,.05f,z)};
        void Sweep(float bodyStart,float bodyEnd,int steps,bool expected){
            var before=Plane(-1);var after=Plane(1);var tree=(PropMeshSurface)ctor.Invoke(new object[]{before,corners,true});
            frame.Invoke(tree,new object[]{before,after,corners});
            var target=new MovingTriangle(0,1,2,Plane(bodyStart),Plane(bodyEnd));
            object[] args={new Vector3(0,0,-1),new Vector3(.05f,.05f,-1),new Vector3(0,0,1),new Vector3(.05f,.05f,1),0f,1f};
            bool possible=(bool)window.Invoke(target,args),touched=false;
            for(int k=0;k<steps && possible;k++){
                float start=(float)k/steps,end=(float)(k+1)/steps;
                if(end<(float)args[4] || start>(float)args[5])continue;
                interval.Invoke(tree,new object[]{start,end});
                float t=2;Vector3 point=default,normal=default;
                tree.SweepTriangle(target.Slice(start,end),corners,before,after,ref t,ref point,ref normal);
                if(t<=1){
                    float actual=(k+t)/steps;
                    float wanted=bodyStart==-1?0:.5f;
                    if(!expected || Mathf.Abs(wanted-actual)>.0001f)throw new Exception("快速交错时刻错误");
                    touched=true;break;
                }
            }
            if(touched!=expected)throw new Exception("时间区间排除了真实接触或产生了假接触");
        }
        Sweep(1,-1,17,true);Sweep(-1,1,32,true);Sweep(-.997f,1.003f,32,false);
    }
}

// 只挂到验证版 Player。用作品里的同一条时间线测首次求解、导演改站位和拖动已求过的片段。
public sealed class HandContactCostProbe:MonoBehaviour
{
    [Serializable] sealed class Row{
        public string action,result;public int frame;
        public double editMs,scrubMs;public Vector3 point,normal;
    }
    [Serializable] sealed class Report{public List<Row> samples=new List<Row>();}
    IEnumerator Start(){
        yield return null;
        try{Run();Application.Quit(0);}
        catch(Exception e){UnityEngine.Debug.LogException(e);Application.Quit(1);}
    }
    void Run(){
        PropMeshSurface.CompareHandTreeOrder();
        var app=GetComponent<DirectorApp>();var project=app.Project;var cue=project.combatCues[0];
        var source=project.actors.Find(a=>a.id==cue.attacker);var actor=project.actors.Find(a=>a.id==cue.defender);
        if(cue.projectile || cue.reach!=0 || cue.launch!=7 || cue.impact!=10)
            throw new InvalidDataException("请使用 06 版前伸-左臂接触工程");
        var first=actor.position;var mark=actor.path[0].position;
        var report=new Report();
        string output=Environment.GetEnvironmentVariable("HAND_CONTACT_COST");
        var clock=new Stopwatch();
        void RunCase(string label,Action change){
            clock.Restart();change();clock.Stop();
            if(!app.Stage.TryGetCombat(cue.id,out var state))throw new Exception("未读到交锋结果");
            var row=new Row{action=label,result=state.kind,frame=state.impact,point=state.point,normal=state.normal,editMs=clock.Elapsed.TotalMilliseconds};
            clock.Restart();for(int f=cue.start;f<=cue.recover;f++)app.Seek(f);clock.Stop();row.scrubMs=clock.Elapsed.TotalMilliseconds;
            if(!app.Stage.TryGetCombat(cue.id,out var later)||later.impact!=state.impact||later.kind!=state.kind||
                !later.point.Equals(state.point)||!later.normal.Equals(state.normal))throw new Exception("拖动后求值结果变化");
            report.samples.Add(row);File.WriteAllText(output,JsonUtility.ToJson(report,true));
        }
        RunCase("首次求解",()=>app.Seek(cue.impact));
        void Place(Vector3 delta){actor.position=first+delta;actor.path[0].position=mark+delta;}
        int rounds=int.Parse(Environment.GetEnvironmentVariable("HAND_CONTACT_ROUNDS")??"3");
        for(int n=0;n<rounds;n++){
            RunCase("导演改到原位",()=>app.Edit("移动演员",()=>Place(Vector3.back*.30f)));
            RunCase("导演留出空档",()=>app.Edit("移动演员",()=>Place(new Vector3(.25f,0,-.30f))));
            RunCase("导演排入格挡",()=>app.Edit("移动演员",()=>Place(Vector3.zero)));
        }
        RunCase("缩短有效窗",()=>app.Edit("收短有效窗",()=>cue.impact=8));
        RunCase("交换攻守",()=>app.Edit("交换攻守",()=>{cue.impact=10;cue.attacker=actor.id;cue.defender=source.id;}));
        RunCase("改回原演员",()=>app.Edit("恢复攻守",()=>{cue.attacker=source.id;cue.defender=actor.id;}));
        RunCase("从接触帧开始",()=>app.Edit("移动有效窗",()=>cue.launch=9));
        RunCase("平移并更换有效窗",()=>app.Edit("移动有效窗",()=>{Place(new Vector3(-.32f,0,.05f));cue.launch=15;cue.impact=21;}));
        UnityEngine.Debug.Log("HAND_CONTACT_COST_DONE");
    }
}
