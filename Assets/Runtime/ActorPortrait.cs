using System;
using System.Collections.Generic;
using UnityEngine;

[Serializable] public sealed class ActorPortraitSettings
{
    public bool eyeSurface=true;
    public float irisDepthMm=1.3f,corneaRoughness=.16f,skinRelief=1;
    public bool skinDiffusion;
    public float diffusionWeight=.55f;
    public Vector3 diffusionMm=new Vector3(1.8f,.75f,.4f);
    public List<string> skinSlots=new List<string>();
}

/* 材质修改属于这个演员实例。离线追踪与实时渲染从相同 Material 读取参数。 */
public sealed class ActorPortrait
{
    struct Layer { public Material copy; public int role;public float normal; }
    readonly List<Layer> layers=new List<Layer>();
    readonly Dictionary<Material,bool> skinCandidates=new Dictionary<Material,bool>();
    static readonly Dictionary<Material,Vector4> profiles=new Dictionary<Material,Vector4>();
    public readonly string[] sourceSlots;
    public bool HasOptics=>layers.Count>0;
    public static Vector4 Profile(Material mat)=>mat!=null&&profiles.TryGetValue(mat,out var profile)?profile:Vector4.zero;
    static readonly ActorPortraitSettings defaults=new ActorPortraitSettings();
    bool previousEye;float previousDepth=-1,previousRoughness=-1,previousSkin=-1;
    public bool Available=>layers.Count>0 || skinCandidates.Count>0;
    public ActorPortrait(Renderer[] renderers,bool external=false){
        var names=new SortedSet<string>(StringComparer.Ordinal);
        var clones=new Dictionary<Material,Material>();
        foreach(var r in renderers){
            var slots=r.sharedMaterials;bool changed=false;
            for(int i=0;i<slots.Length;i++){
                var original=slots[i];
                if(external && original!=null){skinCandidates[original]=false;names.Add(original.name);}
                if(original==null || !original.HasProperty("_SurfaceRole"))continue;
                int role=(int)original.GetFloat("_SurfaceRole");if(role!=1 && role!=2)continue;
                if(!clones.TryGetValue(original,out var clone)){
                    clone=new Material(original){name=original.name};clones[original]=clone;
                    layers.Add(new Layer{copy=clone,role=role,normal=role==1?original.GetFloat("_BumpScale"):0});
                    if(role==1)skinCandidates[clone]=true;
                }
                slots[i]=clone;changed=true;
            }
            if(changed)r.sharedMaterials=slots;
        }
        sourceSlots=new List<string>(names).ToArray();
    }
    public void Apply(ActorPortraitSettings source){
        var s=source??defaults;
        if(previousDepth==s.irisDepthMm && previousEye==s.eyeSurface && previousSkin==s.skinRelief && previousRoughness==s.corneaRoughness)return;
        previousDepth=s.irisDepthMm;previousEye=s.eyeSurface;previousSkin=s.skinRelief;previousRoughness=s.corneaRoughness;
        foreach(var l in layers){
            if(l.role==1)l.copy.SetFloat("_BumpScale",l.normal*Mathf.Clamp(s.skinRelief,0,2));
            else{l.copy.SetFloat("_EyeLayer",s.eyeSurface?1:0);l.copy.SetFloat("_IrisDepthMM",Mathf.Clamp(s.irisDepthMm,0,2.5f));l.copy.SetFloat("_CorneaRoughness",Mathf.Clamp(s.corneaRoughness,.06f,.5f));}
        }
    }
    public void Skin(ActorPortraitSettings s){
        foreach(var slot in skinCandidates){
            if(s==null || !s.skinDiffusion || (!slot.Value && (s.skinSlots==null || !s.skinSlots.Contains(slot.Key.name)))){
                profiles.Remove(slot.Key);continue;
            }
            var d=s.diffusionMm*.001f;
            profiles[slot.Key]=new Vector4(Mathf.Clamp(d.x,.00005f,.012f),Mathf.Clamp(d.y,.00005f,.012f),
                Mathf.Clamp(d.z,.00005f,.012f),Mathf.Clamp01(s.diffusionWeight));
        }
    }
    public void Dispose(){foreach(var slot in skinCandidates)profiles.Remove(slot.Key);foreach(var l in layers)UnityEngine.Object.Destroy(l.copy);}
}

