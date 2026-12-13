using System;
using System.IO;
using System.Collections.Generic;
using System.Text.Json;
using static P;

// Uses the capturer's original material and triangle order. The leaf AABBs
// bound the exact distance even for non-convex props and separated hands.
sealed class Distance {
    readonly Mesh hand,prop;
    readonly byte[] group;
    readonly Dictionary<Tree,int> masks=new();
    readonly double[] best=new double[6];
    readonly int[] triangles=new int[6];
    const double Tiny=1e-32;
    static double Length2(P x)=>Dot(x,x);
    static double Interval(double a,double b,double c,double d)=>Math.Max(0,Math.Max(a-d,c-b));
    static double Bound(in Box a,in Box b){
        double x=Interval(a.Lo.X,a.Hi.X,b.Lo.X,b.Hi.X),y=Interval(a.Lo.Y,a.Hi.Y,b.Lo.Y,b.Hi.Y),
               z=Interval(a.Lo.Z,a.Hi.Z,b.Lo.Z,b.Hi.Z);
        return x*x+y*y+z*z;
    }
    static double Edge(P x,P y,P d){
        P r=x-y;
        return Length2(r-d*Math.Clamp(Dot(r,d)/Math.Max(Tiny,Length2(d)),0,1));
    }
    static double Face(P p,in Tri q){
        P n=q.Normal();
        double s=Length2(n);
        if(s>Tiny&&Dot(Cross(q.B-q.A,p-q.A),n)>=0&&Dot(Cross(q.C-q.B,p-q.B),n)>=0&&Dot(Cross(q.A-q.C,p-q.C),n)>=0){
            double a=Dot(p-q.A,n);
            return a*a/s;
        }
        return Math.Min(Edge(p,q.A,q.B-q.A),Math.Min(Edge(p,q.B,q.C-q.B),Edge(p,q.C,q.A-q.C)));
    }
    static double Faces(in Tri a,in Tri b){
        if(Sweep.Point(a,b)==1)return 0;
        double d=double.PositiveInfinity;
        for(int i=0;i<3;i++){
            d=Math.Min(d,Math.Min(Face(a.V(i),b),Face(b.V(i),a)));
            P u=a.Edge(i);
            double uu=Length2(u);
            for(int j=0;j<3;j++){
                P v=b.Edge(j),w=a.V(i)-b.V(j);
                double vv=Length2(v),uv=Dot(u,v),det=uu*vv-uv*uv;
                if(det<=Tiny)continue;
                double uw=Dot(u,w),vw=Dot(v,w);
                double s=(uv*vw-vv*uw)/det,t=(uu*vw-uv*uw)/det;
                if(s>=0&&s<=1&&t>=0&&t<=1)d=Math.Min(d,Length2(w+u*s-v*t));
            }
        }
        return d;
    }
    int Mask(Tree t){
        int mask=0;
        if(t.a==null)for(int k=t.i;k<t.i+t.n;k++)mask|=1<<group[hand.order[k]];
        else mask=Mask(t.a)|Mask(t.b);
        masks[t]=mask;
        return mask;
    }
    public Distance(Mesh mesh,Mesh body,BinaryReader f){
        hand=mesh;prop=body;
        int count=f.ReadInt32();
        if(count!=mesh.to.Length)throw new InvalidDataException("Mismatched digit topology");
        group=f.ReadBytes(count);
        Mask(hand.tree);
    }
    void Visit(Tree a,Tree b,double bound){
        int m=masks[a];
        bool visit=false;
        for(int j=0;j<6;j++)if((m&(1<<j))!=0&&bound<best[j]){visit=true;break;}
        if(!visit)return;
        if(a.a!=null&&(b.a==null||a.n>b.n)){
            double x=Bound(a.a.end,b.end),y=Bound(a.b.end,b.end);
            if(x<=y){Visit(a.a,b,x);Visit(a.b,b,y);}else{Visit(a.b,b,y);Visit(a.a,b,x);}
        }else if(b.a!=null){
            double x=Bound(a.end,b.a.end),y=Bound(a.end,b.b.end);
            if(x<=y){Visit(a,b.a,x);Visit(a,b.b,y);}else{Visit(a,b.b,y);Visit(a,b.a,x);}
        }else for(int i=a.i;i<a.i+a.n;i++){
            int k=hand.order[i];
            int digit=group[k];
            for(int j=b.i;j<b.i+b.n;j++){
                int l=prop.order[j];
                if(Bound(hand.right[k],prop.right[l])>=best[digit])continue;
                double d=Faces(hand.to[k],prop.to[l]);
                if(d<best[digit]){best[digit]=d;triangles[digit]=k;}
            }
        }
    }
    static P Read(JsonElement d)=>new(d.GetProperty("x").GetDouble(),d.GetProperty("y").GetDouble(),d.GetProperty("z").GetDouble());
    double? Pad(JsonElement pad,string field){
        if(!pad.GetProperty("calibrated").GetBoolean())return null;
        double best=double.PositiveInfinity;
        P pt=Read(pad.GetProperty(field));
        foreach(var face in prop.to)best=Math.Min(best,Face(pt,face));
        return Math.Sqrt(best)*1000;
    }
    object Result(JsonElement pad){
        Array.Fill(best,double.PositiveInfinity);
        Array.Fill(triangles,-1);
        Visit(hand.tree,prop.tree,0);
        var parts=new List<object>();
        int nearest=0;
        for(int i=0;i<6;i++)if(triangles[i]>=0){
            if(best[i]<best[nearest])nearest=i;
            parts.Add(new {digit=i,mm=Math.Sqrt(best[i])*1000,material=hand.material[triangles[i]],index=triangles[i]});
        }
        return new {padMm=Pad(pad,"point"),renderPadMm=Pad(pad,"rendered"),skinMm=Math.Sqrt(best[nearest])*1000,nearest,parts};
    }
    public static void Main(string[] args){
        string source=args[0];
        using var poses=JsonDocument.Parse(File.ReadAllBytes(source+".states.json"));
        var states=poses.RootElement.GetProperty("states");
        using var input=new BinaryReader(File.OpenRead(source+".bin"));
        using var digits=new BinaryReader(File.OpenRead(source+".digits.bin"));
        Mesh[] mesh={new(),new(),new(),new(),new()};
        var check=new Distance[4];
        int tick=0;
        foreach(var pose in states.EnumerateArray()){
            if(input.ReadInt32()!=tick||pose.GetProperty("row").GetProperty("tick").GetInt32()!=tick)
                throw new InvalidDataException("Frame mismatch");
            foreach(var surface in mesh)surface.Load(input);
            var hands=new List<object>();
            for(int i=0;i<4;i++){
                check[i]??=new Distance(mesh[i],mesh[4],digits);
                hands.Add(check[i].Result(pose.GetProperty("pads")[i]));
            }
            double y=mesh[4].tree.end.Lo.Y;
            Console.WriteLine(JsonSerializer.Serialize(new {tick,hands,lowestY=y}));
            ++tick;
        }
        if(input.BaseStream.Position!=input.BaseStream.Length||digits.BaseStream.Position!=digits.BaseStream.Length)
            throw new InvalidDataException("Unexpected extra samples");
    }
}
