using UnityEngine;

/* 镜头质感：泛光、暗角、电影色调，以及命中瞬间的径向模糊、色散和闪白。
   参数来自当前画风和这一帧的演出，自己不保存状态。 */
internal sealed class FilmPost
{
    Material material;
    internal float bloom,vignette,exposure=1;
    internal bool filmic;
    internal float radial,chroma,flash;
    internal Vector3 ripple;                          // 冲击波的半径、宽度、强度（画面比例）
    internal Vector2 center=new Vector2(.5f,.5f);
    internal Color flashTint=Color.white;
    internal bool Active=>bloom>0 || vignette>0 || filmic || radial>0 || chroma>0 || flash>0 || ripple.z>0 || exposure!=1;
    internal void ClearTransient(){radial=chroma=flash=0;ripple=Vector3.zero;center=new Vector2(.5f,.5f);}
    internal void Render(RenderTexture source,RenderTexture destination)
    {
        if(material==null)material=new Material(Resources.Load<Shader>("Looks/FilmPost"));
        material.SetFloat("_Threshold",1.15f);material.SetFloat("_Knee",.4f);
        RenderTexture glow=null;
        if(bloom>0){
            const int levels=6;
            var chain=new RenderTexture[levels];
            int w=source.width/2,h=source.height/2;
            for(int i=0;i<levels && w>=2 && h>=2;i++,w/=2,h/=2){
                chain[i]=RenderTexture.GetTemporary(w,h,0,RenderTextureFormat.DefaultHDR,RenderTextureReadWrite.Linear);
                chain[i].filterMode=FilterMode.Bilinear;
                Graphics.Blit(i==0?source:chain[i-1],chain[i],material,i==0?0:1);
            }
            int last=levels-1;while(last>0 && chain[last]==null)last--;
            for(int i=last;i>0;i--)Graphics.Blit(chain[i],chain[i-1],material,2);
            for(int i=1;i<levels;i++)if(chain[i]!=null)RenderTexture.ReleaseTemporary(chain[i]);
            glow=chain[0];
        }
        material.SetTexture("_Bloom",glow!=null?(Texture)glow:Texture2D.blackTexture);
        material.SetFloat("_BloomGain",bloom);material.SetFloat("_Vignette",vignette);
        material.SetFloat("_Filmic",filmic?1:0);material.SetFloat("_Exposure",exposure);
        material.SetFloat("_Radial",radial);material.SetFloat("_Chroma",chroma);material.SetFloat("_Flash",flash);
        material.SetVector("_Ripple",new Vector4(ripple.x,ripple.y,ripple.z,source.width/(float)source.height));
        material.SetVector("_Center",center);material.SetColor("_FlashTint",flashTint);
        Graphics.Blit(source,destination,material,3);
        if(glow!=null)RenderTexture.ReleaseTemporary(glow);
    }
    internal void Dispose(){if(material!=null)Object.Destroy(material);}
}
