using System;
using System.Collections;
using System.Runtime.InteropServices;
using UnityEngine;

// 只编入图形诊断副本。选定作品帧加载完后触发捕获，避免写到 Unity 启动画面。
public sealed class RenderDocCueProbe : MonoBehaviour
{
    [DllImport("renderdoc.dll",CallingConvention=CallingConvention.Cdecl)]
    static extern int RENDERDOC_GetAPI(int version,out IntPtr api);
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate void Trigger();

    IEnumerator Start()
    {
        var app=GetComponent<DirectorApp>();
        bool single=Array.IndexOf(Environment.GetCommandLineArgs(),"--gpu-single-sample")>=0;
        if(single)app.Stage.FilmCamera.allowMSAA=false;
        for(int i=0;i<8;i++)yield return new WaitForEndOfFrame();
        if(RENDERDOC_GetAPI(10000,out var api)!=1)throw new InvalidOperationException("需要 RenderDoc API 1.0。");
        // RenderDoc 的 renderdoc_app.h 定义了此 ABI。TriggerCapture 是 API 1.0 表内从 0 计的第 15 项。
        var capture=Marshal.GetDelegateForFunctionPointer<Trigger>(Marshal.ReadIntPtr(api,15*IntPtr.Size));
        Debug.Log("DIRECTOR_GPU frame="+app.Frame+" quality="+QualitySettings.names[QualitySettings.GetQualityLevel()]+" cameraMSAA="+app.Stage.FilmCamera.allowMSAA);
        capture();
    }
}
