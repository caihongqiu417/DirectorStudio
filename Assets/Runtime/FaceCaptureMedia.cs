using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEngine;

/* 同一份录制用其原始字节的 SHA-256 保存。演出读工程曲线，重新选区和复核可从附件取回原始 CSV。 */
internal static class FaceCaptureMedia
{
    static readonly Dictionary<string,(long size,long ticks)> verified=new Dictionary<string,(long,long)>(StringComparer.OrdinalIgnoreCase);
    static string Cache(string hash)=>Path.Combine(Application.persistentDataPath,"面捕缓存",hash+".csv");
    internal static string Relative(string hash)
    {
        if(hash==null||hash.Length!=64||hash.Any(c=>!(c>='0'&&c<='9'||c>='a'&&c<='f')))
            throw new InvalidDataException("面捕原件的 SHA-256 无效。");
        return "FaceCapture/"+hash+".csv";
    }
    internal static IEnumerable<string> References(DirectorProject p)
    {
        var seen=new HashSet<string>();
        foreach(var actor in p.actors)if(actor.faceCurves!=null)
            foreach(var curve in actor.faceCurves)foreach(var span in curve.spans)
                if(!string.IsNullOrEmpty(span.sourceHash)&&seen.Add(span.sourceHash))yield return span.sourceHash;
    }
    static byte[] Checked(string path,string hash)
    {
        var f=new FileInfo(path);
        if(!f.Exists)throw new FileNotFoundException("缺少面捕原件，请一起复制工程的 FaceCapture 目录。",path);
        if(f.Length>FaceCaptureCsv.MaxBytes)throw new InvalidDataException("面捕原件超过 128 MiB。");
        var bytes=File.ReadAllBytes(path);
        if(FaceCaptureCsv.Hash(bytes)!=hash)throw new InvalidDataException("面捕原件与工程指纹不符："+f.Name);
        return bytes;
    }
    static void Copy(string target,string hash,Func<byte[]> read)
    {
        var file=new FileInfo(target);
        if(file.Exists)
        {
            if(verified.TryGetValue(file.FullName,out var stamp)&&stamp.size==file.Length&&stamp.ticks==file.LastWriteTimeUtc.Ticks)return;
            Checked(target,hash);
        }
        else
        {
            byte[] bytes=read();Directory.CreateDirectory(file.DirectoryName);
            string tmp=target+"."+Guid.NewGuid().ToString("N")+".tmp";
            try{File.WriteAllBytes(tmp,bytes);try{File.Move(tmp,target);}catch(IOException)when(File.Exists(target)){Checked(target,hash);}}
            finally{if(File.Exists(tmp))File.Delete(tmp);}
            file.Refresh();
        }
        verified[file.FullName]=(file.Length,file.LastWriteTimeUtc.Ticks);
    }
    internal static void Accept(FaceCaptureCsv csv)=>Copy(Cache(csv.SourceHash),csv.SourceHash,()=>csv.bytes);
    internal static void Save(DirectorProject doc,string target,string previous)
    {
        foreach(string hash in References(doc))
        {
            string rel=Relative(hash),dest=Path.Combine(Path.GetDirectoryName(Path.GetFullPath(target)),rel);
            string old=string.IsNullOrEmpty(previous)?null:Path.Combine(Path.GetDirectoryName(Path.GetFullPath(previous)),rel);
            Copy(dest,hash,()=>Checked(old!=null&&File.Exists(old)?old:Cache(hash),hash));
        }
    }
    internal static void Reopen(DirectorProject doc,string path)
    {
        foreach(string hash in References(doc))
        {
            string source=Path.Combine(Path.GetDirectoryName(Path.GetFullPath(path)),Relative(hash));
            var bytes=Checked(source,hash);Copy(Cache(hash),hash,()=>bytes);
        }
    }
}
