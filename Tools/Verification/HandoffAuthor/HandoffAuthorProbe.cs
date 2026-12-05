using System;
using System.Collections;
using System.IO;
using System.Reflection;
using UnityEngine;

public sealed class HandoffAuthorProbe : MonoBehaviour
{
    DirectorApp app;
    DirectorWorkbench desk;
    const BindingFlags Hidden=BindingFlags.NonPublic|BindingFlags.Instance;
    void Call(string name,params object[] args)=>typeof(DirectorWorkbench).GetMethod(name,Hidden).Invoke(desk,args);
    T Read<T>(string name)=>(T)typeof(DirectorWorkbench).GetField(name,Hidden).GetValue(desk);
    static void Check(bool ok,string message){if(!ok)throw new InvalidOperationException(message);}

    IEnumerator Start()
    {
        yield return null;
        string output=Environment.GetEnvironmentVariable("HANDOFF_AUTHOR_OUTPUT");
        if(string.IsNullOrEmpty(output))yield break;
        try{
            app=GetComponent<DirectorApp>();desk=GetComponent<DirectorWorkbench>();
            var p=app.Project.props.Find(v=>v.id=="parcel");
            app.Seek(7);
            int revision=app.Revision;
            string before=JsonUtility.ToJson(app.Project);
            Call("OpenHandoffDraft",p,null);Call("RehearseHandoff","receiver");
            var cue=Read<PropHandoff>("transferDraft");
            Check(cue!=null,Read<string>("transferIssue"));
            Check(cue.prop=="parcel"&&cue.giver=="giver"&&cue.receiver=="receiver"&&cue.bodyWeight==1,"演员或身体权重不符");
            Check(cue.separateGrips && cue.gripLocal!=cue.receiverGripLocal && Vector3.Dot(cue.giverGripNormal,cue.receiverGripNormal)<-.5f,"两只手应落在物体相对的表面");
            var trial=Read<DirectorProject>("transferPreview");
            var camera=Read<Camera>("transferCamera");var image=Read<RenderTexture>("transferImage");
            foreach(int f in new[]{cue.carryStart,cue.frame,cue.frame+cue.release,cue.frame}){
                var state=app.DrawHandoffPreview(trial,cue,f,camera,image,90,true);
                Check(state.hasPoint,"预演没有求到交接状态 "+state.description);
            }
            Call("CloseHandoffDraft");
            Check(app.Revision==revision && app.Frame==7 && JsonUtility.ToJson(app.Project)==before,"取消预演改动了现场");

            app.SaveHandoff(cue);
            Check(app.Revision==revision+1 && app.Project.handoffs.Count==1,"一次采用应产生一次改动");
            string accepted=JsonUtility.ToJson(app.Project);
            app.Undo();Check(JsonUtility.ToJson(app.Project)==before,"撤销改动了原有轨道");
            app.Redo();Check(JsonUtility.ToJson(app.Project)==accepted,"重做未恢复交接");
            app.SavePath(Path.Combine(output,"双人交接.director"));

            var late=app.MakeHandoff(app.Project.props.Find(v=>v.id=="parcel"),"receiver","giver",app.Project.duration-1);
            app.SaveHandoff(late);Check(app.Project.duration==late.frame+late.release+1,"片尾交接被剪断");
            app.Undo();Check(JsonUtility.ToJson(app.Project)==accepted,"撤销片尾交接未恢复原时长");
            File.WriteAllText(Path.Combine(output,"采用和撤销.txt"),"两个三角面握点、4 次跳帧预演、取消、采用、撤销、重做、保存、片尾延长与撤销通过。");
            Debug.Log("HANDOFF_AUTHOR_PASS");Application.Quit(0);
        }catch(Exception e){Debug.LogException(e);Application.Quit(1);}
    }
}
