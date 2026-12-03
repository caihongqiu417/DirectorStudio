using System;
using System.Linq;
using UnityEngine;

public sealed partial class StagePlayback
{
    public string[] SecondaryRoots(string id,bool suggested)
    {
        if(!actors.TryGetValue(id,out var view))return Array.Empty<string>();var rig=view.Secondary;
        return (suggested?rig.suggestions.Keys.AsEnumerable():rig.bones.Keys.AsEnumerable()).OrderBy(x=>x,StringComparer.Ordinal).ToArray();
    }
    public string SuggestedTip(string id,string root)=>actors.TryGetValue(id,out var v)&&v.Secondary.suggestions.TryGetValue(root,out var tip)?tip:"";
    public string[] SecondaryTips(string id,string root)=>actors.TryGetValue(id,out var v)?v.Secondary.Tips(root):Array.Empty<string>();
    public string SecondaryIssue(string id,string chainId)=>actors.TryGetValue(id,out var v)&&v.Secondary.problems.TryGetValue(chainId,out var text)?text:"";
    public bool TryGetSecondaryBone(string id,string path,out Vector3 position){
        position=Vector3.zero;if(!actors.TryGetValue(id,out var v)||!v.Secondary.bones.TryGetValue(path??"",out var t))return false;
        position=t.position;return true;
    }
}

