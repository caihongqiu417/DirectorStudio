using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Text.Json;

// Captured positions are binary32 in metres. Use binary64 for all bounds.
readonly record struct P(double X,double Y,double Z) {
    public static P operator +(P a,P b)=>new(a.X+b.X,a.Y+b.Y,a.Z+b.Z);
    public static P operator -(P a,P b)=>new(a.X-b.X,a.Y-b.Y,a.Z-b.Z);
    public static P operator *(P a,double s)=>new(a.X*s,a.Y*s,a.Z*s);
    public static double Dot(P a,P b)=>a.X*b.X+a.Y*b.Y+a.Z*b.Z;
    public static P Cross(P a,P b)=>new(a.Y*b.Z-a.Z*b.Y,a.Z*b.X-a.X*b.Z,a.X*b.Y-a.Y*b.X);
    public static P Min(P a,P b)=>new(Math.Min(a.X,b.X),Math.Min(a.Y,b.Y),Math.Min(a.Z,b.Z));
    public static P Max(P a,P b)=>new(Math.Max(a.X,b.X),Math.Max(a.Y,b.Y),Math.Max(a.Z,b.Z));
    public double Axis(int k)=>k==0?X:k==1?Y:Z;
    public double Length()=>Math.Sqrt(Dot(this,this));
}

readonly record struct Tri(P A,P B,P C) {
    public P V(int k)=>k==0?A:k==1?B:C;
    public P Edge(int k)=>V((k+1)%3)-V(k);
    public P Normal()=>P.Cross(B-A,C-A);
    public Tri At(Tri next,double t)=>new(A+(next.A-A)*t,B+(next.B-B)*t,C+(next.C-C)*t);
    public double Max(P d)=>Math.Max(P.Dot(A,d),Math.Max(P.Dot(B,d),P.Dot(C,d)));
    public double Min(P d)=>Math.Min(P.Dot(A,d),Math.Min(P.Dot(B,d),P.Dot(C,d)));
}

readonly record struct Box(P Lo,P Hi) {
    public Box(Tri t):this(P.Min(t.A,P.Min(t.B,t.C)),P.Max(t.A,P.Max(t.B,t.C))) {}
    public Box Join(Box other)=>new(P.Min(Lo,other.Lo),P.Max(Hi,other.Hi));
    // For linear trajectories, the chord between the endpoint minima is a
    // lower bound at all times. The chord between maxima is an upper bound.
    static bool Clip(double x,double y,ref double lo,ref double hi){
        x+=Sweep.Eps;y+=Sweep.Eps;
        if(x<0&&y<0)return false;
        if(x<0)lo=Math.Max(lo,x/(x-y)-1e-12);
        if(y<0)hi=Math.Min(hi,x/(x-y)+1e-12);
        return lo<=hi;
    }
    public static bool Common(in Box a,in Box u,in Box b,in Box v,ref double lo,ref double hi){
        for(int k=0;k<3;k++)
            if(!Clip(a.Hi.Axis(k)-b.Lo.Axis(k),u.Hi.Axis(k)-v.Lo.Axis(k),ref lo,ref hi)||
               !Clip(b.Hi.Axis(k)-a.Lo.Axis(k),v.Hi.Axis(k)-u.Lo.Axis(k),ref lo,ref hi))return false;
        return true;
    }
}

static class Sweep {
    public const double Eps=1e-10;
    public const int Depth=18;
    // A single fixed axis that separates at both ends, with the same sign,
    // also separates the convex hulls at every intermediate instant.
    static bool Separates(P d,in Tri a,in Tri u,in Tri b,in Tri v){
        double margin=Eps*d.Length();
        return (a.Max(d)+margin<b.Min(d)&&u.Max(d)+margin<v.Min(d))||
               (b.Max(d)+margin<a.Min(d)&&v.Max(d)+margin<u.Min(d));
    }
    static bool Outside(in Tri a,in Tri u,in Tri b,in Tri v,in Tri x,in Tri y){
        P n=x.Normal(),m=y.Normal();
        if(Separates(n,a,u,b,v)||Separates(m,a,u,b,v))return true;
        for(int i=0;i<3;i++){
            P edge=x.Edge(i);
            for(int j=0;j<3;j++)if(Separates(P.Cross(edge,y.Edge(j)),a,u,b,v))return true;
            if(Separates(P.Cross(edge,n),a,u,b,v)||Separates(P.Cross(y.Edge(i),m),a,u,b,v))return true;
        }
        return false;
    }
    // Require a strict edge crossing of the other face interior. Boundary
    // touches or near-coplanar cases remain undecided unless separated.
    static bool Pierce(in Tri a,in Tri b){
        P n=b.Normal();
        double norm=n.Length();
        if(norm<1e-17)return false;
        for(int i=0;i<3;i++){
            P p=a.V(i),q=a.V((i+1)%3);
            double x=P.Dot(p-b.A,n),y=P.Dot(q-b.A,n);
            if(Math.Min(x,y)>=-Eps*norm||Math.Max(x,y)<=Eps*norm)continue;
            P where=p+(q-p)*(x/(x-y));
            bool inside=true;
            for(int j=0;j<3;j++){
                P e=b.Edge(j);
                if(P.Dot(P.Cross(e,where-b.V(j)),n)<=Eps*norm*e.Length()){inside=false;break;}
            }
            if(inside)return true;
        }
        return false;
    }
    public static int Point(in Tri x,in Tri y){
        if(Outside(x,x,y,y,x,y))return 0;
        return Pierce(x,y)||Pierce(y,x)?1:-1;
    }
    public static int Classify(in Tri a,in Tri u,in Tri b,in Tri v,double lo,double hi,out double t){
        t=0;
        int left=512;
        return Recur(a.At(u,lo),a.At(u,hi),b.At(v,lo),b.At(v,hi),lo,hi,Depth,ref left,ref t);
    }
    static int Recur(in Tri a,in Tri u,in Tri b,in Tri v,double lo,double hi,int depth,ref int left,ref double t){
        if(--left<0)return -1;
        Tri x=a.At(u,.5),y=b.At(v,.5);
        if(Outside(a,u,b,v,x,y))return 0;
        double mid=(lo+hi)*.5;
        if(mid>0&&mid<1&&(Pierce(x,y)||Pierce(y,x))){t=mid;return 1;}
        if(depth==0||hi-lo<1e-12)return -1;
        int first=Recur(a,x,b,y,lo,mid,depth-1,ref left,ref t);
        if(first==1)return 1;
        int second=Recur(x,u,y,v,mid,hi,depth-1,ref left,ref t);
        return second==0?first:second;
    }
}

sealed class Mesh {
    public Tri[] from,to;
    public Box[] left,right;
    public string[] material;
    public Tree tree;
    public int[] order;
    readonly List<(string name,int count)> parts=new();
    static P Read(BinaryReader r){
        var p=new P(r.ReadSingle(),r.ReadSingle(),r.ReadSingle());
        if(!(p.Length()<100000))throw new InvalidDataException("Vertex outside supported coordinate range");
        return p;
    }
    public void Load(BinaryReader input){
        bool first=to==null;
        if(first){
            long saved=input.BaseStream.Position;
            int size=0,n=input.ReadInt32();
            for(int p=0;p<n;p++){
                string name=Encoding.UTF8.GetString(input.ReadBytes(input.ReadInt32()));
                int count=input.ReadInt32();
                parts.Add((name,count));
                size=checked(size+count);
                input.BaseStream.Seek(36L*count,SeekOrigin.Current);
            }
            input.BaseStream.Position=saved;
            from=new Tri[size];to=new Tri[size];material=new string[size];
            left=new Box[size];right=new Box[size];
            order=new int[size];
            for(int i=0;i<size;i++)order[i]=i;
        }
        (from,to)=(to,from);(left,right)=(right,left);
        if(input.ReadInt32()!=parts.Count)throw new InvalidDataException("Changed mesh");
        int k=0;
        foreach(var part in parts){
            string name=Encoding.UTF8.GetString(input.ReadBytes(input.ReadInt32()));
            int count=input.ReadInt32();
            if((name,count)!=part)throw new InvalidDataException("Changed material or topology");
            for(int i=0;i<count;i++,k++){
                to[k]=new Tri(Read(input),Read(input),Read(input));
                right[k]=new Box(to[k]);
                if(first)material[k]=part.name;
            }
        }
        if(first)tree=new Tree(this,0,k);
        else tree.Refit(this);
    }
}

sealed class Tree {
    public Box start,end;
    public readonly Tree a,b;
    public readonly int i,n;
    public Tree(Mesh mesh,int index,int count){
        i=index;n=count;
        end=Range(mesh);
        if(count<=5)return;
        P span=end.Hi-end.Lo;
        int axis=span.X>span.Y?0:1;
        if(span.Z>span.Axis(axis))axis=2;
        double half=(end.Lo+end.Hi).Axis(axis);
        int m=i;
        var order=mesh.order;
        for(int j=i;j<i+n;j++){
            Box box=mesh.right[order[j]];
            if((box.Lo+box.Hi).Axis(axis)<half){
                (order[m],order[j])=(order[j],order[m]);m++;
            }
        }
        if(m-i<n/12+1||i+n-m<n/12+1)m=i+n/2;
        a=new Tree(mesh,i,m-i);b=new Tree(mesh,m,i+n-m);
    }
    Box Range(Mesh mesh){
        Box box=mesh.right[mesh.order[i]];
        for(int j=i+1;j<i+n;j++)box=box.Join(mesh.right[mesh.order[j]]);
        return box;
    }
    public void Refit(Mesh mesh){
        start=end;
        if(a==null)end=Range(mesh);
        else {a.Refit(mesh);b.Refit(mesh);end=a.end.Join(b.end);}
    }
}

sealed class Measure {
    readonly Mesh one,two;
    readonly bool last;
    readonly int a,b;
    public readonly List<object> rows=new();
    public int checks;
    public Measure(Mesh[] data,int i,int j,bool tail){
        one=data[i];two=data[j];a=i;b=j;last=tail;
        Visit(one.tree,two.tree,0,1);
    }
    void Visit(Tree p,Tree q,double lo,double hi){
        if(!Box.Common(p.start,p.end,q.start,q.end,ref lo,ref hi))return;
        if(p.a!=null&&(q.a==null||p.n>=q.n)){
            Visit(p.a,q,lo,hi);Visit(p.b,q,lo,hi);return;
        }
        if(q.a!=null){Visit(p,q.a,lo,hi);Visit(p,q.b,lo,hi);return;}
        for(int i=p.i;i<p.i+p.n;i++)
            for(int j=q.i;j<q.i+q.n;j++)Pair(one.order[i],two.order[j],lo,hi);
    }
    void Pair(int i,int j,double lo,double hi){
        if(!Box.Common(one.left[i],one.right[i],two.left[j],two.right[j],ref lo,ref hi))return;
        checks++;
        ref readonly Tri x=ref one.from[i],y=ref two.from[j],u=ref one.to[i],v=ref two.to[j];
        int start=lo<=0?Sweep.Point(x,y):0;
        int end=last&&hi>=1?Sweep.Point(u,v):0;
        int between=Sweep.Classify(x,u,y,v,lo,hi,out var t);
        if(start!=0||between!=0||end!=0)rows.Add(new {a,b,i,j,start,end,between,t,left=one.material[i],right=two.material[j]});
    }
}

static class Program {
    public static void Main(string[] args){
        if(args.Length==0){Test();return;}
        using var input=new BinaryReader(File.OpenRead(args[0]));
        int count=int.Parse(args[1]);
        bool batch=args.Length==3&&args[2]=="batch";
        int previous=-1;
        Mesh[] data={new(),new(),new(),new(),new()};
        for(int tick=0;tick<count;tick++){
            int now=input.ReadInt32();
            if(batch ? tick%2==1&&now!=previous+1 : now!=tick)throw new InvalidDataException("Unordered sample");
            previous=now;
            foreach(Mesh mesh in data)mesh.Load(input);
            if(tick==0||batch&&tick%2==0)continue;
            var rows=new List<object>();int checks=0;
            for(int a=0;a<data.Length;a++)for(int b=a+1;b<data.Length;b++){
                Measure m=new(data,a,b,batch||tick==count-1);
                rows.AddRange(m.rows);checks+=m.checks;
            }
            if(batch)Console.WriteLine(JsonSerializer.Serialize(new {tick=now-1,checks,flags=rows.Count}));
            else Console.WriteLine(JsonSerializer.Serialize(new {tick=tick-1,checks,rows}));
        }
        if(input.BaseStream.Position!=input.BaseStream.Length)throw new InvalidDataException("Extra samples");
    }
    static void Test(){
        Tri fixedFace=new(new(-1,-1,0),new(1,-1,0),new(0,1,0));
        Tri Moving(double z)=>new(new(0,0,z),new(.1,0,z+.1),new(.1,.1,z));
        void Expect(bool ok){if(!ok)throw new Exception("Sweep regression");}
        Expect(Sweep.Point(fixedFace,Moving(-.05))==1);
        Expect(Sweep.Point(fixedFace,Moving(0))==-1);
        Expect(Sweep.Classify(fixedFace,fixedFace,Moving(-.2),Moving(.8),0,1,out double t)==1&&t>.1&&t<.2);
        Expect(Sweep.Classify(fixedFace,fixedFace,Moving(.8),Moving(-.2),0,1,out t)==1&&t>.8&&t<.9);
        Expect(Sweep.Classify(fixedFace,fixedFace,Moving(.01),Moving(.1),0,1,out _)==0);
        Expect(Sweep.Classify(fixedFace,fixedFace,fixedFace,fixedFace,0,1,out _)==-1);
        Console.WriteLine("Six separation, witness and unresolved checks passed");
    }
}
