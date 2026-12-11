using System;
using System.IO;
using System.Linq;
using UnityEngine;

// 客户端安装的动捕原件和映射。导演使用后，工程按内容哈希携带同一份动作。
[Serializable]
internal sealed class LocomotionLibrary
{
    [Serializable] internal sealed class Entry {public string file,name,asset,locomotion,credit;}
    public Entry[] motions;
    public ActorChannelBinding[] joints;
    internal static string Folder=>Path.Combine(Application.streamingAssetsPath,"Locomotion");
    static LocomotionLibrary installed;
    internal static LocomotionLibrary Installed=>installed??(installed=JsonUtility.FromJson<LocomotionLibrary>(File.ReadAllText(Path.Combine(Folder,"catalog.json"))));
    internal ProjectMotion DraftMotion(Entry source,ProjectMotion existing)
    {
        var item=existing==null?new ProjectMotion{asset=source.asset,name=source.name}:
            JsonUtility.FromJson<ProjectMotion>(JsonUtility.ToJson(existing));
        if(string.IsNullOrEmpty(item.locomotion))item.locomotion=source.locomotion;
        if(string.IsNullOrWhiteSpace(item.credit))item.credit=source.credit;
        if(item.joints==null || item.joints.Count==0)
            item.joints=joints?.Select(pair=>new ActorChannelBinding{semantic=pair.semantic,source=pair.source}).ToList()
                ??new System.Collections.Generic.List<ActorChannelBinding>();
        return item;
    }
    internal ProjectMotion Register(DirectorProject project,Entry source,string key)
    {
        var item=MotionBvhMedia.Settings(project,key);
        if(item==null){
            item=new ProjectMotion{asset=key,name=source.name};
            project.importedMotions.Add(item);
        }
        item.locomotion=source.locomotion;
        if(string.IsNullOrWhiteSpace(item.credit))item.credit=source.credit;
        if(item.joints==null || item.joints.Count==0)
            item.joints=joints.Select(pair=>new ActorChannelBinding{semantic=pair.semantic,source=pair.source}).ToList();
        return item;
    }
}
