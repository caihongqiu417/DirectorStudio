// CPU inspection cameras, with the captured triangles and body guides in one depth buffer.
using System;
using System.IO;
using System.Numerics;
using System.Runtime.InteropServices;
using System.Text;
using V=System.Numerics.Vector3;

sealed class View {
    const int W=1344,H=684;
    readonly byte[] output=new byte[W*H*3/4];
    readonly V[] pixel=new V[W*H];
    readonly float[] depth=new float[W*H];
    static readonly V Lamp=V.Normalize(new V(-.32f,-.63f,.83f));
    static readonly V[] tones={new(245,158,78),new(50,197,181)};
    V center,right,up,eye;
    float zoom;

    V Project(V point){
        V d=(point-center)*zoom;
        return new(W*.5f+V.Dot(d,right),H*.5f-V.Dot(d,up),V.Dot(d,eye));
    }
    static V Shade(V baseColor,V n){
        float f=.45f+.54f*Math.Max(0,V.Dot(n,Lamp));
        return V.Min(new V(255),baseColor*f+new V(18,25,32)*(1-Math.Abs(n.Z)));
    }
    void Triangle(V a,V b,V c,V tone){
        var lo=V.Min(a,V.Min(b,c));var hi=V.Max(a,V.Max(b,c));
        if(lo.X>=W||lo.Y>=H||hi.X<0||hi.Y<0)return;
        V u=b-a,v=c-a,n=V.Cross(u,v);
        if(Math.Abs(n.Z)<1e-8f)return;
        var color=Shade(tone,V.Normalize(n)*Math.Sign(n.Z));
        float inv=1/n.Z;
        int x0=Math.Max(0,(int)Math.Ceiling(lo.X)),x1=Math.Min(W-1,(int)hi.X);
        int y0=Math.Max(0,(int)Math.Ceiling(lo.Y)),y1=Math.Min(H-1,(int)hi.Y);
        for(int y=y0;y<=y1;y++)for(int x=x0;x<=x1;x++){
            float p=((x-a.X)*v.Y-(y-a.Y)*v.X)*inv,q=((y-a.Y)*u.X-(x-a.X)*u.Y)*inv;
            if(p<0||q<0||p+q>1)continue;
            int k=y*W+x;
            float z=a.Z+p*u.Z+q*v.Z;
            if(z<=depth[k])continue;
            depth[k]=z;
            pixel[k]=color;
        }
    }
    void Link(V a,V b,float radius,V color){
        V d=b-a;
        float div=1/Math.Max(1e-8f,d.X*d.X+d.Y*d.Y);
        int x0=Math.Max(0,(int)(Math.Min(a.X,b.X)-radius)),x1=Math.Min(W-1,(int)(Math.Max(a.X,b.X)+radius));
        int y0=Math.Max(0,(int)(Math.Min(a.Y,b.Y)-radius)),y1=Math.Min(H-1,(int)(Math.Max(a.Y,b.Y)+radius));
        for(int y=y0;y<=y1;y++)for(int x=x0;x<=x1;x++){
            float t=Math.Clamp(((x-a.X)*d.X+(y-a.Y)*d.Y)*div,0,1);
            V p=a+d*t;
            float dx=x-p.X,dy=y-p.Y,ds=radius*radius-dx*dx-dy*dy;
            if(ds<0)continue;
            int k=y*W+x;float dz=MathF.Sqrt(ds);
            if(p.Z+dz<=depth[k])continue;
            depth[k]=p.Z+dz;
            pixel[k]=Shade(color,new V(dx,dy,dz)/radius);
        }
    }
    static V Read(BinaryReader input)=>new(input.ReadSingle(),input.ReadSingle(),input.ReadSingle());
    void Paint(Stream target,bool close,int sign,V wide,float wideScale,V focus,float closeScale,V axis,
               (V a,V b,float radius,int group,float light)[] links,(V[] points,V color)[] groups){
        center=close?focus:wide;
        zoom=close?closeScale:wideScale;
        var facing=V.Cross(V.UnitY,axis);
        eye=V.Normalize((facing+(close?-.19f:.09f)*axis)*sign+V.UnitY*(close?.71f:.15f));
        right=V.Normalize(V.Cross(eye,V.UnitY));
        up=V.Cross(right,eye);
        Array.Fill(depth,float.NegativeInfinity);
        var upper=new V(19,31,44);var lower=new V(33,47,61);
        for(int y=0;y<H;y++){
            var baseColor=V.Lerp(upper,lower,(float)y/H);
            for(int x=0;x<W;x++){
                float line=0;
                if(!close){
                    V v=center+(right*(x-W*.5f)+up*(H*.5f-y))/zoom;
                    v-=eye*(v.Y/eye.Y);
                    if(Math.Abs(v.Z-center.Z)<2&&Math.Abs(v.X-center.X)<2){
                        if(Math.Abs(v.X*4-MathF.Round(v.X*4))<.008||Math.Abs(v.Z*4-MathF.Round(v.Z*4))<.028)line=12;
                        else line=4;
                    }
                }
                pixel[y*W+x]=baseColor+new V(line);
            }
        }
        if(!close)foreach(var link in links)
            Link(Project(link.a),Project(link.b),link.radius*zoom,tones[link.group]*link.light);
        foreach(var (points,color) in groups)
            for(int i=0;i<points.Length;i+=3)
                Triangle(Project(points[i]),Project(points[i+1]),Project(points[i+2]),color);
        int ix=0;
        for(int y=0;y<H;y+=2)for(int x=0;x<W;x+=2){
            int k=y*W+x;
            var rgb=(pixel[k]+pixel[k+1]+pixel[k+W]+pixel[k+W+1])*.25f;
            output[ix++]=(byte)rgb.X;output[ix++]=(byte)rgb.Y;output[ix++]=(byte)rgb.Z;
        }
        target.Write(output);
    }
    static void Main(){
        using var input=new BinaryReader(Console.OpenStandardInput());
        using var dest=Console.OpenStandardOutput();
        var camera=new View();
        for(int frame=input.ReadInt32();frame>=0;frame=input.ReadInt32()){
            V wide=Read(input),near=Read(input),axis=Read(input);
            float wideScale=input.ReadSingle(),closeScale=input.ReadSingle();
            var links=new (V,V,float,int,float)[input.ReadInt32()];
            for(int i=0;i<links.Length;i++)links[i]=(Read(input),Read(input),input.ReadSingle(),input.ReadInt32(),input.ReadSingle());
            if(input.ReadInt32()!=frame)throw new InvalidDataException("Mesh sample out of order");
            var parts=new System.Collections.Generic.List<(V[],V)>();
            for(int g=0;g<5;g++){
                int n=input.ReadInt32();
                for(int p=0;p<n;p++){
                    string material=Encoding.UTF8.GetString(input.ReadBytes(input.ReadInt32())).ToLowerInvariant();
                    V color=g==4?(p==0?new(236,239,248):new(180,205,240)):
                        material.Contains("glove")?tones[g/2]*.82f:g<2?new(255,198,142):new(116,237,223);
                    var xyz=new V[input.ReadInt32()*3];
                    input.BaseStream.ReadExactly(MemoryMarshal.AsBytes(xyz.AsSpan()));
                    parts.Add((xyz,color));
                }
            }
            var groups=parts.ToArray();
            foreach(int side in new[]{1,-1})
                foreach(bool close in new[]{false,true})
                    camera.Paint(dest,close,side,wide,wideScale,near,closeScale,axis,links,groups);
            dest.Flush();
        }
    }
}
