using System;
using System.Collections.Generic;
using UnityEngine;

[Serializable] public sealed class ActorPortraitSettings
{
    public bool eyeSurface=true;
    public float irisDepthMm=1.3f,corneaRoughness=.16f,skinRelief=1;
}

/* 材质修改属于这个演员实例。离线追踪与实时渲染从相同 Material 读取参数。 */
public sealed class ActorPortrait
{
    struct Layer { public Material copy; public int role;public float normal; }
    readonly List<Layer> layers=new List<Layer>();
    static readonly ActorPortraitSettings defaults=new ActorPortraitSettings();
    bool previousEye;float previousDepth=-1,previousRoughness=-1,previousSkin=-1;
    public bool Available=>layers.Count>0;
    public ActorPortrait(Renderer[] renderers){
        var clones=new Dictionary<Material,Material>();
        foreach(var r in renderers){
            var slots=r.sharedMaterials;bool changed=false;
            for(int i=0;i<slots.Length;i++){
                var original=slots[i];
                if(original==null || !original.HasProperty("_SurfaceRole"))continue;
                int role=(int)original.GetFloat("_SurfaceRole");if(role!=1 && role!=2)continue;
                if(!clones.TryGetValue(original,out var clone)){
                    clone=new Material(original){name=original.name};clones[original]=clone;
                    layers.Add(new Layer{copy=clone,role=role,normal=role==1?original.GetFloat("_BumpScale"):0});
                }
                slots[i]=clone;changed=true;
            }
            if(changed)r.sharedMaterials=slots;
        }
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
    public void Dispose(){foreach(var l in layers)UnityEngine.Object.Destroy(l.copy);}
}

