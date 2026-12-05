using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using UnityEngine;

public sealed partial class DirectorWorkbench
{
    DirectorRetake retake;
    object retakeSelection;
    Task<List<DirectorRetake.Change>> retakeReply;
    CancellationTokenSource retakeCancel;
    List<DirectorRetake.Change> retakeChanges;
    List<Texture2D> retakePictures;
    string retakeEndpoint,retakeModel,retakeKey="",retakeDirection="",retakeMessage="";
    bool retakeSettings;

    void ClearRetakePictures()
    {
        if(retakePictures!=null)foreach(var image in retakePictures)Destroy(image);
        retakePictures=null;
    }
    void CloseRetake()
    {
        if(retakeCancel!=null){retakeCancel.Cancel();retakeCancel.Dispose();retakeCancel=null;}
        retakeReply=null;retakeChanges=null;retake=null;retakeSelection=null;retakeMessage="";
        ClearRetakePictures();
    }
    void RetakeInspector(DirectorDeskColumn c,CastActor actor,ActionCue action,FaceKey face,PropHandoff transfer,string[] channels=null,HandContactKey contact=null)
    {
        object selected=(object)action??(object)face??(object)transfer??contact;
        if(B(c.Row(28),"用一句话改演",retakeSelection==selected)){
            bool closing=retakeSelection==selected;CloseRetake();
            if(closing)return;
            retakeSelection=selected;
            if(retakeEndpoint==null){
                retakeEndpoint=PlayerPrefs.GetString("director.retake.url","http://127.0.0.1:8080/v1/chat/completions");
                retakeModel=PlayerPrefs.GetString("director.retake.model","director-local");
            }
        }
        if(retakeSelection!=selected)return;
        if(B(c.Row(25),"模型服务设置",retakeSettings))retakeSettings=!retakeSettings;
        if(retakeSettings){
            Small(c,"Chat Completions 完整地址");
            retakeEndpoint=GUI.TextField(c.Row(25),retakeEndpoint,m_Skin.Field);
            Small(c,"模型名");retakeModel=GUI.TextField(c.Row(25),retakeModel,m_Skin.Field);
            Small(c,"服务密钥（可空，仅本次使用）");retakeKey=GUI.PasswordField(c.Row(25),retakeKey,'•',m_Skin.Field);
        }
        Small(c,"希望这段表演怎么改？");
        retakeDirection=GUI.TextArea(c.Row(44),retakeDirection,m_Skin.Field);
        if(retakeReply!=null && retakeReply.IsCompleted){
            try{
                retakeChanges=retakeReply.GetAwaiter().GetResult();
                retakeMessage=retakeChanges.Count==0?"服务没有给出适用修改。":"";
            }catch(Exception e){retakeMessage=e.Message;}
            retakeCancel.Dispose();retakeCancel=null;retakeReply=null;
        }
        if(retakeReply!=null){
            if(B(c.Row(28),"等待回复 · 取消请求")){CloseRetake();retakeSelection=selected;}
            return;
        }
        if(B(c.Row(28),"生成局部改演建议",false,true)){
            ClearRetakePictures();retakeChanges=null;retakeMessage="";
            retake=new DirectorRetake(P,actor,action,face,transfer,channels??Array.Empty<string>(),contact);
            retakeCancel=new CancellationTokenSource();
            PlayerPrefs.SetString("director.retake.url",retakeEndpoint);PlayerPrefs.SetString("director.retake.model",retakeModel);
            retakeReply=RetakeService.Ask(retakeEndpoint.Trim(),retakeModel.Trim(),retakeKey.Trim(),retake,
                retakeDirection.Trim(),retakeCancel.Token);
            // 切换工程或关闭面板会丢弃尚未采纳的回复。
            retakeReply.ContinueWith(t=>{var ignored=t.Exception;},TaskContinuationOptions.OnlyOnFaulted);
        }
        if(!string.IsNullOrEmpty(retakeMessage))MotionMessage(c,retakeMessage);
        if(retakeChanges==null)return;
        foreach(var change in retakeChanges){
            Small(c,change.field.title+"　"+change.field.before.ToString("0.##",CI)+" → "+change.value.ToString("0.##",CI));
            if(change.accepted){Small(c,"已采用");continue;}
            string issue=retake.Problem(P,change);
            if(!string.IsNullOrEmpty(issue)){Small(c,issue);continue;}
            var buttons=c.Row(28);
            if(B(Part(buttons,0,2),"同帧对比")){
                ClearRetakePictures();
                retakePictures=m_App.CompareRetake(retake,change);
            }
            if(B(Part(buttons,1,2),"采用此项")){
                m_App.AcceptRetake(retake,change);m_Drafts.Clear();ClearRetakePictures();
                Remember("已修改"+change.field.title);
            }
            if(!change.accepted && B(c.Row(26),"原速看整段建议")){
                retake.PerformanceRange(change,out int first,out int last);
                OpenClipReview();
                if(m_App.Reviewing){
                    m_App.SetReviewRange(first,last);
                    m_App.CacheClipReview(retake.PreviewCopy(change));
                }
            }
        }
        if(retakePictures!=null && retakePictures.Count==2){
            var area=c.Row(Mathf.CeilToInt(c.Width*.5f/P.Aspect)+4);
            for(int i=0;i<2;i++)GUI.DrawTexture(Part(area,i,2),retakePictures[i],ScaleMode.ScaleToFit,false);
            Small(c,"左　原表演　　　　　　右　建议");
        }
    }
}

public sealed partial class DirectorApp
{
    internal void AcceptRetake(DirectorRetake scope,DirectorRetake.Change change)
    {
        string issue=scope.Problem(Project,change);
        if(!string.IsNullOrEmpty(issue))throw new InvalidOperationException(issue);
        Edit("采用改演 · "+change.field.title,()=>scope.Write(change));change.accepted=true;
    }
    internal List<Texture2D> CompareRetake(DirectorRetake scope,DirectorRetake.Change change)
    {
        string issue=scope.Problem(Project,change);
        if(!string.IsNullOrEmpty(issue))throw new InvalidOperationException(issue);
        int frame=Mathf.Clamp(scope.PreviewFrame(Frame,change),0,Project.duration-1);
        Action restore=scope.SaveField(change);
        try{
            return CaptureMonitors(2,420,320,i=>{
                if(i==1)scope.Write(change);
                EvaluateScene(Project,frame);
            });
        }finally{restore();EvaluateScene(Project,Frame);}
    }
}
