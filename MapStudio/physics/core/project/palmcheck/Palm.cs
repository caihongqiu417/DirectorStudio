// Operate on captured BakeMesh vertices in their original order. Every material,
// including those on idle hands, contributes a separate BVH. World units: m.
using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

static class Palm {
    delegate double Gap(in Tri a,in Tri b);
    delegate double Limit(in Box a,in Box b);
    const BindingFlags Private=BindingFlags.NonPublic|BindingFlags.Static;
    static readonly Gap Faces=typeof(Distance).GetMethod("Faces",Private).CreateDelegate<Gap>();
    static readonly Limit Bound=typeof(Distance).GetMethod("Bound",Private).CreateDelegate<Limit>();
    static void Need(bool ok,string message){if(!ok)throw new InvalidDataException(message);}
    static string Hash(string file){
        using var input=File.OpenRead(file);
        return Convert.ToHexStringLower(SHA256.HashData(input));
    }
    static JsonElement Read(string file)=>JsonSerializer.Deserialize<JsonElement>(File.ReadAllBytes(file));
    static string Text(this JsonElement el,string key)=>el.GetProperty(key).GetString();
    static int Num(this JsonElement el,string key)=>el.GetProperty(key).GetInt32();
    static string Document(string file){
        using var zip=ZipFile.OpenRead(file);
        var entry=zip.Entries.Single(e=>e.FullName=="project.director");
        using var reader=new StreamReader(entry.Open(),Encoding.UTF8);
        return reader.ReadToEnd();
    }
    static MemoryStream ReadFrame(BinaryReader src,int tick,string hash){
        var buf=new MemoryStream(7*1024*1024);
        using var w=new BinaryWriter(buf,Encoding.UTF8,true);
        int Count(int limit){
            int n=src.ReadInt32();
            Need(n>=0&&n<=limit,"Invalid count");
            w.Write(n);return n;
        }
        void Copy(int bytes){
            Need(buf.Position+bytes<=128*1024*1024,"Large sample");
            long start=buf.Position;
            buf.SetLength(start+bytes);
            src.BaseStream.ReadExactly(buf.GetBuffer().AsSpan((int)start,bytes));
            buf.Position=start+bytes;
        }
        Need(Count(int.MaxValue)==tick,"Out of order");
        for(int g=0;g<5;g++){
            int parts=Count(65536);
            Need(parts>0,"Missing surface");
            for(int p=0;p<parts;p++){Copy(Count(65536));Copy(36*Count(3_600_000));}
        }
        w.Flush();
        Need(Convert.ToHexStringLower(SHA256.HashData(buf.GetBuffer().AsSpan(0,(int)buf.Length)))==hash,"Unbound geometry");
        buf.Position=4;
        return buf;
    }
    sealed class Part {
        public int group;
        public string name;
        public Mesh slice=new Mesh();
        public byte[] digits;
        public Part(int channel,string material,int[] indices,Mesh source,byte[] tags){
            group=channel;name=material;digits=tags;slice.order=indices;
            Update(source);
        }
        public void Update(Mesh source){
            slice.to=source.to;slice.from=source.from;
            slice.left=source.left;slice.right=source.right;
            if(slice.tree==null)slice.tree=new Tree(slice,0,slice.order.Length);
            else slice.tree.Refit(slice);
        }
        public object Meta()=>new {group,name,count=slice.order.Length,
            digitFaces=digits==null?null:Enumerable.Range(0,6).Select(d=>slice.order.Count(f=>digits[f]==d)).ToArray()};
    }
    sealed class Query {
        readonly Mesh x,y;
        double best=double.PositiveInfinity;
        int faceX=-1,faceY=-1,strict,unknown,between,unsure;
        int[] witness;
        double? sample;
        public Query(Part a,Part b,bool interval){
            x=a.slice;y=b.slice;
            Current(x.tree,y.tree,0);
            Need(faceX>=0&&faceY>=0&&double.IsFinite(best),"No closest feature");
            if(interval)SweepPair(x.tree,y.tree,0,1);
        }
        // A nearest-feature search alone can miss further intersecting pairs
        // once a zero has been found. Keep every branch with overlapping boxes.
        bool Skip(double d)=>d>0&&d>=best;
        void Current(Tree a,Tree b,double bound){
            if(Skip(bound))return;
            if(a.a!=null&&(b.a==null||a.n>=b.n)){
                double l=Bound(a.a.end,b.end),r=Bound(a.b.end,b.end);
                if(l<=r){Current(a.a,b,l);Current(a.b,b,r);}
                else{Current(a.b,b,r);Current(a.a,b,l);}
            }else if(b.a!=null){
                double l=Bound(a.end,b.a.end),r=Bound(a.end,b.b.end);
                if(l<=r){Current(a,b.a,l);Current(a,b.b,r);}
                else{Current(a,b.b,r);Current(a,b.a,l);}
            }else for(int k=a.i;k<a.i+a.n;k++)for(int l=b.i;l<b.i+b.n;l++){
                int i=x.order[k],j=y.order[l];
                double lower=Bound(x.right[i],y.right[j]);
                if(Skip(lower))continue;
                int s=lower==0?Sweep.Point(x.to[i],y.to[j]):0;
                if(s==1)strict++;
                if(s<0)unknown++;
                double d=s==1?0:Faces(x.to[i],y.to[j]);
                if(d<best){best=d;faceX=i;faceY=j;}
            }
        }
        void SweepPair(Tree a,Tree b,double lo,double hi){
            if(!Box.Common(a.start,a.end,b.start,b.end,ref lo,ref hi))return;
            if(a.a!=null&&(b.a==null||a.n>=b.n)){
                SweepPair(a.a,b,lo,hi);SweepPair(a.b,b,lo,hi);
            }else if(b.a!=null){
                SweepPair(a,b.a,lo,hi);SweepPair(a,b.b,lo,hi);
            }else for(int k=a.i;k<a.i+a.n;k++)for(int l=b.i;l<b.i+b.n;l++){
                int i=x.order[k],j=y.order[l];
                double start=lo,end=hi;
                if(!Box.Common(x.left[i],x.right[i],y.left[j],y.right[j],ref start,ref end))continue;
                int s=Sweep.Classify(x.from[i],x.to[i],y.from[j],y.to[j],start,end,out double t);
                if(s<0)unsure++;
                if(s==1){
                    between++;
                    if(sample==null){sample=t;witness=new[]{i,j};}
                }
            }
        }
        public object Row(int a,int b,Part left,Part right)=>new {
            a,b,mm=Math.Sqrt(best)*1000,i=faceX,j=faceY,di=left.digits?[faceX],dj=right.digits?[faceY],
            strict,unknown,between,unsure,sample,witness
        };
    }
    static string Scan(string dir,string label,string original,int start,int end,string dest){
        string PathOf(string suffix)=>Path.Combine(dir,label+"."+suffix);
        string source=Hash(PathOf("directorpack"));
        var receipt=Read(Path.Combine(dir,"receipt.json")).EnumerateArray().Single(e=>e.Text("copy")==source);
        foreach(string suffix in new[]{"digits.bin","states.json","mesh.gz","world.json"})
            Need(receipt.GetProperty("files").Text(suffix)==Hash(PathOf(suffix)),"Changed "+suffix);
        var doc=JsonSerializer.Deserialize<JsonElement>(Document(PathOf("directorpack")));
        var cue=doc.GetProperty("handoffs").EnumerateArray().Single();
        Need(!cue.GetProperty("missOnPurpose").GetBoolean(),"Intentional miss");
        if(original!=null){
            var pieces=cue.Text("holdTrack").Split('.',3);
            Need(pieces.Length==3&&pieces[0]=="EX1"&&pieces[1]==Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(pieces[2])))
                &&JsonSerializer.Deserialize<JsonElement>(pieces[2]).Text("source")==original,"Wrong original");
        }
        var hands=doc.GetProperty("actors").EnumerateArray().SelectMany(a=>new[]{"Right","Left"}.Select(hand=>
            new {actor=a.Text("id"),hand,role=a.Text("id")==cue.Text("giver")&&hand==cue.Text("giverHand")?"giver":
                a.Text("id")==cue.Text("receiver")&&hand==cue.Text("receiverHand")?"receiver":"idle"})).ToArray();
        Need(hands.Length==4&&hands.Count(h=>h.role=="giver")==1&&hands.Count(h=>h.role=="receiver")==1,"Need four hands");
        var states=Read(PathOf("states.json")).GetProperty("states");
        Need(receipt.Num("duration")==states.GetArrayLength()&&receipt.Num("duration")==doc.Num("duration")
            &&receipt.Num("frame")==cue.Num("frame")&&receipt.Num("fps")==doc.Num("fps")
            &&start>=0&&start<=end&&end<states.GetArrayLength(),"Bad range");
        using var src=new BinaryReader(new GZipStream(File.OpenRead(PathOf("mesh.gz")),CompressionMode.Decompress));
        using var digit=new BinaryReader(File.OpenRead(PathOf("digits.bin")));
        var parts=new List<Part>();
        var samples=new List<object>();
        var all=Enumerable.Range(0,5).Select(_=>new Mesh()).ToArray();
        for(int t=0;t<=end;t++){
            var state=states[t];
            var row=state.GetProperty("row");
            Need(row.Num("tick")==t&&hands.Select((h,i)=>row.GetProperty("hands")[i].Text("actor")==h.actor
                &&row.GetProperty("hands")[i].Text("hand")==h.hand).All(v=>v),"Wrong hand order");
            using var buffer=ReadFrame(src,t,state.Text("geometry"));
            if(t<start)continue;
            using var frame=new BinaryReader(buffer);
            for(int g=0;g<5;g++){
                Mesh m=all[g];
                m.Load(frame);
                if(t==start){
                    byte[] tags=null;
                    if(g<4){
                        Need(digit.ReadInt32()==m.to.Length,"Wrong digit count");
                        tags=digit.ReadBytes(m.to.Length);
                        Need(tags.Length==m.to.Length&&tags.All(v=>v<6),"Wrong labels");
                    }
                    foreach(var bin in Enumerable.Range(0,m.to.Length).GroupBy(i=>m.material[i]))
                        parts.Add(new Part(g,bin.Key,bin.ToArray(),m,tags));
                }
            }
            Need(buffer.Position==buffer.Length&&digit.BaseStream.Position==digit.BaseStream.Length,"Extra content");
            if(t>start)foreach(var part in parts)part.Update(all[part.group]);
            var rows=new List<object>();
            for(int a=0;a<parts.Count;a++)for(int b=a+1;b<parts.Count;b++){
                var x=parts[a];var y=parts[b];
                if(x.group==y.group)continue;
                rows.Add(new Query(x,y,t>start).Row(a,b,x,y));
            }
            samples.Add(new{tick=t,geometry=state.Text("geometry"),rows});
        }
        using var file=File.Open(dest,FileMode.CreateNew);
        using var gz=new GZipStream(file,CompressionLevel.Fastest);
        JsonSerializer.Serialize(gz,new {receipt,hands,start,end,parts=parts.Select(p=>p.Meta()),samples});
        Console.WriteLine($"{label} {source.Substring(0,8)} {parts.Count} materials, {samples.Count} frames");
        return source;
    }
    static void Main(string[] args){
        string folder=args[2];
        int start=int.Parse(args[3]),end=int.Parse(args[4]);
        foreach(string label in args.Skip(5)){
            Need(label.Length>0&&label.All(char.IsAsciiDigit),"Sample labels must be numeric");
            string original=Scan(args[0],label,null,start,end,Path.Combine(folder,label+"-original.json.gz"));
            Scan(args[1],label,original,start,end,Path.Combine(folder,label+"-adjusted.json.gz"));
        }
    }
}
