// In-process command stream for repeated independent swept offset queries.
// Built together with the existing sweep/Linear.cs; no engine or network.
using System;
using System.IO;
using System.Collections.Generic;

static class Probe {
    static Box Move(in Box b, P d) => new Box(b.Lo+d,b.Hi+d);
    static Tri Move(in Tri a, P d) => new Tri(a.A+d,a.B+d,a.C+d);

    sealed class Span {
        readonly Mesh moving, obstacle, prop;
        public Span(byte[] old, byte[] current) {
            moving=new Mesh(); obstacle=new Mesh(); prop=new Mesh();
            foreach(var data in new[]{old,current}) {
                using var r=new BinaryReader(new MemoryStream(data));
                moving.Load(r); obstacle.Load(r); prop.Load(r);
                if(r.BaseStream.Position!=data.Length)throw new InvalidDataException("extra input");
            }
        }
        public bool Hit(P start,P end) =>
            Visit(prop,moving.tree,prop.tree,start,end,0,1) ||
            Visit(obstacle,moving.tree,obstacle.tree,start,end,0,1);
        bool Visit(Mesh fixedMesh,Tree a,Tree b,P start,P end,double lo,double hi) {
            if(!Box.Common(Move(a.start,start),Move(a.end,end),b.start,b.end,ref lo,ref hi))return false;
            if(a.a!=null && (b.a==null||a.n>b.n))
                return Visit(fixedMesh,a.a,b,start,end,lo,hi)||Visit(fixedMesh,a.b,b,start,end,lo,hi);
            if(b.a!=null)
                return Visit(fixedMesh,a,b.a,start,end,lo,hi)||Visit(fixedMesh,a,b.b,start,end,lo,hi);
            for(int p=a.i;p<a.i+a.n;p++) {
                int i=moving.order[p];
                var x=Move(moving.left[i],start);
                var y=Move(moving.right[i],end);
                for(int q=b.i;q<b.i+b.n;q++) {
                    int j=fixedMesh.order[q];
                    double l=lo,r=hi;
                    if(!Box.Common(x,y,fixedMesh.left[j],fixedMesh.right[j],ref l,ref r))continue;
                    var u=Move(moving.from[i],start);
                    var v=Move(moving.to[i],end);
                    ref readonly var a0=ref fixedMesh.from[j];
                    ref readonly var a1=ref fixedMesh.to[j];
                    if(Sweep.Classify(u,v,a0,a1,l,r,out _)!=0)return true;
                }
            }
            return false;
        }
    }
    static P Read(BinaryReader f) => new P(f.ReadDouble(),f.ReadDouble(),f.ReadDouble());
    public static void Main() {
        using var input=new BinaryReader(Console.OpenStandardInput());
        using var output=new BinaryWriter(Console.OpenStandardOutput());
        int n=input.ReadInt32();
        var spans=new List<Span>();
        byte[] old=null;
        for(int t=0;t<n;t++) {
            int count=input.ReadInt32();
            if(count<=0||count>64000000)throw new InvalidDataException("frame length");
            var bytes=input.ReadBytes(count);
            if(old!=null)spans.Add(new Span(old,bytes));
            old=bytes;
        }
        while(true) {
            int count=input.ReadInt32();
            if(count==0)return;
            if(count<0||count>1000000)throw new InvalidDataException("batch length");
            var results=new byte[count];
            for(int i=0;i<count;i++) {
                int span=input.ReadInt32();
                var a=Read(input);var b=Read(input);
                results[i]=(byte)(spans[span].Hit(a,b)?1:0);
            }
            output.Write(results);output.Flush();
        }
    }
}
