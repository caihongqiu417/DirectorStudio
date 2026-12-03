using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using UnityEngine;

// 同一目录只接受同一份镜头、画风、软件构建和采样设置。完整 EXR 的出现是该帧的提交点。
internal sealed class MasterSequence : IDisposable
{
    [Serializable] internal class Manifest
    {
        public int format=1,width,height,frames,fpsNumerator,fpsDenominator=1,samples,bounces,audioRate=48000;
        public string project,projectSha256,lookSha256,mediaSha256,application,build,renderVersion,device;
        public string encoding="OpenEXR ZIP scanline RGBA HALF; scene-linear RGB, sRGB/Rec.709 primaries D65; no display transform";
        public string audio="mix.wav / stereo PCM16 LE",captions="captions.srt / UTF-8",denoiser;
    }
    readonly string root,framesDir,checks;
    readonly DirectorProject project;
    readonly string projectPath;
    readonly DirectorAudio audio;
    FileStream writerLock,wav;
    string wavTemp;
    long sampleCursor,totalSamples;
    int existing,verified;
    bool sidecarsReady;
    internal readonly Manifest Info;
    internal int NextFrame {get;private set;}
    internal bool Ready=>verified==existing&&sidecarsReady;
    internal string Progress=>verified<existing?"校验已写帧 "+verified+" / "+existing:"准备 48 kHz 声轨 "+sampleCursor+" / "+totalSamples;
    static readonly UTF8Encoding Utf8=new UTF8Encoding(false);
    static string Hex(byte[] data)=>BitConverter.ToString(data).Replace("-","").ToLowerInvariant();
    static string Hash(byte[] data){using(var h=SHA256.Create())return Hex(h.ComputeHash(data));}
    static string FileHash(string file){using(var f=File.OpenRead(file))using(var h=SHA256.Create())return Hex(h.ComputeHash(f));}
    static string Named(string folder,string name)=>Path.Combine(folder,name);
    static string Temp(string folder)=>Named(folder,".director-seq-"+Guid.NewGuid().ToString("N")+".tmp");

    internal static MasterSequence Open(string folder,DirectorProject doc,string source,DirectorAudio mixer,int width,int height,int spp,int bounces,bool denoise)
    {
        var seq=new MasterSequence(folder,doc,source,mixer,width,height,spp,bounces,denoise);
        try{seq.Begin();return seq;}catch{seq.Dispose();throw;}
    }
    MasterSequence(string folder,DirectorProject doc,string source,DirectorAudio mixer,int width,int height,int spp,int bounces,bool denoise)
    {
        root=Path.GetFullPath(folder);framesDir=Named(root,"frames");checks=Named(root,"checksums");
        project=doc;projectPath=source;audio=mixer;
        var looks=new StringBuilder(JsonUtility.ToJson(doc.look));
        var referenced=new SortedDictionary<string,string>(StringComparer.Ordinal);
        void Look(FilmLook look){
            if(look==null)return;
            if(!string.IsNullOrEmpty(look.reference))referenced[look.reference]=LookReferences.Resolve(look.reference,source);
            foreach(string cube in FilmCube.Keys(look))referenced[cube]=FilmCube.Resolve(cube,source);
        }
        Look(doc.look);
        foreach(var s in doc.shots){
            looks.Append('\n').Append(s.id).Append('|').Append(s.start).Append('|').Append(s.beginsScene)
                .Append('|').Append(s.overrideSceneLook).Append('|').Append(JsonUtility.ToJson(s.sceneLook))
                .Append('|').Append(s.overrideLook).Append('|').Append(JsonUtility.ToJson(s.look));Look(s.look);Look(s.sceneLook);
        }
        foreach(var cue in doc.dialogue)if(!string.IsNullOrEmpty(cue.audio))referenced[cue.audio]=ProjectFiles.ResolveMedia(cue.audio,source);
        var media=new StringBuilder();
        foreach(var entry in referenced)media.Append(entry.Key).Append('|').AppendLine(FileHash(entry.Value));
        foreach(var prop in doc.props.Where(p=>PropGlb.IsReference(p.asset)).OrderBy(p=>p.asset,StringComparer.Ordinal))media.AppendLine(prop.asset);
        Info=new Manifest{width=width,height=height,frames=doc.duration,fpsNumerator=doc.fps,samples=spp,bounces=bounces,
            project=doc.title,projectSha256=Hash(Utf8.GetBytes(JsonUtility.ToJson(doc))),lookSha256=Hash(Utf8.GetBytes(looks.ToString())),
            mediaSha256=Hash(Utf8.GetBytes(media.ToString())),application=Application.productName+" "+Application.version,
            build=Application.buildGUID,renderVersion="Director path transport / EXR master 1 / Unity "+Application.unityVersion+" / "+typeof(DirectorApp).Module.ModuleVersionId,
            device=SystemInfo.graphicsDeviceName+" / "+SystemInfo.graphicsDeviceVersion+(denoise?" / "+SystemInfo.processorType:""),
            denoiser=denoise?"Open Image Denoise 2.5.1 CPU RT HDR":"off"};
        totalSamples=(long)doc.duration*DirectorAudio.Rate/doc.fps;
        if(totalSamples>(uint.MaxValue-36L)/4)throw new IOException("混音超过标准 RIFF WAV 的 4 GiB 上限。");
    }
    void Begin()
    {
        Directory.CreateDirectory(root);
        try{writerLock=new FileStream(Named(root,"sequence.lock"),FileMode.OpenOrCreate,FileAccess.ReadWrite,FileShare.None);}
        catch(IOException){throw new IOException("母版目录已有写入任务，或无法取得独占访问。");}
        string manifest=Named(root,"sequence.json");string expected=JsonUtility.ToJson(Info,true);
        if(File.Exists(manifest)){
            var saved=JsonUtility.FromJson<Manifest>(File.ReadAllText(manifest,Utf8));
            if(saved==null||JsonUtility.ToJson(saved,true)!=expected)
                throw new InvalidDataException("作品、画风、素材、画幅、采样或渲染构建与该母版不一致。请选择新的空目录。");
        }else{
            if(Directory.EnumerateFileSystemEntries(root).Select(Path.GetFileName).Any(n=>n!="sequence.lock"&&!IsTemp(n)))
                throw new IOException("此目录已有其他文件。请新建空目录，或选择已有本作品 sequence.json 的目录。");
            WriteAtomic(manifest,Utf8.GetBytes(expected),false);
        }
        Directory.CreateDirectory(framesDir);Directory.CreateDirectory(checks);
        foreach(string file in Directory.EnumerateFiles(framesDir).Where(f=>!IsTemp(Path.GetFileName(f))).OrderBy(f=>f,StringComparer.Ordinal)){
            if(existing>=Info.frames||!string.Equals(Path.GetFileName(file),FrameName(existing),StringComparison.Ordinal))
                throw new InvalidDataException("EXR 序列存在断帧或外部文件，请保留原目录并选择新目录。");
            existing++;
        }
        NextFrame=existing;
    }
    static bool IsTemp(string n)=>n.StartsWith(".director-seq-",StringComparison.Ordinal)&&n.EndsWith(".tmp",StringComparison.Ordinal);
    static string FrameName(int i)=>i.ToString("D8",CultureInfo.InvariantCulture)+".exr";
    static void WriteAtomic(string file,byte[] data,bool replace)
    {
        string tmp=Temp(Path.GetDirectoryName(file));
        try{
            using(var stream=new FileStream(tmp,FileMode.CreateNew,FileAccess.Write,FileShare.None)){stream.Write(data,0,data.Length);stream.Flush(true);}
            if(replace&&File.Exists(file))File.Replace(tmp,file,null);else File.Move(tmp,file);
        }finally{if(File.Exists(tmp))File.Delete(tmp);}
    }
    void CheckFile(string file)
    {
        string name=Path.GetFileName(file);string receipt=Named(checks,name+".sha256");
        if(!File.Exists(receipt)||File.ReadAllText(receipt,Utf8)!=FileHash(file))
            throw new InvalidDataException("母版校验失败："+name+"。原文件保留，请转入新目录。");
    }
    void Receipt(string name,string hash)=>WriteAtomic(Named(checks,name+".sha256"),Utf8.GetBytes(hash),true);
    // 恢复时逐帧核对内容；音轨分块写入临时文件，取消也不会留下半段正式 WAV。
    internal void PrepareStep()
    {
        if(verified<existing){CheckFile(Named(framesDir,FrameName(verified++)));return;}
        var file=Named(root,"mix.wav");
        if(wav==null&&File.Exists(file)){CheckFile(file);sampleCursor=totalSamples;}
        else{
            if(wav==null){
                wavTemp=Temp(root);wav=new FileStream(wavTemp,FileMode.CreateNew,FileAccess.Write,FileShare.None);
                using(var w=new BinaryWriter(wav,Encoding.ASCII,true)){
                    w.Write(Encoding.ASCII.GetBytes("RIFF"));w.Write((uint)(36+totalSamples*4));w.Write(Encoding.ASCII.GetBytes("WAVEfmt "));
                    w.Write(16);w.Write((short)1);w.Write((short)2);w.Write(DirectorAudio.Rate);w.Write(DirectorAudio.Rate*4);
                    w.Write((short)4);w.Write((short)16);w.Write(Encoding.ASCII.GetBytes("data"));w.Write((uint)(totalSamples*4));
                }
            }
            int n=(int)Math.Min(32768,totalSamples-sampleCursor);
            var chunk=audio.Mix(project,projectPath,sampleCursor,n);wav.Write(chunk,0,chunk.Length);sampleCursor+=n;
            if(sampleCursor<totalSamples)return;
            wav.Flush(true);wav.Dispose();wav=null;Receipt("mix.wav",FileHash(wavTemp));File.Move(wavTemp,file);wavTemp=null;
        }
        string sub=Named(root,"captions.srt");
        if(File.Exists(sub))CheckFile(sub);
        else{byte[] bytes=Utf8.GetBytes(FilmExport.Captions(project));Receipt("captions.srt",Hash(bytes));WriteAtomic(sub,bytes,false);}
        sidecarsReady=true;
    }
    internal void WriteFrame(int frame,byte[] exr)
    {
        if(frame!=NextFrame||frame>=Info.frames||!Ready)throw new InvalidOperationException("母版序列帧号不连续。");
        string name=FrameName(frame);
        // 先提交散列，再原子移动图像。中断在两者之间时，下次重新渲染这一帧。
        Receipt(name,Hash(exr));WriteAtomic(Named(framesDir,name),exr,false);NextFrame++;
    }
    internal void Finish()
    {
        if(NextFrame!=Info.frames||!Ready)throw new InvalidOperationException("母版帧数不足。");
        string file=Named(root,"complete.json");string expected="{\"complete\":true,\"frames\":"+Info.frames+",\"projectSha256\":\""+Info.projectSha256+"\"}";
        if(File.Exists(file)){if(File.ReadAllText(file,Utf8)!=expected)throw new IOException("完成回执与母版不符。");}
        else WriteAtomic(file,Utf8.GetBytes(expected),false);
    }
    public void Dispose()
    {
        wav?.Dispose();wav=null;
        try{if(wavTemp!=null&&File.Exists(wavTemp))File.Delete(wavTemp);}finally{writerLock?.Dispose();writerLock=null;}
    }
}
