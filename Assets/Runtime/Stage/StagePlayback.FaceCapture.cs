using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;

public sealed partial class StagePlayback
{
    public FaceCaptureTarget[] FaceCaptureTargets(string actorId)=>actors.TryGetValue(actorId??"",out var view)?view.CaptureTargets():Array.Empty<FaceCaptureTarget>();
    internal string[] FaceCaptureAtomic(string actorId,string id)=>actors.TryGetValue(actorId??"",out var view)?view.CaptureAtomic(id):Array.Empty<string>();
    public string SuggestFaceTarget(string actorId,string source)
    {
        if(!actors.TryGetValue(actorId??"",out var view)||string.IsNullOrEmpty(source))return "";
        return view.SuggestCapture(source,DeclaredCaptureShape(actorId,source));
    }
    public bool PreviewFaceCapture(string actorId,FaceCaptureCsv csv,IList<FaceCaptureBinding> bindings,double sourceSeconds)
    {
        if(!actors.TryGetValue(actorId??"",out var view)||csv==null||bindings==null)return false;
        view.RestoreCapturePreview();bool wrote=false;
        foreach(var binding in bindings)
        {
            int channel=Array.IndexOf(csv.Channels,binding?.source);
            if(channel>=0)wrote|=view.WriteCapture(binding.target,csv.Sample(channel,sourceSeconds),true);
        }
        return wrote;
    }

    sealed partial class ActorView
    {
        sealed class CaptureGroup
        {
            public FaceCaptureTarget target;
            public string owner;
            public List<FaceChannel> channels=new List<FaceChannel>();
            public string[] members;
        }
        Dictionary<string,CaptureGroup> captureGroups;
        FaceCaptureTarget[] captureChoices;
        readonly List<(FaceChannel ch,float saved)> capturePrior=new List<(FaceChannel,float)>();
        readonly List<(FaceChannel ch,float saved)> previewPrior=new List<(FaceChannel,float)>();
        public void RestoreCapturePreview()=>RestoreWeights(previewPrior);
        public void RestoreCapture()=>RestoreWeights(capturePrior);
        static void RestoreWeights(List<(FaceChannel ch,float saved)> list)
        {
            for(int i=list.Count-1;i>=0;i--){var pair=list[i];pair.ch.renderer.SetBlendShapeWeight(pair.ch.shape,pair.saved);}
            list.Clear();
        }
        public FaceCaptureTarget[] CaptureTargets()
        {
            if(captureChoices!=null)return captureChoices;
            captureGroups=new Dictionary<string,CaptureGroup>(StringComparer.Ordinal);
            var sourceNodes=new Dictionary<Renderer,ActorMeshPart>();
            foreach(var part in parts)foreach(var renderer in part.renderers)sourceNodes[renderer]=part;
            foreach(var skin in root.GetComponentsInChildren<SkinnedMeshRenderer>(true))
            {
                var mesh=skin.sharedMesh;if(!mesh||mesh.blendShapeCount==0)continue;
                string owner,label;
                if(sourceNodes.TryGetValue(skin,out var part)){owner="node/"+part.node;label=part.label+" ["+part.node+"]";}
                else
                {
                    string path=ImportedActorRig.PathOf(root.transform,skin.transform);
                    int slot=Array.IndexOf(skin.GetComponents<SkinnedMeshRenderer>(),skin);
                    owner="mesh/"+Uri.EscapeDataString(path)+"/"+slot;label=path;
                }
                for(int i=0;i<mesh.blendShapeCount;i++)
                {
                    string shape=mesh.GetBlendShapeName(i);
                    string id=asset.actorKey+"/"+owner+"/"+Uri.EscapeDataString(shape);
                    if(!captureGroups.TryGetValue(id,out var group))
                    {
                        group=new CaptureGroup{target=new FaceCaptureTarget{id=id,name=shape,label=shape+" · "+label},owner=label,members=new[]{id}};
                        captureGroups.Add(id,group);
                    }
                    group.channels.Add(new FaceChannel{renderer=skin,shape=i});
                }
            }
            // glTF 同一节点按材质拆开的睫毛、眼皮等共同写入。多个独立同名节点另供整组选用。
            foreach(var nodes in captureGroups.Values.ToArray().GroupBy(g=>g.target.name,StringComparer.Ordinal))
            {
                var items=nodes.ToArray();
                if(items.Length==1)continue;
                string id=asset.actorKey+"/all/"+Uri.EscapeDataString(nodes.Key);
                var group=new CaptureGroup{target=new FaceCaptureTarget{id=id,name=nodes.Key,label=nodes.Key+" · 全部 "+items.Length+" 个节点"},
                    members=items.Select(g=>g.target.id).ToArray()};
                foreach(var item in items)group.channels.AddRange(item.channels);
                captureGroups.Add(id,group);
            }
            captureChoices=captureGroups.Values.OrderBy(g=>g.target.name,StringComparer.OrdinalIgnoreCase).ThenByDescending(g=>g.members.Length)
                .ThenBy(g=>g.target.label,StringComparer.Ordinal).Select(g=>g.target).ToArray();
            return captureChoices;
        }
        public string[] CaptureAtomic(string id)
        {
            CaptureTargets();return captureGroups.TryGetValue(id??"",out var g)?g.members:Array.Empty<string>();
        }
        static string CaptureName(string name)
        {
            int split=Math.Max(name.LastIndexOf(':'),Math.Max(name.LastIndexOf('|'),name.LastIndexOf('.')));
            if(split>=0)name=name.Substring(split+1);
            return new string(name.Where(char.IsLetterOrDigit).Select(char.ToLowerInvariant).ToArray());
        }
        public string SuggestCapture(string source,string declared)
        {
            CaptureTargets();
            CaptureGroup Find(Func<string,bool> match)
            {
                var same=captureGroups.Values.Where(g=>match(g.target.name)).GroupBy(g=>g.target.name,StringComparer.Ordinal).ToArray();
                if(same.Length!=1)return null;
                return same[0].OrderByDescending(g=>g.members.Length).First();
            }
            if(!string.IsNullOrEmpty(declared)){var vrm=Find(n=>n==declared);if(vrm!=null)return vrm.target.id;}
            string key=CaptureName(source);
            var exact=Find(n=>CaptureName(n)==key);if(exact!=null)return exact.target.id;
            // VRoid 对左、右单眼使用两条独立形态。全脸闭眼不能替代一侧。
            string alias=key=="eyeblinkleft"?"fcleyeclosel":key=="eyeblinkright"?"fcleyecloser":"";
            return alias.Length==0?"":Find(n=>CaptureName(n)==alias)?.target.id??"";
        }
        public bool WriteCapture(string target,float value,bool preview)
        {
            CaptureTargets();if(!captureGroups.TryGetValue(target??"",out var group))return false;
            var prior=preview?previewPrior:capturePrior;
            foreach(var ch in group.channels)
            {
                prior.Add((ch,ch.renderer.GetBlendShapeWeight(ch.shape)));
                ch.renderer.SetBlendShapeWeight(ch.shape,100*Mathf.Clamp01(value));
            }
            return true;
        }
        public void ApplyCapture(List<FaceCaptureCurve> curves,int frame)
        {
            if(curves==null)return;
            foreach(var curve in curves)if(curve.TryEvaluate(frame,out float value))WriteCapture(curve.target,value,false);
        }
    }
}
