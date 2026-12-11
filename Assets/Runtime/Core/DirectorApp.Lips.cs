using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using UnityEngine;

public sealed partial class DirectorApp
{
    CancellationTokenSource lipJob;
    internal bool AnalysingLips=>lipJob!=null;
    public void CancelLipAnalysis(){lipJob?.Cancel();}
    internal async void GenerateLips(DialogueCue cue)
    {
        if(lipJob!=null||Exporting||Tracing||cue==null)return;
        if(string.IsNullOrEmpty(cue.audio)){Status="请先给这句对白导入 WAV。";return;}
        var doc=Project;var source=cue.audio;int length=cue.length,fps=doc.fps;
        string before=cue.lips==null?"":JsonUtility.ToJson(cue.lips);
        var cancel=new CancellationTokenSource();lipJob=cancel;
        try
        {
            string input=ProjectFiles.ResolveMedia(source,ProjectPath),exe=Path.Combine(Application.streamingAssetsPath,"LipSync","rhubarb.exe");
            Status="正在本机分析对白发音…";
            string json=await Task.Run(()=>AnalyseWave(exe,input,length/(double)fps,cancel.Token));
            cancel.Token.ThrowIfCancellationRequested();
            if(Project!=doc||!doc.dialogue.Contains(cue)||cue.audio!=source||cue.length!=length||doc.fps!=fps||
                before!=(cue.lips==null?"":JsonUtility.ToJson(cue.lips))||Exporting||Tracing){Status="对白或工程已变化，保留当前口型。";return;}
            var track=DialogueLips.Parse(json,"Rhubarb 1.14 · phonetic",source);
            Edit("生成对白口型 · "+track.segments.Count+" 段",()=>cue.lips=track);
        }
        catch(OperationCanceledException){Status="已取消，保留原口型。";}
        catch(Exception e){Status="口型生成未写入："+e.Message;}
        finally{if(lipJob==cancel)lipJob=null;cancel.Dispose();}
    }
    internal void ChooseLipTimes(DialogueCue cue)
    {
        if(AnalysingLips||picker.Open||Exporting||Tracing)return;var doc=Project;
        Run(()=>picker.Choose("导入口型时标","Rhubarb JSON","json",false,WorkingDirectory(),"",file=>{
            if(Project!=doc||!doc.dialogue.Contains(cue))return;
            ImportLipTimes(cue,file);
        }));
    }
    internal void ImportLipTimes(DialogueCue cue,string file)
    {
        if(new FileInfo(file).Length>8*1024*1024)throw new InvalidDataException("口型时标文件超过 8 MiB。");
        var track=DialogueLips.Parse(File.ReadAllText(file,Encoding.UTF8),"外部时标 · "+Path.GetFileName(file),cue.audio);
        Edit("导入口型时标",()=>cue.lips=track);
    }

    static string AnalyseWave(string exe,string input,double seconds,CancellationToken token)
    {
        if(!File.Exists(exe))throw new FileNotFoundException("缺少随包的 Rhubarb 分析器。",exe);
        token.ThrowIfCancellationRequested();var audio=DirectorAudio.ReadFile(input);
        int frames=(int)Math.Min(audio.Frames,Math.Ceiling(seconds*audio.rate));
        if(frames<1)throw new InvalidDataException("对白在设定时长内没有音频采样。");
        var dir=Directory.CreateDirectory(Path.Combine(Path.GetTempPath(),"DirectorLip-"+Guid.NewGuid().ToString("N")));
        try{
            var wav=Path.Combine(dir.FullName,"voice.wav");var json=Path.Combine(dir.FullName,"times.json");
            using(var writer=new BinaryWriter(File.Create(wav))){
                void Tag(string s)=>writer.Write(Encoding.ASCII.GetBytes(s));
                Tag("RIFF");writer.Write(36+frames*2);Tag("WAVE");Tag("fmt ");writer.Write(16);writer.Write((short)1);writer.Write((short)1);
                writer.Write(audio.rate);writer.Write(audio.rate*2);writer.Write((short)2);writer.Write((short)16);Tag("data");writer.Write(frames*2);
                for(int i=0;i<frames;i++){
                    if((i&32767)==0)token.ThrowIfCancellationRequested();
                    float sample=audio.samples[i*audio.channels];if(audio.channels==2)sample=(sample+audio.samples[2*i+1])*.5f;
                    writer.Write((short)Math.Round(Math.Max(-1,Math.Min(1,sample))*32767));
                }
            }
            // 子进程只读本机工作目录里的短文件名，支持源 WAV 与工程路径中的中文。
            var info=new ProcessStartInfo{FileName=exe,WorkingDirectory=dir.FullName,UseShellExecute=false,CreateNoWindow=true,
                RedirectStandardError=true,Arguments="--quiet --threads 2 -r phonetic -f json -o times.json voice.wav"};
            using(var process=Process.Start(info)){
                var error=process.StandardError.ReadToEndAsync();
                using(token.Register(()=>{try{if(!process.HasExited)process.Kill();}catch(InvalidOperationException){} })){
                    process.WaitForExit();token.ThrowIfCancellationRequested();
                }
                string reason=error.GetAwaiter().GetResult().Trim();
                if(process.ExitCode!=0||!File.Exists(json))throw new InvalidDataException(reason.Length>0?reason:"分析器没有返回时标。");
            }
            return File.ReadAllText(json,Encoding.UTF8);
        }finally{if(dir.Exists)dir.Delete(true);}
    }
}
