using System;
using System.IO;
using System.Numerics;
using static System.MathF;
using V=System.Numerics.Vector3;

// Offline, orthographic, two-sided depth rasterizer. All distances in Unity metres.
sealed class Draw {
    const int W=744*2, MaxH=402*2;
    int H;
    float scale,floor;
    V eye,right,up,focus;
    readonly V lamp=V.Normalize(new(-.51f,-.74f,.54f));
    readonly float[] depth=new float[W*MaxH];
    readonly byte[] pixels=new byte[3*W*MaxH],result=new byte[3*W*MaxH/4];
    readonly V[] colors={new(149,193,214),new(73,206,185),new(129,153,205),new(209,225,245),
        new(99,145,178),new(207,143,78),new(255,195,114),new(255,87,90),new(243,190,153)};
    readonly record struct Face(int I,int J,int K,int Id,int Color);
    static V Read(BinaryReader r)=>new(r.ReadSingle(),r.ReadSingle(),r.ReadSingle());
    V Project(V point){
        var p=(point-focus)*scale;
        return new(W*.5f+V.Dot(p,right),H*.5f-V.Dot(p,up),V.Dot(p,eye));
    }
    void Camera(bool close,int sign,V center){
        H=2*(close?402:284);
        scale=close?880:258;
        eye=V.Normalize(new(sign*.14f,close?.30f:.235f,-sign*.99f));
        right=V.Normalize(V.Cross(eye,V.UnitY));up=V.Cross(right,eye);
        focus=center;
    }
    void Put(int id,V c){
        pixels[3*id]=(byte)c.X;pixels[3*id+1]=(byte)c.Y;pixels[3*id+2]=(byte)c.Z;
    }
    void Ground(bool close,V[] joints,V box) {
        float step=close?.10f:.50f;
        for(int y=0;y<H;y++){
            float above=(H*.5f-y)/scale;
            float d=(floor-focus.Y-above*up.Y)/eye.Y;
            var row=focus+up*above+eye*d;
            float fade=1/(1+2*Abs(d));
            V baseColor=new V(16,27,43)+new V(21,33,44)*fade;
            for(int x=0;x<W;x++){
                int i=W*y+x;
                depth[i]=d*scale;
                V p=row+right*((x-W*.5f)/scale);
                float u=p.X/step,v=p.Z/step;
                float g=Min(Abs(u-Round(u))*step,Abs(v-Round(v))*step*eye.Y);
                float line=Max(0,1-g*scale*.52f);
                Put(i,baseColor+new V(17,24,29)*(line*(.23f+fade)));
            }
        }
        // Soft contact shadows on the reference plane. These do not affect measured distances.
        void Shadow(V pt,float radius,float factor) {
            pt.Y=floor;
            V center=Project(pt);
            float a=radius*scale,b=a*eye.Y;
            int lo=Math.Max(0,(int)(center.X-a)),hi=Math.Min(W-1,(int)(center.X+a));
            int start=Math.Max(0,(int)(center.Y-b)),end=Math.Min(H-1,(int)(center.Y+b));
            for(int y=start;y<=end;y++)for(int x=lo;x<=hi;x++){
                var u=(x-center.X)/a;var v=(y-center.Y)/b;
                float t=1-u*u-v*v;
                if(t<=0)continue;
                float light=1-factor*t*t;
                int k=3*(W*y+x);
                for(int off=0;off<3;off++)pixels[k+off]=(byte)(pixels[k+off]*light);
            }
        }
        Shadow(box,.305f,.74f);
        for(int k=0;k<joints.Length;k++)if(joints[k].Y<floor+.25f)Shadow(joints[k],.22f,.40f);
    }
    void Triangle(V a,V b,V c,V color){
        int x0=Math.Max(0,(int)Ceiling(Min(a.X,Min(b.X,c.X))));
        int x1=Math.Min(W-1,(int)Floor(Max(a.X,Max(b.X,c.X))));
        int y0=Math.Max(0,(int)Ceiling(Min(a.Y,Min(b.Y,c.Y))));
        int y1=Math.Min(H-1,(int)Floor(Max(a.Y,Max(b.Y,c.Y))));
        if(x0>x1||y0>y1)return;
        V u=b-a,v=c-a,n=V.Cross(u,v);
        if(Abs(n.Z)<1e-9f)return;
        float s=1/n.Z;
        n=V.Normalize(n)*(n.Z<0?-1:1);
        float lit=Max(0,V.Dot(n,lamp));
        float rim=1-n.Z;
        V fill=V.Min(new(255),color*(.48f+.53f*lit)+new V(22,32,45)*(rim*rim));
        for(int y=y0;y<=y1;y++)for(int x=x0;x<=x1;x++){
            float i=((x-a.X)*v.Y-(y-a.Y)*v.X)*s;
            float j=((y-a.Y)*u.X-(x-a.X)*u.Y)*s;
            if(i<0||j<0||i+j>1)continue;
            float d=a.Z+u.Z*i+v.Z*j;
            int at=y*W+x;
            if(d<=depth[at])continue;
            depth[at]=d;Put(at,fill);
        }
    }
    void Bone(V from,V to,float size,V color){
        V a=Project(from),b=Project(to),v=b-a;
        float r=size*scale;
        int x0=Math.Max(0,(int)(Min(a.X,b.X)-r)),x1=Math.Min(W-1,(int)(Max(a.X,b.X)+r));
        int y0=Math.Max(0,(int)(Min(a.Y,b.Y)-r)),y1=Math.Min(H-1,(int)(Max(a.Y,b.Y)+r));
        float l=Max(.000001f,v.X*v.X+v.Y*v.Y);
        for(int y=y0;y<=y1;y++)for(int x=x0;x<=x1;x++){
            float t=Math.Clamp(((x-a.X)*v.X+(y-a.Y)*v.Y)/l,0,1);
            V p=a+v*t;
            float h=r*r-(x-p.X)*(x-p.X)-(y-p.Y)*(y-p.Y);
            if(h<0)continue;
            float z=Sqrt(h);int at=y*W+x;
            if(p.Z+z<=depth[at])continue;
            V n=new V(x-p.X,y-p.Y,z)/r;
            Put(at,V.Min(new(255),color*(.45f+.63f*Max(0,V.Dot(lamp,n)))));
            depth[at]=p.Z+z;
        }
    }
    void Save(Stream dst){
        int k=0;
        for(int y=0;y<H;y+=2)for(int x=0;x<W;x+=2)for(int c=0;c<3;c++){
            int i=3*(y*W+x)+c;
            result[k++]=(byte)((pixels[i]+pixels[i+3]+pixels[i+3*W]+pixels[i+3*W+3]+2)/4);
        }
        dst.Write(result,0,k);
    }
    void Render(BinaryReader f,Stream dst){
        int length=f.ReadInt32(),count=f.ReadInt32(),triangles=f.ReadInt32();
        floor=f.ReadSingle();
        V wide=Read(f);
        int bones=f.ReadInt32(),edges=f.ReadInt32();
        var sticks=new (int a,int b,float r,int color)[edges];
        for(int i=0;i<edges;i++)sticks[i]=(f.ReadInt32(),f.ReadInt32(),f.ReadSingle(),f.ReadInt32());
        var topology=new Face[triangles];
        for(int i=0;i<triangles;i++)topology[i]=new(f.ReadInt32(),f.ReadInt32(),f.ReadInt32(),f.ReadInt32(),f.ReadInt32());
        V[] p=new V[count],view=new V[count],joints=new V[bones];
        var hot=new System.Collections.Generic.HashSet<int>();
        for(int t=0;t<length;t++){
            var center=Read(f);var box=Read(f);
            for(int i=0;i<bones;i++)joints[i]=Read(f);
            hot.Clear();
            int marked=f.ReadInt32();
            for(int i=0;i<marked;i++)hot.Add(f.ReadInt32());
            f.BaseStream.ReadExactly(System.Runtime.InteropServices.MemoryMarshal.AsBytes(p.AsSpan()));
            foreach(int sign in new[]{1,-1})foreach(bool close in new[]{false,true}){
                Camera(close,sign,close?center:wide);
                Ground(close,joints,box);
                if(!close)foreach(var b in sticks)Bone(joints[b.a],joints[b.b],b.r,colors[b.color]);
                for(int i=0;i<p.Length;i++)view[i]=Project(p[i]);
                foreach(var face in topology){
                    bool prop=face.Color==5||face.Color==6;
                    if(!close&&!prop)continue;
                    var color=close&&hot.Contains(face.Id)?colors[7]:colors[face.Color];
                    Triangle(view[face.I],view[face.J],view[face.K],color);
                }
                Save(dst);
            }
        }
        if(f.BaseStream.Position!=f.BaseStream.Length)throw new InvalidDataException();
    }
    public static void Main(string[] args){
        using var f=new BinaryReader(File.OpenRead(args[0]));
        using var output=File.Open(args[1],FileMode.CreateNew);
        new Draw().Render(f,output);
    }
}
