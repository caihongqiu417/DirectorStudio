// Standalone double precision BVH audit, single CPU thread, no Unity dependency.
using System;
using System.IO;
using System.Collections.Generic;
using System.Text.Json;

readonly struct V {
    public readonly double x,y,z;
    public V(double x,double y,double z){this.x=x;this.y=y;this.z=z;}
    public double At(int axis)=>axis==0?x:axis==1?y:z;
    public static V operator+(V a,V b)=>new V(a.x+b.x,a.y+b.y,a.z+b.z);
    public static V operator-(V a,V b)=>new V(a.x-b.x,a.y-b.y,a.z-b.z);
    public static V operator*(V a,double f)=>new V(a.x*f,a.y*f,a.z*f);
    public static V Min(V a,V b)=>new V(Math.Min(a.x,b.x),Math.Min(a.y,b.y),Math.Min(a.z,b.z));
    public static V Max(V a,V b)=>new V(Math.Max(a.x,b.x),Math.Max(a.y,b.y),Math.Max(a.z,b.z));
    public double Dot(V b)=>x*b.x+y*b.y+z*b.z;
    public double Norm2()=>Dot(this);
    public V Cross(V b)=>new V(y*b.z-z*b.y,z*b.x-x*b.z,x*b.y-y*b.x);
}

struct Triangle {
    public int i,j,k;
    public string material;
    public bool includesWrist;
    public V a,b,c,low,high;
    public void Refit(V[] points){
        a=points[i];b=points[j];c=points[k];
        low=V.Min(a,V.Min(b,c));high=V.Max(a,V.Max(b,c));
    }
    // Endpoints and edge pairs are evaluated separately.
    static double Face(in Triangle t,in Triangle s){
        V u=t.b-t.a,v=t.c-t.a,n=u.Cross(v);
        double nn=n.Norm2();
        if(nn<1e-32)return double.MaxValue;
        double best=double.MaxValue;
        V start=s.a-t.a;
        for(int i=0;i<3;i++){
            V finish=(i==0?s.b:i==1?s.c:s.a)-t.a;
            double d=start.Dot(n),e=finish.Dot(n);
            double u0=start.Cross(v).Dot(n),v0=u.Cross(start).Dot(n);
            if(u0>=0&&v0>=0&&u0+v0<=nn) best=Math.Min(best,d*d/nn);
            if((d<=0&&e>=0||d>=0&&e<=0)&&d!=e){
                V p=start+(finish-start)*(d/(d-e));
                double x=p.Cross(v).Dot(n),y=u.Cross(p).Dot(n);
                if(x>=0&&y>=0&&x+y<=nn)return 0;
            }
            start=finish;
        }
        return best;
    }
    static double Edge(V a,V b,V c,V d){
        V u=b-a,v=d-c,w=a-c;
        double aa=u.Dot(u),bb=v.Dot(v),ab=u.Dot(v),aw=u.Dot(w),bw=v.Dot(w);
        double det=aa*bb-ab*ab;
        double s=det>1e-32?Math.Clamp((ab*bw-bb*aw)/det,0,1):0;
        double t=bb>1e-30?(ab*s+bw)/bb:0;
        if(t<0||bb<=1e-30){
            t=0;s=aa>1e-30?Math.Clamp(-aw/aa,0,1):0;
        }else if(t>1){
            t=1;s=aa>1e-30?Math.Clamp((ab-aw)/aa,0,1):0;
        }
        return (w+u*s-v*t).Norm2();
    }
    public static double Distance(in Triangle a,in Triangle b){
        double d=Face(a,b);
        if(d==0)return 0;
        d=Math.Min(d,Face(b,a));
        if(d==0)return 0;
        for(int i=0;i<3;i++){
            V x=i==0?a.a:i==1?a.b:a.c,y=i==0?a.b:i==1?a.c:a.a;
            d=Math.Min(d,Edge(x,y,b.a,b.b));
            d=Math.Min(d,Edge(x,y,b.b,b.c));
            d=Math.Min(d,Edge(x,y,b.c,b.a));
        }
        return d;
    }
}

class Tree {
    public V low,high;
    public Triangle[] tri;
    public int start,end;
    public Tree left,right;
    public Tree(Triangle[] t,int l,int r){
        tri=t;start=l;end=r;
        Refit();
        if(r-l<=6)return;
        var span=high-low;
        int axis=span.x>span.y?0:1;
        if(span.z>span.At(axis))axis=2;
        Array.Sort(tri,l,r-l,Comparer<Triangle>.Create((a,b)=>
            (a.high.At(axis)+a.low.At(axis)).CompareTo(b.high.At(axis)+b.low.At(axis))));
        int m=(l+r)/2;
        left=new Tree(tri,l,m);right=new Tree(tri,m,r);
    }
    public void Refit(){
        if(left!=null){
            left.Refit();right.Refit();
            low=V.Min(left.low,right.low);high=V.Max(left.high,right.high);
        }else{
            low=tri[start].low;high=tri[start].high;
            for(int i=start+1;i<end;i++){low=V.Min(low,tri[i].low);high=V.Max(high,tri[i].high);}
        }
    }
}

class Pair {
    public Pair(bool overlapsOnly=false){if(overlapsOnly)best=0;}
    public int count;
    public Dictionary<string,int> byMaterial=new Dictionary<string,int>();
    public string nearest;
    double best=double.MaxValue;
    public double gapMm=>Math.Sqrt(best)*1000;
    static double Bound(V a,V b,V c,V d)=>V.Max(default,V.Max(a-d,c-b)).Norm2();
    public void Walk(Tree a,Tree b){
        if(a.left==null&&b.left==null){
            for(int i=a.start;i<a.end;i++)
            for(int j=b.start;j<b.end;j++){
                ref Triangle x=ref a.tri[i];ref Triangle y=ref b.tri[j];
                if(Bound(x.low,x.high,y.low,y.high)>best) continue;
                double d=Triangle.Distance(x,y);
                if(d<best){best=d;nearest=x.material+" / "+y.material;}
                if(d==0){
                    string k=x.material+" / "+y.material;
                    count++;
                    byMaterial.TryGetValue(k,out int old);
                    byMaterial[k]=old+1;
                }
            }
            return;
        }
        bool split=b.left==null||a.left!=null&&(a.high-a.low).Norm2()>(b.high-b.low).Norm2();
        Tree first=split?a.left:b.left,second=split?a.right:b.right,other=split?b:a;
        double d1=Bound(first.low,first.high,other.low,other.high),d2=Bound(second.low,second.high,other.low,other.high);
        if(d1>d2){(first,second)=(second,first);(d1,d2)=(d2,d1);}
        if(d1<=best) Walk(split?first:a,split?b:first);
        if(d2<=best) Walk(split?second:a,split?b:second);
    }
}

class Mesh {
    internal readonly V[] vertices;
    internal readonly Triangle[] triangles;
    public Tree tree;
    public Mesh(BinaryReader f,bool prop){
        var t=new List<Triangle>();
        int total=0,parts=prop?1:f.ReadInt32();
        for(int p=0;p<parts;p++){
            string label=prop?"object":f.ReadString();
            int n=f.ReadInt32(),m=prop?n:f.ReadInt32();
            bool pad=!prop && Array.IndexOf(f.ReadBytes(n),(byte)0)>=0;
            for(int j=0;j<m;j+=3){
                int a=prop?j:f.ReadInt32(),b=prop?j+1:f.ReadInt32(),c=prop?j+2:f.ReadInt32();
                t.Add(new Triangle{i=total+a,j=total+b,k=total+c,material=label,includesWrist=pad});
            }
            total+=n;
        }
        vertices=new V[total];triangles=t.ToArray();
    }
    public void Sample(BinaryReader f,bool prop,bool mirror,bool refit=true){
        for(int i=0;i<vertices.Length;i++){
            V a=prop?new V(f.ReadDouble(),f.ReadDouble(),f.ReadDouble()):new V(-f.ReadSingle(),f.ReadSingle(),f.ReadSingle());
            vertices[i]=mirror?new V(-a.x+.375,a.y,a.z-.25):a;
        }
        if(refit)Update();
    }
    public void Update(){
        for(int j=0;j<triangles.Length;j++)triangles[j].Refit(vertices);
        if(tree==null)tree=new Tree(triangles,0,triangles.Length);
        else tree.Refit();
    }
    public static void Main(string[] args){
        using var hands=new BinaryReader(File.OpenRead(args[0]));
        using var obj=new BinaryReader(File.OpenRead(args[1]));
        bool mirror=args[3]=="mirror";
        var meshes=new Mesh[5];
        for(int j=0;j<5;j++)meshes[j]=new Mesh(j==4?obj:hands,j==4);
        int n=hands.ReadInt32();
        var options=new JsonSerializerOptions{IncludeFields=true};
        using var output=new StreamWriter(args[2]);
        for(int t=0;t<n;t++){
            for(int j=0;j<5;j++)meshes[j].Sample(j==4?obj:hands,j==4,mirror);
            var row=new Dictionary<string,Pair>();
            for(int a=0;a<4;a++)for(int b=a+1;b<5;b++){
                var stat=new Pair();
                stat.Walk(meshes[a].tree,meshes[b].tree);
                row[a+"-"+b]=stat;
            }
            output.WriteLine(JsonSerializer.Serialize(row,options));
        }
        if(hands.BaseStream.Position!=hands.BaseStream.Length||obj.BaseStream.Position!=obj.BaseStream.Length)
            throw new InvalidDataException("Frame count differs from mesh stream");
    }
}
