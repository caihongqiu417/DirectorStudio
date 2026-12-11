using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using UnityEngine;

internal static class EnvironmentMedia
{
    static string Cache=>Path.Combine(Application.persistentDataPath,"全景光照");
    internal static string Cached(string uri)
    {
        var name=Path.GetFileName(uri);
        if(uri!="Environments/"+name||name.Length!=68||!name.EndsWith(".hdr",StringComparison.Ordinal)||
           name.Take(64).Any(c=>!(c>='0'&&c<='9')&&!(c>='a'&&c<='f')))throw new InvalidDataException("工程中的环境图引用无效。");
        return Path.Combine(Cache,name);
    }
    internal static string Import(string file)
    {
        using(var hash=SHA256.Create())using(var stream=File.OpenRead(file)){
            string uri="Environments/"+BitConverter.ToString(hash.ComputeHash(stream)).Replace("-","").ToLowerInvariant()+".hdr";
            Copy(file,Cached(uri));return uri;
        }
    }
    static void Copy(string file,string target)
    {
        if(File.Exists(target))return;
        Directory.CreateDirectory(Path.GetDirectoryName(target));
        string tmp=target+"."+Guid.NewGuid().ToString("N")+".tmp";
        try{File.Copy(file,tmp);try{File.Move(tmp,target);}catch(IOException)when(File.Exists(target)){}}
        finally{if(File.Exists(tmp))File.Delete(tmp);}
    }
    internal static IEnumerable<string> Keys(DirectorProject doc)
    {
        var list=new HashSet<string>();
        if(!string.IsNullOrEmpty(doc.stage.environment))list.Add(doc.stage.environment);
        if(doc.stageCues!=null)foreach(var cue in doc.stageCues)if(!string.IsNullOrEmpty(cue.settings.environment))list.Add(cue.settings.environment);
        return list;
    }
    internal static void Reopen(DirectorProject doc,string project)
    {
        foreach(string uri in Keys(doc)){
            string cached=Cached(uri),source=Path.Combine(Path.GetDirectoryName(project),uri);
            if(File.Exists(source)){
                if(Import(source)!=uri)throw new InvalidDataException("工程旁环境图的内容与引用不符。");
            }else if(!File.Exists(cached))throw new FileNotFoundException("缺少环境图，请复制工程旁的 Environments 文件夹。",uri);
        }
    }
    internal static void Save(DirectorProject doc,string project)
    {
        foreach(string uri in Keys(doc))Copy(Cached(uri),Path.Combine(Path.GetDirectoryName(Path.GetFullPath(project)),uri));
    }
}

public sealed partial class SetDesigner
{
    Texture2D customEnvironment;
    string customEnvironmentKey;
    internal Texture2D LoadEnvironment(string uri)
    {
        if(uri==customEnvironmentKey&&customEnvironment!=null)return customEnvironment;
        var next=RadianceMap.Load(EnvironmentMedia.Cached(uri));
        if(customEnvironment!=null)Free(customEnvironment);
        customEnvironment=next;customEnvironmentKey=uri;
        return next;
    }
}

public sealed partial class DirectorApp
{
    public void UseStudioEnvironment(StageSettings stage)
    {
        Run(()=>SetEnvironment(stage,Path.Combine(Application.streamingAssetsPath,"Studio","Softboxes.hdr"),"条型柔光箱"));
    }
    void SetEnvironment(StageSettings stage,string file,string label)
    {
        string uri=EnvironmentMedia.Import(file);
        scenery.LoadEnvironment(uri);
        Edit("导入环境光照",()=>{stage.environment=uri;stage.environmentName=label;});
    }
    public void ChooseEnvironment(StageSettings stage)
    {
        if(Tracing||Exporting||picker.Open)return;
        var doc=Project;
        Run(()=>picker.Choose("选择环境全景","Radiance HDR 全景","hdr",false,WorkingDirectory(),"",file=>{
            if(Project!=doc)return;
            SetEnvironment(stage,file,Path.GetFileName(file));
        }));
    }
}
