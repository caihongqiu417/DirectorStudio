using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using UnityEngine;

public sealed partial class DirectorWorkbench
{
    SceneBoardVision boardVision;
    SceneBoardDraft visionDraft;
    Task<List<SceneBoardVision.Suggestion>> visionReply;
    List<SceneBoardVision.Suggestion> visionSuggestions;
    CancellationTokenSource visionCancel;
    bool visionOpen,visionSettings;
    string visionBrief="",visionNotice="";

    partial void SceneBoardModelClosed()
    {
        if(visionCancel!=null){visionCancel.Cancel();visionCancel.Dispose();visionCancel=null;}
        visionReply=null;visionSuggestions=null;boardVision=null;visionNotice="";visionOpen=false;
    }

    partial void SceneBoardVisionPins(Rect photo,SceneBoardPanel panel)
    {
        var suggested=visionSuggestions?.Find(s=>s.id==panel.id&&!s.accepted);
        if(!visionOpen||suggested==null)return;
        foreach(var foot in suggested.feet){
            if(panel.board.feet.Exists(f=>f.actor==foot.actor))continue;
            var point=new Vector2(photo.x+foot.uv.x*photo.width,photo.y+foot.uv.y*photo.height);
            MarkFoot(photo,point,"建议 · "+foot.actorName,Color.cyan);
        }
    }

    partial void SceneBoardAssistant(DirectorDeskColumn c,SceneBoardDraft draft)
    {
        if(visionDraft!=draft){SceneBoardModelClosed();visionDraft=draft;visionBrief="";}
        if(B(c.Row(28),"看图与剧本 · 视觉模型",visionOpen)){
            if(visionOpen)SceneBoardModelClosed();
            else{
                visionOpen=true;
                if(retakeEndpoint==null){
                    retakeEndpoint=PlayerPrefs.GetString("director.retake.url","http://127.0.0.1:8080/v1/chat/completions");
                    retakeModel=PlayerPrefs.GetString("director.retake.model","director-local");
                }
            }
        }
        if(!visionOpen)return;
        if(B(c.Row(26),"模型服务设置",visionSettings))visionSettings=!visionSettings;
        if(visionSettings){
            Small(c,"Chat Completions 完整地址");retakeEndpoint=GUI.TextField(c.Row(26),retakeEndpoint,m_Skin.Field);
            Small(c,"视觉模型名");retakeModel=GUI.TextField(c.Row(26),retakeModel,m_Skin.Field);
            Small(c,"服务密钥（可空，仅本次使用）");retakeKey=GUI.PasswordField(c.Row(26),retakeKey,'•',m_Skin.Field);
        }
        Small(c,"剧本、角色外观或分镜要求");
        var scriptStyle=new GUIStyle(m_Skin.Field){wordWrap=true,alignment=TextAnchor.UpperLeft};
        visionBrief=GUI.TextArea(c.Row(84),visionBrief,scriptStyle);
        if(visionReply!=null&&visionReply.IsCompleted){
            try{visionSuggestions=visionReply.GetAwaiter().GetResult();visionNotice="逐镜查看后采用，仍可手工修改。";}
            catch(Exception ex){visionNotice=ex.GetBaseException().Message;}
            visionCancel.Dispose();visionCancel=null;visionReply=null;
        }
        if(visionReply!=null){
            if(B(c.Row(29),"正在读图 · 取消")){
                SceneBoardModelClosed();visionOpen=true;visionNotice="已取消。";
            }
            return;
        }
        Uri.TryCreate(retakeEndpoint,UriKind.Absolute,out var target);
        MotionMessage(c,"发往 "+(target?.Authority??"未设置的服务")+" · "+retakeModel+"，含剧本与 "+draft.panels.Count+" 张图像。");
        if(B(c.Row(28),"发送分镜与剧本，生成建议",false,true)){
            visionSuggestions=null;visionNotice="";
            try{
                boardVision=new SceneBoardVision(P,m_App.ProjectPath,draft,visionBrief);
                visionCancel=new CancellationTokenSource();
                PlayerPrefs.SetString("director.retake.url",retakeEndpoint);PlayerPrefs.SetString("director.retake.model",retakeModel);
                visionReply=boardVision.Ask(retakeEndpoint.Trim(),retakeModel.Trim(),retakeKey.Trim(),visionCancel.Token);
                // 草案关闭后继续观察已取消或失败的后台任务，旧回复不会回写新草案。
                visionReply.ContinueWith(t=>{var ignored=t.Exception;},TaskContinuationOptions.OnlyOnFaulted);
            }catch(Exception ex){visionNotice=ex.Message;}
        }
        if(visionNotice.Length!=0)MotionMessage(c,visionNotice);
        if(visionSuggestions==null)return;
        foreach(var s in visionSuggestions){
            var panel=draft.panels.Find(p=>p.id==s.id);
            string mode=s.framing=="board"?"图片机位":s.framing=="pair"?"双人全景":s.framing=="first"?"甲反打":"乙反打";
            MotionMessage(c,"图 "+(panel==null?"已移除":(draft.panels.IndexOf(panel)+1).ToString())+" · "+s.title+" · "+s.frames+" 帧 · "+mode);
            MotionMessage(c,"图中可见："+s.evidence);
            MotionMessage(c,s.script.Length==0?"空镜／无对白":s.script);
            foreach(var foot in s.feet)Small(c,foot.actorName+" 脚点 "+foot.uv.ToString("F2")+
                (panel!=null&&panel.board.feet.Exists(f=>f.actor==foot.actor)?"（已有标记优先）":""));
            if(s.accepted){Small(c,"此镜已采用");continue;}
            if(panel!=null&&s.feet.Exists(foot=>!panel.board.feet.Exists(f=>f.actor==foot.actor))&&
                B(c.Row(26),"采纳时加入青色脚点",s.useFeet)){
                s.useFeet=!s.useFeet;scenePanelId=s.id;scenePasteOpen=false;ClearScenePhoto();
            }
            var buttons=c.Row(27);
            if(B(Part(buttons,0,2),"查看原图")&&panel!=null){
                scenePanelId=s.id;scenePasteOpen=false;sceneEditScroll=Vector2.zero;ClearScenePhoto();
            }
            if(B(Part(buttons,1,2),"填入此镜草案")){
                if(boardVision.Adopt(draft,s)){InvalidateSceneBoardPreview();visionNotice="已填入草案。预览整场后可写入时间线。";}
                else visionNotice="这张图或选角已被修改，请重新生成以保留手工编辑。";
            }
        }
    }
}
