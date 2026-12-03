using System;
using System.Collections.Generic;
using UnityEngine;

[Serializable]
public class PropFinish
{
    public string slot="";
    public Color tint=Color.white;
    public float roughness=1,metallic=1;
    public bool keepPattern=true;
    public bool fiberOverride;
    public float fiberStrength,fiberDegrees;
}

/* 材质修改归属于场内模型实例。原 GLB 材质仍可被同一资产的其他实例复用。 */
public sealed class PropFinishes : MonoBehaviour
{
    sealed class Part { public Renderer renderer; public Material[] source; }
    readonly List<Part> parts=new List<Part>();
    readonly Dictionary<Material,Material> edits=new Dictionary<Material,Material>();
    readonly List<Material> slots=new List<Material>();
    readonly List<PropFinish> previous=new List<PropFinish>();
    bool initialized;
    public IReadOnlyList<Material> Slots {get{Init();return slots;}}
    void Init()
    {
        if(initialized)return;
        initialized=true;
        foreach(var renderer in GetComponentsInChildren<Renderer>())
        {
            Material[] original=renderer.sharedMaterials;
            parts.Add(new Part{renderer=renderer,source=original});
            foreach(var m in original)if(m!=null && m.HasProperty("_GltfORM") && !slots.Contains(m))slots.Add(m);
        }
    }
    static bool Same(PropFinish a,PropFinish b)
    {return a.slot==b.slot&&a.tint==b.tint&&a.roughness==b.roughness&&a.metallic==b.metallic&&a.keepPattern==b.keepPattern&&a.fiberOverride==b.fiberOverride&&a.fiberStrength==b.fiberStrength&&a.fiberDegrees==b.fiberDegrees;}
    public void Apply(List<PropFinish> choices)
    {
        Init();
        int count=choices==null?0:choices.Count;
        bool changed=count!=previous.Count;
        for(int i=0;!changed&&i<count;i++)if(!Same(choices[i],previous[i]))changed=true;
        if(!changed)return;

        var active=new Dictionary<Material,Material>();
        foreach(var source in slots)
        {
            var look=choices?.Find(v=>v.slot==source.name);
            if(look==null)continue;
            if(!edits.TryGetValue(source,out var result)){result=new Material(source){name=source.name};edits.Add(source,result);}
            result.SetColor("_Color",look.tint);
            result.SetFloat("_Roughness",look.roughness);result.SetFloat("_Metal",look.metallic);
            result.SetTexture("_GltfORM",look.keepPattern?source.GetTexture("_GltfORM"):Texture2D.whiteTexture);
            if(source.HasProperty("_AnisoStrength")){
                result.SetFloat("_AnisoStrength",look.fiberOverride?Mathf.Clamp01(look.fiberStrength):source.GetFloat("_AnisoStrength"));
                result.SetFloat("_AnisoRotation",look.fiberOverride?look.fiberDegrees*Mathf.Deg2Rad:source.GetFloat("_AnisoRotation"));
            }
            active[source]=result;
        }
        foreach(var part in parts)
        {
            var next=(Material[])part.source.Clone();
            for(int i=0;i<next.Length;i++)if(next[i]!=null&&active.TryGetValue(next[i],out var clone))next[i]=clone;
            part.renderer.sharedMaterials=next;
        }
        previous.Clear();
        if(choices!=null)foreach(var c in choices)previous.Add(new PropFinish{slot=c.slot,tint=c.tint,roughness=c.roughness,metallic=c.metallic,keepPattern=c.keepPattern,fiberOverride=c.fiberOverride,fiberStrength=c.fiberStrength,fiberDegrees=c.fiberDegrees});
    }
    void OnDestroy(){foreach(var m in edits.Values)if(m!=null)Destroy(m);}
}