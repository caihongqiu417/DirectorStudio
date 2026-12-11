using System;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using UnityEngine;

public sealed partial class DirectorApp
{
    Task<string> packageTask;
    CancellationTokenSource packageCancel;
    DirectorProject packageOwner;int packageRevision;
    bool openingPackage;
    public bool Packaging=>packageTask!=null;
    public void ChoosePackage(bool open)
    {
        if(Packaging||Exporting||Tracing||picker.Open)return;
        Run(()=>picker.Choose(open?"打开可编辑作品包":"打包可编辑作品","可编辑作品包","directorpack",!open,
            WorkingDirectory(),open?"":SafeTitle()+".directorpack",path=>{if(open)OpenPackagePath(path);else SavePackagePath(path);}));
    }
    public void SavePackagePath(string path)
    {
        if(Packaging||Exporting||Tracing)return;
        Run(()=>{
            string dest=Path.GetFullPath(path);
            if(!string.Equals(Path.GetExtension(dest),".directorpack",StringComparison.OrdinalIgnoreCase))throw new InvalidDataException("作品包扩展名应为 .directorpack。");
            string root=ProjectPackage.Stage(Project,ProjectPath);
            packageCancel=new CancellationTokenSource();var token=packageCancel.Token;
            packageOwner=Project;openingPackage=false;Status="正在打包作品与素材…";
            packageTask=Task.Run(()=>{ProjectPackage.Pack(root,dest,token);return dest;});
        });
    }
    public void OpenPackagePath(string path)
    {
        if(Packaging||Exporting||Tracing)return;
        string dir=Path.Combine(ProjectFiles.Documents,"打开的作品");
        packageCancel=new CancellationTokenSource();var token=packageCancel.Token;
        packageOwner=Project;packageRevision=Revision;openingPackage=true;Status="正在解压可编辑作品…";
        packageTask=Task.Run(()=>ProjectPackage.Unpack(path,dir,token));
    }
    public void CancelPackage(){packageCancel?.Cancel();}
    void PollPackage()
    {
        if(packageTask==null||!packageTask.IsCompleted)return;
        var work=packageTask;bool cancelled=packageCancel.IsCancellationRequested;
        packageTask=null;packageCancel.Dispose();packageCancel=null;
        string extraction=null;
        try
        {
            string result=work.GetAwaiter().GetResult();
            if(!openingPackage){if(packageOwner==Project)Status="已打包可编辑作品　"+Path.GetFileName(result);return;}
            extraction=Path.GetDirectoryName(result);
            if(cancelled||packageOwner!=Project||packageRevision!=Revision||Exporting||Tracing)
            {Status="已取消打开作品包，当前作品保留。";return;}
            var doc=ProjectPackage.OpenLocal(result);
            ArchiveIfDirty();
            // 资源解码已通过。若 Unity 在切换到新角色时仍报错，恢复作者现场和撤销栈。
            var old=Project;string previous=ProjectPath;int frame=Frame,revision=Revision;
            var oldUndo=undo.ToArray();var oldRedo=redo.ToArray();bool wasDirty=dirty,pending=draftPending;
            try{SetProject(doc,result);}
            catch
            {
                SetProject(old,previous);Seek(frame);Revision=revision;dirty=wasDirty;draftPending=pending;
                undo.AddRange(oldUndo);redo.AddRange(oldRedo);throw;
            }
            extraction=null;Status="已在独立目录打开　"+Project.title;
        }
        catch(OperationCanceledException){Status="作品包操作已取消。";}
        catch(Exception e){Status="作品包未完成　"+e.Message;Debug.LogWarning(Status);}
        finally{if(extraction!=null)ProjectPackage.RemoveOwned(extraction);packageOwner=null;}
    }
    void StopPackage()
    {
        if(packageTask==null)return;
        var cancel=packageCancel;bool extract=openingPackage;
        cancel.Cancel();packageTask.ContinueWith(t=>{
            if(extract&&t.Status==TaskStatus.RanToCompletion)ProjectPackage.RemoveOwned(Path.GetDirectoryName(t.Result));
            cancel.Dispose();
        });
        packageTask=null;packageCancel=null;
    }
    internal void AddPackageNote()
    {
        if(picker.Open)return;
        var owner=Project;
        Run(()=>picker.Choose("附上素材来源或作品说明","UTF-8 文本","txt",false,WorkingDirectory(),"",file=>{
            if(Project!=owner)return;
            if(new FileInfo(file).Length>256*1024)throw new InvalidDataException("文字附录最大为 256 KB。");
            var note=new ProjectNotice{name=Path.GetFileName(file),text=File.ReadAllText(file,new System.Text.UTF8Encoding(false,true))};
            Edit("附上 "+note.name,()=>{
                if(Project.publication==null)Project.publication=new ProjectPublication();
                if(Project.publication.notes==null)Project.publication.notes=new System.Collections.Generic.List<ProjectNotice>();
                Project.publication.notes.Add(note);
            });
        }));
    }
}
