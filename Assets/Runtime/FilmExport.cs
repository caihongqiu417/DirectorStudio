using System;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using UnityEngine;

internal sealed class FilmExport : IDisposable
{
    [DllImport("DirectorFilm", CallingConvention = CallingConvention.Cdecl, CharSet = CharSet.Unicode)]
    private static extern int FilmOpen(string path, int width, int height, int fps, out IntPtr writer);
    [DllImport("DirectorFilm", CallingConvention = CallingConvention.Cdecl)]
    private static extern int FilmFrame(IntPtr writer, byte[] rgb, int frame, byte[] pcm, int bytes, long offset);
    [DllImport("DirectorFilm", CallingConvention = CallingConvention.Cdecl)]
    private static extern int FilmClose(IntPtr writer);

    private readonly string final, temporary;
    private readonly RenderTexture target;
    private readonly Texture2D pixels;
    private IntPtr writer;
    private readonly int firstFrame;
    internal int NextFrame { get; private set; }

    internal FilmExport(string path,int width,int height,int fps,int firstFrame=0)
    {
        final = path;this.firstFrame=firstFrame;
        temporary = Path.Combine(Path.GetDirectoryName(path), "." + Guid.NewGuid().ToString("N") + ".mp4");
        Check(FilmOpen(temporary, width, height, fps, out writer));
        target = new RenderTexture(width, height, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB);
        target.Create();
        pixels = new Texture2D(width, height, TextureFormat.RGB24, false, false);
    }

    internal void Write(Camera camera, DirectorProject doc, string projectPath, DirectorAudio audio)
    {
        var old = camera.targetTexture;
        var rect = camera.rect;
        float aspect = camera.aspect;
        var active = RenderTexture.active;
        try
        {
            camera.targetTexture = target;
            camera.rect = new Rect(0, 0, 1, 1);
            camera.aspect = (float)target.width / target.height;
            camera.Render();
            RenderTexture.active = target;
            pixels.ReadPixels(new Rect(0, 0, target.width, target.height), 0, 0, false);
        }
        finally
        {
            RenderTexture.active = active;
            camera.targetTexture = old;
            camera.rect = rect;
            camera.aspect = aspect;
        }
        SendPixels(doc,projectPath,audio);
    }

    // 快门开着时，一帧里取几个时刻分别渲染再平均，快速的手脚和兵器会拖出运动模糊。
    Material shutter;RenderTexture shutterSum,shutterStep;
    internal void WriteBlurred(Camera camera,int samples,float fraction,System.Action<float> evaluate,DirectorProject doc,string projectPath,DirectorAudio audio)
    {
        if(shutter==null){
            shutter=new Material(Resources.Load<Shader>("Looks/FilmPost"));
            shutterSum=new RenderTexture(target.width,target.height,0,RenderTextureFormat.ARGBHalf,RenderTextureReadWrite.Linear);
            shutterStep=new RenderTexture(target.width,target.height,24,RenderTextureFormat.ARGB32,RenderTextureReadWrite.sRGB);
        }
        var old=camera.targetTexture;var rect=camera.rect;float aspect=camera.aspect;var active=RenderTexture.active;
        try{
            RenderTexture.active=shutterSum;GL.Clear(false,true,Color.clear);
            camera.targetTexture=shutterStep;camera.rect=new Rect(0,0,1,1);camera.aspect=(float)target.width/target.height;
            shutter.SetFloat("_Weight",1f/samples);
            for(int i=0;i<samples;i++){
                evaluate(fraction*i/samples);
                camera.Render();
                Graphics.Blit(shutterStep,shutterSum,shutter,4);
            }
            Graphics.Blit(shutterSum,target);RenderTexture.active=target;
            pixels.ReadPixels(new Rect(0,0,target.width,target.height),0,0,false);
        }finally{
            RenderTexture.active=active;camera.targetTexture=old;camera.rect=rect;camera.aspect=aspect;
            evaluate(0);
        }
        SendPixels(doc,projectPath,audio);
    }

    internal void WriteImage(Texture texture,DirectorProject doc,string projectPath,DirectorAudio audio)
    {
        var previous=RenderTexture.active;
        try {
            Graphics.Blit(texture,target);RenderTexture.active=target;
            pixels.ReadPixels(new Rect(0,0,target.width,target.height),0,0,false);
        } finally { RenderTexture.active=previous; }
        SendPixels(doc,projectPath,audio);
    }

    private void SendPixels(DirectorProject doc,string projectPath,DirectorAudio audio)
    {
        long start = (long)NextFrame * DirectorAudio.Rate / doc.fps;
        int n = (int)(((long)NextFrame + 1) * DirectorAudio.Rate / doc.fps - start);
        long sourceStart=(long)firstFrame*DirectorAudio.Rate/doc.fps;
        byte[] pcm = audio.Mix(doc, projectPath, sourceStart+start, n);
        Check(FilmFrame(writer, pixels.GetRawTextureData(), NextFrame, pcm, pcm.Length, start));
        NextFrame++;
    }

    internal void Finish(DirectorProject doc)
    {
        int result = FilmClose(writer); writer = IntPtr.Zero; Check(result);
        string captions=Captions(doc,firstFrame,NextFrame);
        string subtitle = Path.ChangeExtension(final, ".srt");
        if (File.Exists(final)) File.Replace(temporary, final, null); else File.Move(temporary, final);
        if (captions.Length > 0)
        {
            string basename = Path.Combine(Path.GetDirectoryName(final),Path.GetFileNameWithoutExtension(final));
            for (int n=2;File.Exists(subtitle);n++) subtitle=basename+"-"+n+".srt";
            File.WriteAllText(subtitle, captions, new UTF8Encoding(true));
        }
    }

    internal static string Captions(DirectorProject doc)=>Captions(doc,0,doc.duration);

    static string Captions(DirectorProject doc,int first,int duration)
    {
        var captions = new StringBuilder();
        var ordered=doc.dialogue.FindAll(c=>!string.IsNullOrWhiteSpace(c.text)&&c.start<first+duration&&
            (long)c.start+c.length>first&&c.length>0);
        ordered.Sort((a,b) => a.start.CompareTo(b.start));
        for (int i=0; i<ordered.Count; i++)
        {
            var c = ordered[i];
            captions.AppendLine((i+1).ToString());
            captions.AppendLine(TimeCode(Math.Max(0,c.start-first),doc.fps)+" --> "+
                TimeCode(Math.Min(duration,(long)c.start+c.length-first),doc.fps));
            captions.AppendLine(c.text);
            captions.AppendLine();
        }
        return captions.ToString();
    }

    private static string TimeCode(long frame, int fps)
    {
        long ms = (long)Math.Round(frame * 1000.0 / fps);
        return string.Format(CultureInfo.InvariantCulture, "{0:00}:{1:00}:{2:00},{3:000}", ms / 3600000, ms / 60000 % 60, ms / 1000 % 60, ms % 1000);
    }

    private static void Check(int hr)
    {
        if (hr < 0) throw new IOException("Windows Media Foundation 导出失败，错误码 0x" + hr.ToString("X8") + "。");
    }

    public void Dispose()
    {
        if (writer != IntPtr.Zero) { FilmClose(writer); writer=IntPtr.Zero; }
        if (pixels != null) UnityEngine.Object.Destroy(pixels);
        if (target != null) { target.Release(); UnityEngine.Object.Destroy(target); }
        if (File.Exists(temporary)) File.Delete(temporary);
    }
}
