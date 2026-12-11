using System;
using System.IO;
using UnityEngine;

internal static class Animatic
{
    internal static int At(ConceptBoard b)=>b.separateCut?b.cut:b.frame;

    internal static ConceptBoard Panel(DirectorProject doc,int frame,out int next)
    {
        next=doc.duration;ConceptBoard active=null;
        foreach(var b in doc.boards){
            int f=At(b);
            if(f<=frame && (active==null||f>=At(active)))active=b;
            if(f>frame&&f<next)next=f;
        }
        return active;
    }

    internal static Rect Crop(ConceptBoard b,int frame,int end)
    {
        float t=Mathf.Clamp01((float)(frame-At(b))/Mathf.Max(1,end-At(b)-1));t=t*t*(3-2*t);
        float zoom=Mathf.Lerp(Mathf.Max(1,b.zoomIn),Mathf.Max(1,b.zoomOut),t);
        float size=1/zoom,limit=(1-size)*.5f;
        return new Rect(limit*(1+Mathf.Clamp(b.pan.x,-1,1)*t),limit*(1+Mathf.Clamp(b.pan.y,-1,1)*t),size,size);
    }

    internal static Texture2D Read(ConceptBoard b,string project)
    {
        var pic=new Texture2D(2,2,TextureFormat.RGBA32,false){wrapMode=TextureWrapMode.Clamp};
        try{
            if(!pic.LoadImage(File.ReadAllBytes(LookReferences.Resolve(b.image,project)),true))throw new InvalidDataException("分镜 PNG 无法解码。");
            return pic;
        }catch{UnityEngine.Object.Destroy(pic);throw;}
    }
}

/* 根据同一组分镜切点与裁切框回放、输出。解码的原图只保留当前张。 */
internal sealed class AnimaticRender : IDisposable
{
    readonly Material material;
    readonly RenderTexture target;
    Texture2D image;
    string key="";
    internal AnimaticRender(int w,int h)
    {
        material=new Material(Resources.Load<Shader>("Boards/Animatic"));
        target=new RenderTexture(w,h,0,RenderTextureFormat.ARGB32,RenderTextureReadWrite.sRGB);
        target.Create();
    }
    internal RenderTexture Frame(DirectorProject project,string path,int frame)
    {
        var b=Animatic.Panel(project,frame,out int next);
        if(b!=null && key!=b.image){
            var nextImage=Animatic.Read(b,path);
            if(image!=null)UnityEngine.Object.Destroy(image);image=nextImage;key=b.image;
        }
        var gate=b==null?new Rect(0,0,1,1):ConceptBoard.Fit(new Rect(0,0,target.width,target.height),(float)b.imageWidth/b.imageHeight);
        material.SetVector("_Gate",new Vector4(gate.x/target.width,gate.y/target.height,gate.width/target.width,gate.height/target.height));
        var crop=b==null?new Rect(0,0,1,1):Animatic.Crop(b,frame,next);
        material.SetVector("_Crop",new Vector4(crop.x,crop.y,crop.width,crop.height));
        Graphics.Blit(b==null?Texture2D.blackTexture:image,target,material);return target;
    }
    public void Dispose()
    {
        if(image!=null)UnityEngine.Object.Destroy(image);
        target.Release();UnityEngine.Object.Destroy(target);UnityEngine.Object.Destroy(material);
    }
}

public sealed partial class DirectorApp
{
    AnimaticRender animaticOutput;
    internal void ChooseAnimatic()
    {
        if(Exporting||Tracing||picker.Open)return;
        Run(()=>picker.Choose("导出动态分镜","MP4 影片","mp4",true,WorkingDirectory(),SafeTitle()+"-动态分镜.mp4",ExportAnimatic));
    }
    void ExportAnimatic(string path)
    {
        if(Project.boards==null||Project.boards.Count==0){Status="请先导入分镜图。";return;}
        ExportPath(path);
        if(output!=null)Run(()=>animaticOutput=new AnimaticRender(ExportWidth,ExportHeight));
    }
}
