using System;
using System.Collections;
using System.IO;
using UnityEngine;

public sealed class PairedMotionProbe : MonoBehaviour
{
    DirectorApp app;
    string folder,original;
    int start=6;
    PairedPerformance take;
    void Check(bool passed,string name)
    {
        if(!passed)throw new Exception(name+"　"+app.Status);
        Debug.Log("PAIRED_OK "+name);
    }

    IEnumerator Start()
    {
        yield return null;
        app=GetComponent<DirectorApp>();folder=Environment.GetEnvironmentVariable("PAIRED_OUTPUT");
        take=PairedPerformance.Installed[int.Parse(Environment.GetEnvironmentVariable("PAIRED_TAKE"))];
        original=JsonUtility.ToJson(app.Project);
        app.RehearsePair(app.Project.actors[0],app.Project.actors[1],take,start,true,true);
        while(app.ImportingBvh)yield return null;
        try{Verify();Application.Quit(0);}
        catch(Exception e){Debug.LogException(e);Application.Quit(2);}
    }

    Quaternion Rotation(int actor,string joint)
    {
        if(!app.Stage.TryGetPoseJoint(app.Project.actors[actor].id,joint,out _,out var rot))
            throw new Exception("缺测量骨骼 "+joint);
        return rot;
    }

    void Verify()
    {
        var a=app.Project.actors[0];var b=app.Project.actors[1];
        Check(a.actions.Count==1 && b.actions.Count==1 && app.Project.importedMotions.Count==2,"双人及两份源片段在一次操作中入轨");
        var cue=a.actions[0];
        Check(cue.start==start && b.actions[0].start==start && cue.length==b.actions[0].length,"共同起点与时长");
        Check(a.path.Count>=2 && b.path.Count>=2,"两条可编辑的走位");
        int middle=start+cue.length/2;
        app.Seek(start);
        var restA=Rotation(0,"RightUpperArm");var restB=Rotation(1,"RightUpperArm");
        float variationA=0,variationB=0;
        for(int f=start;f<start+cue.length;f+=3){
            app.Seek(f);
            variationA=Mathf.Max(variationA,Quaternion.Angle(restA,Rotation(0,"RightUpperArm")));
            variationB=Mathf.Max(variationB,Quaternion.Angle(restB,Rotation(1,"RightUpperArm")));
        }
        Check(variationA>5 && variationB>5,"两人上臂在固定镜头内均有表演");
        app.Seek(middle);var rotA=Rotation(0,"RightUpperArm");var rotB=Rotation(1,"Chest");
        app.Seek(start+cue.length-1);app.Seek(middle);
        Check(Quaternion.Angle(rotA,Rotation(0,"RightUpperArm"))<.1f &&
            Quaternion.Angle(rotB,Rotation(1,"Chest"))<.1f,"倒拖恢复两人姿势");
        Debug.Log($"PAIRED_MEASURE {cue.length} frames armDegrees {variationA:F2} {variationB:F2} routeKeys {a.path.Count} {b.path.Count}");
        app.Undo();Check(JsonUtility.ToJson(app.Project)==original,"一次撤销恢复两位演员和动作库");
        app.Redo();
        string path=Path.Combine(folder,"双人同期.director");
        app.SavePath(path);app.OpenPath(path);app.Seek(middle);
        Check(Quaternion.Angle(rotA,Rotation(0,"RightUpperArm"))<.1f &&
            Quaternion.Angle(rotB,Rotation(1,"Chest"))<.1f,"保存后重开双人骨骼一致");
        a=app.Project.actors[0];b=app.Project.actors[1];
        var custom=new PairedPerformance{name="自己的动捕",a=app.Project.importedMotions[0],b=app.Project.importedMotions[1]};
        string routes=JsonUtility.ToJson(app.Project);
        app.RehearsePair(a,b,custom,start,true,false);
        Check(JsonUtility.ToJson(app.Project)==routes && app.Status.Contains("已有走位"),"保护导演已有走位");
        app.RehearsePair(a,b,custom,start,false,false);
        Check(a.actions.Count==2&&b.actions.Count==2,"自选两份工程动捕并保留走位");
    }
}
