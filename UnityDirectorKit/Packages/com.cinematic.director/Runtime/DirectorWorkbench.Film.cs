using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using UnityEngine;

namespace CinematicDirector
{
    public sealed partial class DirectorWorkbench
    {
        [Serializable] sealed class FilmJob
        {
            public string project,output;
            public int width,height,fps,firstFrame,frameCount,samples;
        }
        [Serializable] sealed class FilmProgress
        {
            public string state,message;
            public int done,total;
        }

        Process filmProcess;
        FilmJob filmJob;
        FilmProgress filmProgress;
        float nextFilmPoll;
        int filmSampleChoice;
        bool filmPanel, encodeFilmTake, cancellingFilm;

        /// <summary>用当前作品快照在独立 HDRP 进程出片。返回原帧目录，工作台可以同时继续编辑。</summary>
        public bool BeginFilmExport(bool currentFrameOnly,int samples,out string outputDirectory,out string reason)
        {
            outputDirectory=null;
            if(filmProcess!=null || recording || movieExport!=null)
            {reason="请先完成或取消当前出片。";return false;}
            if(samples<1){reason="每帧采样数至少为 1。";return false;}
            string worker=Path.Combine(Directory.GetParent(Application.dataPath).FullName,"Film","DirectorFilm.exe");
            if(!File.Exists(worker)){reason="请将电影渲染组件解压到客户端旁的 Film 文件夹。";return false;}

            try
            {
                string take=Path.Combine(folder,"电影出片",DateTime.Now.ToString("yyyyMMdd-HHmmss-fff")+"-"+Guid.NewGuid().ToString("N").Substring(0,6));
                Directory.CreateDirectory(take);
                CollectProjectEdits();
                string snapshot=Path.Combine(take,"作品.director.json");
                File.WriteAllText(snapshot,JsonUtility.ToJson(project));
                int frames=Mathf.Max(1,Mathf.CeilToInt(project.duration*Fps));
                int height=OutputHeight();
                var job=new FilmJob{project=snapshot,output=Path.Combine(take,"原帧"),width=height*16/9,height=height,
                    fps=Fps, samples=samples,firstFrame=currentFrameOnly?Mathf.Clamp(Mathf.RoundToInt(cursor*Fps),0,frames-1):0,
                    frameCount=currentFrameOnly?1:frames};
                string file=Path.Combine(take,"job.json");
                File.WriteAllText(file,JsonUtility.ToJson(job,true));
                Directory.CreateDirectory(job.output);
                var start=new ProcessStartInfo(worker){
                    Arguments="-batchmode -force-d3d12 -film-job \""+file+"\" -logFile \""+Path.Combine(take,"worker.log")+"\"",
                    WorkingDirectory=Path.GetDirectoryName(worker),UseShellExecute=false,CreateNoWindow=true,WindowStyle=ProcessWindowStyle.Hidden};
                filmProcess=Process.Start(start);
                filmJob=job;filmProgress=null;cancellingFilm=false;
                encodeFilmTake=!currentFrameOnly && !project.framesOnly;
                nextFilmPoll=0;
                outputDirectory=job.output;reason=null;status="电影渲染器正在加载作品";
                return true;
            }
            catch(Exception error) when(error is IOException || error is UnauthorizedAccessException || error is Win32Exception)
            {reason=error.Message;return false;}
        }

        int OutputHeight()=>project.outputSize==DirectorFrameSize.UHD2160?2160:
            project.outputSize==DirectorFrameSize.FullHD1080?1080:MovieHeight;

        void PollFilmExport()
        {
            if(filmProcess==null || Time.realtimeSinceStartup<nextFilmPoll)return;
            nextFilmPoll=Time.realtimeSinceStartup+.25f;
            bool exited=filmProcess.HasExited;
            string file=Path.Combine(filmJob.output,"progress.json");
            if(File.Exists(file))
            {
                try
                {
                    // 允许渲染器在这次读取期间原子替换进度文件。
                    using(var stream=new FileStream(file,FileMode.Open,FileAccess.Read,FileShare.ReadWrite|FileShare.Delete))
                    using(var reader=new StreamReader(stream))
                        filmProgress=JsonUtility.FromJson<FilmProgress>(reader.ReadToEnd());
                }
                catch(IOException error)
                {
                    if(!exited)return;
                    filmProgress=new FilmProgress{state="failed",message=error.Message};
                }
            }
            if(!exited)return;
            int exitCode=filmProcess.ExitCode;
            filmProcess.Dispose();filmProcess=null;
            var finished=filmJob;filmJob=null;
            lastTakeFolder=finished.output;
            lastTakeComplete=false;
            if(filmProgress?.state=="cancelled" || cancellingFilm)
            {status="已取消电影出片，完整原帧保存在 "+lastTakeFolder;return;}
            if(exitCode!=0 || filmProgress?.state!="completed")
            {
                status="电影出片中止　"+(filmProgress?.message??("退出码 "+exitCode+"，请查看 worker.log"));
                return;
            }
            for(int i=0;i<finished.frameCount;i++)
                if(!File.Exists(Path.Combine(finished.output,i.ToString("D6")+".png")))
                {status="出片缺少第 "+(i+1)+" 帧，原帧保存在 "+finished.output;return;}
            status="电影原帧已保存　"+finished.output;
            lastTakeComplete=finished.frameCount>1;
            if(encodeFilmTake)EncodeTake(finished.output);
        }

        public void CancelFilmExport()
        {
            if(filmProcess==null || cancellingFilm)return;
            try {File.WriteAllText(Path.Combine(filmJob.output,"cancel.request"),"");cancellingFilm=true;}
            catch(Exception error) when(error is IOException || error is UnauthorizedAccessException){status=error.Message;}
        }

        void CloseFilmExport()
        {
            if(filmProcess==null)return;
            CancelFilmExport();
            filmProcess.Dispose();filmProcess=null;
        }

        void DrawFilmExport()
        {
            filmPanel=GUILayout.Toggle(filmPanel,"HDRP 路径追踪出片",GUI.skin.button);
            if(!filmPanel)return;
            GUILayout.Label("每帧采样数");
            filmSampleChoice=GUILayout.Toolbar(filmSampleChoice,new[]{"8","32","128"});
            int samples=filmSampleChoice==0?8:filmSampleChoice==1?32:128;
            bool enabled=GUI.enabled;
            GUI.enabled=enabled && filmProcess==null && movieExport==null && !recording;
            GUILayout.BeginHorizontal();
            if(GUILayout.Button("试拍当前帧") && !BeginFilmExport(true,samples,out _,out var frameError))status=frameError;
            if(GUILayout.Button("整段电影出片") && !BeginFilmExport(false,samples,out _,out var takeError))status=takeError;
            GUILayout.EndHorizontal();
            GUI.enabled=enabled;
        }
    }
}
