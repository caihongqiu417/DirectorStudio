using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;

/* 一个源模型节点可拆成多个材质图元，演员选装时一起开关，原骨骼继续采样。 */
public sealed class ActorMeshPart
{
    public int node;
    public string label;
    public Renderer[] renderers;

    public static ActorMeshPart[] From(ImportedCastInstance instance)
    {
        var ids=new Dictionary<Transform,int>();
        for(int i=0;i<instance.nodes.Length;i++)ids.Add(instance.nodes[i],i);
        return instance.GetComponentsInChildren<Renderer>(true)
            .GroupBy(r=>r.transform.parent)
            .Select(g=>new ActorMeshPart{node=ids[g.Key],label=g.Key.name,renderers=g.ToArray()})
            .OrderBy(p=>p.label,StringComparer.OrdinalIgnoreCase).ThenBy(p=>p.node).ToArray();
    }
}

public sealed partial class StagePlayback
{
    internal ActorMeshPart[] MeshParts(string actor)=>actors.TryGetValue(actor,out var view)?view.parts:Array.Empty<ActorMeshPart>();
}

public sealed partial class DirectorWorkbench
{
    bool showParts;
    string partFilter="";
    void PartsInspector(DirectorDeskColumn c,CastActor actor)
    {
        var all=m_App.Stage.MeshParts(actor.id);
        if(all.Length==0)return;
        if(B(c.Row(27),"模型部件 · "+all.Length,showParts))showParts=!showParts;
        if(!showParts)return;
        Small(c,"搜索源节点名，例如 earrings、jacket");
        partFilter=GUI.TextField(c.Row(26),partFilter,m_Skin.Field);
        var matching=all.Where(p=>p.label.IndexOf(partFilter,StringComparison.OrdinalIgnoreCase)>=0).ToArray();
        if(matching.Length>1){
            var row=c.Row(25);
            if(B(Part(row,0,2),"显示这组"))SetParts(actor,matching,true);
            if(B(Part(row,1,2),"隐藏这组"))SetParts(actor,matching,false);
        }
        foreach(var p in matching){
            bool visible=actor.partSource!=actor.asset||actor.hiddenParts==null||!actor.hiddenParts.Contains(p.node);
            if(B(c.Row(25),(visible?"显示　":"隐藏　")+p.label,visible))SetParts(actor,new[]{p},!visible);
        }
    }

    void SetParts(CastActor actor,ActorMeshPart[] items,bool visible)
    {
        Commit(visible?"显示演员模型部件":"隐藏演员模型部件",()=>{
            if(actor.partSource!=actor.asset||actor.hiddenParts==null){
                actor.partSource=actor.asset;actor.hiddenParts=new List<int>();
            }
            foreach(var item in items){
                if(visible)actor.hiddenParts.Remove(item.node);
                else if(!actor.hiddenParts.Contains(item.node))actor.hiddenParts.Add(item.node);
            }
        });
    }
}
