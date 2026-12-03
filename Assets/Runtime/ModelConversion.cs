using System;
using System.Diagnostics;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using UnityEngine;

[Serializable] public sealed class ModelConversionResult
{
    public bool success;
    public string glbPath,diagnosticPath,sourceName,sourceFormat,sourceUnit,sourceUp,diagnostics;
    public float metersPerSourceUnit;
    public float[] sourceMin,sourceMax,minMeters,maxMeters;
    public int meshes,materials,images,skins,animations,morphTargets;
    public string[] animationNames,extensions;
}

/* Unity 主线程从原生文件窗口取得源路径。工作进程读取本地相邻文件，转成自包含 GLB，
   再由道具或演员入口提交自己的工程修改；取消和解码错误均不会改动当前工程。 */
public static class ModelConversion
{
    static int swept;
    public static Task<ModelConversionResult> ConvertAsync(string sourceFile,CancellationToken cancel)
    {
        string src=Path.GetFullPath(sourceFile);
        string tool=Path.Combine(Application.streamingAssetsPath,"ModelConversion","DirectorModel.exe");
        string cache=Path.Combine(Application.persistentDataPath,"转换模型");
        return Task.Run(()=>Convert(tool,cache,src,cancel),cancel);
    }
    static ModelConversionResult Convert(string tool,string cache,string src,CancellationToken cancel)
    {
        if(!File.Exists(src))throw new FileNotFoundException("找不到模型源文件。",src);
        if(!File.Exists(tool))throw new FileNotFoundException("缺少随客户端分发的模型转换器。",tool);
        cancel.ThrowIfCancellationRequested();Directory.CreateDirectory(cache);
        if(Interlocked.Exchange(ref swept,1)==0)SweepOldWork(cache);
        string job=Path.Combine(cache,"work-"+Guid.NewGuid().ToString("N"));Directory.CreateDirectory(job);
        var owner=new FileStream(Path.Combine(job,"owner.lock"),FileMode.CreateNew,FileAccess.Write,FileShare.None);
        string output=Path.Combine(job,"converted.glb"),report=Path.Combine(job,"report.json");
        try{
            var start=new ProcessStartInfo(tool){UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=job};
            start.EnvironmentVariables["DIRECTOR_MODEL_INPUT"]=src;start.EnvironmentVariables["DIRECTOR_MODEL_OUTPUT"]=output;
            start.EnvironmentVariables["DIRECTOR_MODEL_REPORT"]=report;
            using(var self=Process.GetCurrentProcess())start.EnvironmentVariables["DIRECTOR_MODEL_OWNER"]=self.Id.ToString();
            using(var process=Process.Start(start))
            using(cancel.Register(()=>{try{if(!process.HasExited)process.Kill();}catch(InvalidOperationException){}})){
                process.WaitForExit();cancel.ThrowIfCancellationRequested();
                if(!File.Exists(report))throw new InvalidDataException("模型工作进程未返回诊断，退出码 "+process.ExitCode+"。");
                // JsonUtility 的纯数据反序列化可在工作线程中完成。
                var result=JsonUtility.FromJson<ModelConversionResult>(File.ReadAllText(report,Encoding.UTF8));
                if(process.ExitCode!=0||result==null||!result.success)
                    throw new InvalidDataException(result?.diagnostics??"模型转换失败。");
                cancel.ThrowIfCancellationRequested();
                result.glbPath=Commit(output,cache,".glb");result.diagnosticPath=Commit(report,cache,".json");return result;
            }
        }finally{
            // 此目录由当前转换独占。源文件和内容寻址的成功结果位于它的外部。
            owner.Dispose();
            if(Directory.Exists(job))Directory.Delete(job,true);
        }
    }
    static void SweepOldWork(string cache)
    {
        // 硬退出可能留下尚未提交的临时文件。只回收本程序创建、已超过一天且无人持有的工作目录。
        foreach(string dir in Directory.GetDirectories(cache,"work-*")){
            if(!Guid.TryParseExact(Path.GetFileName(dir).Substring(5),"N",out _))continue;
            var marker=Path.Combine(dir,"owner.lock");
            if(!File.Exists(marker)||File.GetLastWriteTimeUtc(marker)>DateTime.UtcNow.AddDays(-1)||
                (File.GetAttributes(dir)&FileAttributes.ReparsePoint)!=0)continue;
            try{using(File.Open(marker,FileMode.Open,FileAccess.ReadWrite,FileShare.None)){}Directory.Delete(dir,true);}
            catch(IOException){}catch(UnauthorizedAccessException){}
        }
    }
    static string Digest(string path)
    {
        using(var stream=File.OpenRead(path))using(var sha=SHA256.Create())
            return BitConverter.ToString(sha.ComputeHash(stream)).Replace("-","").ToLowerInvariant();
    }
    static string Commit(string source,string cache,string ext)
    {
        string hash=Digest(source);
        string dest=Path.Combine(cache,hash+ext);
        if(File.Exists(dest)){if(Digest(dest)!=hash)File.Replace(source,dest,null);}
        else try{File.Move(source,dest);}
        catch(IOException)when(File.Exists(dest)&&Digest(dest)==hash){}
        return dest;
    }
}
