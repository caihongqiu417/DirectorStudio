using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using UnityEngine;

public sealed class ClipReviewProbe : MonoBehaviour
{
    DirectorApp app;
    string folder;
    readonly List<string> record=new List<string>();
    static void Check(bool value,string why){if(!value)throw new Exception(why);}
    static string Number(double value)=>value.ToString("F3",CultureInfo.InvariantCulture);

    IEnumerator Start()
    {
        folder=Environment.GetEnvironmentVariable("DIRECTOR_REVIEW_QA");
        if(string.IsNullOrEmpty(folder))yield break;
        app=GetComponent<DirectorApp>();
        yield return new WaitForSecondsRealtime(.8f);
        var test=RunCheck();
        while(true){
            bool more;
            try{more=test.MoveNext();}
            catch(Exception e){Debug.LogException(e);Application.Quit(2);yield break;}
            if(!more)break;
            yield return test.Current;
        }
        File.WriteAllLines(Path.Combine(folder,"实时时钟.txt"),record);
        Application.Quit(0);
    }

    void Measure(string title,int frameAtStart,double clockAtStart,double rate)
    {
        int frames=app.Frame-frameAtStart;
        double elapsed=Time.realtimeSinceStartupAsDouble-clockAtStart;
        Check(Math.Abs(frames-elapsed*app.Project.fps*rate)<2,title+" 实时速率");
        var voice=GetComponents<AudioSource>().LastOrDefault(s=>s!=null&&s.isPlaying);
        Check(voice!=null&&voice.clip!=null&&Mathf.Abs(voice.pitch-(float)rate)<.001f,title+" 声轨速度");
        int hz=voice.clip.frequency;
        double offset=voice.timeSamples-hz*app.Frame/(double)app.Project.fps;
        AudioSettings.GetDSPBufferSize(out int length,out int buffers);
        // 声卡按 DSP 缓冲推进，画面则按项目帧取整。分别记录实测样本差和可观测边界。
        int limit=length*buffers+Mathf.CeilToInt(hz/(float)app.Project.fps);
        record.Add(title+"："+Number(elapsed)+" 秒经过 "+frames+" 帧，AudioSource.pitch "+Number(voice.pitch)+
            "，声音对当前画格 "+Number(offset/hz*1000)+" ms（"+length+" × "+buffers+" DSP，"+hz+" Hz）。");
        Check(Math.Abs(offset)<=limit,title+" 声音超出设备缓冲与一个画格");
    }

    IEnumerator RunCheck()
    {
        var p=app.Project;string original=JsonUtility.ToJson(p);
        app.Seek(24);app.BeginClipReview();
        Check(app.ReviewIn==22&&app.ReviewOut==59,"按已有镜头切点取段");
        app.SetReviewRange(21,115);app.TogglePlay();
        double time=Time.realtimeSinceStartupAsDouble;int from=app.Frame;
        while(Time.realtimeSinceStartupAsDouble-time<1.0)yield return null;
        Measure("原速",from,time,1);
        app.SetReviewHalf(true);
        time=Time.realtimeSinceStartupAsDouble;from=app.Frame;
        while(Time.realtimeSinceStartupAsDouble-time<1.1)yield return null;
        Measure("半速",from,time,.5);

        app.SetReviewHalf(false);app.SetReviewRange(24,31);app.ReviewLoop=true;
        app.Seek(24);app.TogglePlay();int previous=24,wraps=0;bool heard=false;
        time=Time.realtimeSinceStartupAsDouble;
        while(Time.realtimeSinceStartupAsDouble-time<1.45){
            yield return null;
            int f=app.Frame;Check(f>=24&&f<=31,"循环越界");
            if(f<previous)wraps++;
            var voice=GetComponents<AudioSource>().LastOrDefault(s=>s!=null&&s.isPlaying);
            if(voice!=null){
                int sample=voice.timeSamples;
                heard|=sample>0;
                Check(Math.Abs(sample/(double)voice.clip.frequency-f/(double)p.fps)<.19,"回绕时仍在播放上一圈声音");
            }
            previous=f;
        }
        Check(wraps>=3&&wraps<=5&&heard,"八帧选段真实循环");
        record.Add("24–31 帧连续回绕 "+wraps+" 次，声轨每圈回到选段位置。");
        app.ReviewLoop=false;
        time=Time.realtimeSinceStartupAsDouble;
        while(app.Playing&&Time.realtimeSinceStartupAsDouble-time<2)yield return null;
        Check(!app.Playing&&app.Frame==31,"停止于选段出点");
        app.ReviewStep(-1);Check(app.Frame==30,"上一帧");app.ReviewStep(1);Check(app.Frame==31,"下一帧");

        app.EndClipReview();Check(!app.Reviewing&&app.Frame==31,"回到时间线");
        var cue=p.combatCues[0];app.PlayCombat(cue,true);app.BeginClipReview();
        Check(app.InCombatRehearsal&&app.ReviewIn==cue.start&&app.ReviewOut==cue.recover,"全身素排沿用选段");
        app.SetReviewHalf(true);app.TogglePlay();
        time=Time.realtimeSinceStartupAsDouble;from=app.Frame;
        while(Time.realtimeSinceStartupAsDouble-time<.65)yield return null;
        Measure("全身素排半速",from,time,.5);
        Check(app.CombatRehearsalImage(160,120)!=null,"实际素排取景器");
        app.EndClipReview();Check(!app.InCombatRehearsal&&!app.Reviewing&&JsonUtility.ToJson(p)==original,"结束后工程未更动");
        app.BeginClipReview();app.SetReviewHalf(true);app.SetReviewRange(63,72);app.ReviewLoop=true;
        app.ExportWidth=160;app.ExportHeight=120;
        string movie=Path.Combine(folder,"完整导出.mp4");
        app.ExportPath(movie);Check(app.Exporting,"从审片状态按原速度导出");
        while(app.Exporting)yield return null;
        Check(File.Exists(movie)&&JsonUtility.ToJson(p)==original,"完整影片");
    }
}
