using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;

[Serializable]
public sealed class ActorChannelBinding
{
    public string semantic="",source="";
}

[Serializable]
public sealed class SourceShapeWeight
{
    public string name="";
    public float weight;
}

/* 工程保存导演给原素材的解释。源文件由内容哈希引用，同一素材的演员共用映射。 */
[Serializable]
public sealed class ImportedActorSettings
{
    public string asset="",name="",sourceName="",idle="",walk="",run="",credit="";
    public float yaw,scale=1;
    public List<ActorChannelBinding> joints=new List<ActorChannelBinding>();
    public List<ActorChannelBinding> faces=new List<ActorChannelBinding>();
    public const string Disabled="(none)";
    public static readonly string[] Joints={"Pelvis","Spine","Chest","Neck","Head","LeftEye","RightEye",
        "LeftShoulder","LeftUpperArm","LeftForearm","LeftHand","RightShoulder","RightUpperArm","RightForearm","RightHand",
        "LeftThigh","LeftShin","LeftFoot","RightThigh","RightShin","RightFoot"};
    public static readonly string[] Faces={"smile","brow","blink","mouth"};
    public static float ScaleToHeight(float current,float observedMetres,float targetMetres)
        =>(current>0?current:1)*targetMetres/observedMetres;

    public static string Get(List<ActorChannelBinding> list,string semantic)
        =>list?.Find(x=>x.semantic==semantic)?.source??"";
    public static void Set(List<ActorChannelBinding> list,string semantic,string source)
    {
        list.RemoveAll(x=>x.semantic==semantic);
        if(!string.IsNullOrEmpty(source))list.Add(new ActorChannelBinding{semantic=semantic,source=source});
    }
}

/* 路径从导入模型根开始，同名同级节点增加兄弟序号。人工映射优先于常见的骨名。 */
internal sealed class ImportedActorRig
{
    readonly Dictionary<string,Transform> paths=new Dictionary<string,Transform>();
    readonly Dictionary<string,string> guesses=new Dictionary<string,string>();
    readonly Dictionary<string,Transform> vrmBones;
    readonly ImportedActorSettings settings;
    internal readonly Dictionary<string,string> captureLids;
    internal readonly string[] bonePaths,shapeNames,clips;
    internal readonly List<string> faceControls=new List<string>();
    internal readonly Dictionary<string,int> shapeRoles=new Dictionary<string,int>();
    internal ImportedActorRig(ImportedCastInstance item,ImportedActorSettings config)
    {
        settings=config;shapeNames=item.BlendShapeNames;clips=Array.ConvertAll(item.Clips,x=>x.name);
        vrmBones=item.humanDigits;captureLids=item.captureLids;
        // VRM 用节点序号声明人体关节。某些父关节本身没有蒙皮权重，仍能驱动子关节。
        IEnumerable<Transform> bones=item.Bones;
        if(vrmBones!=null)bones=bones.Concat(vrmBones.Values).Distinct();
        foreach(var bone in bones){
            string path=PathOf(item.Root.transform,bone);paths[path]=bone;
            string name=Normalize(bone.name);
            if(!guesses.ContainsKey(name))guesses.Add(name,path);else guesses[name]=null;
        }
        bonePaths=paths.Keys.OrderBy(x=>x,StringComparer.Ordinal).ToArray();
        // 先保留手选的源通道，再为未指定的语义匹配名称，自动识别不会抢走人工绑定。
        for(int c=0;c<ImportedActorSettings.Faces.Length;c++){
            string selected=ImportedActorSettings.Get(config.faces,ImportedActorSettings.Faces[c]);
            if(Array.IndexOf(shapeNames,selected)>=0)shapeRoles[selected]=c;
        }
        for(int c=0;c<ImportedActorSettings.Faces.Length;c++){
            string id=ImportedActorSettings.Faces[c];
            if(ImportedActorSettings.Get(config.faces,id)=="")
                foreach(var shape in shapeNames)if(!shapeRoles.ContainsKey(shape)&&AutoFace(c,Normalize(shape)))shapeRoles.Add(shape,c);
            if(shapeRoles.ContainsValue(c))faceControls.Add(id);
        }
    }
    internal static string PathOf(Transform root,Transform node){
        var path=new List<string>();
        while(node!=null && node!=root){
            string part=node.name;
            if(node.parent!=null){
                int count=0;foreach(Transform sibling in node.parent)if(sibling.name==node.name)count++;
                if(count>1)part+="["+node.GetSiblingIndex()+"]";
            }
            path.Add(part);node=node.parent;
        }
        path.Reverse();return string.Join("/",path);
    }
    static string Normalize(string value){
        int colon=value.LastIndexOf(':');if(colon>=0)value=value.Substring(colon+1);
        string s=new string(value.ToLowerInvariant().Where(char.IsLetterOrDigit).ToArray());
        return s.StartsWith("mixamorig",StringComparison.Ordinal)?s.Substring(9):s;
    }
    static bool AutoFace(int c,string s){
        // 覆盖 VRoid / VRM / ARKit / 常见命名的形态键；认不出就留空，绝不乱配。
        switch(c){
            case 0:return s.Contains("mouthsmile")||s=="smile"||s.EndsWith("mthjoy")||s.Contains("grin")||s.EndsWith("happy");
            case 1:return s.Contains("browinnerup")||s.Contains("browraise")||s.Contains("browouterup")||
                s.EndsWith("brwsurprised")||s.EndsWith("brwup")||s.EndsWith("browup");
            case 2:return s.Contains("eyeblink")||s.StartsWith("blink")||s.EndsWith("eyeclose")||s.EndsWith("eyeshut");
            default:return s.Contains("jawopen")||s.Contains("mouthopen")||s.EndsWith("mtha")||s.EndsWith("moutha");
        }
    }
    public Transform Resolve(string role,params string[] aliases)
    {
        string requested=ImportedActorSettings.Get(settings.joints,role);
        if(!string.IsNullOrEmpty(requested))return paths.TryGetValue(requested,out var explicitBone)?explicitBone:null;
        // 手工绑定优先；缺少作者声明的节点时，再按常见节点名查找。
        string vrmRole=role=="Pelvis"?"hips":role.Replace("Forearm","LowerArm").Replace("Thigh","UpperLeg").Replace("Shin","LowerLeg");
        var declared=VrmBone(vrmRole);
        if(declared!=null)return declared;
        var candidates=new List<string>{role};candidates.AddRange(aliases);
        if(role=="Pelvis")candidates.Add("hips");
        if(role=="Chest")candidates.Add("Spine1");
        if(role=="LeftEye"||role=="RightEye")candidates.Add(role=="LeftEye"?"J_Adj_L_FaceEye":"J_Adj_R_FaceEye");
        foreach(var side in new[]{"Left","Right"})if(role.StartsWith(side,StringComparison.Ordinal)){
            switch(role.Substring(side.Length)){
                case "UpperArm":candidates.Add(side+"Arm");break;
                case "Forearm":candidates.Add(side+"LowerArm");break;
                case "Thigh":candidates.Add(side+"UpLeg");break;
                case "Shin":candidates.Add(side+"Leg");break;
            }
        }
        foreach(var alias in candidates){
            if(alias=="root")continue;
            if(guesses.TryGetValue(Normalize(alias),out var path) && path!=null)return paths[path];
        }
        return null;
    }
    public string PathFor(Transform t)=>t==null?"":paths.FirstOrDefault(p=>p.Value==t).Key??"";
    internal Transform VrmBone(string role)=>vrmBones!=null && vrmBones.TryGetValue(role,out var bone)?bone:null;
    public string Fallback(float speed){
        string selected=speed>2.3f?settings.run:speed>.04f?settings.walk:settings.idle;
        string[] tokens=speed>2.3f?new[]{"run","running"}:speed>.04f?new[]{"walk","walking"}:new[]{"idle","stand"};
        if(selected==ImportedActorSettings.Disabled)return null;
        if(!string.IsNullOrEmpty(selected))return selected;
        foreach(string clip in clips)if(tokens.Any(x=>Normalize(clip).StartsWith(x,StringComparison.Ordinal)))return clip;
        return null;
    }
}

