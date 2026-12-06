using System;
using System.Linq;
using UnityEngine;

public sealed partial class DirectorApp
{
    internal CombatCue[] CombatPair(CombatCue cue)=>Project.combatCues
        .Where(q=>(q.attacker==cue.attacker&&q.defender==cue.defender)||(q.attacker==cue.defender&&q.defender==cue.attacker))
        .OrderBy(q=>q.start).ToArray();

    // 接段时读取当前走位下实际发生接触的帧。两人错开时，排演可以接在行程终点。
    internal int CombatAnchor(CombatCue cue,bool afterRecovery)
    {
        if(afterRecovery)return cue.recover;
        if(Stage.TryGetCombat(cue.id,out var result))return result.impact;
        int previous=Frame;
        try{
            Seek(cue.start);
            return Stage.TryGetCombat(cue.id,out result)?result.impact:cue.impact;
        }finally{Seek(previous);}
    }

    internal CombatCue AppendCombat(CombatCue source,bool exchange,bool afterRecovery,int offset,string style,
        bool facePartner,ProjectMotion[] motions)
    {
        if(!Project.combatCues.Contains(source))return null;
        var a=Project.actors.Find(actor=>actor.id==(exchange?source.defender:source.attacker));
        var b=Project.actors.Find(actor=>actor.id==(exchange?source.attacker:source.defender));
        if(a==null||b==null)return null;
        int start=CombatAnchor(source,afterRecovery)+offset;
        if(start<source.start){Status="下一段的起势需在参考片段开始后。";return null;}
        var next=MakeCombat(a,b,start,style!="practical",source.useActorPerformance);
        SetCombatStyle(next,style);
        AddCombat(next,facePartner,motions,assignPair:!next.useActorPerformance);
        return Project.combatCues.Contains(next)?next:null;
    }
}

public sealed partial class DirectorWorkbench
{
    bool sequenceExchange=true,sequenceAfterRecovery;
    string sequenceStyle="practical";

    void CombatSequenceInspector(DirectorDeskColumn c,CombatCue source)
    {
        var pair=m_App.CombatPair(source);
        string Name(string id)=>P.actors.Find(actor=>actor.id==id)?.name??"缺少演员";
        Section(c,"攻守连排");
        Choose(c,"接在哪一段后面",source.id,pair.Select(q=>q.id).ToArray(),
            id=>{int i=Array.FindIndex(pair,q=>q.id==id);return "第 "+(i+1)+" 段　"+pair[i].start+"–"+pair[i].recover+" f";},
            id=>{combatSelection=id;m_Drafts.Clear();m_App.EndCombatRehearsal();m_App.Seek(Array.Find(pair,q=>q.id==id).start);});
        Small(c,"下一段发起　"+Name(sequenceExchange?source.defender:source.attacker));
        var row=c.Row(28);
        if(B(Part(row,0,2),"对手接演",sequenceExchange))sequenceExchange=true;
        if(B(Part(row,1,2),"原演员继续",!sequenceExchange))sequenceExchange=false;
        row=c.Row(28);
        if(B(Part(row,0,2),"从接触",!sequenceAfterRecovery,tip:"从实际接触帧接演。落空时从行程末帧接演。"))sequenceAfterRecovery=false;
        if(B(Part(row,1,2),"从收势",sequenceAfterRecovery))sequenceAfterRecovery=true;
        Int(c.Row(42),"sequenceOffset","间隔帧数（负数提前）",0);
        int offset=I("sequenceOffset",0,-86400,86400);
        row=c.Row(27);
        if(B(Part(row,0,3),"近身武戏",sequenceStyle=="practical"))sequenceStyle="practical";
        if(B(Part(row,1,3),"月弧",sequenceStyle=="crescent"))sequenceStyle="crescent";
        if(B(Part(row,2,3),"霆闪",sequenceStyle=="storm"))sequenceStyle="storm";
        int? anchor=sequenceAfterRecovery?source.recover:m_App.Stage.TryGetCombat(source.id,out var state)?state.impact:(int?)null;
        string label=anchor.HasValue?"在 "+(anchor.Value+offset)+" f 接入下一段":"接入下一段";
        if(B(c.Row(30),label,false,true)&&!m_App.ImportingBvh){
            if(m_Invalid.Count>0){Remember("请填写整数帧。");return;}
            var document=P;bool exchange=sequenceExchange,recovery=sequenceAfterRecovery,face=combatFacing;
            string style=sequenceStyle;
            void Place(ProjectMotion[] motions){
                if(P!=document)return;
                var next=m_App.AppendCombat(source,exchange,recovery,offset,style,face,motions);
                if(next==null)return;
                combatSelection=next.id;m_ExpandedTracks=true;m_Drafts.Clear();
                m_App.EndCombatRehearsal();m_App.Seek(next.start);
            }
            if(source.useActorPerformance)Place(Array.Empty<ProjectMotion>());
            else m_App.PrepareCombatMoves(style!="practical"?"cast":exchange?"counter":"strike",Place);
        }
        Section(c,"回看两人整段");
        Small(c,pair.Length+" 段　"+pair[0].start+"–"+pair.Max(q=>q.recover)+" f");
        row=c.Row(29);
        if(B(Part(row,0,2),"成片回放"))m_App.PlayCombatRange(pair,false);
        if(B(Part(row,1,2),"整段全身素排"))m_App.PlayCombatRange(pair,true);
        if(m_App.InCombatRehearsal&&B(c.Row(26),"返回拍摄机位"))m_App.EndCombatRehearsal();
    }
}
