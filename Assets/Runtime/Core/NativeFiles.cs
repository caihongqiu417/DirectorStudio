using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using UnityEngine;

internal sealed class NativeFiles : IDisposable
{
    [DllImport("user32.dll")] private static extern IntPtr GetActiveWindow();
    private Process worker;
    private Action<string> chosen;
    internal bool Open => worker!=null;

    internal void Choose(string title,string label,string extension,bool save,string directory,string name,Action<string> accept)
    {
        if (worker!=null) return;
        var start=new ProcessStartInfo(Path.Combine(Application.streamingAssetsPath,"DirectorFiles.exe"));
        start.UseShellExecute=false;
        start.CreateNoWindow=true;
        start.RedirectStandardOutput=start.RedirectStandardError=true;
        start.StandardOutputEncoding=start.StandardErrorEncoding=Encoding.UTF8;
        start.EnvironmentVariables["DIRECTOR_FILE_TITLE"]=title;
        start.EnvironmentVariables["DIRECTOR_FILE_LABEL"]=label;
        start.EnvironmentVariables["DIRECTOR_FILE_EXT"]=extension;
        start.EnvironmentVariables["DIRECTOR_FILE_SAVE"]=save?"1":"0";
        start.EnvironmentVariables["DIRECTOR_FILE_DIRECTORY"]=directory;
        start.EnvironmentVariables["DIRECTOR_FILE_NAME"]=name;
        start.EnvironmentVariables["DIRECTOR_FILE_OWNER"]=GetActiveWindow().ToInt64().ToString();
        worker=Process.Start(start);
        chosen=accept;
    }

    internal void Poll()
    {
        if (worker==null || !worker.HasExited) return;
        var finished=worker; worker=null;
        var accept=chosen; chosen=null;
        using(finished)
        {
            if(finished.ExitCode==1) return;
            if(finished.ExitCode!=0) throw new IOException("文件窗口打开失败。"+finished.StandardError.ReadToEnd());
            string result=finished.StandardOutput.ReadToEnd();
            if(!string.IsNullOrEmpty(result)) accept(result);
        }
    }

    public void Dispose()
    {
        if(worker==null)return;
        if(!worker.HasExited) worker.Kill();
        worker.Dispose();worker=null;chosen=null;
    }
}