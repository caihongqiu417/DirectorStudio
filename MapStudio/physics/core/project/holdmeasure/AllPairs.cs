// Compile with ../sweep/Linear.cs and ../gripcheck/Distance.cs. The original
// capturer binaries, source and mesh archives are never opened for writing.
using System;
using System.Collections.Generic;
using System.IO;
using System.Reflection;
using System.Text.Json;

static class AllPairs {
    delegate double Gap(in Tri a,in Tri b);
    delegate double Estimate(in Box a,in Box b);
    static readonly BindingFlags PrivateStatic=BindingFlags.NonPublic|BindingFlags.Static;
    // Bind the original math once without modifying or replicating its code.
    static readonly Gap Faces=typeof(Distance).GetMethod("Faces",PrivateStatic).CreateDelegate<Gap>();
    static readonly Estimate Bound=typeof(Distance).GetMethod("Bound",PrivateStatic).CreateDelegate<Estimate>();
    static readonly Func<Distance,JsonElement,object> Details=typeof(Distance)
        .GetMethod("Result",BindingFlags.Instance|BindingFlags.NonPublic)
        .CreateDelegate<Func<Distance,JsonElement,object>>();

    sealed class Closest {
        readonly Mesh lhs,rhs;
        public double squared=double.PositiveInfinity;
        public int i=-1,j=-1;
        public Closest(Mesh a,Mesh b){
            lhs=a;rhs=b;
            Visit(a.tree,b.tree,0);
            if (i<0||j<0||!double.IsFinite(squared))throw new InvalidDataException("Missing surface");
        }
        void Visit(Tree a,Tree b,double lower) {
            if(lower>=squared)return;
            if (a.a!=null&&(b.a==null||a.n>b.n)){
                double x=Bound(a.a.end,b.end),y=Bound(a.b.end,b.end);
                if(x<y){Visit(a.a,b,x);Visit(a.b,b,y);}else{Visit(a.b,b,y);Visit(a.a,b,x);}
            } else if (b.a!=null){
                double x=Bound(a.end,b.a.end),y=Bound(a.end,b.b.end);
                if(x<y){Visit(a,b.a,x);Visit(a,b.b,y);}else{Visit(a,b.b,y);Visit(a,b.a,x);}
            } else {
                for(int k=a.i;k<a.i+a.n;k++){
                    int u=lhs.order[k];
                    for(int m=b.i;m<b.i+b.n;m++){
                        int v=rhs.order[m];
                        if(Bound(lhs.right[u],rhs.right[v])>=squared)continue;
                        double d=Faces(lhs.to[u],rhs.to[v]);
                        if(d<squared){squared=d;i=u;j=v;}
                    }
                }
            }
        }
    }

    public static void Main(string[] args){
        using var input=new BinaryReader(Console.OpenStandardInput());
        using var pose=JsonDocument.Parse(File.ReadAllBytes(args[0]));
        using var labels=new BinaryReader(File.OpenRead(args[1]));
        var states=pose.RootElement.GetProperty("states");
        int n=states.GetArrayLength();
        Mesh[] meshes={new(),new(),new(),new(),new()};
        var details=new Distance[4];
        for(int t=0;t<n;t++){
            int bytes=input.ReadInt32();
            if(bytes<4||bytes>128*1024*1024)throw new InvalidDataException("Frame size");
            using var frame=new BinaryReader(new MemoryStream(input.ReadBytes(bytes)));
            if(frame.ReadInt32()!=t||states[t].GetProperty("row").GetProperty("tick").GetInt32()!=t)
                throw new InvalidDataException("Frame order");
            foreach(var m in meshes)m.Load(frame);
            if(frame.BaseStream.Position!=bytes)throw new InvalidDataException("Frame layout");
            var hands=new List<object>();
            for(int a=0;a<4;a++){
                details[a]??=new Distance(meshes[a],meshes[4],labels);
                hands.Add(Details(details[a],states[t].GetProperty("pads")[a]));
            }
            int checks=0;
            var flags=new List<object>();
            var closest=new List<object>();
            for(int a=0;a<4;a++)for(int b=a+1;b<5;b++){
                var nearest=new Closest(meshes[a],meshes[b]);
                int i=nearest.i,j=nearest.j;
                closest.Add(new {a,b,i,j,mm=Math.Sqrt(nearest.squared)*1000,
                    left=meshes[a].material[i],right=meshes[b].material[j]});
                if(t==0)continue;
                var m=new Measure(meshes,a,b,t==n-1);
                checks+=m.checks;
                flags.AddRange(m.rows);
            }
            Console.WriteLine(JsonSerializer.Serialize(new {tick=t,closest,hands,
                lowestY=meshes[4].tree.end.Lo.Y,checks,flags}));
        }
        if(input.BaseStream.ReadByte()!=-1||labels.BaseStream.ReadByte()!=-1)throw new InvalidDataException("Trailing bytes");
    }
}
