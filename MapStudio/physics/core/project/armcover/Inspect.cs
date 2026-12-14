// Offline comparison of the two recorded final skinned poses.
using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

static class Inspect {
    const BindingFlags NonPublic=BindingFlags.Static|BindingFlags.NonPublic;
    delegate double Gap(in Tri a,in Tri b);
    delegate double Limit(in Box a,in Box b);
    static readonly Gap Faces=typeof(Distance).GetMethod("Faces",NonPublic).CreateDelegate<Gap>();
    static readonly Limit Bound=typeof(Distance).GetMethod("Bound",NonPublic).CreateDelegate<Limit>();
    static readonly Func<BinaryReader,int,string,MemoryStream> HandFrame=typeof(Palm)
        .GetMethod("ReadFrame",NonPublic).CreateDelegate<Func<BinaryReader,int,string,MemoryStream>>();
    static void Need(bool ok,string msg){if(!ok)throw new InvalidDataException(msg);}
    static string Hash(string path){
        using var f=File.OpenRead(path);
        return Convert.ToHexStringLower(SHA256.HashData(f));
    }
    static JsonElement Load(string file)=>JsonSerializer.Deserialize<JsonElement>(File.ReadAllBytes(file));
    static string S(this JsonElement v,string key)=>v.GetProperty(key).GetString();
    static int N(this JsonElement v,string key)=>v.GetProperty(key).GetInt32();
    static P Point(BinaryReader r){
        var p=new P(r.ReadSingle(),r.ReadSingle(),r.ReadSingle());
        Need(p.Length()<1e5,"Invalid point");
        return p;
    }
    static int Count(BinaryReader r,int max=5000000){
        int n=r.ReadInt32();
        Need(n>=0&&n<=max,"Count outside supported range");
        return n;
    }
    static string Tape(string pack){
        using var zip=ZipFile.OpenRead(pack);
        using var src=zip.Entries.Single(e=>e.FullName=="project.director").Open();
        var cue=JsonSerializer.Deserialize<JsonElement>(src).GetProperty("handoffs").EnumerateArray().Single();
        Need(!cue.GetProperty("missOnPurpose").GetBoolean(),"Intentional miss");
        return cue.S("holdTrack");
    }
    record Sub(string name,int faces);
    record Skin(int actor,string renderer,string mesh,Sub[] parts);
    record struct Id(int skin,int part,int face);
    sealed class Channel {
        public Mesh m;
        public Id[] ids;
        public Channel(Mesh data){m=data;}
        public Channel(List<Tri> tris,List<Id> src){
            ids=src.ToArray();
            m=new Mesh{to=tris.ToArray(),order=Enumerable.Range(0,tris.Count).ToArray(),right=tris.Select(v=>new Box(v)).ToArray()};
            if(tris.Count>0)m.tree=new Tree(m,0,tris.Count);
        }
        public string Label(int f,Skin[] model){
            if(ids==null)return m.material[f];
            var k=ids[f];
            return k.skin+":"+model[k.skin].parts[k.part].name;
        }
        public Id Source(int f)=>ids==null?new Id(-1,-1,f):ids[f];
    }
    sealed class Query {
        readonly Channel x,y;
        readonly Skin[] model;
        double best=double.PositiveInfinity;
        int i=-1,j=-1,crossed,unresolved;
        readonly Dictionary<(string,string),(int count,int u,int v)> byMaterial=new();
        public Query(Channel first,Channel second,Skin[] info){
            x=first;y=second;model=info;
            if(x.m.tree!=null&&y.m.tree!=null)Visit(x.m.tree,y.m.tree,0);
        }
        public object Result(int a,int b,double margin){
            double? mm=double.IsFinite(best)?Math.Sqrt(best)*1000:null;
            return new {a,b,mm,exact=b<9||mm.HasValue&&mm<margin*1000-1e-3,crossed,unresolved,
               left=i>=0?x.Label(i,model):null,right=j>=0?y.Label(j,model):null,
               near=i>=0?new[]{x.Source(i),y.Source(j)}:null,
               contacts=byMaterial.Select(v=>new{left=v.Key.Item1,right=v.Key.Item2,v.Value.count,
                  faceA=x.Source(v.Value.u),faceB=y.Source(v.Value.v)})};
        }
        void Visit(Tree a,Tree b,double bound){
            if(bound>0&&bound>=best)return;
            if(a.a!=null&&(b.a==null||a.n>b.n)){
                double l=Bound(a.a.end,b.end),r=Bound(a.b.end,b.end);
                if(l<r){Visit(a.a,b,l);Visit(a.b,b,r);}else{Visit(a.b,b,r);Visit(a.a,b,l);}
            }else if(b.a!=null){
                double l=Bound(a.end,b.a.end),r=Bound(a.end,b.b.end);
                if(l<r){Visit(a,b.a,l);Visit(a,b.b,r);}else{Visit(a,b.b,r);Visit(a,b.a,l);}
            }else for(int q=a.i;q<a.i+a.n;q++)for(int k=b.i;k<b.i+b.n;k++){
                int u=x.m.order[q],v=y.m.order[k];
                double lower=Bound(x.m.right[u],y.m.right[v]);
                if(lower>0&&lower>=best)continue;
                var s=lower==0?Sweep.Point(x.m.to[u],y.m.to[v]):0;
                if(s==1){
                    crossed++;
                    var key=(x.Label(u,model),y.Label(v,model));
                    if(!byMaterial.TryGetValue(key,out var prev))byMaterial[key]=(1,u,v);
                    else byMaterial[key]=(prev.count+1,prev.u,prev.v);
                }
                if(s<0)unresolved++;
                double d=s==1?0:Faces(x.m.to[u],y.m.to[v]);
                if(d<best){best=d;i=u;j=v;}
            }
        }
    }
    static (double mm,double angle) Pose(BinaryReader r,JsonElement p,JsonElement q){
        var observed=Point(r);
        double mm=1000*(observed-new P(p.GetProperty("x").GetDouble(),p.GetProperty("y").GetDouble(),
                                      p.GetProperty("z").GetDouble())).Length();
        double aa=0,bb=0,ab=0;
        foreach(string key in new[]{"x","y","z","w"}){
            double a=r.ReadSingle(),b=q.GetProperty(key).GetDouble();
            ab+=a*b;aa+=a*a;bb+=b*b;
        }
        return (mm,360/Math.PI*Math.Acos(Math.Min(1,Math.Abs(ab)/Math.Sqrt(aa*bb))));
    }
    static object Scan(string parent,string test,string key,bool old){
        string data=old?parent:test;
        string PathOf(string ext)=>Path.Combine(data,key+"."+ext);
        string rel=(old?"parent/":"")+key+".arms.gz";
        string file=Path.Combine(test,rel);
        var caps=Load(Path.Combine(test,"covers.json")).EnumerateArray().Single(v=>v.S("file")==rel);
        Need(Hash(file)==caps.S("sha"),"Changed arm stream");
        string copy=Hash(PathOf("directorpack"));
        var receipt=Load(Path.Combine(data,"receipt.json")).EnumerateArray().Single(v=>v.S("copy")==copy);
        foreach(var ext in new[]{"states.json","world.json","mesh.gz","digits.bin"})
            Need(Hash(PathOf(ext))==receipt.GetProperty("files").S(ext),"Changed Player sample");
        var plan=Load(Path.Combine(test,key+".cover.json"));
        Need(plan.S("parent")==Tape(Path.Combine(parent,key+".directorpack")),"Original track mismatch");
        var tape=Tape(Path.Combine(test,key+".directorpack")).Split('.',3);
        Need(tape[0]=="EX2"&&tape[1]==Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(tape[2])))&&
            JsonSerializer.Deserialize<JsonElement>(tape[2]).S("parent")==Hash(Path.Combine(parent,key+".directorpack")),"Changed parent");
        var states=Load(PathOf("states.json")).GetProperty("states");
        using var r=new BinaryReader(new GZipStream(File.OpenRead(file),CompressionMode.Decompress));
        using var handInput=new BinaryReader(new GZipStream(File.OpenRead(PathOf("mesh.gz")),CompressionMode.Decompress));
        Need(r.ReadInt32()==0x41524d31,"Unknown arm format");
        int first=Count(r),last=Count(r);
        Need(first==caps.N("first")&&last==caps.N("last")&&first==plan.N("first")&&last==plan.N("last")
          &&last>=first&&last<states.GetArrayLength(),"Coverage range mismatch");
        double margin=r.ReadSingle();
        var actors=new[]{r.ReadString(),r.ReadString()};
        int skipped=Count(r);
        var model=new Skin[Count(r,10000)];
        for(int i=0;i<model.Length;i++){
            int who=Count(r,1);var renderer=r.ReadString();var mesh=r.ReadString();
            var parts=new Sub[Count(r,65536)];
            for(int p=0;p<parts.Length;p++)parts[p]=new Sub(r.ReadString(),Count(r));
            model[i]=new Skin(who,renderer,mesh,parts);
        }
        var hands=Enumerable.Range(0,5).Select(_=>new Mesh()).ToArray();
        var samples=new List<object>();
        double jointMM=0,jointDeg=0,markMM=0;
        for(int t=0;t<=last;t++){
            var state=states[t];var row=state.GetProperty("row");
            Need(row.N("tick")==t,"Wrong state order");
            using var meshBuffer=HandFrame(handInput,t,state.S("geometry"));
            if(t<first)continue;
            using var handStream=new BinaryReader(meshBuffer);
            foreach(var h in hands)h.Load(handStream);
            Need(r.ReadInt32()==t,"Wrong arm order");
            var stamp=r.ReadString();
            Need(stamp==""||stamp==state.S("geometry"),"Unbound hand probe");
            int marks=0;
            for(int i=0;i<4;i++){
                var h=row.GetProperty("hands")[i];
                Need(h.S("actor")==actors[i/2]&&h.S("hand")==((i%2==0)?"Right":"Left"),"Changed grouping");
                var w=Pose(r,h.GetProperty("wrist"),h.GetProperty("rotation"));
                var e=Pose(r,state.GetProperty("elbows")[i],h.GetProperty("forearm"));
                jointMM=Math.Max(jointMM,Math.Max(w.mm,e.mm));jointDeg=Math.Max(jointDeg,Math.Max(w.angle,e.angle));
                int n=Count(r);
                Need(n==hands[i].to.Length,"Hand topology differs");
                for(int j=0;j<n;j+=512){
                    markMM=Math.Max(markMM,1000*(Point(r)-hands[i].to[j].A).Length());
                    marks++;
                }
            }
            Need(jointMM<=.001&&jointDeg<=.001&&markMM<=.001,$"Unbound pose at {t}: joints {jointMM}, angle {jointDeg}, marks {markMM}");
            var triangles=Enumerable.Range(0,15).Select(_=>new List<Tri>()).ToArray();
            var tags=Enumerable.Range(0,15).Select(_=>new List<Id>()).ToArray();
            for(int i=0;i<model.Length;i++){
                int actor=model[i].actor;
                var positions=new P[Count(r)];
                for(int vi=0;vi<positions.Length;vi++){Count(r,int.MaxValue);positions[vi]=Point(r);}
                for(int p=0;p<model[i].parts.Length;p++){
                    var sub=model[i].parts[p];
                    int number=Count(r,sub.faces),prev=-1;
                    for(int q=0;q<number;q++){
                        int f=Count(r,sub.faces-1);int tag=r.ReadByte();
                        Need(f>prev&&tag<=4,"Invalid face");prev=f;
                        int k=tag==0?9+actor:tag<=2?actor*2+tag-1:11+actor*2+tag-3;
                        P Vertex()=>positions[Count(r,positions.Length-1)];
                        triangles[k].Add(new Tri(Vertex(),Vertex(),Vertex()));
                        tags[k].Add(new Id(i,p,f));
                    }
                }
            }
            var groups=Enumerable.Range(0,15).Select(i=>i>=4&&i<=8?new Channel(hands[i-4]):
                       new Channel(triangles[i],tags[i])).ToArray();
            var pairs=new List<object>();
            for(int i=0;i<4;i++)for(int j=i+1;j<15;j++){
                if(groups[i].m.tree==null)continue;
                pairs.Add(new Query(groups[i],groups[j],model).Result(i,j,margin));
            }
            samples.Add(new {tick=t,marks,counts=groups.Select(g=>g.m.to.Length).ToArray(),
                regions=tags.Select(g=>g.GroupBy(v=>(v.skin,v.part)).Select(b=>new {b.Key.skin,b.Key.part,count=b.Count()}).ToArray()).ToArray(),
                pairs});
        }
        Need(r.BaseStream.ReadByte()==-1,"Extra coverage samples");
        Console.WriteLine($"{key} {(old?"old":"new")} {first}-{last} joints={jointMM:F6} mm arm={jointDeg:F6} deg marks={markMM:F6} mm");
        return new {receipt,caps,margin,actors,skipped,model,jointMM,jointDeg,markMM,samples};
    }
    static void Main(string[] args){
        foreach(string k in args.Skip(3)){
            Need(k.Length>0&&k.All(char.IsAsciiDigit),"Numeric capture name required");
            foreach(bool old in new[]{true,false}){
                var result=Scan(args[0],args[1],k,old);
                using var file=File.Open(Path.Combine(args[2],k+(old?"-previous":"-trial")+".json.gz"),FileMode.CreateNew);
                using var dst=new GZipStream(file,CompressionLevel.Fastest);
                JsonSerializer.Serialize(dst,result);
            }
        }
    }
}
