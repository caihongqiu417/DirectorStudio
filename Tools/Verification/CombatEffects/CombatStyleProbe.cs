using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using UnityEngine;

public sealed class CombatStyleProbe : MonoBehaviour
{
    [Serializable] sealed class Study{public string style;public int launch,impact,chargeFaces,flightFaces,impactFaces;public float rewindMm;public List<Vector2> heads=new List<Vector2>();}
    [Serializable] sealed class Report{public List<Study> styles=new List<Study>();}
    DirectorApp app;CombatCue cue;CombatEffects fx;string folder;
    int Count(int frame){app.Seek(frame);return fx.Count;}
    void Need(bool value,string why){if(!value)throw new Exception(why);}
    void Angle(string label,Vector3 target,Vector3 offset){
        var cam=app.Stage.FilmCamera;var at=cam.transform.position;var facing=cam.transform.rotation;
        var dest=cam.targetTexture;var rect=cam.rect;var active=RenderTexture.active;
        var rt=RenderTexture.GetTemporary(640,360,24);var tex=new Texture2D(640,360,TextureFormat.RGB24,false);
        try{
            cam.transform.SetPositionAndRotation(target+offset,Quaternion.LookRotation(-offset,Vector3.up));
            cam.targetTexture=rt;cam.rect=new Rect(0,0,1,1);cam.Render();RenderTexture.active=rt;
            tex.ReadPixels(new Rect(0,0,640,360),0,0);tex.Apply();
            File.WriteAllBytes(Path.Combine(folder,label+".jpg"),tex.EncodeToJPG(93));
        }finally{cam.transform.SetPositionAndRotation(at,facing);cam.targetTexture=dest;cam.rect=rect;
            RenderTexture.active=active;RenderTexture.ReleaseTemporary(rt);Destroy(tex);}
    }
    public IEnumerator Start(){
        folder=Environment.GetEnvironmentVariable("DIRECTOR_STYLE_QA");if(string.IsNullOrEmpty(folder))yield break;
        yield return null;app=GetComponent<DirectorApp>();cue=app.Project.combatCues[0];
        try{
            app.Edit("按当前演员调瞄准",()=>{if(!app.Stage.TryAimCombat(app.Project,cue,out cue.aimOffset))throw new Exception("未找到腕骨");});
            app.Seek(cue.recover);Need(app.Stage.TryGetCombat(cue.id,out var hit)&&hit.kind=="Hit","基准射击应有真实命中");
            fx=FindFirstObjectByType<CombatEffects>();var report=new Report();
            foreach(var name in new[]{"crescent","storm"}){
                app.Edit("更换技能造型",()=>CombatEffects.SetStyle(cue,name));var s=new Study{style=name,launch=cue.launch,impact=hit.impact};
                int chargeFrame=cue.launch-3,flightFrame=(hit.impact+cue.launch)/2,impactFrame=hit.impact+2;
                s.chargeFaces=Count(chargeFrame);s.flightFaces=Count(flightFrame);s.impactFaces=Count(impactFrame);
                Need(s.chargeFaces>0&&s.flightFaces>0&&s.impactFaces>0,"缺少某个阶段");
                var mesh=fx.GetComponent<MeshFilter>().sharedMesh;var first=mesh.vertices;
                Count(cue.recover+1);Count(impactFrame);var again=mesh.vertices;
                Need(first.Length==again.Length,"回拖几何数量变化");
                for(int i=0;i<first.Length;i++){
                    Need(!float.IsNaN(first[i].sqrMagnitude) && !float.IsInfinity(first[i].sqrMagnitude),"冲击网格含无效顶点");
                    s.rewindMm=Mathf.Max(s.rewindMm,Vector3.Distance(first[i],again[i])*1000);
                }
                Need(s.rewindMm<.001f,"回拖几何跳变");
                var count=cue.effects.particles;
                app.Edit("由作者单独提高碎光数",()=>cue.effects.particles=40);
                Need(Count(impactFrame)>s.impactFaces,"增加碎光数没有增加冲击几何");
                app.Edit("恢复碎光数",()=>cue.effects.particles=count);
                for(int f=0;f<app.Project.duration;f++){
                    app.Seek(f);foreach(var a in app.Project.actors){
                        Need(app.Stage.TryGetPoseJoint(a.id,"Head",out var head,out _),"缺头骨");
                        s.heads.Add(app.Stage.FilmCamera.WorldToViewportPoint(head));
                        Need(fx.Count==0 || !float.IsInfinity(mesh.bounds.size.sqrMagnitude) && !float.IsNaN(mesh.bounds.size.sqrMagnitude),"造型包围盒无效 "+f);
                    }
                }
                app.SavePath(Path.Combine(folder,name+".director"));
                app.Edit("关闭蓄力",()=>cue.effects.charge=false);Need(Count(chargeFrame)==0&&Count(flightFrame)>0,"只关闭蓄力");
                app.Edit("关闭释放",()=>cue.effects.trail=false);Need(Count(flightFrame)==0&&Count(impactFrame)>0,"只关闭释放");
                app.Edit("关闭接触",()=>cue.effects.impact=false);Need(Count(impactFrame)==0,"关闭接触仍有形状");
                if(name=="crescent")app.SavePath(Path.Combine(folder,"off.director"));
                app.Edit("恢复三层",()=>{cue.effects.charge=true;cue.effects.trail=true;cue.effects.impact=true;});
                var original=cue.aimOffset;
                app.Edit("让出手落空",()=>cue.aimOffset+=Vector3.right*4);
                app.Seek(cue.recover);Need(app.Stage.TryGetCombat(cue.id,out var miss)&&miss.kind=="Miss","改方向后应落空");
                Need(Count(miss.impact+2)==0,"落空后不能产生冲击");
                app.Edit("恢复瞄准",()=>cue.aimOffset=original);
                Count(flightFrame);var oldBounds=mesh.bounds;var old=cue.effects.span;
                app.Edit("额外放大并改色",()=>{cue.effects.span=old*1.6f;cue.effects.palette="F0A33C";});
                Count(flightFrame);
                Debug.Log("STYLE_SCALE "+name+" "+flightFrame+" "+old+"=>"+cue.effects.span+" sizes "+oldBounds.size+" / "+mesh.bounds.size+" count "+fx.Count+" identity "+(cue==app.Project.combatCues[0]));
                Need((mesh.bounds.size-oldBounds.size).magnitude>.08f,"主形尺度没有改变");
                var renderer=fx.GetComponent<MeshRenderer>();
                Need(renderer.sharedMaterials[6].GetColor("_Color").r>renderer.sharedMaterials[6].GetColor("_Color").b,"自定义主色未写入真实材质");
                app.Undo();cue=app.Project.combatCues[0];Count(flightFrame);var shaped=mesh.vertices;
                app.Edit("改弧度与主轴旋转",()=>{cue.effects.bend=.2f;cue.effects.roll=42;});
                Count(flightFrame);var twisted=mesh.vertices;float displacement=0;
                for(int i=0;i<shaped.Length;i++)displacement=Mathf.Max(displacement,Vector3.Distance(shaped[i],twisted[i]));
                Need(displacement>.08f,"编辑弧度及主轴没有改变真实几何");app.Undo();cue=app.Project.combatCues[0];report.styles.Add(s);
                Count(flightFrame);app.Stage.TryGetCombat(cue.id,out var flight);
                Angle(name+"-斜前",flight.tip,new Vector3(1.6f,.35f,2.5f));Angle(name+"-反打",flight.tip,new Vector3(-.35f,.20f,-3.0f));
            }
            var other=JsonUtility.FromJson<CombatCue>(JsonUtility.ToJson(cue));other.id="same-frame";CombatEffects.SetStyle(other,"crescent");
            app.Edit("同帧用两组不同主色",()=>app.Project.combatCues.Add(other));Count(cue.launch+3);
            var materials=fx.GetComponent<MeshRenderer>().sharedMaterials;
            Need(materials.Length>=11 && materials[6].GetColor("_Color")!=materials[9].GetColor("_Color"),"同时出现的技能主色被覆盖");
            File.WriteAllText(Path.Combine(folder,"造型阶段.json"),JsonUtility.ToJson(report,true));Application.Quit(0);
        }catch(Exception ex){Debug.LogException(ex);Application.Quit(2);}
    }
}
