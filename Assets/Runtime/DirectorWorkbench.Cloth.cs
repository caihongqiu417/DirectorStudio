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

public sealed partial class DirectorWorkbench
{
    bool m_ClothPanel;
    static readonly string[] ClothEdges={"+Y","-Y","-X","+X","+Z","-Z"};
    void ClothInspector(DirectorDeskColumn c,StageProp p){
        if(B(c.Row(28),"网格布",m_ClothPanel))m_ClothPanel=!m_ClothPanel;
        if(!m_ClothPanel)return;
        var meshes=m_App.ClothMeshes(p);if(meshes.Length==0){Small(c,"这个道具没有可选的三角网格。");return;}
        if(p.cloth==null){if(B(c.Row(28),"添加网格布设置"))Commit("添加网格布",()=>p.cloth=new ClothSettings{mesh=meshes.FirstOrDefault(k=>k=="旗面")??meshes[0],start=Frame,end=Mathf.Min(Last,Frame+72)});return;}
        var s=p.cloth;
        if(B(c.Row(25),s.enabled?"已启用布缓存":"启用网格布",s.enabled))Commit("切换布面回放",()=>s.enabled=!s.enabled);
        Choose(c,"源网格",s.mesh,meshes,x=>x,x=>Commit("选择布面",()=>s.mesh=x));
        Choose(c,"模型局部固定边",s.edge,ClothEdges,x=>x,x=>Commit("设置布面固定边",()=>s.edge=x));
        var row=c.Row(43);Int(Part(row,0,2),"clothA","开始帧",s.start);Int(Part(row,1,2),"clothB","结束帧",s.end);
        row=c.Row(43);Num(Part(row,0,2),"clothMass","面密度 kg/m²",s.density);Num(Part(row,1,2),"clothDamp","阻尼 1/s",s.damping);
        row=c.Row(43);Num(Part(row,0,2),"clothK","拉伸 N/m",s.stretch);Num(Part(row,1,2),"clothBend","跨边弯曲 N/m",s.bend);
        Vector(c,"clothW","世界风速 m/s",s.wind);Num(c.Row(43),"clothTh","碰撞余量 m",s.thickness);
        if(B(c.Row(25),s.ground?"已开启地平面":"启用地平面",s.ground))Commit("切换布碰撞平面",()=>s.ground=!s.ground);
        if(s.ground)Num(c.Row(43),"clothFloor","地面 Y（米）",s.groundY);
        Choose(c,"演员胶囊",s.actor,new[]{""}.Concat(P.actors.Select(x=>x.id)).ToArray(),id=>P.actors.Find(x=>x.id==id)?.name??"无",id=>Commit("选择布碰撞演员",()=>s.actor=id));
        if(!string.IsNullOrEmpty(s.actor)){
            row=c.Row(43);Num(Part(row,0,2),"clothRad","胶囊半径 m",s.actorRadius);Num(Part(row,1,2),"clothH","胶囊高度 m",s.actorHeight);
        }
        Choose(c,"场景碰撞箱",s.obstacle,new[]{""}.Concat(P.props.Where(x=>x!=p).Select(x=>x.id)).ToArray(),
            id=>P.props.Find(x=>x.id==id)?.name??"无",id=>Commit("选择布碰撞道具",()=>s.obstacle=id));
        Apply(c,"应用网格布参数",()=>{
            s.start=I("clothA",s.start,0,Mathf.Max(0,Last-1));s.end=I("clothB",s.end,s.start+1,Last);
            s.density=F("clothMass",s.density,.01f,8);s.damping=F("clothDamp",s.damping,0,20);
            s.stretch=F("clothK",s.stretch,1,100000);s.bend=F("clothBend",s.bend,0,10000);
            s.wind=ReadVector("clothW",s.wind);s.thickness=F("clothTh",s.thickness,0,.15f);
            s.groundY=F("clothFloor",s.groundY,-1000,1000);s.actorRadius=F("clothRad",s.actorRadius,.01f,5);s.actorHeight=F("clothH",s.actorHeight,.02f,15);
        });
        string issue=m_App.ClothStatus(p);if(!string.IsNullOrEmpty(issue))Small(c,issue);
        if(p.clothBake!=null)Small(c,p.clothBake.frames+" 帧 · "+p.clothBake.particles+" 粒子 · 已随工程记录");
        if(m_App.ClothBusy){if(B(c.Row(28),"取消布面烘焙"))m_App.CancelCloth();}
        else if(s.enabled && B(c.Row(28),"烘焙布面并记录",false,true))m_App.BakeCloth(p);
        if(p.clothBake!=null && B(c.Row(25),"清除布面缓存"))Commit("清除布面缓存",()=>p.clothBake=null);
    }
}

