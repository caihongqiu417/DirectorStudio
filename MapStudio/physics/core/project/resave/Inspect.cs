using System;
using System.Collections;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using UnityEngine;

// This helper exists only in the private Player. The real Save/SaveAs
// methods still choose the extension, title and callback.
internal static class ReviewIO
{
    internal static string director, package, caption, extension, race;
    internal static bool failOnce;
    internal static void Clear(string single=null, string packed=null) {
        director=single; package=packed; caption=null; extension=null;
    }
    internal static void Dialog(string title,string ext,Action<string> accept) {
        caption=title; extension=ext;
        var target=ext=="director" ? director : ext=="directorpack" ? package : null;
        if(target!=null) accept(target);
    }
    internal static void AfterSwitch() {
        if(!failOnce) return;
        failOnce=false;
        throw new InvalidDataException("试验中断切换");
    }
    internal static void BeforeCommit(string dest) {
        if(dest!=race) return;
        race=null;
        using(var output=new StreamWriter(File.Open(dest,FileMode.CreateNew))) output.Write("已有作品");
    }
}

public sealed partial class DirectorApp
{
    internal void Observe(ReadbackProbe.Snap row) {
        row.undo=undo.Count; row.redo=redo.Count; row.dirty=dirty;
        row.path=ProjectPath; row.title=Project.title; row.status=Status;
        row.revision=Revision; row.frame=Frame;
        row.linked=linkedArm!=null; row.active=LinkedSnapshot(Project)!="";
    }
}

public sealed partial class ReadbackProbe
{
    string comparePath;
    int compareTick;
    [Serializable] class Piece {
        public string name,sha;
        public int count,group;
    }
    [Serializable] class SurfaceHash {
        public int tick;
        public List<Piece> parts=new List<Piece>();
    }
    void InspectGeometry(byte[] buffer,int length,int tick) {
        if(comparePath==null||tick!=compareTick)return;
        compareTick++;
        using var stream=new MemoryStream(buffer,0,length,false);
        using var reader=new BinaryReader(stream);
        using var sha=System.Security.Cryptography.SHA256.Create();
        if(reader.ReadInt32()!=tick)throw new InvalidDataException("tick");
        var frame=new SurfaceHash{tick=tick};
        for(int group=0;group<5;group++) {
            int n=reader.ReadInt32();
            for(int k=0;k<n;k++) {
                string name=System.Text.Encoding.UTF8.GetString(reader.ReadBytes(reader.ReadInt32()));
                int count=reader.ReadInt32();
                string signature=Hex(sha.ComputeHash(buffer,(int)stream.Position,count*36));
                stream.Position+=count*36;
                frame.parts.Add(new Piece{group=group,name=name,count=count,sha=signature});
            }
        }
        if(stream.Position!=length) throw new InvalidDataException("surface mismatch");
        File.AppendAllText(comparePath,JsonUtility.ToJson(frame)+"\n");
    }
    [Serializable] public class Snap {
        public string op,path,title,status,caption,extension,original,local;
        public bool dirty,linked,active;
        public int revision,frame,undo,redo;
        public List<Checkpoint> points = new List<Checkpoint>();
    }
    [Serializable] public class Checkpoint {
        public int tick;
        public WorldArm arm;
        public DigitFrame fingers;
        public Vector3 position,authored;
        public Quaternion rotation;
    }

    IEnumerator Resave(Job job) {
        string path=Path.Combine(folder,job.label);
        string local=app.ProjectPath;
        string pack=path+"-edited.directorpack";
        string plain=path+"-saveas.director";
        string other=Path.Combine(folder,job.prop+".directorpack");
        string history=path+".history.jsonl";
        var cue=app.Project.handoffs.Single();
        int key=cue.carryEnd+(app.Project.duration-cue.carryEnd)/2;
        float delta=job.moveZ;
        StageProp Prop()=>app.Project.props.Single(p=>p.id==cue.prop);
        void Move(float step) {
            app.Seek(key);
            app.Edit("移动道具关键帧",()=>Prop().motion.Single(k=>k.frame==key).position.x+=step);
        }
        void Log(string op) {
            var snap=new Snap{op=op,caption=ReviewIO.caption,extension=ReviewIO.extension,
                original=Digest(job.file),local=Digest(local)};
            app.Observe(snap);
            var current=app.Project.handoffs.Single();
            var item=app.Project.props.Single(p=>p.id==current.prop);
            foreach(int frame in new[]{cue.frame,cue.carryEnd,cue.carryEnd+3,key}) {
                var r=Seek(frame,item,current);
                armRig=app.Stage.PoseRigForActor(current.giver).arms[current.giverHand];
                fingerRig=app.Stage.FingerMap(current.giver,current.giverHand);
                snap.points.Add(new Checkpoint{tick=frame,position=r.position,authored=r.authored,
                    rotation=r.rotation,arm=ReadArm(),fingers=fingerRig.SampleLocals()});
            }
            app.Seek(snap.frame);
            File.AppendAllText(history,JsonUtility.ToJson(snap)+"\n");
            ReviewIO.Clear();
        }
        void Full(string name) {
            comparePath=path+"-"+name+".pieces.jsonl"; compareTick=0;
            Early(new Job{label=job.label+"-"+name,surfaces=true});
            comparePath=null;
            app.Seek(cue.frame);
        }
        ReviewIO.Clear();
        Log("open");
        app.Save();
        Log("cancel-save");
        app.SaveAs();
        Log("cancel-as");
        app.SavePackagePath(job.file);
        while(app.Packaging)yield return null;
        Log("refuse-source");
        app.SavePath(local);
        Log("refuse-local");
        app.SavePath(job.file);
        Log("refuse-extension");
        app.Edit("改片名",()=>app.Project.title+=" · 复拍");
        Log("rename");
        app.Undo();
        Log("undo-title");
        app.Redo();
        Log("redo-title");
        Move(delta);
        Log("key");
        app.Undo();
        Log("undo-key");
        app.Redo();
        Log("redo-key");
        Full("edit");
        if(job.append){ ReviewIO.Clear(null,pack); app.Save(); }
        else app.SavePackagePath(pack);
        while(app.Packaging)yield return null;
        Log("pack");
        if(!File.Exists(pack))throw new InvalidDataException(app.Status);
        app.SavePackagePath(job.file);
        while(app.Packaging)yield return null;
        Log("refuse-edited");
        app.Undo(); app.Undo(); app.Seek(cue.frame);
        Log("restore");
        app.OpenPackagePath(path+"-drift.directorpack");
        while(app.Packaging)yield return null;
        Log("bad-package");
        ReviewIO.failOnce=true;
        app.OpenPackagePath(other);
        while(app.Packaging)yield return null;
        Log("fail-package");
        app.Redo();
        app.Redo();
        Log("return-edits");
        app.Undo(); app.Undo();
        app.SavePackagePath(path+"-restored.directorpack");
        while(app.Packaging)yield return null;
        Log("pack-restored");
        app.Redo(); app.Redo();
        app.OpenPackagePath(pack);
        while(app.Packaging)yield return null;
        Log("open-pack");
        Full("reopen");
        app.Undo(); app.Redo();
        Log("clean-history");
        Move(-delta);
        Log("new-edit");
        app.Undo();
        Log("new-undo");
        app.Redo();
        Log("new-redo");
        app.Undo();
        app.OpenPackagePath(job.file);
        while(app.Packaging)yield return null;
        Log("back-linked");
        ReviewIO.Clear(path+"-quick.director",path+"-quick.directorpack");
        app.Save();
        while(app.Packaging)yield return null;
        Log("save-linked");
        app.OpenPackagePath(job.file);
        while(app.Packaging)yield return null;
        Move(delta);
        if(job.append) ReviewIO.Clear();
        else ReviewIO.Clear(path+"-change.director",path+"-change.directorpack");
        app.Save();
        while(app.Packaging)yield return null;
        Log("save-edited");
        app.Undo();
        Log("save-undo");
        app.Redo();
        Log("save-redo");
        app.OpenPackagePath(job.file);
        while(app.Packaging)yield return null;
        local=app.ProjectPath;
        app.Edit("改片名",()=>app.Project.title+=" · 复拍");
        Move(delta);
        ReviewIO.Clear(plain);
        app.SaveAs();
        Log("save-as");
        app.Undo(); app.Undo();
        Log("as-undo");
        app.Redo(); app.Redo();
        Log("as-redo");
        Move(-delta);
        app.Save();
        Log("ordinary-save");
        app.OpenPath(plain);
        Log("ordinary-open");
        app.SavePath(local);
        Log("overwrite-local");
        app.SavePackagePath(job.file);
        while(app.Packaging)yield return null;
        Log("overwrite-source");
        // All overwrite attempts above use only expendable test copies.
        app.OpenPackagePath(path+"-restored.directorpack");
        while(app.Packaging)yield return null;
        app.Edit("改片名",()=>app.Project.title+=" · 复拍");
        app.Undo(); app.Seek(cue.frame);
        Log("before-plain-switch");
        ReviewIO.failOnce=true;
        app.OpenPath(plain);
        Log("fail-plain");
        app.OpenPackagePath(path+"-restored.directorpack");
        while(app.Packaging)yield return null;
        ReviewIO.race=path+"-race.director";
        app.SavePath(ReviewIO.race);
        Log("race");
    }
}
