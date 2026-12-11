using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using UnityEngine;

internal static class LookReferences
{
    static string Cache => Path.Combine(Application.persistentDataPath,"风格参考");
    internal static string Add(byte[] bytes)
    {
        if(bytes.Length>32*1024*1024)throw new InvalidDataException("请选择小于 32 MB 的参考图。");
        var tex=new Texture2D(2,2,TextureFormat.RGB24,false);
        try {if(!tex.LoadImage(bytes))throw new InvalidDataException("无法读取参考图像。");}
        finally {UnityEngine.Object.Destroy(tex);}
        Directory.CreateDirectory(Cache);
        using(var hash=SHA256.Create())
        {
            string key=BitConverter.ToString(hash.ComputeHash(bytes)).Replace("-","").ToLowerInvariant()+".img";
            string path=Path.Combine(Cache,key);if(!File.Exists(path))File.WriteAllBytes(path,bytes);
            return "LookMedia/"+key;
        }
    }
    internal static string Resolve(string key,string projectPath)
    {
        string file=Path.GetFileName(key);
        if(key!="LookMedia/"+file || file.IndexOfAny(Path.GetInvalidFileNameChars())>=0)throw new InvalidDataException("无效的画风参考。");
        if(!string.IsNullOrEmpty(projectPath))
        {
            string local=Path.Combine(Path.GetDirectoryName(projectPath),"LookMedia",file);
            if(File.Exists(local))return local;
        }
        var cached=Path.Combine(Cache,file);
        if(!File.Exists(cached))throw new FileNotFoundException("未找到画风参考图。",file);
        return cached;
    }
    internal static IEnumerable<FilmLook> AllLooks(DirectorProject p)
    {
        var list=new List<FilmLook>{p.look};
        list.AddRange(p.shots.Where(s=>s.look!=null).Select(s=>s.look));
        list.AddRange(p.shots.Where(s=>s.sceneLook!=null).Select(s=>s.sceneLook));
        return list.Where(look=>look!=null);
    }
    internal static void CacheProject(DirectorProject p,string source)
    {
        foreach(var look in AllLooks(p))if(!string.IsNullOrEmpty(look.reference))Add(File.ReadAllBytes(Resolve(look.reference,source)));
        foreach(string key in AllLooks(p).SelectMany(FilmCube.Keys).Distinct())FilmCube.Store(FilmCube.ReadFile(FilmCube.Resolve(key,source)),key);
    }
    internal static void CheckCubes(DirectorProject p,string source)
    {
        foreach(string key in AllLooks(p).SelectMany(FilmCube.Keys).Distinct())
            FilmCube.Store(FilmCube.ReadFile(FilmCube.Resolve(key,source)),key);
    }
    internal static void CopyForProject(DirectorProject p,string dest,string previous)
    {
        foreach(var look in AllLooks(p))
        {
            if(look==null||string.IsNullOrEmpty(look.reference))continue;
            string src=Resolve(look.reference,previous);
            string folder=Path.Combine(Path.GetDirectoryName(Path.GetFullPath(dest)),"LookMedia");
            Directory.CreateDirectory(folder);string file=Path.Combine(folder,Path.GetFileName(src));
            if(!File.Exists(file))File.Copy(src,file);
        }
        foreach(string key in AllLooks(p).SelectMany(FilmCube.Keys).Distinct()){
            string src=FilmCube.Resolve(key,previous);
            string target=Path.Combine(Path.GetDirectoryName(Path.GetFullPath(dest)),key);
            Directory.CreateDirectory(Path.GetDirectoryName(target));
            if(!File.Exists(target))File.Copy(src,target);
        }
    }
    internal static void Palette(Texture2D image,out Color dark,out Color light)
    {
        var colors=new List<Color>(1024);
        for(int y=0;y<32;y++)for(int x=0;x<32;x++)
        {
            var col=image.GetPixelBilinear((x+.5f)/32,(y+.5f)/32);
            if(col.a>.5f)colors.Add(col);
        }
        if(colors.Count<8)throw new InvalidDataException("参考图缺少足够的可见像素。");
        colors.Sort((a,b)=>a.grayscale.CompareTo(b.grayscale));
        Color Mean(float lo,float hi)
        {
            int a=(int)(colors.Count*lo),b=Math.Max(a+1,(int)(colors.Count*hi));
            Color sum=Color.black;for(int i=a;i<b;i++)sum+=colors[i];
            var c=sum/(b-a);c.a=1;return c;
        }
        dark=Mean(.08f,.3f);light=Mean(.65f,.9f);
    }
}
