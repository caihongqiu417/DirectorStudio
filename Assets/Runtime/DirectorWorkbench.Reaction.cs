using System.Collections.Generic;
using System.Linq;
using UnityEngine;

public sealed partial class StagePlayback
{
    internal void UseReactionShot(FilmShot shot,int frame)
    {
        SampleCamera(shot,frame,currentCamera);
        var aim=currentCamera.aim;
        if(TryCameraTarget(shot.target,out var target))aim=target+currentCamera.targetOffset;
        SetCamera(currentCamera.position,aim,currentCamera.focal,currentCamera.focus,currentCamera.aperture,currentCamera.roll);
    }
}

public sealed partial class DirectorApp
{
    internal List<Texture2D> CaptureReactionPair(FilmShot top,FilmShot bottom,int[] frames)
    {
        return CaptureMonitors(2*frames.Length,544,448,index=>{
            int frame=frames[index%frames.Length];
            // 演员、道具和指向摄影机的视线都先按作品求值，换观察机位只影响这张照片。
            EvaluateScene(Project,frame);
            var monitor=index<frames.Length?top:bottom;
            if(monitor!=Project.ShotAt(frame))Stage.UseReactionShot(monitor,frame);
        });
    }
}

public sealed partial class DirectorWorkbench
{
    bool reactionOpen;
    FilmShot[] reactionShots;
    int reactionTop,reactionBottom,reactionCenter,reactionStep=4;
    int[] reactionFrames;
    List<Texture2D> reactionPictures=new List<Texture2D>();

    void OpenReactionMonitor(CastActor actor)
    {
        reactionShots=P.shots.OrderBy(s=>s.start).ToArray();
        if(reactionShots.Length<2)return;
        reactionCenter=Frame;
        var current=P.ShotAt(Frame);
        var first=reactionShots.Where(s=>s.target==actor.id).OrderBy(s=>Mathf.Abs(s.start-Frame)).FirstOrDefault()??current??reactionShots[0];
        var other=reactionShots.Where(s=>s!=first&&!string.IsNullOrEmpty(s.target)&&s.target!=actor.id)
            .OrderBy(s=>Mathf.Abs(s.start-Frame)).FirstOrDefault()??
            reactionShots.Where(s=>s!=first).OrderBy(s=>Mathf.Abs(s.start-Frame)).First();
        reactionTop=System.Array.IndexOf(reactionShots,first);reactionBottom=System.Array.IndexOf(reactionShots,other);
        reactionOpen=true;RefreshReaction();
    }

    void RefreshReaction()
    {
        foreach(var image in reactionPictures)Destroy(image);
        reactionFrames=new[]{Mathf.Max(0,reactionCenter-reactionStep),reactionCenter,Mathf.Min(Last,reactionCenter+reactionStep)};
        reactionPictures=m_App.CaptureReactionPair(reactionShots[reactionTop],reactionShots[reactionBottom],reactionFrames);
    }

    void CloseReactionMonitor()
    {
        reactionOpen=false;reactionShots=null;
        foreach(var image in reactionPictures)if(image)Destroy(image);
        reactionPictures.Clear();
    }

    void ChangeReactionCamera(bool upper,int delta)
    {
        int chosen=upper?reactionTop:reactionBottom;
        int other=upper?reactionBottom:reactionTop;
        chosen=(chosen+delta+reactionShots.Length)%reactionShots.Length;
        // 切到另一排已有机位时互换两排，始终能对照两个不同的位置。
        if(chosen==other){int previous=upper?reactionTop:reactionBottom;if(upper)reactionBottom=previous;else reactionTop=previous;}
        if(upper)reactionTop=chosen;else reactionBottom=chosen;
        RefreshReaction();
    }

    void ReactionWindow()
    {
        Fill(new Rect(0,0,m_Width,m_Height),DirectorWorkbenchSkin.Background);
        Text(new Rect(17,10,175,36),"正反打看反应",m_Skin.Heading);
        if(B(new Rect(169,10,103,32),"前 "+reactionStep+" 帧")){reactionCenter=Mathf.Max(0,reactionCenter-reactionStep);RefreshReaction();}
        if(B(new Rect(277,10,109,32),"相隔 "+reactionStep+" 帧")){
            reactionStep=reactionStep==1?2:reactionStep==2?4:reactionStep==4?8:1;RefreshReaction();
        }
        if(B(new Rect(391,10,103,32),"后 "+reactionStep+" 帧")){reactionCenter=Mathf.Min(Last,reactionCenter+reactionStep);RefreshReaction();}
        Text(new Rect(512,10,m_Width-670,34),"每列为同一作品帧",m_Skin.Detail);
        bool escape=Event.current.type==EventType.KeyDown&&Event.current.keyCode==KeyCode.Escape;
        if(B(new Rect(m_Width-134,10,116,32),"返回排视线")||escape){
            if(escape)Event.current.Use();CloseReactionMonitor();return;
        }
        float w=(m_Width-52)/3f,space=(m_Height-64)/2;
        for(int row=0;row<2;row++){
            bool upper=row==0;float y=50+row*space;
            var shot=reactionShots[upper?reactionTop:reactionBottom];
            if(B(new Rect(18,y,39,28),"‹"))ChangeReactionCamera(upper,-1);
            Text(new Rect(63,y,m_Width-143,28),(upper?"机位一　":"机位二　")+shot.name,m_Skin.Heading);
            if(B(new Rect(m_Width-58,y,40,28),"›"))ChangeReactionCamera(upper,1);
            for(int i=0;i<3&&reactionPictures.Count==6;i++){
                float x=18+i*(w+8);var photo=new Rect(x,y+33,w,space-67);
                GUI.DrawTexture(photo,reactionPictures[row*3+i],ScaleMode.ScaleToFit,false);
                if(B(new Rect(x,photo.yMax+2,w,26),reactionFrames[i]+" f　·　回到此帧")){
                    int frame=reactionFrames[i];CloseReactionMonitor();m_App.Seek(frame);return;
                }
            }
        }
    }
}
