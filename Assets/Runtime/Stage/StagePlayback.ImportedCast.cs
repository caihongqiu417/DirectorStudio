using System;
using System.Linq;
using UnityEngine;

public sealed partial class StagePlayback
{
    internal string DeclaredCaptureShape(string actorId,string sourceChannel)
    {
        if(!actors.TryGetValue(actorId,out var actor)||actor.externalRig==null)return "";
        var cast=actor.externalRig.captureLids;
        return cast.TryGetValue(sourceChannel,out var shape)?shape:"";
    }
    public string[] PortraitSlots(string id)=>actors.TryGetValue(id,out var v)?v.portrait.sourceSlots:Array.Empty<string>();
    public string[] FiberSlots(string id)=>actors.TryGetValue(id,out var v)?v.portrait.fiberSlots:Array.Empty<string>();
    public Vector2 SourceFiber(string id,string slot)=>actors.TryGetValue(id,out var v)?v.portrait.SourceFiber(slot):Vector2.zero;
    public Texture2D PortraitPreview(string id,string slot)=>actors.TryGetValue(id,out var v)?v.portrait.PreviewFor(slot):null;
    public bool HasEyeOptics(string id)=>actors.TryGetValue(id,out var v)&&v.portrait.HasOptics;
    public string[] SourceBones(string id)=>actors.TryGetValue(id,out var v)&&v.externalRig!=null?v.externalRig.bonePaths:Array.Empty<string>();
    public string[] SourceShapes(string id)=>actors.TryGetValue(id,out var v)&&v.externalRig!=null?v.externalRig.shapeNames:Array.Empty<string>();
    public bool HasMotionDatabase(string id)=>HasTerrainLegs(id);
    public bool SupportsRegion(string id,ActionRegion region)=>actors.TryGetValue(id,out var v)&&v.Supports(region);
    public bool HasUpperBody(string id)=>SupportsRegion(id,ActionRegion.UpperBody);
    public bool HasGaze(string id,out bool eyes){
        eyes=false;if(!actors.TryGetValue(id,out var v))return false;
        eyes=v.HasEyes;return v.head!=null||eyes;
    }
    public string ResolvedJoint(string id,string role){
        if(!actors.TryGetValue(id,out var v)||v.externalRig==null)return "";
        return v.externalRig.PathFor(v.SourceJoint(role));
    }
    public string ResolvedFace(string id,string role){
        if(!actors.TryGetValue(id,out var v)||v.externalRig==null)return "";
        int index=Array.IndexOf(ImportedActorSettings.Faces,role);
        return string.Join(" + ",v.externalRig.shapeRoles.Where(x=>x.Value==index).Select(x=>x.Key));
    }
    public string[] ContactHands(string id)=>actors.TryGetValue(id,out var v)?v.poseRig.arms.Keys.ToArray():Array.Empty<string>();
}

