using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;

public sealed partial class DirectorWorkbench
{
    string motionKey="",motionFirst="",motionLast="",motionRole="Pelvis",motionSearch="",motionName="",motionCredit="",motionIssue="";
    Vector2 motionListScroll,motionDetailScroll;
    float motionListHeight=250,motionDetailHeight=420;
    int motionPage,motionLimit=18;
    bool motionTravel=true;

    bool MotionTravelControl(DirectorDeskColumn c,CastActor actor)
    {
        if(actor.path.Exists(k=>k.frame>Frame)){Small(c,"走位沿用已排的路点");return false;}
        if(B(c.Row(27),motionTravel?"走位 · 随动捕迈步":"走位 · 保持片场位置",motionTravel))motionTravel=!motionTravel;
        return motionTravel;
    }

    void SelectMotion(ProjectMotion item)
    {
        motionSourceView=null;
        motionKey=item?.asset??"";motionSearch=motionIssue="";motionLimit=18;motionDetailScroll=Vector2.zero;
        if(item==null)return;
        var motion=MotionBvhMedia.Get(item.asset);
        motionFirst="0";motionLast=(motion.FrameCount-1).ToString();
        motionName=item.name;motionCredit=item.credit??"";
    }
    void OpenMotionLibrary(CastActor actor,ProjectMotion item=null)
    {
        if(item==null)item=MotionBvhMedia.Settings(P,motionKey)??P.importedMotions?.FirstOrDefault();
        SelectMotion(item);motionPage=0;m_Modal=Modal.Motion;
        m_App.Seek(Frame);
    }
    void PickMotion(CastActor actor)
    {
        m_App.PickBvh(item=>{if(m_View==View.Cast&&Actor?.id==actor.id)OpenMotionLibrary(actor,item);});
    }
    void MotionButtons(DirectorDeskColumn c,CastActor actor)
    {
        PairedMotionControls(c,actor);
        if(m_App.ImportingBvh)
        {
            if(B(c.Row(28),"正在读取动作 · 取消"))m_App.CancelBvh();
        }
        else if(B(c.Row(28),"导入 BVH 动作"))PickMotion(actor);
        if(B(c.Row(28),P.importedMotions?.Count>0?"动作库 · 工程内 "+P.importedMotions.Count+" 段":"从动捕库选动作"))OpenMotionLibrary(actor);
    }
    void MotionMessage(DirectorDeskColumn c,string message)
    {
        var style=new GUIStyle(m_Skin.Detail){wordWrap=true};
        Text(c.Row(Mathf.Max(23,style.CalcHeight(new GUIContent(message),c.Width-8)+4)),message,style);
    }
    void MotionDialog()
    {
        var actor=Actor;
        if(actor==null){m_Modal=Modal.None;return;}
        float w=Mathf.Min(830,m_Width-48),h=Mathf.Min(560,m_Height-48);
        var box=new Rect((m_Width-w)/2,(m_Height-h)/2,w,h);Surface(box);
        Text(new Rect(box.x+15,box.y+9,w-110,30),"外部动作　·　"+actor.name,m_Skin.Heading);
        if(B(new Rect(box.xMax-80,box.y+8,65,29),"关闭")){m_Modal=Modal.None;return;}
        var area=new Rect(box.x+15,box.y+48,Mathf.Min(232,w*.29f),h-62);
        var list=StartScroll(area,ref motionListScroll,motionListHeight);
        if(m_App.ImportingBvh){if(B(list.Row(),"取消读取动作"))m_App.CancelBvh();}
        else if(B(list.Row(),"＋ 导入 BVH 动作"))PickMotion(actor);
        foreach(var motion in P.importedMotions)
            if(B(list.Row(29),motion.name,motionKey==motion.asset)&&motionKey!=motion.asset)SelectMotion(motion);
        Section(list,"片库动捕");
        foreach(var entry in LocomotionLibrary.Installed.motions)
            if(B(list.Row(29),entry.name,motionKey==entry.asset) && !m_App.ImportingBvh)
                m_App.OpenLibraryMotion(entry,item=>{if(item!=null && Actor?.id==actor.id && m_Modal==Modal.Motion)SelectMotion(item);});
        motionListHeight=list.Y+6;GUI.EndScrollView();

        var right=new Rect(area.xMax+12,area.y,box.xMax-15-area.xMax-12,area.height);
        var c=StartScroll(right,ref motionDetailScroll,motionDetailHeight);
        var item=MotionBvhMedia.Settings(P,motionKey);
        if(item!=null)
        {
            var source=MotionBvhMedia.Get(item.asset);
            Section(c,item.name);
            Small(c,source.Names.Length+" 个关节　"+source.FrameCount+" 个采样帧　"+(1f/source.FrameTime).ToString("0.##")+" fps");
            var row=c.Row(29);
            string[] pages={"排入时间线","看原动捕","骨骼对应","名称与来源"};
            for(int i=0;i<pages.Length;i++)if(B(Part(row,i,pages.Length),pages[i],motionPage==i)&&motionPage!=i)
            {motionPage=i;motionDetailScroll=Vector2.zero;GUI.FocusControl(null);}
            bool usable=m_App.Stage.CanUseBvh(actor.id,item.asset,out var explanation);
            MotionMessage(c,explanation);
            if(motionPage==0)MotionRange(c,actor,item,source,usable);
            else if(motionPage==1)ShowSourceMotion(c,source);
            else if(motionPage==2)MotionMapping(c,item);
            else MotionInfo(c,item);
        }
        else MotionMessage(c,"选择左边的一段动捕，可以裁剪源帧、检查骨骼，再排入演员的时间线。");
        motionDetailHeight=c.Y+6;GUI.EndScrollView();
    }
    void MotionRange(DirectorDeskColumn c,CastActor actor,ProjectMotion item,BvhClip source,bool usable)
    {
        Small(c,"源采样帧（从 0 计，含首尾）");
        var limits=c.Row(29);
        GUI.SetNextControlName("bvh-first");string enteredFirst=GUI.TextField(Part(limits,0,2),motionFirst,m_Skin.Field);
        GUI.SetNextControlName("bvh-last");string enteredLast=GUI.TextField(Part(limits,1,2),motionLast,m_Skin.Field);
        if(motionFirst!=enteredFirst||motionLast!=enteredLast)motionIssue="";
        motionFirst=enteredFirst;motionLast=enteredLast;
        bool valid=int.TryParse(motionFirst,out int first)&&first>=0;
        valid=int.TryParse(motionLast,out int last)&&valid&&last>=first&&last<source.FrameCount;
        if(valid)
            Small(c,first+"–"+last+" 采样帧　·　"+(first*source.FrameTime).ToString("0.###")+"–"+(last*source.FrameTime).ToString("0.###")+" 秒");
        else Small(c,"范围需要在 0 至 "+(source.FrameCount-1)+" 内，且末帧不早于首帧。");
        var enabled=GUI.enabled;GUI.enabled=enabled&&usable&&valid;
        bool travel=MotionTravelControl(c,actor);
        if(B(c.Row(33),"在第 "+Frame+" 帧插入所选范围",false,true))
        {
            var cue=m_App.AddBvhRange(actor.id,item.asset,Frame,first,last,travel);
            if(cue!=null){m_Action=actor.actions.IndexOf(cue);m_Tab="表演";m_Modal=Modal.None;m_Drafts.Clear();m_App.Seek(cue.start);}
            else motionIssue=m_App.Status;
        }
        if(m_Action>=0&&m_Action<actor.actions.Count)
        {
            var current=actor.actions[m_Action];
            if(B(c.Row(28),"替换所选段的素材，保留轨道时长"))
            {
                Commit("更换外部动作",()=>{
                    current.clip=item.asset;current.sourceSeconds=first*source.FrameTime;
                    current.trimSourceEnd=true;current.sourceEndSeconds=last*source.FrameTime;
                });
                m_Modal=Modal.None;
            }
        }
        GUI.enabled=enabled;
        if(motionIssue!="")MotionMessage(c,motionIssue);
    }
    void MotionMapping(DirectorDeskColumn c,ProjectMotion item)
    {
        Choose(c,"身体关节",motionRole,StagePlayback.BvhRoles,JointName,v=>{motionRole=v;motionSearch="";motionLimit=18;});
        string current=ImportedActorSettings.Get(item.joints,motionRole);
        MotionMessage(c,"源关节　"+(current==""?"自动识别":current==ImportedActorSettings.Disabled?"停用":current));
        void Set(string path)
        {
            Commit("更新动作的 "+JointName(motionRole)+" 映射",()=>{
                if(item.joints==null)item.joints=new List<ActorChannelBinding>();
                ImportedActorSettings.Set(item.joints,motionRole,path);
            });
        }
        var shortcuts=c.Row(27);
        if(B(Part(shortcuts,0,2),"自动识别",current==""))Set("");
        if(B(Part(shortcuts,1,2),"停用此关节",current==ImportedActorSettings.Disabled))Set(ImportedActorSettings.Disabled);
        Small(c,"按源骨骼名或路径搜索");
        GUI.SetNextControlName("bvh-find");var search=GUI.TextField(c.Row(27),motionSearch,m_Skin.Field);
        if(search!=motionSearch){motionSearch=search;motionLimit=18;}
        var paths=m_App.Stage.BvhSourcePaths(item.asset).Where(s=>s.IndexOf(motionSearch,StringComparison.OrdinalIgnoreCase)>=0).ToArray();
        var names=paths.GroupBy(s=>s.Split('/').Last()).ToDictionary(g=>g.Key,g=>g.Count());
        foreach(string path in paths.Take(motionLimit)){
            string[] parts=path.Split('/');string label=parts[parts.Length-1];
            if(names[label]>1)label=string.Join("/",parts.Skip(Math.Max(0,parts.Length-3)));
            if(B(c.Row(25),label,path==current,false,path))Set(path);
        }
        if(paths.Length>motionLimit&&B(c.Row(28),"再显示 "+Math.Min(18,paths.Length-motionLimit)+" 个源关节"))motionLimit+=18;
    }
    void MotionInfo(DirectorDeskColumn c,ProjectMotion item)
    {
        Small(c,"素材名称");
        GUI.SetNextControlName("bvh-name");motionName=GUI.TextField(c.Row(28),motionName,m_Skin.Field);
        Small(c,"动作作者、来源与许可（随作品包交付）");
        GUI.SetNextControlName("bvh-credit");
        motionCredit=GUI.TextArea(c.Row(76),motionCredit,new GUIStyle(m_Skin.Field){wordWrap=true,alignment=TextAnchor.UpperLeft});
        if(!string.IsNullOrWhiteSpace(motionName)&&B(c.Row(28),"保存素材说明"))
            Commit("更新动作来源",()=>{item.name=motionName.Trim();item.credit=motionCredit;});
        bool inUse=P.actors.Any(a=>a.actions.Any(d=>d.clip==item.asset)) ||
            P.combatCues.Any(q=>q.sourceClip==item.asset||q.reactionClip==item.asset) ||
            P.bodyTakes.Any(t=>t.actions.Any(q=>q.clip==item.asset));
        if(!inUse&&B(c.Row(27),"从本工程移除此动作"))
        {
            Commit("移除动作素材",()=>P.importedMotions.Remove(item));MotionBvhMedia.Retain(P);
            SelectMotion(P.importedMotions.FirstOrDefault());
        }
    }
}
