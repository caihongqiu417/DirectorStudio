using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEngine;

public sealed partial class StagePlayback
{
    internal Renderer[] ActorRenderers(string id)=>actors.TryGetValue(id,out var view)?view.root.GetComponentsInChildren<Renderer>():Array.Empty<Renderer>();
}

public sealed partial class DirectorApp
{
    internal void SaveContours(Texture2D image)
    {
        if(!image||picker.Open)return;
        byte[] png=image.EncodeToPNG();
        Run(()=>picker.Choose("保存三帧姿势剪影","透明 PNG","png",true,WorkingDirectory(),SafeTitle()+"-三帧剪影.png",
            file=>{SavePictureBytes(file,png);Status="已保存三帧剪影";}));
    }

    internal Texture2D PoseContours(string actor,int span)
    {
        if(Tracing||Exporting)throw new InvalidOperationException("请先完成当前渲染。");
        StopPlayback();
        var renderers=Stage.ActorRenderers(actor);
        if(renderers.Length==0)throw new InvalidOperationException("该演员没有可见的网格。");
        var fixedCamera=Stage.FilmCamera;
        var w=Project.Aspect>=1?512:Mathf.Max(16,Mathf.RoundToInt(512*Project.Aspect));
        var h=Project.Aspect>=1?Mathf.Max(16,Mathf.RoundToInt(512/Project.Aspect)):512;
        var node=new GameObject("剪影监看相机");
        var cam=node.AddComponent<Camera>();cam.CopyFrom(fixedCamera);cam.enabled=false;
        cam.transform.SetPositionAndRotation(fixedCamera.transform.position,fixedCamera.transform.rotation);
        cam.rect=new Rect(0,0,1,1);cam.aspect=Project.Aspect;cam.clearFlags=CameraClearFlags.SolidColor;cam.backgroundColor=Color.black;
        cam.allowHDR=false;cam.allowMSAA=false;cam.useOcclusionCulling=false;cam.cullingMask=1<<30;
        var rt=RenderTexture.GetTemporary(w,h,24,RenderTextureFormat.ARGB32,RenderTextureReadWrite.Linear);
        var old=RenderTexture.active;var pixels=new Texture2D(w,h,TextureFormat.RGBA32,false,true);
        var original=renderers.Select(r=>r.gameObject).Distinct().ToDictionary(o=>o,o=>o.layer);
        var outline=Resources.Load<Shader>("Cast/PoseSilhouette");
        var result=new Color32[w*h];
        void Draw(int f,Color32 ink){
            EvaluateScene(Project,f);
            cam.targetTexture=rt;cam.RenderWithShader(outline,"");RenderTexture.active=rt;
            pixels.ReadPixels(new Rect(0,0,w,h),0,0);pixels.Apply();var mask=pixels.GetPixels32();
            for(int y=1;y<h-1;y++)for(int x=1;x<w-1;x++){
                int i=y*w+x;if(mask[i].r<128)continue;
                if(mask[i-1].r<128||mask[i+1].r<128||mask[i-w].r<128||mask[i+w].r<128)result[i]=ink;
            }
        }
        try{
            foreach(var item in original)item.Key.layer=30;
            if(Frame>0)Draw(Mathf.Max(0,Frame-span),new Color32(79,226,209,255));
            if(Frame<Project.duration-1)Draw(Mathf.Min(Project.duration-1,Frame+span),new Color32(250,157,82,255));
            Draw(Frame,new Color32(244,246,239,255));
            var sheet=new Texture2D(w,h,TextureFormat.RGBA32,false);
            sheet.SetPixels32(result);sheet.Apply();return sheet;
        }finally{
            foreach(var item in original)item.Key.layer=item.Value;
            cam.targetTexture=null;RenderTexture.active=old;RenderTexture.ReleaseTemporary(rt);
            Destroy(pixels);Destroy(node);EvaluateScene(Project,Frame);
        }
    }
}

public sealed partial class DirectorWorkbench
{
    bool silhouetteTools;
    Texture2D silhouette;
    int silhouetteFrame,silhouetteRevision,silhouetteSpan=4;
    string silhouetteActor="";
    void ClearSilhouette(){if(silhouette)Destroy(silhouette);silhouette=null;}
    void SilhouetteControls(DirectorDeskColumn c,CastActor actor)
    {
        if(B(c.Row(26),"前后帧剪影 · 洋葱皮",silhouetteTools))silhouetteTools=!silhouetteTools;
        if(!silhouetteTools)return;
        var row=c.Row(28);
        if(B(Part(row,0,3),"− 1 帧"))silhouetteSpan=Mathf.Max(1,silhouetteSpan-1);
        Text(Part(row,1,3),"± "+silhouetteSpan+" 帧",m_Skin.Center);
        if(B(Part(row,2,3),"＋ 1 帧"))silhouetteSpan=Mathf.Min(P.fps,silhouetteSpan+1);
        if(B(c.Row(28),"叠看三个姿势",false,true)){
            try{
                var image=m_App.PoseContours(actor.id,silhouetteSpan);ClearSilhouette();silhouette=image;
                silhouetteFrame=Frame;silhouetteActor=actor.id;silhouetteRevision=m_App.Revision;
            }catch(Exception e){Remember(e.Message);}
        }
        Small(c,"青色前帧 · 白色当前 · 橙色后帧");
        if(silhouette){
            var buttons=c.Row(25);
            if(B(Part(buttons,0,2),"保存剪影 PNG"))m_App.SaveContours(silhouette);
            if(B(Part(buttons,1,2),"关闭剪影"))ClearSilhouette();
        }
    }
    void SilhouetteOverlay()
    {
        if(silhouetteTools&&silhouette&&m_View==View.Cast&&Actor?.id==silhouetteActor&&!m_App.Playing&&Frame==silhouetteFrame&&m_App.Revision==silhouetteRevision&&Event.current.type==EventType.Repaint)
            GUI.DrawTexture(m_Film,silhouette,ScaleMode.StretchToFill,true);
    }
}
