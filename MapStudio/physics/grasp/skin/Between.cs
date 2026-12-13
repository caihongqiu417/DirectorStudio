using System;
using System.IO;
using System.Text.Json;
using System.Collections.Generic;

// Temporal probes, not a proof of continuous separation. Interpolate baked
// vertices independently, but rotate each rigid object by the sampled slerp.
class Between {
    readonly V x,y,z,p;
    static V Triple(BinaryReader r)=>new V(r.ReadDouble(),r.ReadDouble(),r.ReadDouble());
    Between(BinaryReader r){x=Triple(r);y=Triple(r);z=Triple(r);p=Triple(r);}
    V Apply(V v)=>new V(x.Dot(v),y.Dot(v),z.Dot(v))+p;
    public static void Main(string[] args){
        using var hands=new BinaryReader(File.OpenRead(args[0]));
        using var obj=new BinaryReader(File.OpenRead(args[1]));
        using var output=new StreamWriter(args[2]);
        using var transforms=args.Length==4?new BinaryReader(File.OpenRead(args[3])):null;
        var m=new Mesh[5];
        var prev=new V[4][];
        var next=new V[4][];
        for(int j=0;j<5;j++){
            m[j]=new Mesh(j==4?obj:hands,j==4);
            if(j<4){
                prev[j]=new V[m[j].vertices.Length];
                next[j]=new V[prev[j].Length];
            }
        }
        int n=hands.ReadInt32();
        for(int t=0;t<n;t++){
            for(int j=0;j<4;j++){
                m[j].Sample(hands,false,false,false);
                (prev[j],next[j])=(next[j],prev[j]);
                m[j].vertices.CopyTo(next[j],0);
            }
            if(t==0)continue;
            for(int i=1;i<=3;i++){
                double w=i*.25;
                int owner=transforms==null?-1:transforms.ReadInt32();
                var first=owner<0?null:new Between(transforms);
                var second=owner<0?null:new Between(transforms);
                for(int j=0;j<4;j++){
                    for(int k=0;k<prev[j].Length;k++){
                        V a=prev[j][k],b=next[j][k];
                        if(j==owner){a=first.Apply(a);b=second.Apply(b);}
                        m[j].vertices[k]=a*(1-w)+b*w;
                    }
                    m[j].Update();
                }
                m[4].Sample(obj,true,false);
                var row=new Dictionary<string,int>();
                for(int j=0;j<4;j++)for(int k=j+1;k<5;k++){
                    var p=new Pair(true);
                    p.Walk(m[j].tree,m[k].tree);
                    if(p.count>0)row[j+"-"+k]=p.count;
                }
                output.WriteLine(JsonSerializer.Serialize(new {frame=t-1+w,hits=row}));
            }
        }
    }
}
