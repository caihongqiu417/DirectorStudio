using System;
using System.Collections;
using System.IO;
using UnityEngine;

// 从正式窗口所用的操作读回工程，覆盖不同帧率、动捕附件与撤销历史。
public sealed class BodyTakeProbe : MonoBehaviour
{
    static void Check(bool value,string title)
    {
        if(!value)throw new Exception(title);
        Debug.Log("BODY_TAKE_OK "+title);
    }
    IEnumerator Start()
    {
        yield return null;
        try{
            var app=GetComponent<DirectorApp>();
            string folder=Environment.GetEnvironmentVariable("DIRECTOR_TAKE_DIR");
            var source=app.Project.actors[0];
            string motion=app.Project.importedMotions[0].asset;
            app.Edit("排第一位演员",()=>{
                source.actions.Clear();source.poses.Clear();
                source.actions.Add(new ActionCue{clip=motion,start=12,length=22,blend=2,region=ActionRegion.RightArm,layerWeight=.65f});
                var pose=new ActorPoseKey{id=DirectorProject.Id(),start=18,fadeIn=4,hold=3,fadeOut=5};
                pose.joints.Add(new JointOffset{joint="Head",degrees=new Vector3(0,9,0),delayFrames=2});
                source.poses.Add(pose);
                app.Project.fps=24;
            });
            app.RecordBodyTake(source,"回望");
            var take=app.Project.bodyTakes[0];
            Check(take.actions[0].start==0 && take.poses[0].start==6 && take.Duration==24,"relative-keys-and-blend");
            string package=Path.Combine(folder,"turn.directoract");
            app.ExportBodyTake(take,package);

            app.NewProject();
            var target=new CastActor{id=DirectorProject.Id(),asset="Shino",name="另一名演员"};
            app.Edit("添加第二位演员",()=>{app.Project.fps=48;app.Project.duration=40;app.Project.actors.Add(target);});
            app.ImportBodyTake(package);
            take=app.Project.bodyTakes[0];
            Check(app.Project.importedMotions[0].asset==motion,"embedded-bvh");
            app.Seek(32);app.ApplyBodyTake(target,take);
            Check(target.actions.Count==1 && target.poses.Count==1,app.Status);
            var action=target.actions[0];var key=target.poses[0];
            Check(action.start==32 && action.length==44 && action.blend==4 && app.Project.duration==80,"new-frame-rate");
            Check(action.region==ActionRegion.RightArm && action.layerWeight==.65f,"layer-and-weight");
            Check(key.start==44 && key.Length==28 && key.id!=take.poses[0].id,"new-pose-and-joint-delay");
            app.Edit("调整放入的姿势",()=>key.joints[0].degrees=Vector3.zero);
            Check(take.poses[0].joints[0].degrees.y==9,"independent-edit");
            app.Undo();app.Undo();
            Check(app.Project.actors[0].actions.Count==0 && app.Project.bodyTakes.Count==1,"undo-placement");
            app.Redo();
            string film=Path.Combine(folder,"review.director");app.SavePath(film);app.OpenPath(film);
            Check(app.Project.actors[0].poses[0].joints[0].degrees.y==9 && app.Project.bodyTakes.Count==1,"reopen-editable");
            File.WriteAllText(Path.Combine(folder,"verified.txt"),"Windows Player: 8 checks passed.");
            Application.Quit(0);
        }
        catch(Exception e){Debug.LogException(e);Application.Quit(3);}
    }
}
