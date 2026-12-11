using System;
using System.Collections.Generic;
using System.IO;
using UnityEngine;

/* 当前选段的工作样片。逐帧写入临时文件，内存只留一张图、帧的位置与长度。 */
internal sealed class ClipPlayblast : IDisposable
{
    internal readonly int first,last,width,height;
    internal readonly bool fullBody;
    internal int Count=>frames.Count;
    internal bool Complete=>Count==last-first+1;
    internal Texture2D Image=>picture;
    readonly List<(long offset,int bytes)> frames=new List<(long,int)>();
    readonly FileStream file;
    readonly RenderTexture target;
    readonly Texture2D readback,picture;
    int visible=-1;

    internal ClipPlayblast(int start,int end,int w,int h,bool rehearsal)
    {
        first=start;last=end;width=w;height=h;fullBody=rehearsal;
        string path=Path.Combine(Path.GetTempPath(),"DirectorPlayblast-"+Guid.NewGuid().ToString("N")+".tmp");
        file=new FileStream(path,FileMode.CreateNew,FileAccess.ReadWrite,FileShare.Read,65536,FileOptions.DeleteOnClose);
        target=RenderTexture.GetTemporary(w,h,24,RenderTextureFormat.ARGB32,RenderTextureReadWrite.sRGB);
        readback=new Texture2D(w,h,TextureFormat.RGB24,false);
        picture=new Texture2D(2,2,TextureFormat.RGB24,false);
        picture.wrapMode=TextureWrapMode.Clamp;
    }

    internal void Capture(Camera film,RenderTexture body)
    {
        var active=RenderTexture.active;var previous=film.targetTexture;
        Rect rect=film.rect;float aspect=film.aspect;
        try{
            if(body!=null)RenderTexture.active=body;
            else{
                film.targetTexture=target;film.rect=new Rect(0,0,1,1);film.aspect=(float)width/height;
                film.Render();RenderTexture.active=target;
            }
            readback.ReadPixels(new Rect(0,0,width,height),0,0,false);
        }finally{
            RenderTexture.active=active;
            if(body==null){film.targetTexture=previous;film.rect=rect;film.aspect=aspect;}
        }
        byte[] bytes=readback.EncodeToJPG(88);
        frames.Add((file.Position,bytes.Length));
        file.Write(bytes,0,bytes.Length);
    }

    internal Texture2D Read(int frame)
    {
        if(frame==visible)return picture;
        var item=frames[frame-first];file.Position=item.offset;
        byte[] bytes=new byte[item.bytes];
        for(int offset=0;offset<bytes.Length;){
            int got=file.Read(bytes,offset,bytes.Length-offset);
            if(got==0)throw new EndOfStreamException("逐帧预演缓存不完整。");
            offset+=got;
        }
        if(!picture.LoadImage(bytes))throw new InvalidDataException("无法读取预演的第 "+frame+" 帧。");
        visible=frame;return picture;
    }

    public void Dispose()
    {
        file.Dispose();RenderTexture.ReleaseTemporary(target);
        UnityEngine.Object.Destroy(readback);UnityEngine.Object.Destroy(picture);
    }
}

public sealed partial class DirectorApp
{
    ClipPlayblast playblast;
    DirectorProject playblastSuggestion;
    internal bool ReviewingSuggestion=>playblastSuggestion!=null;
    FilmExport playblastWriter;
    int playblastReturn,playblastRevision;
    bool playblastView,cameraWasEnabled;
    internal string PlayblastIssue{get;private set;}="";
    internal bool PlayblastBusy=>playblast!=null&&(!playblast.Complete||playblastWriter!=null);
    internal bool PlayblastReady=>playblast!=null&&playblast.Complete;
    internal bool WatchingPlayblast=>playblastView;
    internal bool ReviewEveryFrame{get;private set;}
    internal Texture2D PlayblastImage=>playblastView?playblast.Image:null;
    internal int CachedFrames=>playblast?.Count??0;
    internal int ReviewSkipped{get;private set;}
    internal string PlayblastProgress=>playblastWriter!=null?"保存 MP4　"+playblastWriter.NextFrame+" / "+CachedFrames:
        "正在逐帧预演　"+CachedFrames+" / "+(playblast==null?0:playblast.last-playblast.first+1);

    internal void CacheClipReview(DirectorProject suggestion=null)
    {
        if(!Reviewing||Exporting||Tracing||PlayblastBusy||RouteRehearsing)return;
        StopPlayback();DiscardPlayblast();
        try{StartPlayblast(ReviewIn,ReviewOut,suggestion,InCombatRehearsal);}
        catch(Exception ex){Status=PlayblastIssue=ex.Message;}
    }

    private void StartPlayblast(int first,int last,DirectorProject suggestion,bool fullBody)
    {
        PlayblastIssue="";
        // 预演以 960 像素为最长边，一次只读回一帧。工程的成片分辨率由导出面板决定。
        float scale=Mathf.Min(1,960f/Mathf.Max(Project.canvasWidth,Project.canvasHeight));
        int w=Mathf.Max(2,Mathf.RoundToInt(Project.canvasWidth*scale*.5f)*2);
        int h=Mathf.Max(2,Mathf.RoundToInt(Project.canvasHeight*scale*.5f)*2);
        playblast=new ClipPlayblast(first,last,w,h,fullBody);
        playblastSuggestion=suggestion;
        playblastReturn=Frame;playblastRevision=Revision;
    }

    internal void SwitchPlayblast(bool show)
    {
        if(!PlayblastReady||PlayblastBusy||show==playblastView||(!show&&RouteRehearsing))return;
        StopPlayback();
        if(show){
            Frame=Mathf.Clamp(Frame,playblast.first,playblast.last);
            if(!RouteRehearsing)cameraWasEnabled=Stage.FilmCamera.enabled;
            Stage.FilmCamera.enabled=false;
        }else{Stage.FilmCamera.enabled=cameraWasEnabled;ReviewEveryFrame=false;}
        playblastView=show;Evaluate();
    }

    internal void SetReviewEveryFrame(bool value)
    {
        if(!WatchingPlayblast||ReviewEveryFrame==value)return;
        ReviewEveryFrame=value;
        if(Playing){audioPlayer.Stop();AlignPlaybackClock();Evaluate();}
    }

    internal void DiscardPlayblast()
    {
        if((playblastView||routeStagePrepared)&&Stage!=null&&Stage.FilmCamera!=null)Stage.FilmCamera.enabled=cameraWasEnabled;
        playblastView=false;ReviewEveryFrame=false;playblastWriter?.Dispose();playblastWriter=null;
        playblast?.Dispose();playblast=null;
        playblastSuggestion=null;
        ReleaseRoutePlayblast();
    }

    internal void CancelPlayblast()
    {
        if(RouteRehearsing){CancelRouteRehearsal(routePlayblast);return;}
        if(!PlayblastBusy)return;
        bool saving=playblastWriter!=null;
        if(saving){playblastWriter.Dispose();playblastWriter=null;}
        else DiscardPlayblast();
        Frame=playblastReturn;Evaluate();
    }

    internal void ChoosePlayblastMovie()
    {
        if(picker.Open||!PlayblastReady||PlayblastBusy)return;
        Run(()=>picker.Choose("保存本段逐帧预演","MP4 影片","mp4",true,WorkingDirectory(),SafeTitle()+"-预演.mp4",SavePlayblastMovie));
    }

    internal void SavePlayblastMovie(string path)
    {
        if(!Reviewing||!PlayblastReady||PlayblastBusy)return;
        StopPlayback();playblastReturn=Frame;PlayblastIssue="";
        try{playblastWriter=new FilmExport(path,playblast.width,playblast.height,Project.fps,playblast.first);}
        catch(Exception ex){Status=PlayblastIssue=ex.Message;}
    }

    bool AdvancePlayblast()
    {
        if(playblast==null)return false;
        if(RouteRehearsing){
            if(routePlayblast.token.IsCancellationRequested||routePlayblast.project!=Project||playblastRevision!=Revision){
                CancelRouteRehearsal(routePlayblast);return false;
            }
        }else if(!Reviewing||playblastRevision!=Revision){DiscardPlayblast();Evaluate();return false;}
        if(!PlayblastBusy)return false;
        try{
            if(playblastWriter!=null){
                var image=playblast.Read(playblast.first+playblastWriter.NextFrame);
                playblastWriter.WriteImage(image,Project,ProjectPath,audioPlayer);
                if(playblastWriter.NextFrame==CachedFrames){
                    playblastWriter.Finish(Project);playblastWriter.Dispose();playblastWriter=null;
                    Frame=playblastReturn;Evaluate();Status="已保存本段逐帧预演和同期声音。";
                }
            }else{
                // 路线缓存生成期间不移动正式时间线；选段审片保持原来的行为。
                int frame=playblast.first+CachedFrames;
                if(!RouteRehearsing)Frame=frame;
                EvaluateScene(playblastSuggestion??Project,frame);
                var body=playblast.fullBody?CombatRehearsalImage(playblast.width,playblast.height):null;
                playblast.Capture(RouteRehearsing?routeCamera:Stage.FilmCamera,body);
                if(RouteRehearsing)CaptureRouteFrame(routePlayblast,frame);
                if(playblast.Complete){
                    Frame=playblast.first;
                    if(!RouteRehearsing){ReviewHalf=false;ReviewLoop=true;}
                    SwitchPlayblast(true);TogglePlay();
                    if(RouteRehearsing)routePlayblast.rehearsal.complete=true;
                }
            }
        }catch(Exception ex){
            if(RouteRehearsing)CancelRouteRehearsal(routePlayblast);
            else{
                if(playblastWriter!=null){playblastWriter.Dispose();playblastWriter=null;}
                else DiscardPlayblast();
                Frame=playblastReturn;Evaluate();
            }
            Status=PlayblastIssue=ex.Message;
        }
        return true;
    }
}
