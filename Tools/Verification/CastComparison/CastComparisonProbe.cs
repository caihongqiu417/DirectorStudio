using System;
using System.Collections;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using UnityEngine;

public sealed partial class StagePlayback
{
    internal (string asset,Vector3 top,float eyePixels) TrialHeadPixels(Camera camera,string id)
    {
        var actor=actors[id];var mesh=new Mesh();var points=new List<Vector3>();
        var greatest=new Vector3(0,float.NegativeInfinity,0);
        try{
            foreach(var renderer in actor.visible){
                if(!renderer.enabled || !renderer.gameObject.activeInHierarchy)continue;
                Mesh source;
                if(renderer is SkinnedMeshRenderer skin){skin.BakeMesh(mesh,false);source=mesh;}
                else {var filter=renderer.GetComponent<MeshFilter>();source=filter==null?null:filter.sharedMesh;}
                if(!source || !source.isReadable)continue;
                source.GetVertices(points);var matrix=renderer.localToWorldMatrix;
                foreach(var p in points){
                    var screen=camera.WorldToViewportPoint(matrix.MultiplyPoint3x4(p));
                    if(screen.z>0 && screen.y>greatest.y)greatest=screen;
                }
            }
        }finally{Destroy(mesh);}
        var l=actor.SourceJoint("LeftEye");var r=actor.SourceJoint("RightEye");
        float eyes=l!=null && r!=null?Vector2.Distance(camera.WorldToViewportPoint(l.position),camera.WorldToViewportPoint(r.position))*800:0;
        return (actor.asset.actorKey,greatest,eyes);
    }
}

public sealed partial class DirectorWorkbench
{
    internal void TrialOpen(CastActor actor)
    {
        Select(View.Cast,actor.id);castSource=true;OpenCastComparison(actor);
    }
    internal bool TrialFallback(CastActor target)=>m_Modal==Modal.Cast && replaceCast==target;
    internal string TrialReference=>auditionReference?.id;
    internal void TrialChoose(string name)
    {
        var found=castChoices.First(c=>c.name.StartsWith(name,StringComparison.Ordinal));
        if(found!=auditionChoice)TryCandidate(found);
        if(castPhotos==null || castPhotos.Count!=2)throw new Exception(auditionMessage);
    }
    internal void TrialAngle(){
        if(m_Modal!=Modal.CastComparison)throw new Exception("试镜已关闭");
        auditionYaw=35;TryCandidate(auditionChoice);
        if(castPhotos==null)throw new Exception(auditionMessage);
    }
    internal void TrialWrite(string path)
    {
        File.WriteAllBytes(Path.Combine(path,"A.png"),castPhotos[0].EncodeToPNG());
        File.WriteAllBytes(Path.Combine(path,"B.png"),castPhotos[1].EncodeToPNG());
    }
    internal bool TrialEscape(bool gaze){
        if(gaze)OpenGaze(Actor,null);
        else{m_Tab="姿势";limbOpen=true;}
        var draft=gazeDraft;
        var saved=Event.current;
        try{
            Event.current=Event.KeyboardEvent("escape");HandleKeys();
            return m_Modal==Modal.None && castPhotos==null && (gaze?(GazeActive && gazeDraft==draft):limbOpen);
        }finally{
            Event.current=saved;
            if(gaze)CloseGaze();else EndLimb();
        }
    }
    internal void TrialCancel()=>CancelCastComparison();
    internal void TrialAccept()=>AcceptCastComparison();
}

public sealed partial class DirectorApp {internal int TrialUndoCount=>undo.Count;}
public sealed class CastComparisonProbe:MonoBehaviour
{
    static void Check(bool value,string message){if(!value)throw new Exception(message);Debug.Log("CAST_COMPARE_OK "+message);}
    int pendingEsc;bool escAndDraft;
    void OnGUI(){
        if(pendingEsc==0 || Event.current.type!=EventType.Repaint)return;
        escAndDraft=GetComponent<DirectorWorkbench>().TrialEscape(pendingEsc==2);pendingEsc=0;
    }
    IEnumerator Start()
    {
        yield return null;yield return null;
        var tests=Verify();
        while(true){
            bool more;
            try{more=tests.MoveNext();}
            catch(Exception e){Debug.LogException(e);Application.Quit(5);yield break;}
            if(!more)break;yield return tests.Current;
        }
        Application.Quit(0);
    }
    static void SaveWindow(string path,string name){
        var shot=new Texture2D(Screen.width,Screen.height,TextureFormat.RGB24,false);
        shot.ReadPixels(new Rect(0,0,Screen.width,Screen.height),0,0);shot.Apply();
        File.WriteAllBytes(Path.Combine(path,name+".jpg"),shot.EncodeToJPG(92));Destroy(shot);
    }
    IEnumerator Verify()
    {
        var app=GetComponent<DirectorApp>();var ui=GetComponent<DirectorWorkbench>();
        var path=Environment.GetEnvironmentVariable("CAST_COMPARE_DIR");
        var p=app.Project;var actor=p.actors[0];app.Seek(17);
        app.Edit("上一步改片名",()=>p.title="已编辑的作品");
        string before=JsonUtility.ToJson(p);int undo=app.TrialUndoCount,rev=app.Revision;
        var cam=app.Stage.FilmCamera;var position=cam.transform.position;var rotation=cam.transform.rotation;float focal=cam.focalLength;
        var cameraStates=new List<Matrix4x4>();
        var lenses=new List<Vector4>();var lamps=new List<string>();
        string harborAngle="";
        void Capture(Camera c){
            if(c!=cam || c.targetTexture==null || c.targetTexture.width!=800 || c.targetTexture.height!=800)return;
            if(harborAngle!=""){
                var sample=app.Stage.TrialHeadPixels(c,"a");
                Check(sample.top.y<=.97f && sample.top.y>.5f && sample.top.x>.02f && sample.top.x<.98f && sample.eyePixels>=45,"visible-crown-margin-and-readable-eyes");
                Debug.Log("CAST_CROWN "+harborAngle+" asset="+sample.asset+" topY="+sample.top.y.ToString("F5")+" topX="+sample.top.x.ToString("F5")+" eyesPx="+sample.eyePixels.ToString("F2"));
            }
            cameraStates.Add(c.projectionMatrix*c.worldToCameraMatrix);
            lenses.Add(new Vector4(c.focalLength,c.focusDistance,c.aperture,c.aspect));
            lamps.Add(string.Join("|",UnityEngine.Object.FindObjectsByType<Light>(FindObjectsSortMode.InstanceID)
                .Where(l=>l.enabled).Select(l=>l.name+l.transform.position.ToString("F6")+l.transform.rotation.ToString("F6")+l.color.ToString()+l.intensity.ToString("R"))));
        }
        Camera.onPreRender+=Capture;
        try{ui.TrialOpen(actor);ui.TrialChoose("Einar");}
        finally{Camera.onPreRender-=Capture;}
        Check(cameraStates.Count==2 && cameraStates[0]==cameraStates[1] && lenses[0]==lenses[1] && lenses[0].x==65,"identical-camera-matrix-and-lens");
        Check(lamps.Count==2 && lamps[0]==lamps[1] && lamps[0].Contains("主光"),"identical-live-light-transforms-and-exposure");
        Check(JsonUtility.ToJson(p)==before && app.Frame==17 && app.Revision==rev,"preview-project-frame-revision");
        Check(app.TrialUndoCount==undo && p.importedCast.Count==0,"preview-undo-and-mapping");
        Check(Vector3.Distance(cam.transform.position,position)<1e-5f && Quaternion.Angle(cam.transform.rotation,rotation)<.01f && cam.focalLength==focal,"preview-restores-shot");
        ui.TrialWrite(path);yield return null;yield return new WaitForEndOfFrame();
        var screen=new Texture2D(Screen.width,Screen.height,TextureFormat.RGB24,false);screen.ReadPixels(new Rect(0,0,Screen.width,Screen.height),0,0);screen.Apply();
        File.WriteAllBytes(Path.Combine(path,"试镜窗口.jpg"),screen.EncodeToJPG(92));Destroy(screen);
        ui.TrialAngle();ui.TrialChoose("Einar");
        pendingEsc=1;while(pendingEsc!=0)yield return null;
        Check(escAndDraft,"escape-closes-comparison-before-limb-panel");
        ui.TrialOpen(actor);pendingEsc=2;while(pendingEsc!=0)yield return null;
        Check(escAndDraft,"escape-closes-comparison-before-live-gaze-draft");
        Check(JsonUtility.ToJson(p)==before && app.TrialUndoCount==undo && app.Revision==rev,"cancel-and-change-camera");
        app.Undo();Check(app.Project.title!="已编辑的作品","cancel-leaves-previous-undo");app.Redo();
        p=app.Project;actor=p.actors[0];before=JsonUtility.ToJson(p);undo=app.TrialUndoCount;
        ui.TrialOpen(actor);ui.TrialChoose("Einar");ui.TrialAccept();
        Check(p.importedCast.Count==1 && actor.asset==p.importedCast[0].asset && p.importedCast[0].name=="Einar","confirm-preset");
        Check(app.TrialUndoCount==undo+1,"confirm-is-one-edit");
        var expected=JsonUtility.FromJson<DirectorProject>(before);
        expected.actors[0].asset=actor.asset;expected.importedCast.Add(p.importedCast[0]);
        Check(JsonUtility.ToJson(expected)==JsonUtility.ToJson(p),"retains-roles-route-dialogue-and-all-timeline-data");
        string saved=Path.Combine(path,"确认后.director");app.SavePath(saved);
        app.Undo();Check(JsonUtility.ToJson(app.Project)==before,"undo-restores-original-asset-and-library");
        app.Redo();Check(app.Project.actors[0].asset==actor.asset,"redo");
        app.OpenPath(saved);Check(app.Project.actors[0].asset==actor.asset && app.Project.dialogue.Count==1,"save-and-reopen");
        app.OpenExample("HarborLetter");app.Seek(63);yield return new WaitForEndOfFrame();
        var harbor=app.Project;var lead=harbor.actors.Single(a=>a.id=="a");var vacant=harbor.actors.Single(a=>a.id=="b");
        string harborBefore=JsonUtility.ToJson(harbor);undo=app.TrialUndoCount;
        Check(!string.IsNullOrEmpty(lead.asset) && string.IsNullOrEmpty(vacant.asset),"actual-harbor-uncast-slot");
        harborAngle="front";Camera.onPreRender+=Capture;
        try{ui.TrialOpen(vacant);ui.TrialChoose("樱田");}finally{Camera.onPreRender-=Capture;}
        Check(ui.TrialReference==lead.id,"A-is-cast-performer-in-same-stage");
        yield return null;yield return new WaitForEndOfFrame();
        SaveWindow(path,"海港试镜-正面");
        harborAngle="three-quarter";cameraStates.Clear();lenses.Clear();lamps.Clear();Camera.onPreRender+=Capture;
        try{ui.TrialAngle();}finally{Camera.onPreRender-=Capture;}
        Check(cameraStates.Count==2 && cameraStates[0]==cameraStates[1] && lenses[0]==lenses[1] && lamps[0]==lamps[1],"harbor-three-quarter-matrices-and-lights");
        yield return null;yield return new WaitForEndOfFrame();
        SaveWindow(path,"海港试镜-侧面");
        ui.TrialCancel();
        Check(harborBefore==JsonUtility.ToJson(harbor) && undo==app.TrialUndoCount,"uncast-cancel-retains-empty-slot-and-reference");
        ui.TrialOpen(vacant);ui.TrialChoose("樱田");ui.TrialAccept();
        var expectedHarbor=JsonUtility.FromJson<DirectorProject>(harborBefore);
        expectedHarbor.actors.Single(a=>a.id==vacant.id).asset="Sakurada";
        Check(JsonUtility.ToJson(expectedHarbor)==JsonUtility.ToJson(harbor),"only-vacant-role-asset-changed-einar-and-all-roles-retained");
        app.Undo();Check(JsonUtility.ToJson(app.Project)==harborBefore,"uncast-undo-restores-vacancy");
        app.Edit("清空参照演员",()=>app.Project.actors.Single(a=>a.id=="a").asset="");
        var empty=app.Project.actors.Single(a=>a.id=="b");ui.TrialOpen(empty);
        Check(ui.TrialFallback(empty),"no-cast-reference-opens-standard-picker");
        File.WriteAllText(Path.Combine(path,"verified.txt"),"Standalone Player: equal camera and frames, cancel/undo, one-edit commit, portable project verified.");
    }
}
