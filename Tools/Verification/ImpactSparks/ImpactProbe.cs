using System;
using System.Collections;
using System.IO;
using System.Linq;
using UnityEngine;

public sealed class ImpactProbe : MonoBehaviour
{
    [Serializable] class Result {public PropHit contact;public int sample,born,particles,before,after,threshold,withoutCollision;public float rewindError;}
    DirectorApp app;
    string output;
    ImpactSparks effect;
    readonly Result result=new Result();
    void Check(bool ok,string message){if(!ok)throw new Exception(message);}
    void Picture(string name){
        var cam=app.Stage.FilmCamera;var prev=cam.targetTexture;var rect=cam.rect;var active=RenderTexture.active;
        var rt=RenderTexture.GetTemporary(720,405,24,RenderTextureFormat.ARGB32,RenderTextureReadWrite.sRGB);
        var tex=new Texture2D(720,405,TextureFormat.RGB24,false);
        try{cam.rect=new Rect(0,0,1,1);cam.targetTexture=rt;cam.Render();RenderTexture.active=rt;
            tex.ReadPixels(new Rect(0,0,720,405),0,0);tex.Apply();File.WriteAllBytes(Path.Combine(output,name+".png"),tex.EncodeToPNG());
        }finally{cam.targetTexture=prev;cam.rect=rect;RenderTexture.active=active;RenderTexture.ReleaseTemporary(rt);Destroy(tex);}
    }
    IEnumerator Start(){
        output=Environment.GetEnvironmentVariable("SPARK_CASE");if(string.IsNullOrEmpty(output))yield break;
        yield return null;
        app=GetComponent<DirectorApp>();
        foreach(var prop in app.Project.props.Where(p=>p.physics?.enabled==true)){
            app.BakeProp(prop);while(app.BakingProp)yield return null;
        }
        var drop=app.Project.props.Find(p=>p.id=="drop");
        try{Measure(drop);}catch(Exception e){Debug.LogException(e);Application.Quit(1);yield break;}
        app.Edit("缩短自由落体",()=>drop.physics.end=drop.physics.start+1);
        app.BakeProp(drop);while(app.BakingProp)yield return null;
        try{
            app.Seek(result.sample);result.withoutCollision=effect.Count;
            Check(drop.bake.hits.Count==0 && effect.Count==0,"未撞击却产生火星");
            File.WriteAllText(Path.Combine(output,"checks.json"),JsonUtility.ToJson(result,true));
            Application.Quit(0);
        }catch(Exception e){Debug.LogException(e);Application.Quit(1);}
    }
    void Measure(StageProp drop){
        result.contact=drop.bake.hits.First(h=>h.other=="prop:table");
        Check(result.contact.relativeSpeed>1 && result.contact.normal.y>.8f,"真实落桌冲击记录无效");
        app.SavePath(Path.Combine(output,"baked.director"));
        app.Edit("启用碰撞火星",()=>drop.physics.sparks=new ImpactSparkSettings{enabled=true});
        effect=FindFirstObjectByType<ImpactSparks>();
        app.Seek(result.contact.frame-1);result.before=effect.Count;
        Check(result.before==0,"撞击前有火星");
        using(var before=new TraceScene(false,256)){
            app.Seek(result.contact.frame);Check(!before.Refit(),"电影路径未发现新粒子");
        }
        result.born=effect.Count;Check(result.born==drop.physics.sparks.count,"出生颗数错误");
        using(var active=new TraceScene(false,256)){
            app.Seek(result.contact.frame+1);Check(effect.Count==result.born && active.Refit(),"同拓扑运动未更新");
            app.Seek(result.contact.frame+24);Check(!active.Refit(),"电影路径未发现粒子退场");
        }
        result.sample=result.contact.frame+3;app.Seek(result.sample);
        result.particles=effect.Count;Check(result.particles>0 && result.particles<=result.born,"撞后未留有效颗粒");
        var mesh=effect.GetComponent<MeshFilter>().sharedMesh;
        var original=mesh.vertices;Picture("preview-on");app.SavePath(Path.Combine(output,"on.director"));
        app.Seek(result.sample+24);result.after=effect.Count;Check(result.after==0,"粒子未消退");
        app.Seek(result.sample);var rewind=mesh.vertices;
        Check(original.Length==rewind.Length,"回拖粒子数改变");
        for(int i=0;i<original.Length;i++)result.rewindError=Mathf.Max(result.rewindError,Vector3.Distance(original[i],rewind[i]));
        Check(result.rewindError<.000001f,"回拖轨迹改变");
        var settings=drop.physics.sparks;
        app.Edit("调触发速度",()=>settings.minSpeed=result.contact.relativeSpeed+1);
        result.threshold=effect.Count;Check(result.threshold==0,"未达触发速度仍发射");
        app.Edit("停用碰撞火星",()=>{settings.minSpeed=.3f;settings.enabled=false;});
        Picture("preview-off");app.SavePath(Path.Combine(output,"off.director"));
        app.Edit("恢复火星",()=>settings.enabled=true);
    }
}
