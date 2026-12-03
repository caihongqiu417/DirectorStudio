using System;
using System.Collections;
using System.IO;
using System.Linq;
using UnityEngine;

// 仅复制进验收工程。测试通过工作台按钮所调用的 DirectorApp 入口。
public sealed class WorkPackageProbe : MonoBehaviour
{
    [Serializable] sealed class Report
    {
        public string role,productCache,original,first,second,status,failureMissing,failureChecksum,failureCancel,error;
        public bool success,coldModel,localFiles,oldEditKept,missingKeepsEdits,checksumKeepsEdits,cancelKeepsEdits;
        public string[] resources;
        public int speech,boards,faces,segments,rejectedNames;
        public Vector3 actorSize;
    }
    string folder;
    Report r;
    DirectorApp app;
    [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
    static void Boot()
    {
        string role=Environment.GetEnvironmentVariable("DIRECTOR_PACK_PROBE");
        if(role=="send"||role=="receive")new GameObject("作品包独立客户端验收").AddComponent<WorkPackageProbe>();
    }
    IEnumerator Start()
    {
        folder=Environment.GetEnvironmentVariable("DIRECTOR_PACKAGE_CASE");
        r=new Report{role=Environment.GetEnvironmentVariable("DIRECTOR_PACK_PROBE"),productCache=Application.persistentDataPath};
        app=FindFirstObjectByType<DirectorApp>();
        var process=Execute();
        while(true)
        {
            object current;
            try {if(!process.MoveNext())break;current=process.Current;}
            catch(Exception error){r.error=error.ToString();break;}
            yield return current;
        }
        r.status=app.Status;
        File.WriteAllText(Path.Combine(folder,r.role+".json"),JsonUtility.ToJson(r,true));
        Debug.Log("DIRECTOR_WORKPACK_PROBE "+r.role+" "+r.success+" "+r.error);
        Application.Quit(r.success?0:3);
    }
    void Check(bool predicate,string message){if(!predicate)throw new Exception(message+" / "+app.Status);}
    IEnumerator WaitForPackage()
    {
        float until=Time.realtimeSinceStartup+55;
        while(app.Packaging&&Time.realtimeSinceStartup<until)yield return null;
    }
    IEnumerator Execute()
    {
        string file=Path.Combine(folder,"Complete.directorpack");
        if(r.role=="send")
        {
            r.original=app.ProjectPath;Check(app.Project.actors.Count==1,"作者工程未打开");
            app.SavePackagePath(file);yield return WaitForPackage();
            Check(!app.Packaging&&File.Exists(file)&&r.original==app.ProjectPath,"写包或作者工程路径错误");
            r.success=true;yield break;
        }
        string model="e90de7996f7929ec4c75c89ecc112ed65580126cde941ea3cfb8ccf039fe8b31.glb";
        r.coldModel=!File.Exists(Path.Combine(Application.persistentDataPath,"模型缓存",model));
        Check(r.coldModel,"第一次收件前已有模型缓存");
        app.OpenPackagePath(file);yield return WaitForPackage();r.first=app.ProjectPath;
        Check(!app.Packaging&&r.first!=null,"第一次打开失败");
        var doc=app.Project;
        app.Seek(21);
        Check(app.Stage.MeasureActorBounds(doc.actors.Single().id,out var bounds),"演员网格未生成");
        r.actorSize=bounds.size;r.speech=doc.dialogue.Count;r.boards=doc.boards.Count;r.faces=doc.actors[0].face.Count;
        r.segments=doc.dialogue.Sum(d=>d.lips.segments.Count);
        r.resources=ProjectPackage.Resources(doc).Distinct().OrderBy(s=>s).ToArray();
        r.localFiles=r.resources.All(s=>File.Exists(Path.Combine(Path.GetDirectoryName(r.first),s)));
        Check(r.localFiles&&r.actorSize.y>.5f&&r.speech==2&&r.boards==1&&r.segments>1,"外部演员、录音或分镜丢失");
        var before=doc.title;
        app.Edit("保存接收方的独立改编",()=>doc.title="接收方保留的独立改编");app.SavePath(r.first);
        app.OpenPackagePath(file);yield return WaitForPackage();r.second=app.ProjectPath;
        r.oldEditKept=r.first!=r.second&&JsonUtility.FromJson<DirectorProject>(File.ReadAllText(r.first)).title=="接收方保留的独立改编"&&app.Project.title==before;
        Check(r.oldEditKept,"重复打开覆盖了已有作品");
        app.Edit("尚未保存的更改",()=>app.Project.title="保留接收方正在编辑的字幕");app.Seek(32);
        var current=app.Project;int revision=app.Revision;
        bool Preserved()=>current==app.Project&&revision==app.Revision&&app.Frame==32&&r.second==app.ProjectPath&&app.Project.title=="保留接收方正在编辑的字幕";
        app.OpenPackagePath(Path.Combine(folder,"Missing.directorpack"));yield return WaitForPackage();
        r.failureMissing=app.Status;r.missingKeepsEdits=Preserved()&&app.Status.Contains("缺少引用");
        app.OpenPackagePath(Path.Combine(folder,"Checksum.directorpack"));yield return WaitForPackage();
        r.failureChecksum=app.Status;r.checksumKeepsEdits=Preserved()&&app.Status.Contains("校验失败");
        app.OpenPackagePath(file);app.CancelPackage();yield return WaitForPackage();
        r.failureCancel=app.Status;r.cancelKeepsEdits=Preserved()&&app.Status.Contains("取消");
        string[] invalid={"../outside.png","Models/../other.glb","C:/temp.txt","Media/AUX.wav","/root.img"};
        foreach(string name in invalid){try{ProjectPackage.CheckName(name);}catch(InvalidDataException){r.rejectedNames++;}}
        Check(r.missingKeepsEdits&&r.checksumKeepsEdits&&r.cancelKeepsEdits&&r.rejectedNames==invalid.Length,"失败或取消后现场发生改变");
        r.success=true;
    }
}
