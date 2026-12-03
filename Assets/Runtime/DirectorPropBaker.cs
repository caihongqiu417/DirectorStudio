using System;
using UnityEngine;

public sealed class DirectorPropBaker : MonoBehaviour
{
    DirectorApp app;
    DirectorProject doc;
    StageProp prop;
    PropBakeSession work;
    internal bool Busy=>work!=null;
    internal string Progress=>work==null?"":work.Progress+" / "+work.Result.poses.Length+" 帧";
    internal void Begin(DirectorApp owner,StageProp p,SetDesigner scenery)
    {
        if(Busy)return;
        app=owner;doc=app.Project;prop=p;
        try{work=PropBakeSession.Create(doc,p,scenery);app.PhysicsNote("正在烘焙「"+p.name+"」");}
        catch(Exception e){app.PhysicsNote("烘焙未写入："+e.Message);}
    }
    void Update()
    {
        if(work==null)return;
        if(app.Project!=doc||!doc.props.Contains(prop)||prop.physics==null||!prop.physics.enabled||app.Exporting||app.Tracing){Cancel();return;}
        try{
            // 每次让出主线程后仍使用同一固定子步，屏幕刷新率不参与时间计算。
            double until=Time.realtimeSinceStartupAsDouble+.004;
            do{work.Step(1);}while(!work.Done&&Time.realtimeSinceStartupAsDouble<until);
            if(!work.Done)return;
            var result=work.Result;Release();
            if(result.input!=PropPhysics.Input(doc,prop)){app.PhysicsNote("烘焙期间输入改变，保留原结果。");return;}
            app.Edit("已烘焙「"+prop.name+"」的 "+result.poses.Length+" 帧物理",()=>prop.bake=result);
        }catch(Exception e){Release();app.PhysicsNote("烘焙未写入："+e.Message);}
    }
    internal void Cancel(){Release();app.PhysicsNote("已取消烘焙，原结果保留。");}
    void Release(){work?.Dispose();work=null;}
    void OnDestroy(){Release();}
}
