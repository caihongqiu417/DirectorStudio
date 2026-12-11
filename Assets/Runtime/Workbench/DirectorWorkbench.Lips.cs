using System;
using System.Linq;
using UnityEngine;

public sealed partial class DirectorWorkbench
{
    string selectedLip="";
    bool showLips,showLipMap,showVoiceCredit;
    void VoiceCredit(DirectorDeskColumn c,DialogueCue d)
    {
        if(B(c.Row(25),"录音来源与署名",showVoiceCredit))showVoiceCredit=!showVoiceCredit;
        if(!showVoiceCredit)return;
        string old=S("voice-credit",d.audioCredit??"");
        var style=new GUIStyle(m_Skin.Field){wordWrap=true,alignment=TextAnchor.UpperLeft};
        var text=GUI.TextArea(c.Row(110),old,style);if(text!=old)m_Drafts["voice-credit"]=text;
        if(B(c.Row(25),"保存录音署名") && S("voice-credit",d.audioCredit??"")!=d.audioCredit)
            Commit("保存录音署名",()=>d.audioCredit=S("voice-credit",d.audioCredit??""));
    }
    void LipInspector(DirectorDeskColumn c,DialogueCue d)
    {
        if(B(c.Row(30),"对白口型轨"+(d.lips?.segments==null?"":" · "+d.lips.segments.Count+" 段"),showLips))showLips=!showLips;
        if(!showLips)return;
        if(d.actor=="")Small(c,"先选择说话者，才能在角色脸上预览。");
        Small(c,"在本机分析，中文需校对。");
        var row=c.Row(28);
        if(m_App.AnalysingLips){if(B(row,"取消分析"))m_App.CancelLipAnalysis();}
        else{
            if(B(Part(row,0,2),d.lips==null?"从 WAV 生成":"替换旧草稿"))m_App.GenerateLips(d);
            if(B(Part(row,1,2),"导入时标 JSON"))m_App.ChooseLipTimes(d);
        }
        var tr=d.lips;
        if(tr==null){if(B(c.Row(26),"建立空口型轨"))Commit("新建口型轨",()=>d.lips=new DialogueLipTrack{source="手工",audio=d.audio});return;}
        Small(c,tr.source);if(tr.audio!=d.audio)Small(c,"录音已换，可重新分析或保留手改。");
        if(B(c.Row(25),tr.enabled?"口型已开启":"口型已静音",tr.enabled))Commit("切换口型",()=>tr.enabled=!tr.enabled);
        var segs=tr.segments;if(segs==null)return;
        float duration=d.length/(float)P.fps,t=Mathf.Clamp((Frame-d.start)/(float)P.fps,0,duration);
        var lane=c.Row(26);Fill(lane,new Color(.14f,.16f,.17f));
        foreach(var v in segs){float a=lane.x+Mathf.Clamp01(v.start/duration)*lane.width,b=lane.x+Mathf.Clamp01(v.end/duration)*lane.width;
            if(b<=a)continue;var rect=new Rect(a,lane.y,Mathf.Max(.65f,b-a-.7f),lane.height);
            Fill(rect,v.id==selectedLip?DirectorWorkbenchSkin.Gold:(v.shape=="X"?new Color(.20f,.23f,.24f):new Color(.20f,.41f,.43f)));
            if(rect.width>14)Text(rect,v.shape,m_Skin.Center);
        }
        if(Down(lane)){float s=Mathf.Min(duration-.00001f,(Event.current.mousePosition.x-lane.x)/lane.width*duration);
            var hit=DialogueLips.At(d,s);if(hit!=null){selectedLip=hit.id;m_Drafts.Clear();}
            m_App.Seek(Mathf.Clamp(d.start+Mathf.FloorToInt(s*P.fps),d.start,d.start+d.length-1));Event.current.Use();}
        if(Frame>=d.start&&Frame<d.start+d.length)Fill(new Rect(lane.x+lane.width*t/duration,lane.y,2,lane.height),Color.white);
        var seg=segs.Find(v=>v.id==selectedLip)??DialogueLips.At(d,t)??segs.FirstOrDefault();
        if(seg!=null){
            selectedLip=seg.id;
            if(seg.end>duration+.00001f)Small(c,"此段超出对白时长，超出部分已裁出播放。");
            int i=segs.IndexOf(seg);var nav=c.Row(26);
            if(B(Part(nav,0,3),"上一段")&&i>0)SelectLip(d,segs[i-1]);Text(Part(nav,1,3),(i+1)+" / "+segs.Count,m_Skin.Center);
            if(B(Part(nav,2,3),"下一段")&&i+1<segs.Count)SelectLip(d,segs[i+1]);
            Choose(c,"口形",seg.shape,DialogueLips.Shapes,DialogueLips.Label,v=>Commit("修改口形",()=>seg.shape=v));
            var times=c.Row(45);Num(Part(times,0,2),"vs","相对起点（秒）",seg.start);Num(Part(times,1,2),"ve","相对终点（秒）",seg.end);
            Num(c.Row(43),"vw","权重 0–1",seg.weight);
            Apply(c,"应用此段时标与权重",()=>DialogueLips.Change(tr,seg,F("vs",seg.start,0,86400),F("ve",seg.end,0,86400),F("vw",seg.weight,0,1)));
            if(B(c.Row(25),"删除选中段")){Commit("删除口型段",()=>segs.Remove(seg));selectedLip="";return;}
        }
        if(B(c.Row(26),"在播放头新增／拆出口型段")){
            if(Frame<d.start||Frame>=d.start+d.length){Remember("把播放头放进这句对白。");return;}
            var old=DialogueLips.At(d,t);if(old!=null&&t<=old.start+.00001f){Remember("这里已有一段的起点。");return;}
            var next=segs.Find(v=>v.start>t);var add=new LipSegment{id=DirectorProject.Id(),shape=old?.shape??"D",start=t,end=old?.end??Mathf.Min(duration,next?.start??duration),weight=old?.weight??1};
            if(add.end<=add.start)return;Commit("新建口型段",()=>{if(old!=null)old.end=t;DialogueLips.Change(tr,add,add.start,add.end,add.weight);});selectedLip=add.id;
        }
        var actor=P.actors.Find(a=>a.id==d.actor);if(actor==null||seg==null)return;
        Small(c,m_App.Stage.LipMapping(actor.id,actor,seg.shape));
        if(B(c.Row(25),"映射此角色的「"+seg.shape+"」",showLipMap))showLipMap=!showLipMap;
        if(showLipMap){
            var names=m_App.Stage.LipShapeNames(actor.id);
            Str(c,"lipfilter","按名称筛选形态",S("lipfilter",""));
            string filter=S("lipfilter",""),chosen=ImportedActorSettings.Get(actor.lipMap,seg.shape);
            if(B(c.Row(24),"恢复自动匹配",chosen==""))Commit("恢复自动口型映射",()=>{if(actor.lipMap!=null)ImportedActorSettings.Set(actor.lipMap,seg.shape,"");});
            foreach(var field in names.Where(n=>n.IndexOf(filter,StringComparison.OrdinalIgnoreCase)>=0).Take(12))
                if(B(c.Row(24),field,chosen==field))Commit("绑定角色口型形态",()=>{if(actor.lipMap==null)actor.lipMap=new System.Collections.Generic.List<ActorChannelBinding>();ImportedActorSettings.Set(actor.lipMap,seg.shape,field);});
            if(names.Length>12)Small(c,"至多列出 12 项，可输入名称筛选。");
        }
    }
    void SelectLip(DialogueCue d,LipSegment s){selectedLip=s.id;m_Drafts.Clear();m_App.Seek(Mathf.Clamp(d.start+Mathf.CeilToInt(s.start*P.fps),d.start,d.start+d.length-1));}
}
