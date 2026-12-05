using System;
using System.IO;
using System.Linq;
using System.Collections;
using System.Collections.Generic;
using UnityEngine;

public sealed class CombatEffectsProbe:MonoBehaviour
{
    [Serializable] class Record{public string name,kind,surface;public int flightFrame,impactFrame,flightStrokes,impactStrokes;public float rewindMm;}
    [Serializable] class Results{public List<Record> cases=new List<Record>();}
    DirectorApp app;string dir;CombatEffects fx;
    void Require(bool ok,string message){if(!ok)throw new InvalidOperationException(message);}
    CombatResult Sample(CombatCue cue,int f){app.Seek(f);Require(app.Stage.TryGetCombat(cue.id,out var result),"缺交锋结果 "+f);return result;}
    void Picture(string name){
        var camera=app.Stage.FilmCamera;var old=camera.targetTexture;var rect=camera.rect;var active=RenderTexture.active;
        var rt=RenderTexture.GetTemporary(640,360,24);var tex=new Texture2D(640,360,TextureFormat.RGB24,false);
        try{camera.targetTexture=rt;camera.rect=new Rect(0,0,1,1);camera.Render();RenderTexture.active=rt;
            tex.ReadPixels(new Rect(0,0,640,360),0,0);tex.Apply();File.WriteAllBytes(Path.Combine(dir,name+".png"),tex.EncodeToPNG());
        }finally{camera.targetTexture=old;camera.rect=rect;RenderTexture.active=active;RenderTexture.ReleaseTemporary(rt);Destroy(tex);}
    }
    void FramePoint(Vector3 point){
        app.Edit("按实际世界坐标取景",()=>{
            var k=app.Project.shots[0].keys[0];k.aim=point+Vector3.up*.12f;k.position=k.aim+new Vector3(1.25f,.42f,-1.1f);
            k.focal=38;k.aperture=16;k.focus=Vector3.Distance(k.position,k.aim);
        });
    }
    Record Check(string name,string expected,string surface){
        var cue=app.Project.combatCues[0];bool guard=expected=="Block";
        app.Edit("编排行进和拦截",()=>{
            app.Project.stage.set=surface=="Water"?"Harbor":"Studio";cue.block=guard;cue.aimOffset=Vector3.zero;cue.arcHeight=0;cue.effects=new CombatEffectSettings();
        });
        var preview=Sample(cue,cue.launch);
        app.Stage.TryGetPoseJoint(cue.defender,guard?cue.guardJoint:cue.targetJoint,out var joint,out _);
        Vector3 aim=joint-preview.origin;
        if(expected=="Miss")aim+=Vector3.right*2;
        if(surface=="Ground")aim=new Vector3(1.2f,-3.5f,2.8f);
        if(surface=="Water")aim=new Vector3(4,-3.5f,24);
        app.Edit("改飞行终点",()=>cue.aimOffset=aim-Vector3.forward*cue.reach);
        var result=Sample(cue,cue.recover);Require(result.kind==expected && result.surface==surface,name+" 实际 "+result.kind+" "+result.surface);
        int flight=(cue.launch+result.impact)/2,after=result.impact+2;
        var state=Sample(cue,flight);Require(!state.resolved && fx.Count>0,name+" 起飞后没有轨迹");
        var row=new Record{name=name,kind=result.kind,surface=result.surface,flightFrame=flight,impactFrame=result.impact,flightStrokes=fx.Count};
        if(name=="命中"){
            FramePoint(state.tip);Sample(cue,flight);Picture("飞行");app.SavePath(Path.Combine(dir,"飞行-on.director"));
            using(var tracing=new TraceScene(false,256)){
                Sample(cue,flight+1);Require(tracing.Refit(),"飞行顶点未随相同拓扑更新");
                Sample(cue,result.impact);Require(!tracing.Refit(),"接触更换拓扑后应重建");
            }
            app.Edit("关闭光迹",()=>cue.effects.trail=false);Sample(cue,flight);Require(fx.Count==0,"关闭光迹后仍有几何");
            Picture("飞行-off");app.SavePath(Path.Combine(dir,"飞行-off.director"));app.Edit("恢复光迹",()=>cue.effects.trail=true);
        }
        Sample(cue,after);row.impactStrokes=fx.Count;Require(expected=="Miss"?fx.Count==0:fx.Count>0,name+" 接触反馈错误");
        var mesh=fx.GetComponent<MeshFilter>().sharedMesh;var before=mesh.vertices;
        Sample(cue,cue.recover+20);Require(fx.Count==0,name+" 超过寿命仍有几何");Sample(cue,after);
        var rewind=mesh.vertices;Require(before.Length==rewind.Length,name+" 倒拖后几何数量变化");
        for(int i=0;i<before.Length;i++)row.rewindMm=Mathf.Max(row.rewindMm,1000*Vector3.Distance(before[i],rewind[i]));
        Require(row.rewindMm<.02f,name+" 倒拖后几何位置变化");
        if(expected!="Miss"){
            FramePoint(result.point);
            Sample(cue,after);Picture(name);app.SavePath(Path.Combine(dir,name+"-on.director"));
            app.Edit("关闭接触效果",()=>cue.effects.impact=false);Sample(cue,after);Require(fx.Count==0,name+" 关闭后还有几何");Picture(name+"-off");
            app.SavePath(Path.Combine(dir,name+"-off.director"));
        }
        return row;
    }
    IEnumerator Start(){
        yield return null;dir=Environment.GetEnvironmentVariable("COMBAT_VISUAL_QA");if(string.IsNullOrEmpty(dir))yield break;
        try{
            app=GetComponent<DirectorApp>();app.Seek(0);fx=FindFirstObjectByType<CombatEffects>();Require(fx!=null,"缺少战斗效果");
            var rows=new Results();rows.cases.Add(Check("命中","Hit","Actor"));rows.cases.Add(Check("格挡","Block","Actor"));
            rows.cases.Add(Check("落地","Environment","Ground"));rows.cases.Add(Check("落水","Environment","Water"));rows.cases.Add(Check("掠过","Miss",""));
            File.WriteAllText(Path.Combine(dir,"反馈事件.json"),JsonUtility.ToJson(rows,true));Application.Quit(0);
        }catch(Exception e){Debug.LogException(e);Application.Quit(2);}
    }
}
