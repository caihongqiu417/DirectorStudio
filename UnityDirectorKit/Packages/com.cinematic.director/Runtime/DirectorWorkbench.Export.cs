using System;
using System.IO;
using System.Threading;
using UnityEngine;

namespace CinematicDirector
{
    public sealed partial class DirectorWorkbench
    {
        CancellationTokenSource movieExport;
        float movieProgress;
        string lastTakeFolder;
        bool lastTakeComplete;

        void FinishTake()
        {
            lastTakeFolder=recordingFolder;
            lastTakeComplete=true;
            status="预演帧序列  "+lastTakeFolder;
#if UNITY_STANDALONE_WIN || UNITY_EDITOR_WIN
            if (!project.framesOnly) EncodeTake(lastTakeFolder);
#endif
        }

        // 插件在后台读取已经落盘的帧。完成通知回 Unity 主线程时，用户可能已打开另一份作品。
        async void EncodeTake(string takeFolder)
        {
            if (movieExport!=null) return;
            var job=new CancellationTokenSource();
            movieExport=job;
            movieProgress=0;
            var progress=new Progress<float>(value=>{if (movieExport==job) movieProgress=value;});
            string message;
            try
            {
                string movie=await DirectorMovieEncoder.EncodeAsync(takeFolder,Path.Combine(takeFolder,"排演.mp4"),
                    Fps,job.Token,progress);
                message="MP4 已保存  "+movie;
            }
            catch (OperationCanceledException) {message="已取消合成，原帧保存在 "+takeFolder;}
            catch (Exception error) {message="MP4 未生成  "+error.Message+"  原帧保存在 "+takeFolder;}
            finally {job.Dispose();}
            if (movieExport!=job) return;
            movieExport=null;
            if (this && isActiveAndEnabled) status=message;
        }

        void StopMovieExport()
        {
            if (movieExport==null) return;
            movieExport.Cancel();
            movieExport=null;
        }

        void DrawMovieOutput()
        {
#if UNITY_STANDALONE_WIN || UNITY_EDITOR_WIN
            project.framesOnly=!GUILayout.Toggle(!project.framesOnly,"录制后生成 MP4");
            DrawFilmExport();
#endif
            if (string.IsNullOrEmpty(lastTakeFolder)) return;
            GUILayout.BeginHorizontal();
            if (GUILayout.Button("打开输出目录")) Application.OpenURL(new Uri(lastTakeFolder).AbsoluteUri);
#if UNITY_STANDALONE_WIN || UNITY_EDITOR_WIN
            if (lastTakeComplete && movieExport==null && filmProcess==null && !File.Exists(Path.Combine(lastTakeFolder,"排演.mp4")) && GUILayout.Button("将本次原帧合成 MP4"))
                EncodeTake(lastTakeFolder);
#endif
            GUILayout.EndHorizontal();
        }
    }
}
