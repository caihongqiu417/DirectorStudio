using System;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using UnityEngine;

public sealed partial class DirectorApp
{
    Task<ClothBake> fabricTask;CancellationTokenSource fabricCancel;DirectorProject fabricDoc;string fabricProp;
    string fabricCommandOutput;
    bool TryCommandCloth(string[] args){
        int i=Array.IndexOf(args,"--bake-cloth");if(i<0)return false;commandRender=true;
        Run(()=>{
            if(i+3>=args.Length || string.IsNullOrEmpty(ProjectPath) ||
                !string.Equals(System.IO.Path.GetFullPath(args[i+1]),ProjectPath,StringComparison.OrdinalIgnoreCase))
                throw new ArgumentException("用法：--bake-cloth 输入.director 道具ID 输出.director");
            var p=Project.props.Find(x=>x.id==args[i+2]);if(p?.cloth==null || !p.cloth.enabled)throw new ArgumentException("道具不存在或未启用网格布。");
            fabricCommandOutput=System.IO.Path.GetFullPath(args[i+3]);BakeCloth(p);
        });
        return true;
    }
    internal string[] ClothMeshes(StageProp prop)=>scenery.ClothMeshes(prop);
    internal string ClothStatus(StageProp p)=>scenery.ClothIssue(p.id);
    internal bool ClothBusy=>fabricTask!=null;
    internal void BakeCloth(StageProp p){
        if(ClothBusy || Exporting || Tracing)return;
        Run(()=>{
            StopPlayback();var input=scenery.ClothInputsFor(Project,p);fabricDoc=Project;fabricProp=p.id;
            fabricCancel=new CancellationTokenSource();var token=fabricCancel.Token;
            fabricTask=Task.Run(()=>ClothSolver.Bake(input,token),token);Status="正在烘焙 "+input.mesh.rest.Length+" 个布面粒子";
        });
    }
    internal void CancelCloth(){
        if(fabricTask==null)return;var job=fabricTask;var cancel=fabricCancel;fabricTask=null;fabricCancel=null;fabricDoc=null;
        cancel.Cancel();job.ContinueWith(t=>{var observed=t.Exception;cancel.Dispose();},TaskScheduler.Default);
        Status="已取消网格布烘焙";
    }
    void PollCloth(){
        if(fabricTask==null || !fabricTask.IsCompleted || Exporting || Tracing)return;
        var task=fabricTask;var owner=fabricDoc;var id=fabricProp;fabricTask=null;fabricDoc=null;fabricCancel.Dispose();fabricCancel=null;
        Run(()=>{
            var result=task.GetAwaiter().GetResult();var p=Project.props.Find(x=>x.id==id);
            if(owner!=Project || p==null){Status="工程或道具已切换，布缓存未写入。";return;}
            if(p.cloth==null || !p.cloth.enabled || scenery.ClothInputsFor(Project,p).signature!=result.input){Status="烘焙期间输入已改变，保留先前版本。";return;}
            Edit("已记录 "+result.frames+" 帧网格布",()=>p.clothBake=result);
            if(!string.IsNullOrEmpty(fabricCommandOutput)){
                ProjectFiles.Save(Project,fabricCommandOutput,ProjectPath);dirty=draftPending=false;
                Debug.Log("DIRECTOR_CLOTH "+result.frames+" frames "+result.particles+" particles "+fabricCommandOutput);Application.Quit(0);
            }
        });
    }
}


