using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using System.Text.Json;
using static System.Math;

// Squared Euclidean distance between two closed triangles. Include parallel,
// coplanar and degenerate cases. All input positions are Unity world metres.
readonly record struct V(double X,double Y,double Z){
    public static V operator +(V a,V b)=>new(a.X+b.X,a.Y+b.Y,a.Z+b.Z);
    public static V operator -(V a,V b)=>new(a.X-b.X,a.Y-b.Y,a.Z-b.Z);
    public static V operator *(V a,double t)=>new(a.X*t,a.Y*t,a.Z*t);
    public double Dot(V a)=>X*a.X+Y*a.Y+Z*a.Z;
    public double Norm()=>Dot(this);
    public V Cross(V a)=>new(Y*a.Z-Z*a.Y,Z*a.X-X*a.Z,X*a.Y-Y*a.X);
    public static V Lo(V a,V b)=>new(Min(a.X,b.X),Min(a.Y,b.Y),Min(a.Z,b.Z));
    public static V Hi(V a,V b)=>new(Max(a.X,b.X),Max(a.Y,b.Y),Max(a.Z,b.Z));
    public double[] XYZ()=>new[]{X,Y,Z};
}
readonly record struct Bounds(V Lo,V Hi){
    public Bounds Add(Bounds b)=>new(V.Lo(Lo,b.Lo),V.Hi(Hi,b.Hi));
    public double Lower(Bounds b){
        var v=V.Hi(default,V.Hi(Lo-b.Hi,b.Lo-Hi));
        return v.Norm();
    }
}
readonly record struct Triangle(V A,V B,V C,int Id){
    public Bounds Box()=>new(V.Lo(A,V.Lo(B,C)),V.Hi(A,V.Hi(B,C)));
    public V this[int i] => i==0 ? A : i==1 ? B : C;
}
struct Match {
    public double Squared;
    public V P,Q;
    void Keep(V p,V q,bool flip){
        double d=(p-q).Norm();
        if(d<Squared){Squared=d;P=flip?q:p;Q=flip?p:q;}
    }
    static bool Inside(V w,V u,V v,V n,double nn){
        double x=w.Cross(v).Dot(n),y=u.Cross(w).Dot(n);
        return x>=0&&y>=0&&x+y<=nn;
    }
    void Faces(in Triangle a,in Triangle b,bool flip){
        var u=b.B-b.A;var v=b.C-b.A;var n=u.Cross(v);
        double nn=n.Norm();
        if(nn==0)return;
        for(int i=0;i<3;i++){
            V p=a[i],q=a[(i+1)%3],w=p-b.A;
            double dp=w.Dot(n),dq=(q-b.A).Dot(n);
            if(dp*dp<=nn*Squared && Inside(w,u,v,n,nn))
                Keep(p,p-n*(dp/nn),flip);
            if((dp<0&&dq>0)||(dp>0&&dq<0)){
                var cut=p+(q-p)*(dp/(dp-dq));
                if(Inside(cut-b.A,u,v,n,nn)){Squared=0;P=Q=cut;return;}
            }
        }
    }
    public static Match Between(in Triangle a,in Triangle b){
        var m=new Match{Squared=double.PositiveInfinity};
        m.Faces(a,b,false);
        if(m.Squared==0)return m;
        m.Faces(b,a,true);
        if(m.Squared==0)return m;
        for(int i=0;i<3;i++)for(int j=0;j<3;j++){
            V p=a[i],q=b[j],u=a[(i+1)%3]-p,v=b[(j+1)%3]-q,w=p-q;
            double uu=u.Norm(),vv=v.Norm();
            m.Keep(p,vv>0?q+v*Clamp(w.Dot(v)/vv,0,1):q,false);
            m.Keep(uu>0?p-u*Clamp(w.Dot(u)/uu,-1,0):p,q,false);
            var n=u.Cross(v);
            double d=n.Norm();
            if(d>0){
                double s=v.Cross(w).Dot(n)/d,t=u.Cross(w).Dot(n)/d;
                if(s>0&&s<1&&t>0&&t<1)m.Keep(p+u*s,q+v*t,false);
            }
        }
        return m;
    }
}
sealed class Best {
    // A 1 nm tolerance separates touching surfaces from a positive gap.
    public const double Epsilon2=1e-18;
    public Match Match=new Match{Squared=double.PositiveInfinity};
    public int IdA,IdB;
    public List<int[]> Hits=new();
    public double Bound=>Max(Match.Squared,Epsilon2);
    public void Add(in Triangle a,in Triangle b){
        var m=global::Match.Between(a,b);
        if(m.Squared<Match.Squared){Match=m;IdA=a.Id;IdB=b.Id;}
        if(m.Squared<=Epsilon2)Hits.Add(new[]{a.Id,b.Id});
    }
}
sealed class Tree {
    public Bounds Box;
    Tree left,right;
    Triangle[] items;
    public Tree(Triangle[] triangles){
        Box=triangles.Select(t=>t.Box()).Aggregate((x,y)=>x.Add(y));
        if(triangles.Length<=3){items=triangles;return;}
        V span=Box.Hi-Box.Lo;
        double axis(V v)=>span.X>=Max(span.Y,span.Z)?v.X:span.Y>=span.Z?v.Y:v.Z;
        var sorted=triangles.OrderBy(t=>axis(t.A+t.B+t.C)).ToArray();
        int mid=sorted.Length/2;
        left=new Tree(sorted[..mid]);right=new Tree(sorted[mid..]);
    }
    public void Query(in Triangle a,in Bounds box,Best best){
        if(items!=null){
            foreach(var b in items)if(box.Lower(b.Box())<=best.Bound)best.Add(a,b);
        }else{
            double l=box.Lower(left.Box),r=box.Lower(right.Box);
            if(l<r){
                if(l<=best.Bound)left.Query(a,box,best);
                if(r<=best.Bound)right.Query(a,box,best);
            }else{
                if(r<=best.Bound)right.Query(a,box,best);
                if(l<=best.Bound)left.Query(a,box,best);
            }
        }
    }
}
class Measure {
    readonly record struct Face(int A,int B,int C,int Id){
        public Triangle At(V[] v)=>new(v[A],v[B],v[C],Id);
    }
    static Face[] Read(BinaryReader r){
        var f=new Face[r.ReadInt32()];
        for(int k=0;k<f.Length;k++)f[k]=new Face(r.ReadInt32(),r.ReadInt32(),r.ReadInt32(),r.ReadInt32());
        return f;
    }
    static void Main(string[] args){
        if(args.Length==1&&args[0]=="test"){Tests();return;}
        using var r=new BinaryReader(File.OpenRead(args[0]));
        int frames=r.ReadInt32(),size=r.ReadInt32();
        var prop=Read(r);
        var groups=Enumerable.Range(0,r.ReadInt32()).Select(i=>Read(r)).ToArray();
        using var f=File.OpenRead(args[1]);
        using var w=new StreamWriter(File.Open(args[2],FileMode.CreateNew));
        var buf=new float[size*3];
        var data=new V[size];
        for(int tick=0;tick<frames;tick++){
            f.ReadExactly(System.Runtime.InteropServices.MemoryMarshal.AsBytes(buf.AsSpan()));
            for(int i=0,j=0;i<size;i++,j+=3)data[i]=new(buf[j],buf[j+1],buf[j+2]);
            var tree=new Tree(prop.Select(p=>p.At(data)).ToArray());
            var results=new List<object>();
            foreach(var group in groups){
                var best=new Best();
                foreach(var face in group){
                    var tri=face.At(data);
                    var box=tri.Box();
                    if(box.Lower(tree.Box)<=best.Bound)tree.Query(tri,box,best);
                }
                results.Add(new{gapMm=1000*Sqrt(best.Match.Squared),near=new[]{best.IdA,best.IdB},
                    points=new[]{best.Match.P.XYZ(),best.Match.Q.XYZ()},pairs=best.Hits});
            }
            w.WriteLine(JsonSerializer.Serialize(new{tick,results}));
        }
        if(f.Position!=f.Length)throw new InvalidDataException("Extra vertex data");
    }
    static void Tests(){
        void Verify(Triangle a,Triangle b,double gap){
            foreach(var pair in new[]{(a,b),(b,a)}){
                var m=Match.Between(pair.Item1,pair.Item2);
                if(Abs(Sqrt(m.Squared)-gap)>1e-10||Abs((m.P-m.Q).Norm()-m.Squared)>1e-10)
                    throw new Exception($"Expected {gap}, observed {Sqrt(m.Squared)}");
            }
        }
        Triangle plane=new(new(0,0,0),new(1,0,0),new(0,1,0),1);
        Verify(plane,new(new(.2,.2,-1),new(.3,.2,1),new(.2,.3,1),2),0);
        Verify(plane,new(new(.2,.2,0),new(.3,.2,0),new(.2,.3,0),2),0);
        Verify(plane,new(new(.2,.2,2),new(.3,.2,3),new(.2,.3,3),2),2);
        Verify(plane,new(new(-.2,-1,.5),new(.9,.2,.5),new(.9,-1,1),2),.5);
        Verify(plane,new(new(1,1,0),new(1,1,0),new(1,1,0),2),Sqrt(.5));
        Verify(plane,new(new(0,-.1,0),new(1,-.1,0),new(1,-.1,0),2),.1);
        Console.WriteLine("triangle distance fixtures passed");
    }
}
