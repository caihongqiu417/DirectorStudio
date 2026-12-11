using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using UnityEngine;
using CompressionLevel=System.IO.Compression.CompressionLevel;

/* 在新目录收集工程资源。模型贴图在 GLB 内，变换、材质覆盖、口型段和布料缓存都在 project.director。 */
internal static class ProjectPackage
{
    internal const string Document="project.director",Readme="作品说明.txt";
    const string Manifest="package.sha256";
    const long MaxTotal=4L*1024*1024*1024;
    const int MaxEntries=8192;

    internal static IEnumerable<string> Resources(DirectorProject doc)
    {
        if(doc?.props==null||doc.actors==null||doc.shots==null||doc.dialogue==null||doc.stage==null)throw new InvalidDataException("作品包的工程字段不完整。");
        foreach(var key in PropGlb.References(doc))yield return "Models/"+PropGlb.Name(key);
        foreach(var hash in FaceCaptureMedia.References(doc))yield return FaceCaptureMedia.Relative(hash);
        foreach(var key in MotionBvhMedia.References(doc))yield return MotionBvhMedia.Relative(key);
        foreach(var cue in doc.dialogue)if(!string.IsNullOrEmpty(cue.audio))yield return cue.audio;
        if(doc.boards!=null)foreach(var b in doc.boards)yield return b.image;
        foreach(var look in LookReferences.AllLooks(doc))
        {
            if(!string.IsNullOrEmpty(look.reference))yield return look.reference;
            foreach(var key in FilmCube.Keys(look))yield return key;
        }
        foreach(var key in EnvironmentMedia.Keys(doc))yield return key;
    }

    internal static void CheckName(string name)
    {
        if(name==Document||name==Readme||name==Manifest)return;
        if(string.IsNullOrWhiteSpace(name)||name.Contains("\\")||name.Length>220)throw new InvalidDataException("作品包包含无效路径。");
        var parts=name.Split('/');
        if(parts.Length!=2)throw new InvalidDataException("未知的作品包路径："+name);
        string file=parts[1],ext=Path.GetExtension(file).ToLowerInvariant(),stem=Path.GetFileNameWithoutExtension(file);
        if(stem.Length==0||file!=file.Trim()||file.EndsWith(".",StringComparison.Ordinal)||file.Any(c=>c<32||"<>:\"|?*".IndexOf(c)>=0))
            throw new InvalidDataException("无效的作品附件文件名："+name);
        string device=file.Split('.')[0].TrimEnd(' ').ToUpperInvariant();
        if(device=="CON"||device=="PRN"||device=="AUX"||device=="NUL"||device=="CONIN$"||device=="CONOUT$"||
            (device.Length==4&&(device.StartsWith("COM")||device.StartsWith("LPT"))&&"0123456789¹²³".Contains(device[3])))
            throw new InvalidDataException("作品附件含系统保留文件名。");
        bool allowed=false;
        switch(parts[0])
        {
            case "Models": allowed=ext==".glb"&&HashName(stem);break;
            case "FaceCapture": allowed=ext==".csv"&&HashName(stem);break;
            case "Motions": allowed=ext==".bvh"&&HashName(stem);break;
            case "Media": allowed=ext==".wav";break;
            case "LookMedia": allowed=ext==".img"||ext==".png"||ext==".jpg"||ext==".jpeg"||ext==".cube"&&HashName(stem);break;
            case "Environments": allowed=ext==".hdr"&&HashName(stem);break;
            case "Credits": allowed=ext==".txt";break;
        }
        if(!allowed)throw new InvalidDataException("未知的作品附件类型："+name);
    }
    static bool HashName(string name)=>name.Length==64&&name.All(c=>c>='0'&&c<='9'||c>='a'&&c<='f');
    static long Limit(string name)=>name==Document?256L<<20:name==Readme||name==Manifest||name.StartsWith("Credits/",StringComparison.Ordinal)?4L<<20:1L<<30;
    internal static string Stage(DirectorProject doc,string previous)
    {
        string root=Path.Combine(Path.GetTempPath(),"DirectorPack-"+Guid.NewGuid().ToString("N"));
        try
        {
            foreach(string name in Resources(doc)){CheckName(name);if(!IsAsset(name))throw new InvalidDataException("无效的资源引用。");}
            Directory.CreateDirectory(root);
            ProjectFiles.Save(doc,Path.Combine(root,Document),previous);
            ProjectPackageCredits.Write(doc,root);
            return root;
        }
        catch{RemoveOwned(root);throw;}
    }
    internal static void Pack(string root,string dest,CancellationToken cancel)
    {
        string temp=dest+"."+Guid.NewGuid().ToString("N")+".tmp";
        try
        {
            var files=Directory.GetFiles(root,"*",SearchOption.AllDirectories);
            if(files.Length+1>MaxEntries)throw new InvalidDataException("作品附件数量超过 8192。");
            long total=0;
            using(var zip=new ZipArchive(new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None),ZipArchiveMode.Create,false))
            {
                var manifest=new StringBuilder();
                foreach(string file in files)
                {
                    cancel.ThrowIfCancellationRequested();string name=file.Substring(root.Length+1).Replace('\\','/');CheckName(name);
                    using(var input=File.OpenRead(file))
                    {
                        total+=input.Length;
                        if(input.Length>Limit(name)||total>MaxTotal)throw new InvalidDataException("作品包超过可打开的容量。");
                        var entry=zip.CreateEntry(name,CompressionLevel.Fastest);
                        using(var output=entry.Open())manifest.Append(Copy(input,output,input.Length,cancel)).Append("  ").Append(name).Append('\n');
                    }
                }
                var bytes=Encoding.UTF8.GetBytes(manifest.ToString());
                if(bytes.Length>MaxTotal-total)throw new InvalidDataException("作品包容量超出限制。");
                using(var stream=zip.CreateEntry(Manifest,CompressionLevel.Fastest).Open())stream.Write(bytes,0,bytes.Length);
            }
            cancel.ThrowIfCancellationRequested();
            if(File.Exists(dest))File.Replace(temp,dest,null);else File.Move(temp,dest);
        }
        finally{if(File.Exists(temp))File.Delete(temp);RemoveOwned(root);}
    }
    static string Copy(Stream input,Stream output,long expected,CancellationToken cancel)
    {
        var buffer=new byte[65536];long written=0;int n;
        using(var hash=SHA256.Create())
        {
            while((n=input.Read(buffer,0,buffer.Length))!=0)
            {
                cancel.ThrowIfCancellationRequested();written+=n;
                if(written>expected)throw new InvalidDataException("作品内文件长度与目录不符。");
                hash.TransformBlock(buffer,0,n,null,0);output.Write(buffer,0,n);
            }
            if(written!=expected)throw new InvalidDataException("作品包中的文件不完整。");
            hash.TransformFinalBlock(Array.Empty<byte>(),0,0);
            return BitConverter.ToString(hash.Hash).Replace("-","").ToLowerInvariant();
        }
    }
    static bool IsAsset(string name)=>name!=Document&&name!=Readme&&name!=Manifest&&!name.StartsWith("Credits/",StringComparison.Ordinal);
    internal static string Unpack(string source,string folder,CancellationToken cancel)
    {
        string baseName=Path.GetFileNameWithoutExtension(source).Trim().TrimEnd('.');
        if(baseName.Length>40)baseName=baseName.Substring(0,40);
        string root=Path.Combine(Path.GetFullPath(folder),baseName+"-"+Guid.NewGuid().ToString("N"));
        string prefix=root+Path.DirectorySeparatorChar;
        try
        {
            Directory.CreateDirectory(root);
            using(var input=File.OpenRead(source))
            using(var zip=new ZipArchive(input,ZipArchiveMode.Read,false))
            {
                if(zip.Entries.Count>MaxEntries)throw new InvalidDataException("作品包附件过多。");
                long total=0;var names=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                var digests=new Dictionary<string,string>(StringComparer.Ordinal);
                foreach(var entry in zip.Entries)
                {
                    cancel.ThrowIfCancellationRequested();string name=entry.FullName;
                    if((entry.ExternalAttributes&0x400)!=0||((entry.ExternalAttributes>>16)&0xf000)==0xa000)
                        throw new InvalidDataException("作品包不支持链接文件。");
                    if(name.EndsWith("/",StringComparison.Ordinal))
                    {
                        if(entry.Length!=0||!(new[]{"Models/","Motions/","Media/","LookMedia/","Environments/","Credits/"}).Contains(name))
                            throw new InvalidDataException("作品包目录无效："+name);
                        continue;
                    }
                    CheckName(name);
                    if(!names.Add(name))throw new InvalidDataException("作品包内有重名文件："+name);
                    if(entry.Length<0||entry.Length>Limit(name)||entry.Length>MaxTotal-total)throw new InvalidDataException("作品包解压容量超出限制。");
                    total+=entry.Length;
                    string file=Path.GetFullPath(Path.Combine(root,name));
                    if(!file.StartsWith(prefix,StringComparison.OrdinalIgnoreCase))throw new InvalidDataException("作品附件超出解压目录。");
                    Directory.CreateDirectory(Path.GetDirectoryName(file));
                    using(var contents=entry.Open())
                    using(var output=new FileStream(file,FileMode.CreateNew,FileAccess.Write,FileShare.None))digests[name]=Copy(contents,output,entry.Length,cancel);
                }
                if(!names.Contains(Document))throw new InvalidDataException("作品包缺少 project.director。");
                if(digests.Remove(Manifest))
                {
                    foreach(string line in File.ReadLines(Path.Combine(root,Manifest)))
                    {
                        if(line.Length<67||line.Substring(64,2)!="  ")throw new InvalidDataException("作品完整性清单无效。");
                        string name=line.Substring(66);
                        if(!digests.TryGetValue(name,out string actual)||actual!=line.Substring(0,64))throw new InvalidDataException("作品文件校验失败："+name);
                        digests.Remove(name);
                    }
                    if(digests.Count!=0)throw new InvalidDataException("作品完整性清单缺少文件。");
                }
            }
            return Path.Combine(root,Document);
        }
        catch{RemoveOwned(root);throw;}
    }
    internal static DirectorProject OpenLocal(string file)
    {
        string root=Path.GetDirectoryName(file);
        var doc=JsonUtility.FromJson<DirectorProject>(File.ReadAllText(file));
        var refs=new HashSet<string>(StringComparer.Ordinal);
        foreach(string name in Resources(doc))
        {
            CheckName(name);
            if(!IsAsset(name)||!File.Exists(Path.Combine(root,name)))throw new InvalidDataException("作品包缺少引用："+name);
            refs.Add(name);
        }
        foreach(var local in Directory.GetFiles(root,"*",SearchOption.AllDirectories))
        {
            string name=local.Substring(root.Length+1).Replace('\\','/');
            if(IsAsset(name)&&!refs.Contains(name))throw new InvalidDataException("作品包中有工程未引用的素材："+name);
        }
        return ProjectFiles.Read(file);
    }
    internal static void RemoveOwned(string root){if(Directory.Exists(root))Directory.Delete(root,true);}
}
