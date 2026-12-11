using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using UnityEngine;

/* .filmlook 是独立可传递的 JSON。v1 带参考图，v2 另带每份 .cube 的压缩原文件。 */
internal static class FilmLookFile
{
    [Serializable] sealed class Table{public string key, gzip;}
    [Serializable] sealed class Package
    {
        public int version=1;
        public FilmLook look;
        public string referenceImage="";
        public List<Table> cubes=new List<Table>();
    }
    const int MaxPackageBytes=160*1024*1024;
    internal static void Save(string file,FilmLook look,string projectPath)
    {
        var p=new Package{look=look};
        if(!string.IsNullOrEmpty(look.reference))p.referenceImage=Convert.ToBase64String(File.ReadAllBytes(LookReferences.Resolve(look.reference,projectPath)));
        foreach(string key in FilmCube.Keys(look).Distinct()){
            byte[] data=FilmCube.ReadFile(FilmCube.Resolve(key,projectPath));
            using(var stream=new MemoryStream()){
                using(var zip=new GZipStream(stream,CompressionMode.Compress,true))zip.Write(data,0,data.Length);
                p.cubes.Add(new Table{key=key,gzip=Convert.ToBase64String(stream.ToArray())});
            }
        }
        if(p.cubes.Count>0)p.version=2;
        string temp=file+"."+Guid.NewGuid().ToString("N")+".tmp";
        try{
            File.WriteAllText(temp,JsonUtility.ToJson(p));
            if(new FileInfo(temp).Length>MaxPackageBytes)throw new InvalidDataException("风格包超过 160 MB。");
            if(File.Exists(file))File.Replace(temp,file,null);else File.Move(temp,file);
        }finally{if(File.Exists(temp))File.Delete(temp);}
    }
    internal static FilmLook Read(string file)
    {
        if(new FileInfo(file).Length>MaxPackageBytes)throw new InvalidDataException("风格包超过 160 MB。");
        var p=JsonUtility.FromJson<Package>(File.ReadAllText(file));
        if(p==null||(p.version!=1&&p.version!=2)||p.look==null||p.look.nodes==null||p.look.nodes.Count>16)
            throw new InvalidDataException("此风格包的版本或节点数据无效。");
        foreach(var n in p.look.nodes)
            if(n==null||Array.IndexOf(FilmLook.Kinds,n.kind)<0||n.kind=="Cube"&&string.IsNullOrEmpty(n.cube))throw new InvalidDataException("风格包中有无效的节点或缺少 LUT 引用。");
        var missing=new HashSet<string>(FilmCube.Keys(p.look));
        if(p.cubes!=null)foreach(var t in p.cubes){
            if(p.version!=2||t==null||!missing.Remove(t.key))throw new InvalidDataException("风格包有多余或重复的 LUT。");
            using(var source=new MemoryStream(Convert.FromBase64String(t.gzip)))
            using(var zip=new GZipStream(source,CompressionMode.Decompress))
            using(var raw=new MemoryStream()){
                var block=new byte[65536];int n;
                while((n=zip.Read(block,0,block.Length))>0){
                    if(raw.Length+n>FilmCube.MaximumBytes)throw new InvalidDataException("风格包中的 .cube 超过 32 MB。");
                    raw.Write(block,0,n);
                }
                FilmCube.Store(raw.ToArray(),t.key);
            }
        }
        if(missing.Count!=0)throw new InvalidDataException("风格包缺少所引用的 LUT。");
        p.look.reference=string.IsNullOrEmpty(p.referenceImage)?"":LookReferences.Add(Convert.FromBase64String(p.referenceImage));
        return p.look;
    }
}
