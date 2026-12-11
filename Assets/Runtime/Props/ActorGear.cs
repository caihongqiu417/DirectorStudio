using System;
using System.Collections.Generic;
using System.IO;
using UnityEngine;

/* 装备：兵器和甲饰。一件装备是一个模型加一个挂点，任何演员都能穿。
   目录和模型放在 StreamingAssets/Gear，由 Tools/Fight/gear.py 生成；往目录里加条目就多一件。 */
[Serializable] public sealed class GearItem
{
    public string id="",name="",slot="",side="",file="";
    public float length,tilt,grip;          // 兵器：握点到刃尖的长度、相对前臂上翘的角度、握点沿前臂的偏移
    public bool IsWeapon=>slot=="hand";
}

internal static class GearLibrary
{
    [Serializable] sealed class Catalog {public List<GearItem> items=new List<GearItem>();}
    static List<GearItem> all;
    static readonly Dictionary<string,ImportedGlb> models=new Dictionary<string,ImportedGlb>();
    static readonly Dictionary<Material,Material> nonEmissive=new Dictionary<Material,Material>();

    internal static Material WithoutEmission(Material source)
    {
        if(!source || !source.HasProperty("_Glow"))return source;
        var glow=source.GetColor("_Glow");
        if(glow.r==0f && glow.g==0f && glow.b==0f)return source;
        if(nonEmissive.TryGetValue(source,out var material))return material;
        material=new Material(source){name=source.name+" · 仅受光"};
        material.SetColor("_Glow",Color.black);
        nonEmissive.Add(source,material);
        return material;
    }

    public static string Folder=>Path.Combine(Application.streamingAssetsPath,"Gear");
    public static IReadOnlyList<GearItem> All
    {
        get{
            if(all!=null)return all;
            string file=Path.Combine(Folder,"gear.json");
            all=File.Exists(file)?JsonUtility.FromJson<Catalog>(File.ReadAllText(file)).items:new List<GearItem>();
            return all;
        }
    }
    public static GearItem Find(string id){foreach(var item in All)if(item.id==id)return item;return null;}
    // 模型读一次，之后每位演员共用同一份网格和材质
    public static ImportedGlb Model(GearItem item)
    {
        if(models.TryGetValue(item.id,out var model))return model;
        string file=Path.Combine(Folder,item.file);
        model=File.Exists(file)?ImportedGlb.Read(File.ReadAllBytes(file)):null;
        models.Add(item.id,model);return model;
    }
    // 兵器的指向：沿前臂伸出，再朝上翘一个角度。只用到位置，所以动作素材和成片里算出来是同一个方向。
    public static Vector3 Blade(Vector3 along,float tiltDegrees)
    {
        if(tiltDegrees==0)return along;
        float t=tiltDegrees*Mathf.Deg2Rad;
        Vector3 lift=Vector3.up-along*Vector3.Dot(along,Vector3.up);
        return (along*Mathf.Cos(t)+lift*Mathf.Sin(t)).normalized;
    }
}

/* 一位演员身上的装备。每帧在姿势定下来之后摆一次。 */
internal sealed class ActorGearView
{
    sealed class Piece {public GearItem item;public Transform node;public bool left;}
    readonly List<Piece> pieces=new List<Piece>();
    readonly Transform root;
    readonly ActorMotionRetarget rig;
    string signature="";
    bool emissionMuted;
    public float Size{get;}

    public ActorGearView(Transform actor,ActorMotionRetarget retarget)
    {
        root=actor;rig=retarget;Size=Mathf.Max(.2f,rig.PelvisRestHeight)/.9f;
    }
    public GearItem Weapon(bool left)
    {
        foreach(var p in pieces)if(p.item.IsWeapon && p.left==left)return p.item;
        return null;
    }
    // 返回装备有没有变
    public bool Sync(List<string> wanted,bool muteEmission)
    {
        string next=wanted==null||wanted.Count==0?"":string.Join("|",wanted);
        if(next==signature && emissionMuted==muteEmission)return false;
        bool changed=next!=signature;
        signature=next;emissionMuted=muteEmission;
        foreach(var p in pieces)if(p.node){p.node.gameObject.SetActive(false);UnityEngine.Object.Destroy(p.node.gameObject);}
        pieces.Clear();
        if(wanted!=null)foreach(string id in wanted){
            var item=GearLibrary.Find(id);if(item==null)continue;
            var model=GearLibrary.Model(item);if(model==null)continue;
            bool both=item.side=="both";
            for(int k=0;k<(both?2:1);k++){
                bool left=both?k==1:item.side=="l";
                var node=new GameObject("装备 · "+item.name+(both?(left?" 左":" 右"):"")).transform;
                node.SetParent(root,false);model.Place(node);
                foreach(var t in node.GetComponentsInChildren<Transform>(true))t.gameObject.layer=root.gameObject.layer;
                if(muteEmission)foreach(var r in node.GetComponentsInChildren<MeshRenderer>(true)){
                    var materials=r.sharedMaterials;
                    for(int i=0;i<materials.Length;i++)materials[i]=GearLibrary.WithoutEmission(materials[i]);
                    r.sharedMaterials=materials;
                }
                pieces.Add(new Piece{item=item,node=node,left=left});
            }
        }
        return changed;
    }
    static Quaternion Frame(Vector3 up,Vector3 hint,Vector3 fallback)
    {
        Vector3 forward=hint-up*Vector3.Dot(hint,up);
        if(forward.sqrMagnitude<1e-4f)forward=fallback-up*Vector3.Dot(fallback,up);
        if(forward.sqrMagnitude<1e-6f)forward=Vector3.Cross(up,Vector3.right);
        return Quaternion.LookRotation(forward.normalized,up);
    }
    public void Update()
    {
        if(pieces.Count==0)return;
        float unit=Size/Mathf.Max(1e-4f,root.lossyScale.x);
        foreach(var p in pieces){
            var node=p.node;if(!node)continue;
            int elbow=p.left?7:11,hand=p.left?8:12,upper=p.left?6:10;
            Vector3 at;Quaternion turn;bool shown=true;
            switch(p.item.slot){
                case "hand":
                case "forearm":{
                    var e=rig.Bone(elbow);var h=rig.Bone(hand);
                    if(e==null||h==null){shown=false;at=default;turn=Quaternion.identity;break;}
                    Vector3 along=h.position-e.position;float reach=along.magnitude;
                    along=reach>1e-5f?along/reach:root.forward;
                    if(p.item.slot=="forearm"){at=Vector3.Lerp(e.position,h.position,.52f);turn=Frame(along,Vector3.up,root.forward);}
                    else{
                        Vector3 blade=GearLibrary.Blade(along,p.item.tilt);
                        at=h.position+along*((.07f+p.item.grip)*Size);turn=Frame(blade,Vector3.up,root.forward);
                    }
                    break;}
                case "shoulder":{
                    var arm=rig.Bone(upper);
                    if(arm==null||rig.Bone(2)==null){shown=false;at=default;turn=Quaternion.identity;break;}
                    at=arm.position;turn=Quaternion.Slerp(rig.Canonical(2),rig.Canonical(upper),.4f);
                    break;}
                default:{
                    int role=p.item.slot=="pelvis"?0:p.item.slot=="head"?4:2;
                    var bone=rig.Bone(role);
                    if(bone==null){shown=false;at=default;turn=Quaternion.identity;break;}
                    at=bone.position;turn=rig.Canonical(role);
                    break;}
            }
            if(node.gameObject.activeSelf!=shown)node.gameObject.SetActive(shown);
            if(!shown)continue;
            node.SetPositionAndRotation(at,turn);
            node.localScale=new Vector3(p.left?-unit:unit,unit,unit);
        }
    }
}

public sealed partial class StagePlayback
{
    sealed partial class ActorView
    {
        ActorGearView gearView;
        internal ActorGearView Gear=>gearView??(gearView=retarget==null?null:new ActorGearView(root.transform,retarget));
    }
    // 姿势求值之前：装备变了就重新量招式的够得着的距离
    void SyncGear(DirectorProject project)
    {
        foreach(var actor in project.actors){
            if(!actors.TryGetValue(actor.id,out var view) || view.Gear==null)continue;
            if(view.Gear.Sync(actor.gear,actor.muteGearEmission)){view.ForgetFightClips();fightDirty=true;}
        }
    }
    void PlaceGear(DirectorProject project)
    {
        foreach(var actor in project.actors)if(actors.TryGetValue(actor.id,out var view))view.Gear?.Update();
    }
}
