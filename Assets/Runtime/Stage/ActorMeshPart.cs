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

