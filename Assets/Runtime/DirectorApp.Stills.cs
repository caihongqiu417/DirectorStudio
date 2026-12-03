using System;
using System.IO;
using UnityEngine;

public sealed partial class DirectorApp
{
    void UseProjectCanvas()
    {
        ExportWidth=Project.canvasWidth;ExportHeight=Project.canvasHeight;
        float preview=Mathf.Min(1f,960f/Mathf.Max(ExportWidth,ExportHeight));
        StillWidth=Mathf.Max(2,Mathf.RoundToInt(ExportWidth*preview)/2*2);
        StillHeight=Mathf.Max(2,Mathf.RoundToInt(ExportHeight*preview)/2*2);
        StillSamples=Project.pictureSamples;MovieSamples=Project.movieSamples;PathBounces=Project.rayBounces;
        if(Stage!=null)Stage.FilmCamera.aspect=Project.Aspect;
    }

    public void ChoosePicture(bool hdr)
    {
        if(Tracing||Exporting||picker.Open)return;
        string ext=hdr?"exr":"png";
        string name=SafeTitle()+"-"+Frame.ToString("D4")+"."+ext;
        Run(()=>picker.Choose(hdr?"导出线性光照 EXR":"导出成品 PNG",hdr?"EXR 线性半浮点":"PNG 作品",ext,true,
            WorkingDirectory(),name,file=>TraceStillTo(file,Project.canvasWidth,Project.canvasHeight)));
    }

    void TraceStillTo(string file,int width,int height)
    {
        Run(()=>{
            StopPlayback();Evaluate();tracedMovie=false;
            StartTrace(width,height,StillSamples,Project,Frame);
            stillFile=Path.GetFullPath(file);
        });
    }

    static void SavePictureBytes(string file,byte[] bytes)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(file)));
        string temp=file+"."+Guid.NewGuid().ToString("N")+".tmp";
        try
        {
            File.WriteAllBytes(temp,bytes);
            if(File.Exists(file))File.Replace(temp,file,null);else File.Move(temp,file);
        }
        finally{if(File.Exists(temp))File.Delete(temp);}
    }
}