using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Threading;

/* 每份动作只存一项映射与署名。演员动作轨、库与作品包均引用原文件的内容哈希。 */
[Serializable]
public sealed class ProjectMotion
{
    public string asset="",name="",credit="",locomotion="";
    public int locomotionFirstFrame,locomotionLastFrame=-1;
    public List<ActorChannelBinding> joints=new List<ActorChannelBinding>();
}

internal static class MotionBvhMedia
{
    internal sealed class Loaded
    {
        internal string key,name;
        internal byte[] bytes;
        internal BvhClip clip;
    }
    static readonly Dictionary<string,BvhClip> clips=new Dictionary<string,BvhClip>(StringComparer.Ordinal);
    struct Stamp{internal long length,modified;}
    static readonly Dictionary<string,Stamp> verified=new Dictionary<string,Stamp>(StringComparer.OrdinalIgnoreCase);
    static string Cache=>Path.Combine(UnityEngine.Application.persistentDataPath,"动作缓存");
    internal static bool IsReference(string key)
    {
        // 源模型也可以把片段命名为 bvh:招手。只有完整内容哈希才引用工程外部动作。
        if(key==null || key.Length!=68 || !key.StartsWith("bvh:",StringComparison.Ordinal))return false;
        for(int i=4;i<key.Length;i++){
            char c=key[i];
            if(!(c>='0' && c<='9') && !(c>='a' && c<='f'))return false;
        }
        return true;
    }
    internal static ProjectMotion Settings(DirectorProject p,string key)=>p?.importedMotions?.Find(m=>m.asset==key);
    internal static string Relative(string key)
    {
        if(!IsReference(key))
            throw new InvalidDataException("BVH 动作引用需要有效的 SHA-256。");
        return "Motions/"+key.Substring(4)+".bvh";
    }
    static string Cached(string key)=>Path.Combine(Cache,Path.GetFileName(Relative(key)));
    static string Hash(byte[] bytes)
    {
        using(var sha=SHA256.Create())return "bvh:"+BitConverter.ToString(sha.ComputeHash(bytes)).Replace("-","").ToLowerInvariant();
    }
    static byte[] ReadBytes(string path)
    {
        var file=new FileInfo(path);
        if(!file.Exists)throw new FileNotFoundException("缺少动作文件 "+file.Name+"；请连同工程旁的 Motions 目录复制作品。",path);
        if(file.Length>128L*1024*1024)throw new InvalidDataException("单条 BVH 超过 128 MiB，请先按场次拆分。");
        return File.ReadAllBytes(path);
    }
    static BvhClip Decode(byte[] bytes,CancellationToken cancel=default)
    {
        using(var reader=new StreamReader(new MemoryStream(bytes,false),new UTF8Encoding(false,true),true))
            return BvhClip.Parse(reader.ReadToEnd(),cancel);
    }
    internal static Loaded Read(string file,CancellationToken cancel=default)
    {
        if(!string.Equals(Path.GetExtension(file),".bvh",StringComparison.OrdinalIgnoreCase))throw new InvalidDataException("请选择 BVH 动作文件。");
        var bytes=ReadBytes(file);
        cancel.ThrowIfCancellationRequested();
        return new Loaded{key=Hash(bytes),name=Path.GetFileNameWithoutExtension(file),bytes=bytes,clip=Decode(bytes,cancel)};
    }
    static byte[] Checked(string path,string key)
    {
        var bytes=ReadBytes(path);
        if(Hash(bytes)!=key)throw new InvalidDataException("动作文件内容与工程哈希不符："+Path.GetFileName(path));
        return bytes;
    }
    // 首次复制、打开作品时核对原字节。其后自动保存只检查已经写好的同名文件有无变化。
    static bool Known(FileInfo file)=>file.Exists&&verified.TryGetValue(file.FullName,out var stamp)&&
        file.Length==stamp.length&&file.LastWriteTimeUtc.Ticks==stamp.modified;
    static void Remember(string path)
    {
        var file=new FileInfo(path);verified[file.FullName]=new Stamp{length=file.Length,modified=file.LastWriteTimeUtc.Ticks};
    }
    static void Write(string path,string key,byte[] bytes)
    {
        var file=new FileInfo(path);
        if(Known(file))return;
        if(file.Exists){Checked(path,key);Remember(path);return;}
        Directory.CreateDirectory(Path.GetDirectoryName(path));
        string tmp=path+"."+Guid.NewGuid().ToString("N")+".tmp";
        try
        {
            File.WriteAllBytes(tmp,bytes);
            try{File.Move(tmp,path);}catch(IOException)when(File.Exists(path)){Checked(path,key);}
            Remember(path);
        }
        finally{if(File.Exists(tmp))File.Delete(tmp);}
    }
    internal static void Accept(Loaded item)
    {
        Write(Cached(item.key),item.key,item.bytes);
        clips[item.key]=item.clip;
    }
    internal static bool IsLoaded(string key)=>clips.ContainsKey(key);
    internal static BvhClip Get(string key)
    {
        if(!clips.TryGetValue(key,out var clip)){clip=Decode(Checked(Cached(key),key));clips.Add(key,clip);}
        return clip;
    }
    internal static IEnumerable<string> References(DirectorProject p)
    {
        var keys=new HashSet<string>(StringComparer.Ordinal);
        if(p.importedMotions!=null)foreach(var item in p.importedMotions)
        {
            if(item==null||!IsReference(item.asset))throw new InvalidDataException("动作库含无效的 BVH 引用。");
            keys.Add(item.asset);
        }
        foreach(var a in p.actors)foreach(var cue in a.actions)
            if(IsReference(cue.clip))keys.Add(cue.clip);
        if(p.combatCues!=null)foreach(var cue in p.combatCues){
            if(IsReference(cue.sourceClip))keys.Add(cue.sourceClip);
            if(IsReference(cue.reactionClip))keys.Add(cue.reactionClip);
        }
        if(p.bodyTakes!=null)foreach(var take in p.bodyTakes)foreach(var cue in take.actions)
            if(IsReference(cue.clip))keys.Add(cue.clip);
        return keys;
    }
    internal static void Retain(DirectorProject p)
    {
        var used=new HashSet<string>(References(p));
        foreach(string key in clips.Keys.Where(k=>!used.Contains(k)).ToArray())clips.Remove(key);
    }
    internal static void Reopen(DirectorProject p,string file)
    {
        if(p.importedMotions==null)p.importedMotions=new List<ProjectMotion>();
        var folder=Path.GetDirectoryName(Path.GetFullPath(file));
        foreach(string key in References(p))
        {
            string local=Path.Combine(folder,Relative(key)),cache=Cached(key);
            if(!File.Exists(local)){
                var installed=Array.Find(LocomotionLibrary.Installed.motions,clip=>clip.asset==key);
                if(installed!=null)local=Path.Combine(LocomotionLibrary.Folder,installed.file);
            }
            var bytes=Checked(local,key);Remember(local);
            var clip=clips.TryGetValue(key,out var decoded)?decoded:Decode(bytes);
            Write(cache,key,bytes);clips[key]=clip;
            if(Settings(p,key)==null)p.importedMotions.Add(new ProjectMotion{asset=key,name="外部动作 "+key.Substring(4,8)});
        }
    }
    internal static void Save(DirectorProject p,string target,string previous)
    {
        foreach(string key in References(p))
        {
            string name=Relative(key),dest=Path.Combine(Path.GetDirectoryName(Path.GetFullPath(target)),name);
            var file=new FileInfo(dest);
            if(Known(file))continue;
            if(file.Exists){Checked(dest,key);Remember(dest);continue;}
            string source=string.IsNullOrEmpty(previous)?null:Path.Combine(Path.GetDirectoryName(Path.GetFullPath(previous)),name);
            Write(dest,key,Checked(source!=null&&File.Exists(source)?source:Cached(key),key));
        }
    }
}
