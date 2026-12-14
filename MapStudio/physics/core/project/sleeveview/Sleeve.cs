// Read each capture once. Both versions share the control's camera in metres.
using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Numerics;
using System.Reflection;
using System.Text.Json;
using V=System.Numerics.Vector3;

static class Sleeve {
    static readonly Func<BinaryReader,int,string,MemoryStream> ReadHand=typeof(Palm)
        .GetMethod("ReadFrame",BindingFlags.NonPublic|BindingFlags.Static)
        .CreateDelegate<Func<BinaryReader,int,string,MemoryStream>>();
    static P Read(BinaryReader r)=>new(r.ReadSingle(),r.ReadSingle(),r.ReadSingle());
    static V Vec(P p)=>new((float)p.X,(float)p.Y,(float)p.Z);
    static void Need(bool ok){if(!ok)throw new InvalidDataException("Capture mismatch");}
    record Face(Tri t,V color);
    record Segment(P a,P b);
    static V Cloth(int who,string name) {
        bool glove=name.Contains("glove",StringComparison.OrdinalIgnoreCase);
        bool skin=name.Contains("skin",StringComparison.OrdinalIgnoreCase);
        return who==0?glove?new(247,159,78):skin?new(251,209,155):new(130,104,87):
            glove?new(75,205,180):skin?new(170,235,220):new(80,161,172);
    }
    sealed class Capture:IDisposable {
        readonly BinaryReader arms,hands;
        readonly JsonElement states;
        readonly (int who,string[] labels)[] model;
        readonly string rim,glove;
        readonly int group;
        readonly Mesh[] meshes=Enumerable.Range(0,5).Select(_=>new Mesh()).ToArray();
        public readonly List<Face> surfaces=new(130000);
        public readonly List<Segment> lines=new();
        public readonly V[] wrists=new V[4];
        public readonly int first,last;
        public Capture(string baseFile,string armFile,int group,string rim,string glove){
            this.rim=rim;this.glove=glove;this.group=group;
            states=JsonSerializer.Deserialize<JsonElement>(File.ReadAllBytes(baseFile+".states.json")).GetProperty("states");
            BinaryReader Stream(string path)=>new(new GZipStream(File.OpenRead(path),CompressionMode.Decompress));
            hands=Stream(baseFile+".mesh.gz");arms=Stream(armFile);
            Need(arms.ReadInt32()==0x41524d31);
            first=arms.ReadInt32();last=arms.ReadInt32();
            arms.ReadSingle();arms.ReadString();arms.ReadString();arms.ReadInt32();
            model=new (int,string[])[arms.ReadInt32()];
            for(int i=0;i<model.Length;i++){
                int who=arms.ReadInt32();arms.ReadString();arms.ReadString();
                var names=new string[arms.ReadInt32()];
                for(int j=0;j<names.Length;j++){names[j]=arms.ReadString();arms.ReadInt32();}
                model[i]=(who,names);
            }
            for(int i=0;i<first;i++)Hand(i).Dispose();
        }
        MemoryStream Hand(int t)=>ReadHand(hands,t,states[t].GetProperty("geometry").GetString());
        public void Dispose(){hands.Dispose();arms.Dispose();}
        public void Next(int t){
            surfaces.Clear();lines.Clear();
            using var stream=Hand(t);
            using var buffer=new BinaryReader(stream);
            foreach(var m in meshes)m.Load(buffer);
            Need(arms.ReadInt32()==t);arms.ReadString();
            for(int j=0;j<4;j++){
                wrists[j]=Vec(Read(arms));
                for(int i=0;i<11;i++)arms.ReadSingle();
                int n=arms.ReadInt32();Need(n==meshes[j].to.Length);
                for(int i=0;i<n;i+=512)Need((Read(arms)-meshes[j].to[i].A).Length()<1e-6);
            }
            for(int i=0;i<model.Length;i++){
                var (who,names)=model[i];
                var pts=new P[arms.ReadInt32()];
                for(int k=0;k<pts.Length;k++){arms.ReadInt32();pts[k]=Read(arms);}
                foreach(var name in names){
                    V tint=Cloth(who,name);
                    bool trim=(i+":"+name)==rim;
                    P Vertex()=>pts[arms.ReadInt32()];
                    for(int n=arms.ReadInt32();n>0;n--){
                        arms.ReadInt32();int tag=arms.ReadByte();
                        var tri=new Tri(Vertex(),Vertex(),Vertex());
                        if(tag!=1&&tag!=2)continue;
                        bool selected=trim&&who*2+tag-1==group;
                        surfaces.Add(new(tri,selected?new(255,218,142):tint));
                        if(!selected)continue;
                        var hand=meshes[group];var b=new Box(tri);
                        for(int j=0;j<hand.to.Length;j++){
                            var u=hand.right[j];var v=hand.to[j];
                            if(u.Lo.X>b.Hi.X||u.Hi.X<b.Lo.X||u.Lo.Y>b.Hi.Y||u.Hi.Y<b.Lo.Y||
                               u.Lo.Z>b.Hi.Z||u.Hi.Z<b.Lo.Z||hand.material[j]!=glove||Sweep.Point(tri,v)!=1)continue;
                            lines.Add(Clip(tri,v));
                        }
                    }
                }
            }
        }
        public void Fit(Camera c){
            foreach(var f in surfaces)c.Include(f.t);
            foreach(var m in meshes)foreach(var tri in m.to)c.Include(tri);
        }
        public void Draw(Camera c){
            foreach(var f in surfaces)c.Face(f.t,f.color);
            for(int i=0;i<meshes.Length;i++){
                var m=meshes[i];string lastName=null;V color=default;
                for(int k=0;k<m.to.Length;k++){
                    if(lastName!=m.material[k]){
                        lastName=m.material[k];
                        color=i==4?new(203,215,245):Cloth(i/2,lastName);
                    }
                    c.Face(m.to[k],color);
                }
            }
        }
    }

    // Restrict both faces to the common line of their planes; take the overlap.
    static Segment Clip(Tri a,Tri b){
        var ends=new List<P>();
        void Cut(Tri x,Tri y){
            var n=y.Normal();
            for(int i=0;i<3;i++){
                var p=x.V(i);var q=x.V((i+1)%3);
                double h=P.Dot(p-y.A,n),k=P.Dot(q-y.A,n);
                if(h==0)ends.Add(p);
                if(h*k<0)ends.Add(p+(q-p)*(h/(h-k)));
            }
        }
        Cut(a,b);Cut(b,a);Need(ends.Count==4);
        var dir=P.Cross(a.Normal(),b.Normal());
        var sorted=ends.OrderBy(v=>P.Dot(v,dir)).ToArray();
        return new(sorted[1],sorted[2]);
    }
    // Orthographic ray at each true intersection sample. The ray is not
    // snapped to a pixel, so thin or nearly edge-on occluders still count.
    sealed class Hit {
        public V p;
        public float front=float.NegativeInfinity;
        public double mm;
    }
    sealed class Camera {
        const int W=1280,H=800,Tile=32;
        readonly V[] rgb=new V[W*H];
        readonly float[] depth=new float[W*H];
        readonly byte[] result=new byte[3*W*H/4];
        readonly List<Hit>[] bins=Enumerable.Range(0,W*H/(Tile*Tile)).Select(_=>new List<Hit>()).ToArray();
        readonly List<Hit> samples=new();
        V center,right,up,eye;float scale;
        V low=new(float.PositiveInfinity),high=new(float.NegativeInfinity);
        public Camera(int side,V direction){
            eye=V.Normalize((V.Cross(V.UnitY,direction)-.06f*direction)*side+V.UnitY*.235f);
            right=V.Normalize(V.Cross(eye,V.UnitY));up=V.Cross(right,eye);
        }
        public void Include(Tri tr){
            for(int i=0;i<3;i++){
                V p=Vec(tr.V(i));
                V q=new(V.Dot(p,right),V.Dot(p,up),V.Dot(p,eye));
                low=V.Min(low,q);high=V.Max(high,q);
            }
        }
        int h;
        V Project(V world){
            V q=(world-center)*scale;
            return new(W*.5f+V.Dot(q,right),h*.5f-V.Dot(q,up),V.Dot(q,eye));
        }
        static readonly V lamp=V.Normalize(new(-.32f,-.63f,.82f));
        public void Face(Tri tr,V tint){
            V a=Project(Vec(tr.A)),b=Project(Vec(tr.B)),c=Project(Vec(tr.C));
            V lo=V.Min(a,V.Min(b,c)),hi=V.Max(a,V.Max(b,c));
            if(lo.X>=W||lo.Y>=h||hi.X<0||hi.Y<0)return;
            V u=b-a,v=c-a,n=V.Cross(u,v);
            if(Math.Abs(n.Z)<1e-8f)return;
            var normal=V.Normalize(n)*Math.Sign(n.Z);
            float light=.48f+.56f*Math.Max(0,V.Dot(normal,lamp));
            V color=V.Min(new V(255),tint*light+new V(20,28,35)*(1-normal.Z));
            int x0=Math.Max(0,(int)lo.X),x1=Math.Min(W-1,(int)hi.X);
            int y0=Math.Max(0,(int)lo.Y),y1=Math.Min(h-1,(int)hi.Y);
            float inv=1/n.Z;
            float At(float x,float y){
                float p=((x-a.X)*v.Y-(y-a.Y)*v.X)*inv,q=((y-a.Y)*u.X-(x-a.X)*u.Y)*inv;
                return p<0||q<0||p+q>1?float.NegativeInfinity:a.Z+p*u.Z+q*v.Z;
            }
            if(samples.Count>0)for(int y=y0/Tile;y<=y1/Tile;y++)for(int x=x0/Tile;x<=x1/Tile;x++)
                foreach(var s in bins[y*(W/Tile)+x])s.front=Math.Max(s.front,At(s.p.X,s.p.Y));
            for(int y=y0;y<=y1;y++)for(int x=x0;x<=x1;x++){
                int k=y*W+x;float z=At(x,y);if(z<=depth[k])continue;
                depth[k]=z;rgb[k]=color;
            }
        }
        public object Paint(Stream dst,Capture cap,V focus,bool close){
            var mid=(low+high)*.5f;
            center=close?focus:right*mid.X+up*mid.Y+eye*mid.Z;
            h=close?H:448;
            scale=close?W/.192f:.92f*Math.Min(W/(high.X-low.X),h/(high.Y-low.Y));
            Array.Fill(depth,float.NegativeInfinity);
            for(int y=0;y<h;y++)Array.Fill(rgb,V.Lerp(new V(22,33,44),new V(42,62,76),(float)y/h),y*W,W);
            foreach(var bin in bins)bin.Clear();
            samples.Clear();
            if(close)foreach(var line in cap.lines){
                double len=1000*(line.b-line.a).Length();
                int steps=Math.Max(1,(int)Math.Ceiling(len/.12));
                for(int i=0;i<steps;i++){
                    var p=Project(Vec(line.a+(line.b-line.a)*((i+.5)/steps)));
                    Need(p.X>=0&&p.X<W&&p.Y>=0&&p.Y<h);
                    var hit=new Hit{p=p,mm=len/steps};
                    bins[((int)p.Y/Tile)*(W/Tile)+(int)p.X/Tile].Add(hit);samples.Add(hit);
                }
            }
            cap.Draw(this);
            bool Visible(Hit s)=>s.front-s.p.Z<=.00001*scale;
            void Dot(V p,int radius,V tint){
                int u=(int)MathF.Round(p.X),v=(int)MathF.Round(p.Y);
                for(int y=Math.Max(0,v-radius);y<=Math.Min(h-1,v+radius);y++)
                for(int x=Math.Max(0,u-radius);x<=Math.Min(W-1,u+radius);x++)
                    if((u-x)*(u-x)+(v-y)*(v-y)<=radius*radius)rgb[y*W+x]=tint;
            }
            bool Dotted(Hit s)=>!Visible(s)&&((int)(s.p.X+s.p.Y)/11%2==0);
            foreach(var s in samples)if(Dotted(s))Dot(s.p,4,new(22,70,94));
            foreach(var s in samples)if(Dotted(s))Dot(s.p,2,new(125,208,252));
            foreach(var s in samples)if(Visible(s))Dot(s.p,5,new(109,29,49));
            foreach(var s in samples)if(Visible(s))Dot(s.p,3,new(255,71,107));
            int index=0;
            for(int y=0;y<h;y+=2)for(int x=0;x<W;x+=2){
                int k=y*W+x;V value=(rgb[k]+rgb[k+1]+rgb[k+W]+rgb[k+W+1])*.25f;
                result[index++]=(byte)value.X;result[index++]=(byte)value.Y;result[index++]=(byte)value.Z;
            }
            dst.Write(result,0,index);
            return new {pairs=cap.lines.Count,n=samples.Count,visible=samples.Count(Visible),
                totalMm=samples.Sum(s=>s.mm),visibleMm=samples.Where(Visible).Sum(s=>s.mm),
                uncovered=samples.Count(s=>!float.IsFinite(s.front))};
        }
    }
    public static void Main(string[] args){
        var input=JsonSerializer.Deserialize<JsonElement>(Console.OpenStandardInput());
        string Get(string k)=>input.GetProperty(k).GetString();
        var records=new List<object>();
        using var output=Console.OpenStandardOutput();
        Capture Load(string k)=>new(Get(k),Get(k+"Arm"),input.GetProperty("target").GetInt32(),Get("rim"),Get("glove"));
        V axis=new(input.GetProperty("dx").GetSingle(),0,input.GetProperty("dz").GetSingle());
        var sides=new[]{(sign:1,camera:new Camera(1,axis)),(sign:-1,camera:new Camera(-1,axis))};
        foreach(var tag in new[]{"old","trial"}){
            using var check=Load(tag);
            for(int t=check.first;t<=check.last;t++){
                check.Next(t);
                foreach(var side in sides)check.Fit(side.camera);
            }
        }
        using var old=Load("old");using var trial=Load("trial");
        Need(old.first==trial.first&&old.last==trial.last);
        int giver=input.GetProperty("target").GetInt32();
        for(int t=old.first;t<=old.last;t++){
            old.Next(t);trial.Next(t);
            V close=old.wrists[giver];
            foreach(var (sign,camera) in sides)foreach(var cap in new[]{old,trial}){
                camera.Paint(output,cap,close,false);
                var view=camera.Paint(output,cap,close,true);
                records.Add(new{tick=t,side=sign,trial=cap==trial,view});
            }
        }
        File.WriteAllText(args[1],JsonSerializer.Serialize(records));
    }
}
