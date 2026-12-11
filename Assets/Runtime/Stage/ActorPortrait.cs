using System;
using System.Collections.Generic;
using UnityEngine;

[Serializable] public sealed class ActorFiber
{
    public string slot;
    public float strength,degrees;
}

[Serializable] public sealed class ActorPortraitSettings
{
    public bool eyeSurface=true;
    public float irisDepthMm=1.3f,corneaRoughness=.16f,skinRelief=1;
    public bool skinDiffusion;
    // 默认融入片场光（PBR）：场景里的模型该被灯照亮，而不是用自带的无光照材质自发光。
    public bool sceneLighting = true;
    public float diffusionWeight=.55f;
    public Vector3 diffusionMm=new Vector3(1.8f,.75f,.4f);
    public List<ActorFiber> fibers=new List<ActorFiber>();
    public List<string> skinSlots=new List<string>();
}

/* 材质修改属于这个演员实例。离线追踪与实时渲染从相同 Material 读取参数。 */
public sealed class ActorPortrait
{
    struct Layer { public Material copy; public int role;public float normal; }
    readonly Dictionary<Material,Vector2> fiberSource=new Dictionary<Material,Vector2>();
    readonly List<Material> owned=new List<Material>();
    readonly Dictionary<Material,Shader> unlitSources=new Dictionary<Material,Shader>();
    bool? lastSceneLighting;
    public readonly string[] fiberSlots;
    public Vector2 SourceFiber(string slot){
        foreach(var material in fiberSource)if(material.Key.name==slot)return material.Value;
        return Vector2.zero;
    }
    // 按材质名取它的主贴图，给界面做材质预览用（比只看名字直观）。
    // glTF / URP 材质的贴图在 _BaseMap / _BaseColorMap，不在 mainTexture(_MainTex)，要挨个试。
    public Texture2D PreviewFor(string slot){
        foreach(var material in owned)if(material.name==slot){
            Texture tex=material.mainTexture;
            if(tex==null && material.HasProperty("_BaseMap"))tex=material.GetTexture("_BaseMap");
            if(tex==null && material.HasProperty("_BaseColorMap"))tex=material.GetTexture("_BaseColorMap");
            return tex as Texture2D;
        }
        return null;
    }
    readonly List<Layer> layers=new List<Layer>();
    readonly Dictionary<Material,bool> skinCandidates=new Dictionary<Material,bool>();
    static readonly Dictionary<Material,Vector4> profiles=new Dictionary<Material,Vector4>();
    public readonly string[] sourceSlots;
    public bool HasOptics=>layers.Count>0;
    public static Vector4 Profile(Material mat)=>mat!=null&&profiles.TryGetValue(mat,out var profile)?profile:Vector4.zero;
    static readonly ActorPortraitSettings defaults=new ActorPortraitSettings();
    bool previousEye;float previousDepth=-1,previousRoughness=-1,previousSkin=-1;
    public bool Available=>layers.Count>0 || skinCandidates.Count>0 || fiberSource.Count>0;
    public ActorPortrait(Renderer[] renderers,bool external=false){
        var names=new SortedSet<string>(StringComparer.Ordinal);
        var fiberNames=new SortedSet<string>(StringComparer.Ordinal);
        var clones=new Dictionary<Material,Material>();
        foreach(var r in renderers){
            var slots=r.sharedMaterials;bool changed=false;
            for(int i=0;i<slots.Length;i++){
                var original=slots[i];
                if(original==null)continue;
                bool fiber=original.HasProperty("_AnisoStrength");
                int role=original.HasProperty("_SurfaceRole")?(int)original.GetFloat("_SurfaceRole"):0;
                if(!fiber && role!=1 && role!=2 && !external)continue;
                if(!clones.TryGetValue(original,out var clone)){
                    clone=new Material(original){name=original.name};clones[original]=clone;
                    owned.Add(clone);
                    if(role==1 || role==2)layers.Add(new Layer{copy=clone,role=role,normal=role==1?original.GetFloat("_BumpScale"):0});
                    if(role==1 || external)skinCandidates[clone]=role==1;
                    if(external)names.Add(original.name);
                    if(external && original.HasProperty("_GltfUnlit") && original.GetFloat("_GltfUnlit")>0f)
                        unlitSources.Add(clone,original.shader);
                    if(fiber){
                        fiberNames.Add(original.name);
                        fiberSource.Add(clone,new Vector2(original.GetFloat("_AnisoStrength"),original.GetFloat("_AnisoRotation")));
                    }
                }
                slots[i]=clone;changed=true;
            }
            if(changed)r.sharedMaterials=slots;
        }
        fiberSlots=new List<string>(fiberNames).ToArray();
        sourceSlots=new List<string>(names).ToArray();
    }
    public void Apply(ActorPortraitSettings source){
        var s=source??defaults;
        if(lastSceneLighting!=s.sceneLighting){
            foreach(var pair in unlitSources){
                var material=pair.Key;
                var shader=s.sceneLighting?Resources.Load<Shader>(material.GetFloat("_GltfBlend")>0f?"Sets/ImportedBlend":"Sets/ImportedPbr"):pair.Value;
                if(shader==null)throw new InvalidOperationException("缺少演员受光材质着色器。");
                int queue=material.renderQueue;
                material.shader=shader;
                material.renderQueue=queue;
                material.SetFloat("_GltfUnlit",s.sceneLighting?0f:1f);
            }
            lastSceneLighting=s.sceneLighting;
        }
        foreach(var pair in fiberSource){
            ActorFiber edit=null;
            if(s.fibers!=null)foreach(var item in s.fibers)if(item.slot==pair.Key.name){edit=item;break;}
            var strength=edit==null?pair.Value.x:Mathf.Clamp01(edit.strength);
            var radians=edit==null?pair.Value.y:edit.degrees*Mathf.Deg2Rad;
            if(pair.Key.GetFloat("_AnisoStrength")!=strength)pair.Key.SetFloat("_AnisoStrength",strength);
            if(pair.Key.GetFloat("_AnisoRotation")!=radians)pair.Key.SetFloat("_AnisoRotation",radians);
        }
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
    public void Dispose(){foreach(var slot in skinCandidates)profiles.Remove(slot.Key);foreach(var material in owned)UnityEngine.Object.Destroy(material);}
}

