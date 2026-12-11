using System;
using System.IO;
using System.Linq;
using UnityEngine;

/* 安装在客户端 Casting 目录的演员按模型和同名骨骼映射成对提供。选中后随导演工程保存。 */
internal sealed class FilmCastPreset
{
    internal string name,modelPath;
    string settingsJson;
    internal string Asset {get;private set;}

    internal static FilmCastPreset[] Installed()
    {
        string folder=Path.Combine(Application.streamingAssetsPath,"Casting");
        if(!Directory.Exists(folder))return Array.Empty<FilmCastPreset>();
        var entries=new System.Collections.Generic.List<FilmCastPreset>();
        foreach(string path in Directory.GetDirectories(folder).OrderBy(p=>p,StringComparer.Ordinal)){
            string name=Path.GetFileName(path),model=Path.Combine(path,name+".glb"),file=Path.Combine(path,name+".json");
            if(!File.Exists(model)||!File.Exists(file))continue;
            string json=File.ReadAllText(file);
            var settings=JsonUtility.FromJson<ImportedActorSettings>(json);
            entries.Add(new FilmCastPreset{name=name,modelPath=model,settingsJson=json,Asset=settings.asset});
        }
        return entries.ToArray();
    }

    internal ImportedActorSettings Load()
    {
        var settings=JsonUtility.FromJson<ImportedActorSettings>(settingsJson);
        settings.asset=ImportedCastGlb.Import(modelPath);
        return settings;
    }

    internal static void Register(DirectorProject project,ImportedActorSettings settings)
    {
        if(settings==null)return;
        if(project.importedCast==null)project.importedCast=new System.Collections.Generic.List<ImportedActorSettings>();
        if(!project.importedCast.Any(s=>s.asset==settings.asset))project.importedCast.Add(settings);
    }

    // 安装示例可按片库名选角。保存作者的工程时已经换成素材哈希，Models 随工程分发。
    internal static void BindTemplate(DirectorProject project)
    {
        const string prefix="casting:";
        FilmCastPreset[] catalog=null;
        foreach(var actor in project.actors){
            if(actor.asset==null || !actor.asset.StartsWith(prefix,StringComparison.Ordinal))continue;
            string name=actor.asset.Substring(prefix.Length);
            if(catalog==null)catalog=Installed();
            var preset=Array.Find(catalog,x=>x.name==name);
            if(preset==null)throw new InvalidDataException("此工程需要安装片库演员 "+name);
            var config=preset.Load();actor.asset=config.asset;
            Register(project,config);
        }
    }
}
