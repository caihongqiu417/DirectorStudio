// Two orthographic CPU views. Same basis, scale and centre as the archived review.
using System;
using System.IO;

class Draw {
    const int W=400,H=218;
    readonly double[] z=new double[W*H];
    readonly byte[] rgb=new byte[W*H*3];
    void Paint(V a,V b,V c,V color){
        int left=Math.Max(0,(int)Math.Ceiling(Math.Min(a.x,Math.Min(b.x,c.x))));
        int right=Math.Min(W-1,(int)Math.Floor(Math.Max(a.x,Math.Max(b.x,c.x))));
        int lo=Math.Max(0,(int)Math.Ceiling(Math.Min(a.y,Math.Min(b.y,c.y))));
        int hi=Math.Min(H-1,(int)Math.Floor(Math.Max(a.y,Math.Max(b.y,c.y))));
        if(lo>hi||left>right)return;
        V e=b-a,f=c-a,n=e.Cross(f);
        if(Math.Abs(n.z)<1e-10)return;
        double inv=1/n.z;
        if(n.z<0)n=n*(-1);
        double shade=.43+.57*Math.Max(0,n.Dot(new V(-.34,-.66,.67))/Math.Sqrt(n.Norm2()));
        V col=color*shade;
        for(int y=lo;y<=hi;y++)for(int x=left;x<=right;x++){
            double u=((x-a.x)*f.y-(y-a.y)*f.x)*inv,v=(e.x*(y-a.y)-e.y*(x-a.x))*inv;
            if(u<0||v<0||u+v>1)continue;
            int idx=y*W+x;
            double d=a.z+e.z*u+f.z*v;
            if(d<=z[idx])continue;
            z[idx]=d;
            rgb[idx*3]=(byte)col.x;rgb[idx*3+1]=(byte)col.y;rgb[idx*3+2]=(byte)col.z;
        }
    }
    void View(Mesh[] meshes,V center,int sign,Stream output){
        for(int j=0;j<W*H;j++){
            z[j]=double.NegativeInfinity;
            int grid=j%W%30==0||j/W%30==0?8:0;
            rgb[j*3]=(byte)(24+grid);rgb[j*3+1]=(byte)(34+grid);rgb[j*3+2]=(byte)(49+grid);
        }
        for(int j=0;j<meshes.Length;j++){
            V color=j==4?new V(213,225,253):j<2?new V(247,179,109):new V(91,226,203);
            Mesh m=meshes[j];
            var p=new V[m.vertices.Length];
            for(int i=0;i<p.Length;i++){
                V d=(m.vertices[i]-center)*600;
                p[i]=new V(200+sign*d.x,109-.8*d.y+sign*.6*d.z,.6*d.y+sign*.8*d.z);
            }
            foreach(ref Triangle t in m.triangles.AsSpan()){
                Paint(p[t.i],p[t.j],p[t.k],t.includesWrist?color*.70:color);
            }
        }
        output.Write(rgb);
    }
    public static void Main(string[] args){
        using var hands=new BinaryReader(File.OpenRead(args[0]));
        using var obj=new BinaryReader(File.OpenRead(args[1]));
        using var center=new BinaryReader(File.OpenRead(args[2]));
        using var output=File.Create(args[3]);
        var meshes=new Mesh[5];
        for(int j=0;j<5;j++)meshes[j]=new Mesh(j==4?obj:hands,j==4);
        int frames=hands.ReadInt32();
        var camera=new Draw();
        for(int t=0;t<frames;t++){
            for(int j=0;j<5;j++)meshes[j].Sample(j==4?obj:hands,j==4,args[4]=="mirror",false);
            var c=new V(center.ReadDouble(),center.ReadDouble(),center.ReadDouble());
            camera.View(meshes,c,-1,output);
            camera.View(meshes,c,1,output);
        }
    }
}
