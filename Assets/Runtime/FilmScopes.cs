using System;
using UnityEngine;

/* 使用调色完成后的显示 RGB。波形的横轴对应画面横坐标，纵轴是 Rec.709 权重的显示亮度 Y'。 */
internal static class FilmScopes
{
    static float Luma(Color32 p)=>(.2126f*p.r+.7152f*p.g+.0722f*p.b)/255;
    static Vector2 Chroma(Color32 p)
    {
        float y=Luma(p);
        return new Vector2((p.b/255f-y)/1.8556f,(p.r/255f-y)/1.5748f);
    }

    internal static Texture2D Make(Texture2D source,int mode)
    {
        var samples=source.GetPixels32();int w=source.width,h=source.height;
        if(mode==1){
            var gray=new Texture2D(w,h,TextureFormat.RGB24,false);
            for(int i=0;i<samples.Length;i++){byte b=(byte)Mathf.RoundToInt(Luma(samples[i])*255);samples[i]=new Color32(b,b,b,255);}
            gray.SetPixels32(samples);gray.Apply(false,true);return gray;
        }
        bool wave=mode==2;
        int nx=wave?256:144,ny=144;
        var counted=new int[nx*ny];var output=new Color32[counted.Length];
        Array.Fill(output,new Color32(13,18,21,255));
        for(int i=0;i<samples.Length;i++){
            int x,y;
            if(wave){x=(i%w)*nx/w;y=Mathf.RoundToInt((ny-1)*Luma(samples[i]));}
            else{var c=Chroma(samples[i]);x=Coord(c.x);y=Coord(c.y);}
            counted[y*nx+x]++;
        }
        int Coord(float chroma)=>Mathf.Clamp(Mathf.RoundToInt((.5f+.88f*chroma)*(ny-1)),0,ny-1);
        for(int y=0;y<ny;y++)for(int x=0;x<nx;x++){
            int i=y*nx+x;
            bool grid=wave?(y==0||y==ny-1||y%(ny/4)==0):(x==nx/2||y==ny/2);
            if(grid)output[i]=new Color32(51,65,69,255);
            if(counted[i]==0)continue;
            byte k=(byte)Mathf.Clamp(69+37*Mathf.Log(counted[i]+1),0,245);
            output[i]=new Color32((byte)(k*.78f),k,(byte)(k*.87f),255);
        }
        if(!wave)foreach(Color32 col in new[]{Color.red,Color.yellow,Color.green,Color.cyan,Color.blue,Color.magenta}){
            var c=Chroma(col);int cx=Coord(c.x),cy=Coord(c.y);
            for(int d=-2;d<=2;d++){output[cy*nx+cx+d]=col;output[(cy+d)*nx+cx]=col;}
        }
        var pic=new Texture2D(nx,ny,TextureFormat.RGB24,false);
        pic.SetPixels32(output);pic.Apply(false,true);return pic;
    }
}
