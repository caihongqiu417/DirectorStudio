using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using UnityEngine;

public sealed partial class DirectorApp
{
    public string LookMessage {get;private set;}="";
    public string ComfyAddress = "http://127.0.0.1:8188/";
    public Texture2D Candidate {get;private set;}
    public Texture2D LookReference {get;private set;}
    private string referenceKey;
    private Task<byte[]> comfyJob;
    private CancellationTokenSource comfyCancel;
    private FilmLook pendingLook;
    private byte[] candidateBytes;
    public bool GeneratingLook => comfyJob!=null;

    public FilmLook SelectScope(LookScope scope)
    {
        if(scope==LookScope.Shot)return Project.LookAt(Frame);
        if(scope==LookScope.Scene)return Project.SceneLookAt(Frame);
        return Project.look;
    }
    public void SetScopeLook(LookScope scope,FilmLook replacement)
    {
        if(scope==LookScope.Scene)Project.SceneAt(Frame).sceneLook=replacement;
        else if(scope==LookScope.Shot)Project.ShotAt(Frame).look=replacement;
        else Project.look=replacement;
    }
    public void ChangeLookPreset(LookScope scope,string name)
    {
        var current=SelectScope(scope);
        var replacement=FilmLook.Preset(name);
        if(current!=null)
        {
            replacement.reference=current.reference;replacement.workflowJson=current.workflowJson;
            replacement.workflowName=current.workflowName;replacement.referenceNote=current.referenceNote;
        }
        Edit("更换视觉设定",()=>SetScopeLook(scope,replacement));
    }
    public void PickLookImage(FilmLook look)
    {
        if(picker.Open || look==null)return;
        Run(()=>picker.Choose("选 PNG 画风参考","PNG 参考图","png",false,WorkingDirectory(),"",file=>{
            string key=LookReferences.Add(File.ReadAllBytes(file));
            Edit("更换参考图",()=>look.reference=key);ReadLookImage(look);
        }));
    }
    public void ReadLookImage(FilmLook look)
    {
        string key=look?.reference??"";
        if(key==referenceKey)return;
        if(LookReference!=null)Destroy(LookReference);
        LookReference=null; referenceKey=key;
        if(string.IsNullOrEmpty(key))return;
        Run(()=>{
            var tex=new Texture2D(2,2,TextureFormat.RGBA32,false,false);
            if(!tex.LoadImage(File.ReadAllBytes(LookReferences.Resolve(key,ProjectPath)))){Destroy(tex);throw new IOException("无法打开画风参考。");}
            LookReference=tex;
        });
    }
    public void ApplyReference(FilmLook look)
    {
        if(look==null||LookReference==null)return;
        Run(()=>{
            LookReferences.Palette(LookReference,out var shadow,out var light);
            Edit("采用参考图色调",()=>{
                look.shadow=shadow;look.highlight=light;
                var node=look.nodes.Find(n=>n.kind=="Split");
                if(node==null && look.nodes.Count<16)look.nodes.Add(new LookNode("Split",.40f));
                else if(node!=null){node.enabled=true;node.amount=.40f;}
            });
        });
    }
    public void PickWorkflow(FilmLook look)
    {
        if(picker.Open||look==null)return;
        Run(()=>picker.Choose("导入 ComfyUI API 工作流","API Workflow JSON","json",false,WorkingDirectory(),"",file=>{
            string json=File.ReadAllText(file);
            string desc=ComfyLookService.Describe(json);
            Edit("绑定风格工作流",()=>{look.workflowJson=json;look.workflowName=Path.GetFileName(file);look.referenceNote=desc;});
            LookMessage=desc;
        }));
    }
    public void GenerateLook(FilmLook look)
    {
        if(comfyJob!=null||look==null||string.IsNullOrEmpty(look.workflowJson))return;
        try
        {
            string path=null;
            if(!string.IsNullOrEmpty(look.reference)&&ComfyLookService.UsesReference(look.workflowJson))
                path=LookReferences.Resolve(look.reference,ProjectPath);
            if(Candidate!=null){Destroy(Candidate);Candidate=null;}
            candidateBytes=null;pendingLook=look;
            comfyCancel=new CancellationTokenSource();
            comfyJob=ComfyLookService.Generate(ComfyAddress,look.workflowJson,comfyCancel.Token,path);
            LookMessage=path==null?"正在执行风格工作流…":"正在上传片场参考图并执行工作流…";
        }
        catch(Exception e){LookMessage=e.Message;}
    }
    public void CancelLookJob()
    {
        if(comfyJob!=null){comfyCancel.Cancel();comfyCancel.Dispose();comfyCancel=null;comfyJob=null;}
        pendingLook=null;candidateBytes=null;
        if(Candidate!=null){Destroy(Candidate);Candidate=null;}
    }
    private void PollLook()
    {
        if(comfyJob==null||!comfyJob.IsCompleted)return;
        var job=comfyJob;comfyJob=null;comfyCancel.Dispose();comfyCancel=null;
        if(job.IsFaulted){LookMessage=job.Exception.GetBaseException().Message;return;}
        if(job.IsCanceled){LookMessage="已取消参考图任务";return;}
        var tex=new Texture2D(2,2,TextureFormat.RGBA32,false);
        if(!tex.LoadImage(job.Result)){Destroy(tex);LookMessage="服务返回的图像无法解码";return;}
        if(Candidate!=null)Destroy(Candidate);
        Candidate=tex;candidateBytes=job.Result;LookMessage="候选参考图已生成";
    }
    public void AdoptLook(FilmLook look)
    {
        if(look!=pendingLook||candidateBytes==null){LookMessage="选中发起这次生成的风格设定后可以采用。";return;}
        string key=LookReferences.Add(candidateBytes);
        Edit("采用风格候选图",()=>look.reference=key);
        ReadLookImage(look);CancelLookJob();LookMessage="已采用参考图";
    }

    public List<Texture2D> CaptureShotSheet(int first,int max)
    {
        var frames=Project.shots.OrderBy(s=>s.start).Skip(first).Take(max).Select(s=>s.start).ToList();
        if(frames.Count==0)frames.Add(Frame);
        return CaptureLookFrames(frames);
    }

    internal List<Texture2D> CaptureLookFrames(List<int> frames,bool enlarged=false)
    {
        if(enlarged)return CaptureMonitors(frames.Count,960,960,i=>EvaluateScene(Project,frames[i]));
        return CaptureMonitors(frames.Count,frames.Count==2?480:288,frames.Count==2?322:220,i=>EvaluateScene(Project,frames[i]));
    }

    internal void PinFrameReference(FilmLook look)
    {
        if(look==null || Exporting || Tracing)return;
        Run(()=>{
            var stills=CaptureMonitors(1,960,720,i=>EvaluateScene(Project,Frame));
            try
            {
                string key=LookReferences.Add(stills[0].EncodeToPNG());
                string note=(Project.ShotAt(Frame)?.name??"片场")+" · 第 "+Frame+" 帧实时校样";
                if(pendingLook==look)CancelLookJob();
                Edit("定当前帧为画风参考",()=>{look.reference=key;look.referenceNote=note;});
                ReadLookImage(look);
                LookMessage=note;
            }
            finally{foreach(var picture in stills)Destroy(picture);}
        });
    }
    internal bool HasCandidateFor(FilmLook look)=>pendingLook==look && Candidate!=null;

    List<Texture2D> CaptureMonitors(int count,int longWidth,int portraitHeight,Action<int> at,float captureAspect=0)
    {
        var images=new List<Texture2D>();
        if(Exporting||Tracing)return images;
        StopPlayback();
        var cam=Stage.FilmCamera;
        var old=cam.targetTexture;var oldRect=cam.rect;var oldActive=RenderTexture.active;float oldAspect=cam.aspect;
        float aspect=captureAspect>0?captureAspect:Project.Aspect;
        int width=aspect>=1?longWidth:Mathf.Max(8,Mathf.RoundToInt(portraitHeight*aspect));
        int height=aspect>=1?Mathf.Max(8,Mathf.RoundToInt(longWidth/aspect)):portraitHeight;
        var rt=RenderTexture.GetTemporary(width,height,24,RenderTextureFormat.ARGB32,RenderTextureReadWrite.sRGB);
        try
        {
            for(int i=0;i<count;i++)
            {
                at(i);
                cam.targetTexture=rt;cam.rect=new Rect(0,0,1,1);cam.aspect=aspect;cam.Render();
                RenderTexture.active=rt;var pic=new Texture2D(width,height,TextureFormat.RGB24,false);
                pic.ReadPixels(new Rect(0,0,width,height),0,0);pic.Apply();images.Add(pic);
            }
        }
        catch{foreach(var image in images)Destroy(image);throw;}
        finally
        {
            cam.targetTexture=old;cam.rect=oldRect;cam.aspect=oldAspect;RenderTexture.active=oldActive;
            RenderTexture.ReleaseTemporary(rt);Evaluate();
        }
        return images;
    }
}
