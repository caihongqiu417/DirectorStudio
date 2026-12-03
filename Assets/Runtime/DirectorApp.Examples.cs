using System;
using System.IO;
using UnityEngine;

public sealed partial class DirectorApp
{
    public void OpenExample(string file)
    {
        if(Exporting)return;
        Run(()=>{
            string path=Path.Combine(Application.streamingAssetsPath,"Examples",file+".director");
            var project=ProjectFiles.Read(path);
            LookReferences.CacheProject(project,path);
            foreach(var cue in project.dialogue)
                if(!string.IsNullOrEmpty(cue.audio))ProjectFiles.ImportWav(ProjectFiles.ResolveMedia(cue.audio,path));
            ArchiveIfDirty();
            SetProject(project,null);
            MarkDirty();
            Status="已从示例创建作品　"+project.title;
        });
    }
}