using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;

public sealed partial class StagePlayback
{
    internal string[] LipShapeNames(string id)=>actors.TryGetValue(id??"",out var v)?v.MouthNames():Array.Empty<string>();
    internal string LipMapping(string id,CastActor a,string shape)=>actors.TryGetValue(id??"",out var v)?v.MouthMapping(a,shape):"请指定一位已入场的演员";

    internal bool TryGetAppliedMouth(string actorId, out float weight)
    {
        weight = 0f;
        return actors.TryGetValue(actorId, out var actor) && actor.TryGetAppliedMouth(out weight);
    }

    static void ApplyLips(DirectorProject doc,CastActor actor,ActorView view,int frame)
    {
        DialogueCue selected=null;
        foreach(var d in doc.dialogue)
            if(d.actor==actor.id && d.lips!=null && d.lips.enabled && d.lips.segments!=null && d.lips.segments.Count>0 &&
               frame>=d.start && (long)frame<(long)d.start+d.length && (selected==null||d.start>=selected.start))selected=d;
        if(selected==null)return;
        float t=(frame-selected.start)/(float)doc.fps;var s=DialogueLips.At(selected,t);
        if(s!=null && s.weight>0)view.SetMouth(actor,s.shape,s.weight);
    }

    sealed partial class ActorView
    {
        sealed class LipTarget {public string name,norm;public SkinnedMeshRenderer skin;public int index;}
        readonly List<LipTarget> lipTargets=new List<LipTarget>();
        readonly List<(LipTarget target,float weight)> priorLips=new List<(LipTarget,float)>();
        readonly Dictionary<string,List<(LipTarget target,float gain)>> lipAuto=new Dictionary<string,List<(LipTarget,float)>>();
        string[] lipNames;string lipMode;
        readonly Dictionary<string,float> lipBinary=new Dictionary<string,float>();
        static string NormLip(string s)=>new string(s.ToLowerInvariant().Where(char.IsLetterOrDigit).ToArray());
        void CacheMouth()
        {
            if(lipNames!=null)return;
            foreach(var skin in root.GetComponentsInChildren<SkinnedMeshRenderer>(true)){
                if(!skin.enabled||!skin.sharedMesh)continue;var mesh=skin.sharedMesh;
                for(int i=0;i<mesh.blendShapeCount;i++){string name=mesh.GetBlendShapeName(i);lipTargets.Add(new LipTarget{name=name,norm=NormLip(name),skin=skin,index=i});}
            }
            lipNames=lipTargets.Select(t=>t.name).Distinct().OrderBy(v=>v,StringComparer.Ordinal).ToArray();
            foreach(var key in DialogueLips.Shapes)lipAuto[key]=new List<(LipTarget,float)>();
            bool Suffix(LipTarget t,string s)=>t.norm==s||t.norm.EndsWith(s,StringComparison.Ordinal);
            List<LipTarget> Find(params string[] suffix)=>lipTargets.Where(t=>suffix.Any(s=>Suffix(t,s))).ToList();
            List<LipTarget> Vowel(string letter,string modern)=>lipTargets.Where(t=>Suffix(t,"mth"+letter)||Suffix(t,"mouth"+letter)||Suffix(t,"viseme"+letter)||
                t.norm==letter||t.norm==modern||Suffix(t,"vrcv"+modern)).ToList();
            void Add(string shape,List<LipTarget> list,float gain){foreach(var t in list)lipAuto[shape].Add((t,gain));}
            var aa=Vowel("a","aa");var ii=Vowel("i","ih");var uu=Vowel("u","ou");var ee=Vowel("e","ee");var oo=Vowel("o","oh");
            var jaw=Find("jawopen","mouthopen","openmouth","mthopen");
            foreach(var ch in channels.Where(x=>x.channel==3)){
                var t=lipTargets.Find(k=>k.skin==ch.renderer&&k.index==ch.shape);if(t!=null&&!jaw.Contains(t))jaw.Add(t);}
            if(face!=null&&face.sharedMesh.blendShapeCount>3){var t=lipTargets.Find(k=>k.skin==face&&k.index==3);if(t!=null&&!jaw.Contains(t))jaw.Add(t);}
            var funnel=Find("mouthfunnel");var pucker=Find("mouthpucker");var stretch=Find("mouthstretchleft","mouthstretchright");
            var press=Find("mouthpressleft","mouthpressright","mouthclose");
            bool vowels=ii.Count+uu.Count+ee.Count+oo.Count>=2;
            bool arkit=funnel.Count+pucker.Count+stretch.Count>0 && jaw.Count>0;
            if(vowels){
                Add("B",ii,.65f);Add("C",ee,.85f);Add("D",aa,1);Add("E",oo,.85f);Add("F",uu,.9f);Add("G",ii,.30f);Add("H",ee,.48f);
                lipMode="元音形态近似";
            }else if(arkit){
                Add("A",press,.65f);Add("B",stretch,.43f);Add("B",jaw,.12f);Add("C",stretch,.55f);Add("C",jaw,.42f);
                Add("D",jaw,.85f);Add("E",funnel,.74f);Add("E",jaw,.38f);Add("F",pucker,.88f);Add("F",jaw,.19f);
                Add("G",Find("mouthrolllower"),.60f);Add("G",jaw,.16f);Add("H",jaw,.40f);lipMode="ARKit 命名形态组合";
            }else lipMode="单张口代理";
            float[] opening={0,0,.14f,.45f,.85f,.43f,.22f,.16f,.40f};
            for(int i=0;i<DialogueLips.Shapes.Length;i++){var key=DialogueLips.Shapes[i];if(lipAuto[key].Count==0&&opening[i]>0)Add(key,jaw,opening[i]);}
            var preset=sourceModel.GetComponent<ImportedCastInstance>()?.lipPresets;
            if(preset!=null){
                void FromVrm(string shape,string vowel,float amount){
                    if(!preset.vowels.TryGetValue(vowel,out var expression))return;
                    var list=lipAuto[shape];list.Clear();
                    foreach(var v in expression.targets){
                        var target=lipTargets.Find(t=>t.skin==v.skin&&t.index==v.index);
                        if(target!=null){int i=list.FindIndex(binding=>binding.target==target);
                            if(i<0)list.Add((target,v.gain*amount));else list[i]=(target,list[i].gain+v.gain*amount);}
                    }
                    if(expression.binary)lipBinary[shape]=amount;
                }
                FromVrm("B","i",.65f);FromVrm("C","e",.85f);FromVrm("D","a",1);FromVrm("E","o",.85f);
                FromVrm("F","u",.9f);FromVrm("G","i",.30f);FromVrm("H","e",.48f);lipMode="VRM 原始元音绑定";
            }
            if(lipAuto.Values.All(v=>v.Count==0))lipMode="没有自动匹配到嘴部形态";
        }
        public string[] MouthNames(){CacheMouth();return lipNames;}
        public string MouthMapping(CastActor a,string shape){
            CacheMouth();string chosen=ImportedActorSettings.Get(a.lipMap,shape);
            if(!string.IsNullOrEmpty(chosen))return lipNames.Contains(chosen)?"手选 · "+chosen:"手选通道在当前演员上缺失";
            var targets=lipAuto[shape];return lipMode+" · "+(targets.Count==0?"自然闭合":string.Join(" + ",targets.Select(v=>v.target.name).Distinct()));
        }
        internal bool TryGetAppliedMouth(out float weight)
        {
            weight = 0f;
            foreach (var channel in priorLips)
            {
                weight = Mathf.Max(weight, channel.target.skin.GetBlendShapeWeight(channel.target.index));
            }

            return priorLips.Count > 0;
        }

        public void RestoreMouth(){
            for(int i=priorLips.Count-1;i>=0;i--){var old=priorLips[i];old.target.skin.SetBlendShapeWeight(old.target.index,old.weight);}
            priorLips.Clear();
        }
        public void SetMouth(CastActor actor,string shape,float weight)
        {
            CacheMouth();string custom=ImportedActorSettings.Get(actor.lipMap,shape);
            void Layer(LipTarget t,float gain){float previous=t.skin.GetBlendShapeWeight(t.index);priorLips.Add((t,previous));
                t.skin.SetBlendShapeWeight(t.index,Mathf.Lerp(previous,100,Mathf.Clamp01(gain*weight)));}
            if(!string.IsNullOrEmpty(custom)){foreach(var t in lipTargets)if(t.name==custom)Layer(t,1);}
            else if(lipAuto.TryGetValue(shape,out var targets)){
                if(lipBinary.TryGetValue(shape,out float amount))weight=weight*amount>.5f?1/amount:0;
                foreach(var t in targets)Layer(t.target,t.gain);
            }
        }
    }
}
