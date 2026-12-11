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

