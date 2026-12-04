using System;
using System.Collections.Generic;
using System.Text;
using UnityEngine;

/* VRM 0 指向 glTF mesh，VRM 1 指向 node。先按原始索引找到本实例实际蒙皮
   与形态键，再把百分制或归一权重交给对白轨。 */
internal sealed class VrmMouthPresets
{
    [Serializable] sealed class Document {public Extensions extensions;public Node[] nodes;}
    [Serializable] sealed class Extensions {public Old VRM;public Modern VRMC_vrm;}
    [Serializable] sealed class Node {public int mesh;}
    [Serializable] sealed class Old {public VrmEyeLook.Legacy firstPerson;public Master blendShapeMaster;public VrmFingerBones.Old humanoid;}
    [Serializable] sealed class Master {public Expr[] blendShapeGroups;}
    [Serializable] sealed class Modern {public VrmEyeLook.Modern lookAt;public Groups expressions;public VrmFingerBones.Modern humanoid;}
    [Serializable] sealed class Groups {public Preset preset;}
    [Serializable] sealed class Preset {public Expr aa,ih,ou,ee,oh,blinkLeft,blinkRight;}
    [Serializable] sealed class Expr {public string presetName;public bool isBinary;public Bind[] binds,morphTargetBinds;}
    [Serializable] sealed class Bind {public int mesh,node,index;public float weight;}
    internal sealed class Expression {
        internal bool binary;
        internal readonly List<(SkinnedMeshRenderer skin,int index,float gain)> targets=new List<(SkinnedMeshRenderer,int,float)>();
    }
    internal readonly Dictionary<string,Expression> vowels=new Dictionary<string,Expression>();
    internal static VrmMouthPresets Read(byte[] bytes,ImportedCastInstance cast)
    {
        int length=BitConverter.ToInt32(bytes,12);bool vrm=false;
        for(int i=20;i+4<20+length;i++)if(bytes[i]=='"'&&bytes[i+1]=='V'&&bytes[i+2]=='R'&&bytes[i+3]=='M'){vrm=true;break;}
        if(!vrm)return null;
        var doc=JsonUtility.FromJson<Document>(Encoding.UTF8.GetString(bytes,20,length));var result=new VrmMouthPresets();
        cast.eyeLook=VrmEyeLook.FromSource(doc?.extensions?.VRM?.firstPerson,doc?.extensions?.VRMC_vrm?.lookAt);
        cast.humanDigits=VrmFingerBones.Read(doc?.extensions?.VRM?.humanoid,doc?.extensions?.VRMC_vrm?.humanoid,cast.nodes);
        void Add(string key,Expr expr,bool modern){
            if(expr==null)return;var dest=new Expression{binary=expr.isBinary};var binds=modern?expr.morphTargetBinds:expr.binds;
            if(binds==null)return;
            void NodeTarget(int node,Bind b){
                if(node<0||node>=cast.partsByNode.Length||cast.partsByNode[node]==null)return;
                foreach(var skin in cast.partsByNode[node])if(skin&&b.index>=0&&b.index<skin.sharedMesh.blendShapeCount)
                    dest.targets.Add((skin,b.index,Mathf.Clamp01(b.weight*(modern?1:.01f))));
            }
            foreach(var b in binds){
                if(b==null)continue;
                if(modern)NodeTarget(b.node,b);
                else if(doc.nodes!=null)for(int n=0;n<doc.nodes.Length;n++)if(doc.nodes[n]!=null&&doc.nodes[n].mesh==b.mesh)NodeTarget(n,b);
            }
            if(dest.targets.Count==0)return;
            if(key=="EyeBlinkLeft"||key=="EyeBlinkRight"){
                // 一条原始形态按同名驱动所有子网格。只在它完全等价于作者的单眼绑定时推荐它。
                // 复合、开关式或不同幅度的预设交由导演挑选，不把其中一个分量当作完整眨眼。
                if(dest.binary)return;
                var first=dest.targets[0];
                string shape=first.skin.sharedMesh.GetBlendShapeName(first.index);
                foreach(var target in dest.targets)
                    if(!Mathf.Approximately(target.gain,1)||target.skin.sharedMesh.GetBlendShapeName(target.index)!=shape)return;
                foreach(var parts in cast.partsByNode)if(parts!=null)foreach(var skin in parts){
                    int index=skin.sharedMesh.GetBlendShapeIndex(shape);
                    if(index>=0&&!dest.targets.Exists(t=>t.skin==skin&&t.index==index))return;
                }
                cast.captureLids[key]=shape;
            }else result.vowels[key]=dest;
        }
        var old=doc?.extensions?.VRM?.blendShapeMaster?.blendShapeGroups;
        if(old!=null)foreach(var g in old)if(g!=null&&g.presetName!=null){
            var key=g.presetName.ToLowerInvariant();
            if(key=="blink_l")Add("EyeBlinkLeft",g,false);
            else if(key=="blink_r")Add("EyeBlinkRight",g,false);
            else if(key.Length==1&&"aiueo".Contains(key))Add(key,g,false);}
        var current=doc?.extensions?.VRMC_vrm?.expressions?.preset;
        if(current!=null){
            Add("a",current.aa,true);Add("i",current.ih,true);Add("u",current.ou,true);Add("e",current.ee,true);Add("o",current.oh,true);
            Add("EyeBlinkLeft",current.blinkLeft,true);Add("EyeBlinkRight",current.blinkRight,true);
        }
        return result.vowels.Count>0?result:null;
    }
}
