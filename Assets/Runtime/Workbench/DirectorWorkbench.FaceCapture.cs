using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using UnityEngine;

public sealed partial class DirectorWorkbench
{
    CastActor captureActor;
    DirectorProject captureOwner;
    FaceCaptureCsv captureSource;
    FaceCaptureTarget[] captureTargets=Array.Empty<FaceCaptureTarget>();
    readonly Dictionary<string,string> captureMap=new Dictionary<string,string>();
    Task<FaceCaptureCsv> captureRead;
    string capturePath="",captureMapHash="",captureRate="60",captureFirst="",captureLast="",captureStart="",captureEnd="";
    string captureIssue="",captureChannel="",captureTargetSearch="",captureChannelSearch="",captureReceipt="";
    string captureTargetId="",captureReceiptActor="";
    int captureReceiptFrame,captureRow,capturePeak,captureLo,captureHi,captureRevision;
    float captureMinimum,captureMaximum;
    bool captureTimecode=true,captureMapping,captureMore,capturePickTarget,captureSolo,captureBefore,captureFrontal=true;
    Vector2 captureSourceScroll,captureTargetScroll;
    RenderTexture capturePicture;
    Camera captureCamera;
    int capturePaintFrame=-1;

    bool CaptureActive=>captureActor!=null&&m_View==View.Cast&&m_Tab=="表情"&&Actor==captureActor&&P==captureOwner;

    void OpenCapture(CastActor actor)
    {
        CloseCapture();captureActor=actor;captureOwner=P;captureStart=Frame.ToString(CI);captureEnd="";
        captureRate="60";captureTimecode=true;captureTargets=m_App.Stage.FaceCaptureTargets(actor.id);
        captureMapping=captureMore=capturePickTarget=captureSolo=captureBefore=false;captureFrontal=true;
        captureRevision=m_App.Revision;m_RightScroll=Vector2.zero;m_App.Seek(Frame);ChooseCaptureFile();
    }
    void ChooseCaptureFile()
    {
        var actor=captureActor;var project=P;
        m_App.PickFaceCsv(path=>{
            if(!CaptureActive||captureActor!=actor||P!=project)return;
            capturePath=path;ReadCaptureFile();
        });
    }
    void ReadCaptureFile()
    {
        if(string.IsNullOrEmpty(capturePath))return;
        if(!double.TryParse(captureRate,NumberStyles.Float,CI,out double rate)||!(rate>=1&&rate<=240)){
            captureIssue="帧率应在 1–240 之间。";return;
        }
        ForgetCaptureRead();captureSource=null;
        captureBefore=false;captureIssue="";bool timecode=captureTimecode;string path=capturePath;
        captureRead=Task.Run(()=>FaceCaptureCsv.Read(path,rate,timecode));
    }
    void ForgetCaptureRead()
    {
        if(captureRead!=null)captureRead.ContinueWith(t=>{var ignored=t.Exception;},TaskContinuationOptions.OnlyOnFaulted);
        captureRead=null;
    }
    void CloseCapture()
    {
        ForgetCaptureRead();captureActor=null;captureOwner=null;captureSource=null;capturePath="";captureMapHash="";captureIssue="";
        captureMap.Clear();captureChannel="";captureTargetSearch=captureChannelSearch="";capturePaintFrame=-1;
        if(capturePicture!=null){RenderTexture.ReleaseTemporary(capturePicture);capturePicture=null;}
        if(captureCamera!=null){Destroy(captureCamera.gameObject);captureCamera=null;}
    }
    void PollCaptureFile()
    {
        if(captureRead==null||!captureRead.IsCompleted)return;
        var task=captureRead;captureRead=null;
        try{
            captureSource=task.GetAwaiter().GetResult();captureTargets=m_App.Stage.FaceCaptureTargets(captureActor.id);
            string[] columns=captureSource.Channels;
            if(captureMapHash!=captureSource.SourceHash){
                captureMap.Clear();captureMapHash=captureSource.SourceHash;
                var suggested=columns.Select(name=>m_App.Stage.SuggestFaceTarget(captureActor.id,name)).ToArray();
                for(int i=0;i<columns.Length;i++){
                    string id=suggested[i];
                    if(!string.IsNullOrEmpty(id)&&suggested.Count(v=>v==id)==1)captureMap[columns[i]]=id;
                }
                captureFirst="0";captureLast=(captureSource.SampleCount-1).ToString(CI);captureEnd="";captureRow=0;
                captureChannel=columns.FirstOrDefault(n=>EyeOrMouth(n)&&captureMap.ContainsKey(n))??columns.FirstOrDefault(EyeOrMouth)??columns[0];
            }
            captureIssue="";capturePickTarget=false;
            if(!EyeOrMouth(captureChannel))captureMore=true;
            UpdateCaptureStats();DrawCaptureSample();
        }catch(Exception e){captureIssue=e.Message;}
    }
    static string CaptureLabel(string name)
    {
        switch(name.ToLowerInvariant()){
            case "eyeblinkleft":return "左眼闭合";case "eyeblinkright":return "右眼闭合";
            case "mouthsmileleft":return "左嘴角上扬";case "mouthsmileright":return "右嘴角上扬";case "jawopen":return "张口";
            default:return name;
        }
    }
    static bool EyeOrMouth(string name)=>name!=CaptureLabel(name);
    bool CaptureRange(out int first,out int last)
    {
        bool a=int.TryParse(captureFirst,out first),b=int.TryParse(captureLast,out last);
        return captureSource!=null&&a&&b&&first>=0&&last>=first&&last<captureSource.SampleCount;
    }
    void UpdateCaptureStats()
    {
        if(!CaptureRange(out captureLo,out captureHi))return;
        int col=Array.IndexOf(captureSource.Channels,captureChannel);if(col<0)return;
        captureMinimum=float.PositiveInfinity;captureMaximum=float.NegativeInfinity;capturePeak=captureLo;
        for(int i=captureLo;i<=captureHi;i++){
            float v=captureSource.ValueAt(i,col);
            captureMinimum=Math.Min(captureMinimum,v);
            if(v>captureMaximum){captureMaximum=v;capturePeak=i;}
        }
        captureRow=Mathf.Clamp(captureRow,captureLo,captureHi);
    }
    List<FaceCaptureBinding> CaptureBindings(bool solo)
    {
        var result=new List<FaceCaptureBinding>();
        foreach(string name in captureSource.Channels)
            if((!solo||name==captureChannel)&&captureMap.TryGetValue(name,out var target))
                result.Add(new FaceCaptureBinding{source=name,target=target});
        return result;
    }
    void DrawCaptureSample()
    {
        capturePaintFrame=-1;
        if(captureSource==null||!CaptureRange(out _,out _)||Cam==null)return;
        try{
            if(capturePicture==null){
                int w=Mathf.Clamp(Mathf.RoundToInt(m_Film.width*m_UIScale),400,1440);
                capturePicture=RenderTexture.GetTemporary(w,Mathf.RoundToInt(w/P.Aspect),24,RenderTextureFormat.ARGB32,RenderTextureReadWrite.sRGB);
            }
            if(!captureCamera){
                var obj=new GameObject("面部试演相机",typeof(Camera));obj.hideFlags=HideFlags.HideAndDontSave;
                captureCamera=obj.GetComponent<Camera>();captureCamera.enabled=false;
            }
            var bindings=CaptureBindings(captureSolo);
            string target=captureMap.TryGetValue(captureChannel,out var current)?current:bindings.FirstOrDefault()?.target;
            m_App.RenderFaceTrial(captureActor,target,captureSource,bindings,captureSource.TimeAt(captureRow),
                captureBefore,captureFrontal,captureCamera,capturePicture);
            capturePaintFrame=Frame;
        }catch(Exception e){captureIssue=e.Message;}
    }
    bool FaceCaptureViewport()
    {
        if(!CaptureActive||captureSource==null)return false;
        if(capturePaintFrame!=Frame)DrawCaptureSample();
        if(capturePaintFrame==Frame&&Event.current.type==EventType.Repaint)
            GUI.DrawTexture(m_Film,capturePicture,ScaleMode.StretchToFill,false);
        return true;
    }
    bool FaceCaptureControls(DirectorDeskColumn c,CastActor actor)
    {
        if(!CaptureActive){
            if(B(c.Row(31),"导入 iPhone 面捕 CSV"))OpenCapture(actor);
            if(captureReceiptActor==actor.id&&!string.IsNullOrEmpty(captureReceipt)&&m_App.Revision==captureRevision){
                MotionMessage(c,captureReceipt);
                if(B(c.Row(27),"进入局部改演")){OpenFaceRetake(actor,captureTargetId,captureReceiptFrame);captureReceipt="";}
            }
            return CaptureActive;
        }
        PollCaptureFile();var nav=c.Row(29);
        if(B(Part(nav,0,2),captureSource==null?"选择面捕 CSV":"换一份 CSV"))ChooseCaptureFile();
        if(B(Part(nav,1,2),"退出导入")){CloseCapture();m_RightScroll=Vector2.zero;return true;}
        if(!string.IsNullOrEmpty(capturePath))Small(c,Path.GetFileName(capturePath));
        if(captureRead!=null){MotionMessage(c,"正在读取表演采样…");return true;}
        if(captureSource==null){CaptureTimeControls(c);if(!string.IsNullOrEmpty(captureIssue))MotionMessage(c,captureIssue);return true;}
        Small(c,captureSource.SampleCount+" 次采样 · "+captureSource.Duration.ToString("0.##",CI)+" 秒 · 实际约 "+captureSource.ObservedHz.ToString("0.##",CI)+" Hz");
        Small(c,"已对应 "+captureMap.Count+" / "+captureSource.Channels.Length+" 个源通道 · 演员有 "+captureTargets.Length+" 个目标");
        var pages=c.Row(30);
        if(B(Part(pages,0,2),"时间与试演",!captureMapping)){captureMapping=false;capturePickTarget=false;}
        if(B(Part(pages,1,2),"通道对应",captureMapping))captureMapping=true;
        if(captureMapping)CaptureMappingControls(c);else CaptureTimeAndSample(c);
        if(!string.IsNullOrEmpty(captureIssue))MotionMessage(c,captureIssue);
        return true;
    }
    string CaptureField(Rect r,string label,string value,int max=12)
    {
        Text(new Rect(r.x,r.y,r.width,17),label,m_Skin.Small);GUI.SetNextControlName("facecsv-"+label);
        return GUI.TextField(new Rect(r.x,r.y+17,r.width,r.height-17),value,max,m_Skin.Field);
    }
    void CaptureTimeControls(DirectorDeskColumn c)
    {
        var row=c.Row(27);
        if(B(Part(row,0,2),"录制时间码",captureTimecode)&&!captureTimecode){captureTimecode=true;ReadCaptureFile();}
        if(B(Part(row,1,2),"按行等距",!captureTimecode)&&captureTimecode){captureTimecode=false;ReadCaptureFile();}
        captureRate=CaptureField(c.Row(41),captureTimecode?"时间码基数 / fps":"按行采样率 / fps",captureRate);
        if(!string.IsNullOrEmpty(capturePath)&&B(c.Row(26),"按此帧率重读 CSV"))ReadCaptureFile();
    }
    void CaptureTimeAndSample(DirectorDeskColumn c)
    {
        var sample=captureSource;var focus=c.Row(29);
        if(B(Part(focus,0,2),captureFrontal?"面部近景":"拍摄机位",captureFrontal)){captureFrontal=!captureFrontal;DrawCaptureSample();}
        if(B(Part(focus,1,2),captureBefore?"当前显示导入前":"看导入前",captureBefore)){captureBefore=!captureBefore;DrawCaptureSample();}
        var rows=c.Row(42);
        string a=CaptureField(Part(rows,0,2),"第一行（从 0 计）",captureFirst),b=CaptureField(Part(rows,1,2),"最后一行（含）",captureLast);
        if(a!=captureFirst||b!=captureLast){captureFirst=a;captureLast=b;UpdateCaptureStats();DrawCaptureSample();}
        bool valid=CaptureRange(out var first,out var last);
        if(valid){
            int row=Mathf.RoundToInt(GUI.HorizontalSlider(c.Row(18),captureRow,first,Math.Max(first+1,last)));row=Mathf.Clamp(row,first,last);
            if(row!=captureRow){captureRow=row;captureBefore=false;DrawCaptureSample();}
            Small(c,"源行 "+captureRow+" · "+sample.TimeAt(captureRow).ToString("0.000",CI)+" 秒　"+(sample.HasTimecodes?sample.TimecodeAt(captureRow):"等距采样"));
            var buttons=c.Row(27);
            if(B(Part(buttons,0,2),"看源首行")){captureRow=first;captureBefore=false;DrawCaptureSample();}
            if(B(Part(buttons,1,2),"看"+CaptureLabel(captureChannel)+"峰值")){captureRow=capturePeak;captureBefore=false;DrawCaptureSample();}
        }else MotionMessage(c,"选取源文件内的行号，两端都计入。");
        var work=c.Row(42);captureStart=CaptureField(Part(work,0,2),"作品开始帧",captureStart);captureEnd=CaptureField(Part(work,1,2),"作品末帧（空 = 全段）",captureEnd);
        bool hasStart=int.TryParse(captureStart,out int start)&&start>=0&&start<86400;
        int span=valid?sample.ProjectFrames(first,last,P.fps):0;
        int end=hasStart&&valid?(int)Math.Min(int.MaxValue,(long)start+span-1):0;
        bool hasEnd=string.IsNullOrWhiteSpace(captureEnd)||int.TryParse(captureEnd,out end);
        end=Math.Min(end,hasStart&&valid?(int)Math.Min(int.MaxValue,(long)start+span-1):0);
        bool sameRate=double.TryParse(captureRate,NumberStyles.Float,CI,out double rate)&&Math.Abs(rate-sample.SourceFps)<.000001;
        bool ready=valid&&hasStart&&hasEnd&&end>=start&&end<86400&&captureMap.Count>0&&sameRate;
        if(valid&&hasStart&&hasEnd)Small(c,"写入 "+start+"–"+end+" 作品帧 · "+P.fps+" fps");
        if(!sameRate)MotionMessage(c,"帧率有更改，点下方「按此帧率重读 CSV」再写入。");
        else if(!hasStart||!hasEnd||end<start||end>=86400)MotionMessage(c,"作品起止帧须有序，范围为 0–86399。");
        bool enabled=GUI.enabled;GUI.enabled=enabled&&ready;
        if(B(c.Row(31),"确认写入表情轨",false,true)){
            if(m_App.ApplyFaceCapture(captureActor.id,sample,CaptureBindings(false),first,last,start,end,out captureIssue)){
                var selected=captureActor;string mapped=captureMap.TryGetValue(captureChannel,out var id)?id:captureMap.Values.First();
                captureTargetId=m_App.Stage.FaceCaptureAtomic(selected.id,mapped).FirstOrDefault()??mapped;
                captureReceipt="已写入 "+captureMap.Count+" 个源通道，作品第 "+start+"–"+end+" 帧。";captureReceiptActor=selected.id;
                CloseCapture();m_RightScroll=Vector2.zero;m_App.Seek(start);captureRevision=m_App.Revision;Remember(captureReceipt);
            }
        }
        GUI.enabled=enabled;
        if(!CaptureActive)return;
        if(captureMap.Count==0)MotionMessage(c,captureTargets.Length==0?"这个演员没有可编辑的面部形态。请换用带面部形态的模型。":"先在「通道对应」为一个源通道选择演员形态。");
        CaptureTimeControls(c);
        if(sample.IgnoredColumns.Length>0)MotionMessage(c,"已略过 "+sample.IgnoredColumns.Length+" 列，包括 "+string.Join("、",sample.IgnoredColumns.Take(3))+"。");
        if(sample.ClampedValues>0)Small(c,"超出 0–1 的值已限幅："+sample.ClampedValues+" 个。");
    }
}
