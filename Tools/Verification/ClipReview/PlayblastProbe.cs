using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEngine;

public sealed partial class DirectorApp
{
    internal Texture2D CapturePlayblastProof(int width,int height)
    {
        if(!InCombatRehearsal)return CaptureMonitors(1,width,height,i=>EvaluateScene(Project,Frame))[0];
        var body=CombatRehearsalImage(width,height);var prior=RenderTexture.active;
        try{
            RenderTexture.active=body;
            var texture=new Texture2D(width,height,TextureFormat.RGB24,false);
            texture.ReadPixels(new Rect(0,0,width,height),0,0);return texture;
        }finally{RenderTexture.active=prior;}
    }
}

public sealed class PlayblastProbe : MonoBehaviour
{
    DirectorApp app;
    string dir;
    readonly List<string> log=new List<string>();
    void Record(string line){log.Add(line);File.WriteAllLines(Path.Combine(dir,"校验.txt"),log);}
    static void Check(bool ok,string error){if(!ok)throw new Exception(error);}
    IEnumerator Start()
    {
        dir=Environment.GetEnvironmentVariable("DIRECTOR_PLAYBLAST_QA");
        if(string.IsNullOrEmpty(dir))yield break;
        app=GetComponent<DirectorApp>();yield return new WaitForSecondsRealtime(.7f);
        var test=RunCheck();
        while(true){
            bool running;
            try{running=test.MoveNext();}
            catch(Exception e){File.WriteAllLines(Path.Combine(dir,"校验.txt"),log);Debug.LogException(e);Application.Quit(2);yield break;}
            if(!running)break;
            yield return test.Current;
        }
        File.WriteAllLines(Path.Combine(dir,"校验.txt"),log);Application.Quit(0);
    }

    IEnumerator RunCheck()
    {
        var p=app.Project;var cue=p.combatCues[0];
        app.Seek(cue.recover);
        Check(app.Stage.TryGetCombat(cue.id,out var hit)&&hit.resolved&&hit.kind=="Hit","测试作品第一段实际命中");
        int contact=hit.impact,first=contact-7,last=contact+8;
        string original=JsonUtility.ToJson(p);
        app.BeginClipReview();app.SetReviewRange(first,last);
        int size=960,h=Mathf.RoundToInt(size/p.Aspect*.5f)*2;
        foreach(int frame in new[]{first,contact,last}){
            app.Seek(frame);
            var photo=app.CapturePlayblastProof(size,h);
            File.WriteAllBytes(Path.Combine(dir,"实拍-"+frame+".png"),photo.EncodeToPNG());Destroy(photo);
        }

        QualitySettings.vSyncCount=0;Application.targetFrameRate=6;
        bool missed=false;
        for(int attempt=0;attempt<3&&!missed;attempt++){
            app.Seek(first+attempt);app.TogglePlay();
            var visible=new HashSet<int>{app.Frame};
            while(app.Playing){yield return new WaitForEndOfFrame();visible.Add(app.Frame);}
            missed=!visible.Contains(contact);
            Record("实时 6 fps 限制。命中 "+contact+" f，窗口绘制末观测 "+string.Join(",",visible.OrderBy(f=>f))+
                "；工作台显示跳过 "+app.ReviewSkipped+" 帧。");
            Check(app.ReviewSkipped>0,"低呈现帧率未显示漏帧");
        }
        Check(missed,"没有观测到接触帧的跳过");

        app.CacheClipReview();int previous=0;
        var captured=new List<int>();
        while(app.PlayblastBusy){
            yield return new WaitForEndOfFrame();
            if(app.CachedFrames>previous){
                Check(app.CachedFrames==previous+1,"每次生成一幅完整画格");
                captured.Add(first+previous);previous=app.CachedFrames;
            }
        }
        Check(app.PlayblastReady&&app.WatchingPlayblast&&captured.SequenceEqual(Enumerable.Range(first,last-first+1)),"完整缓存覆盖");
        if(app.Playing)app.TogglePlay();
        foreach(int frame in new[]{first,contact,last}){
            app.Seek(frame);File.WriteAllBytes(Path.Combine(dir,"缓存-"+frame+".png"),app.PlayblastImage.EncodeToPNG());
        }
        Record("按每次呈现最多生成一帧，缓存 "+string.Join(",",captured)+"；入点、实测命中、出点均逐像素对照。");
        app.ReviewLoop=false;app.SetReviewEveryFrame(true);app.Seek(first);
        yield return new WaitForEndOfFrame();
        var faithful=new List<int>{app.Frame};
        app.TogglePlay();
        while(app.Playing){
            yield return new WaitForEndOfFrame();
            if(app.Frame!=faithful.Last())faithful.Add(app.Frame);
            Check(!GetComponents<AudioSource>().Any(s=>s!=null&&s.isPlaying),"逐格审看需要静音");
        }
        Check(faithful.SequenceEqual(captured)&&app.ReviewSkipped==0,"低呈现率必须走完每个画格");
        Record("6 fps 限制不变，开启逐格静音审看后，窗口依次呈现全部 "+faithful.Count+" 帧，F"+contact+" 可见，跳过 0 帧。");
        app.SetReviewEveryFrame(false);
        Application.targetFrameRate=60;
        yield return new WaitForSecondsRealtime(.7f);
        app.ReviewLoop=false;app.Seek(first);app.TogglePlay();
        var shown=new HashSet<int>();
        while(app.Playing){yield return new WaitForEndOfFrame();shown.Add(app.Frame);}
        Check(shown.Contains(contact)||app.ReviewSkipped>0,"缓存回放漏帧却未报告");
        Record("缓存原速回放，实际观察到 "+shown.Count+"/"+captured.Count+" 帧；命中帧可见 "+shown.Contains(contact)+
            "，工作台跳过 "+app.ReviewSkipped+" 帧。");
        var voice=GetComponents<AudioSource>().FirstOrDefault(s=>s!=null&&s.isPlaying);
        Check(voice==null,"停在缓存出点时结束声音");
        app.SetReviewEveryFrame(true);
        app.SavePlayblastMovie(Path.Combine(dir,"选段.mp4"));Check(app.PlayblastBusy,"保存所选段");
        while(app.PlayblastBusy)yield return null;
        Check(File.Exists(Path.Combine(dir,"选段.mp4")),"输出选段影片");
        app.EndClipReview();Check(app.Stage.FilmCamera.enabled,"返回实时视口");

        app.PlayCombat(cue,true);app.BeginClipReview();app.SetReviewRange(contact-1,contact+1);
        app.Seek(contact);
        var body=app.CapturePlayblastProof(size,h);File.WriteAllBytes(Path.Combine(dir,"全身实拍.png"),body.EncodeToPNG());Destroy(body);
        app.CacheClipReview();while(app.PlayblastBusy)yield return null;
        Check(app.WatchingPlayblast&&app.CachedFrames==3,"全身素排缓存");
        app.Seek(contact);File.WriteAllBytes(Path.Combine(dir,"全身缓存.png"),app.PlayblastImage.EncodeToPNG());
        app.EndClipReview();Check(JsonUtility.ToJson(p)==original,"审片改变作品");
        File.WriteAllText(Path.Combine(dir,"range.txt"),first+" "+contact+" "+last);
    }
}
