using System;
using System.IO;
using System.Text;
using System.Numerics;
using V = System.Numerics.Vector3;

// Orthographic inspection views with a two-sided depth buffer. Read only
// vertices exported after Unity's final BakeMesh; no pose animation here.
class Raster
{
    const int W=960,H=552;
    readonly float[] z=new float[W*H];
    readonly byte[] rgb=new byte[W*H*3], half=new byte[W*H*3/4];
    readonly V light=Vector3.Normalize(new V(-.4f,-.6f,.68f));
    V up,right,depth,center;
    float scale;
    V ToView(V world){
        V p=(world-center)*scale;
        return new V(W*.5f+V.Dot(p,right),H*.5f-V.Dot(p,up),V.Dot(p,depth));
    }
    void Draw(V a,V b,V c,V color){
        int x1=Math.Max(0,(int)MathF.Ceiling(MathF.Min(a.X,MathF.Min(b.X,c.X))));
        int x2=Math.Min(W-1,(int)MathF.Floor(MathF.Max(a.X,MathF.Max(b.X,c.X))));
        if(x2<x1)return;
        int y1=Math.Max(0,(int)MathF.Ceiling(MathF.Min(a.Y,MathF.Min(b.Y,c.Y))));
        int y2=Math.Min(H-1,(int)MathF.Floor(MathF.Max(a.Y,MathF.Max(b.Y,c.Y))));
        if(y2<y1)return;
        V e=b-a,f=c-a,n=V.Cross(e,f);
        if(Math.Abs(n.Z)<1e-8f)return;
        float inv=1/n.Z;
        n=V.Normalize(n)*(n.Z<0?-1:1);
        var lum=.45f+.55f*Math.Max(0,V.Dot(n,light));
        V face=V.Min(new V(255),color*lum+new V(10,14,22)*(1-Math.Abs(n.Z)));
        for(int y=y1;y<=y2;y++){
            for(int x=x1;x<=x2;x++){
                float u=((x-a.X)*f.Y-(y-a.Y)*f.X)*inv;
                float v=((y-a.Y)*e.X-(x-a.X)*e.Y)*inv;
                if(u<0||v<0||u+v>1)continue;
                float d=a.Z+u*e.Z+v*f.Z;
                int idx=y*W+x;
                if(d<=z[idx])continue;
                z[idx]=d;
                rgb[idx*3]=(byte)face.X;rgb[idx*3+1]=(byte)face.Y;rgb[idx*3+2]=(byte)face.Z;
            }
        }
    }
    static V Read(BinaryReader r) => new V(r.ReadSingle(),r.ReadSingle(),r.ReadSingle());
    static (V[] points,V[] colors) Load(BinaryReader r){
        var vertices=new System.Collections.Generic.List<V>();
        var colors=new System.Collections.Generic.List<V>();
        for(int channel=0;channel<5;channel++){
            int count=r.ReadInt32();
            for(int p=0;p<count;p++){
                string label=Encoding.UTF8.GetString(r.ReadBytes(r.ReadInt32()));
                bool glove=label.ToLowerInvariant().Contains("glove");
                V c=channel==4 ? (p==0?new V(198,220,255):new V(237,242,255)) :
                    channel<2 ? (glove?new V(242,142,73):new V(255,204,154)) :
                    (glove?new V(50,179,181):new V(108,237,215));
                int triangles=r.ReadInt32();
                for(int i=0;i<triangles;i++){
                    vertices.Add(Read(r));vertices.Add(Read(r));vertices.Add(Read(r));colors.Add(c);
                }
            }
        }
        return (vertices.ToArray(),colors.ToArray());
    }
    void View(Stream dst,V[] vertices,V[] colors,V target,bool close,int sign){
        center=close?target:new V(0,.77f,-.05f);
        scale=close?1560:310;
        depth=V.Normalize(close?new V(sign*.96f,.22f,-sign*.27f):new V(0,.44f,-sign*.9f));
        right=V.Normalize(V.Cross(depth,V.UnitY));
        up=V.Cross(right,depth);
        Array.Fill(z,float.NegativeInfinity);
        int grid=close?78:62;
        for(int i=0;i<z.Length;i++){
            int x=i%W,y=i/W;
            int line=(x+grid-W/2%grid)%grid<2||(y+grid-H/2%grid)%grid<2?9:0;
            rgb[3*i]=(byte)(21+line);rgb[3*i+1]=(byte)(33+line);rgb[3*i+2]=(byte)(49+line);
        }
        for(int i=0;i<colors.Length;i++){
            V a=ToView(vertices[3*i]),b=ToView(vertices[3*i+1]),c=ToView(vertices[3*i+2]);
            Draw(a,b,c,colors[i]);
        }
        int off=0;
        for(int y=0;y<H;y+=2)for(int x=0;x<W;x+=2)
            for(int k=0;k<3;k++){
                int i=3*(y*W+x)+k;
                half[off++]=(byte)((rgb[i]+rgb[i+3]+rgb[i+3*W]+rgb[i+3*W+3]+2)/4);
            }
        dst.Write(half);
    }
    public static void Main(string[] args){
        var camera=new Raster();
        using var anchor=new BinaryReader(File.OpenRead(args[0]));
        using var input=new BinaryReader(File.OpenRead(args[1]));
        using var result=File.Open(args[2],FileMode.CreateNew);
        int index=0;
        while(input.BaseStream.Position<input.BaseStream.Length){
            if(input.ReadInt32()!=index++)throw new InvalidDataException();
            input.ReadSingle();input.ReadSingle();
            var mesh=Load(input);
            V target=Read(anchor);
            foreach(int sign in new[]{1,-1}){
                camera.View(result,mesh.points,mesh.colors,target,false,sign);
                camera.View(result,mesh.points,mesh.colors,target,true,sign);
            }
        }
    }
}
