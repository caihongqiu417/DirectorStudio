using System;
using System.IO;
using System.Collections.Generic;
using System.Security.Cryptography;
using UnityEngine;

/* 工程只保存 glb:SHA256。Models 中存未经转码的源文件，另存与草稿按内容散列去重。
   编辑时的实例从会话缓存加载，撤销快照和逐帧求值只携带简短引用。 */
public static class PropGlb
{
    struct Stamp {public long size,time;}
    static readonly Dictionary<string,Stamp> checkedFiles=new Dictionary<string,Stamp>(StringComparer.OrdinalIgnoreCase);
    static readonly HashSet<string> decoded=new HashSet<string>();
    static readonly Dictionary<string,ImportedGlb> live=new Dictionary<string,ImportedGlb>();
    static readonly Dictionary<string,PropSocket[]> modelSockets=new Dictionary<string,PropSocket[]>();
    static ImportedGlb prepared;
    static string preparedKey;
    static string Cache => Path.Combine(Application.persistentDataPath,"模型缓存");
    public static bool IsReference(string value) => value!=null && value.StartsWith("glb:",StringComparison.Ordinal);
    internal static string Name(string key)
    {
        int prefix=IsReference(key)?4:ImportedCastGlb.Has(key)?8:0;
        if(prefix==0||key.Length!=prefix+64)throw new InvalidDataException("GLB 资源编号无效。");
        for(int i=prefix;i<key.Length;i++)if(!(key[i]>='a'&&key[i]<='f') && !(key[i]>='0'&&key[i]<='9'))throw new InvalidDataException("GLB 资源编号无效。");
        return key.Substring(prefix)+".glb";
    }
    static string Hash(byte[] bytes){using(var hash=SHA256.Create())return "glb:"+BitConverter.ToString(hash.ComputeHash(bytes)).Replace("-","").ToLowerInvariant();}
    static bool Matches(byte[] data,string key) => Hash(data).Substring(4)+".glb"==Name(key);
    internal static byte[] ActorBytes(string key) => CheckedBytes(Path.Combine(Cache,Name(key)),key);
    static void Remember(string file,string key){var f=new FileInfo(file);checkedFiles[file+key]=new Stamp{size=f.Length,time=f.LastWriteTimeUtc.Ticks};}
    static bool Known(string file,string key)
    {
        var f=new FileInfo(file);return f.Exists && checkedFiles.TryGetValue(file+key,out var s) && s.size==f.Length && s.time==f.LastWriteTimeUtc.Ticks;
    }
    static byte[] CheckedBytes(string file,string key)
    {
        if(!File.Exists(file))throw new FileNotFoundException("缺少工程的 Models/"+Name(key)+"，请连同 Models 文件夹复制作品。",file);
        var bytes=File.ReadAllBytes(file);if(!Matches(bytes,key))throw new InvalidDataException("模型内容与工程编号不符："+Path.GetFileName(file));
        return bytes;
    }
    static void CheckDecode(byte[] bytes,string key)
    {
        if(decoded.Contains(key))return;
        if(ImportedCastGlb.Has(key)){ImportedCastGlb.Validate(bytes);decoded.Add(key);return;}
        // 导入后会立即摆放。保存这一次已解码的网格和贴图，避免首帧再解码一遍。
        var model=ImportedGlb.Read(bytes);
        modelSockets[key]=model.sockets;
        prepared?.Dispose();prepared=model;preparedKey=key;decoded.Add(key);
    }
    internal static IReadOnlyList<PropSocket> Sockets(string key)
    {
        return modelSockets.TryGetValue(key,out var sockets)?sockets:Array.Empty<PropSocket>();
    }
    static void Write(string file,string key,byte[] content)
    {
        if(Known(file,key))return;
        if(File.Exists(file) && Matches(File.ReadAllBytes(file),key)){Remember(file,key);return;}
        Directory.CreateDirectory(Path.GetDirectoryName(file));string tmp=file+"."+Guid.NewGuid().ToString("N")+".tmp";
        try
        {
            File.WriteAllBytes(tmp,content);
            try {if(File.Exists(file))File.Replace(tmp,file,null);else File.Move(tmp,file);}
            catch(IOException) when(File.Exists(file) && Matches(File.ReadAllBytes(file),key))
            {
                // 另一个独立播放器刚刚写完同一 SHA 文件。只有校验字节一致时才能复用它。
            }
            Remember(file,key);
        }
        finally{if(File.Exists(tmp))File.Delete(tmp);}
    }
    public static string Import(string source) => Import(source,false);
    internal static string Import(string source,bool actor)
    {
        if(!string.Equals(Path.GetExtension(source),".glb",StringComparison.OrdinalIgnoreCase))throw new InvalidDataException("请选择 .glb 模型文件。");
        var bytes=File.ReadAllBytes(source);string key=Hash(bytes);if(actor)key="cast"+key;CheckDecode(bytes,key);Write(Path.Combine(Cache,Name(key)),key,bytes);return key;
    }
    internal static IEnumerable<string> References(DirectorProject project)
    {
        var seen=new HashSet<string>();foreach(var prop in project.props)if(prop!=null && IsReference(prop.asset) && seen.Add(prop.asset))yield return prop.asset;
        foreach(var actor in project.actors)if(actor!=null && actor.asset!=null && actor.asset.StartsWith("castglb:",StringComparison.Ordinal) && seen.Add(actor.asset))yield return actor.asset;
        if(project.importedCast!=null)foreach(var item in project.importedCast)if(item!=null && item.asset!=null && item.asset.StartsWith("castglb:",StringComparison.Ordinal) && seen.Add(item.asset))yield return item.asset;
    }
    internal static void CacheProject(DirectorProject doc,string projectFile)
    {
        foreach(string key in References(doc))
        {
            string name=Name(key),file=Path.Combine(Path.GetDirectoryName(Path.GetFullPath(projectFile)),"Models",name),cache=Path.Combine(Cache,name);
            if(Known(file,key)&&Known(cache,key)&&decoded.Contains(key))continue;
            var bytes=CheckedBytes(file,key);CheckDecode(bytes,key);Write(cache,key,bytes);Remember(file,key);
        }
    }
    internal static void CopyForProject(DirectorProject doc,string target,string previous)
    {
        foreach(string key in References(doc))
        {
            string name=Name(key),dest=Path.Combine(Path.GetDirectoryName(Path.GetFullPath(target)),"Models",name);
            if(Known(dest,key))continue;
            string source=Path.Combine(Cache,name);
            if(!File.Exists(source) && !string.IsNullOrEmpty(previous))source=Path.Combine(Path.GetDirectoryName(Path.GetFullPath(previous)),"Models",name);
            Write(dest,key,CheckedBytes(source,key));
        }
    }
    internal static void Place(string key,Transform parent)
    {
        if(!live.TryGetValue(key,out var model))
        {
            if(key==preparedKey){model=prepared;prepared=null;preparedKey=null;}
            else {string file=Path.Combine(Cache,Name(key));model=ImportedGlb.Read(CheckedBytes(file,key));}
            live.Add(key,model);
        }
        model.users++;var binding=parent.gameObject.AddComponent<GlbInstance>();binding.key=key;model.Place(parent);
    }
    internal static void Release(string key)
    {
        if(key==null||!live.TryGetValue(key,out var model))return;
        if(--model.users==0){model.Dispose();live.Remove(key);}
    }
}
