using System;
using System.IO;
using System.Numerics;

// Orthographic, double-sided triangle pass. The actor is evaluated only once per tick.
static class Raster {
    const int SS=2,W=456*SS,H=440*SS,N=W*H;
    static Vector3 origin,side,up,eye;
    static float scale;
    static readonly Vector3 sun=Vector3.Normalize(new Vector3(-.42f,.65f,.73f));
    static readonly Vector3[] color=new Vector3[N],baseColor=new Vector3[N];
    static readonly float[] depth=new float[N],baseDepth=new float[N];
    static readonly byte[] output=new byte[N*3/(SS*SS)];
    static Vector3 V(BinaryReader r)=>new(r.ReadSingle(),r.ReadSingle(),r.ReadSingle());
    static float saturate(float n)=>Math.Clamp(n,0f,1f);
    static Vector3 unit(Vector3 p)=>p/MathF.Max(1e-12f,p.Length());
    static float grid(float v){
        float t=v*2;
        return saturate(1-MathF.Abs(MathF.Round(t)-t)*scale*.4f);
    }
    struct Shape {
        readonly int[] ids;
        readonly byte[] type;
        readonly Vector3[] world,screen,normals;
        readonly Vector2[] uv;
        public Shape(BinaryReader input){
            int points=input.ReadInt32(),faces=input.ReadInt32();
            world=new Vector3[points]; screen=new Vector3[points]; normals=new Vector3[points];
            ids=new int[faces*3];uv=new Vector2[points];
            for(int i=0;i<ids.Length;i++)ids[i]=input.ReadInt32();
            type=input.ReadBytes(faces);
            for(int i=0;i<points;i++)uv[i]=new Vector2(input.ReadSingle(),input.ReadSingle());
        }
        public void Draw(BinaryReader input){
            Array.Clear(normals);
            for(int i=0;i<screen.Length;i++){
                Vector3 a=(world[i]=V(input))-origin;
                screen[i]=new Vector3(W*.5f+scale*Vector3.Dot(a,side),H*.5f-scale*Vector3.Dot(a,up),Vector3.Dot(a,eye));
            }
            for(int i=0;i<ids.Length;i+=3){
                int a=ids[i],b=ids[i+1],c=ids[i+2];
                var n=Vector3.Cross(world[b]-world[a],world[c]-world[a]);
                normals[a]+=n;normals[b]+=n;normals[c]+=n;
            }
            for(int i=0;i<normals.Length;i++){
                var a=unit(normals[i]);
                normals[i]=new Vector3(Vector3.Dot(a,side),Vector3.Dot(a,up),Vector3.Dot(a,eye));
            }
            for(int i=0;i<ids.Length;i+=3)Paint(ids[i],ids[i+1],ids[i+2],type[i/3]);
        }
        void Paint(int i,int j,int k,int kind){
            var a=screen[i];var b=screen[j];var c=screen[k];
            int l=Math.Max(0,(int)MathF.Min(a.X,MathF.Min(b.X,c.X)));
            int r=Math.Min(W-1,(int)MathF.Max(a.X,MathF.Max(b.X,c.X)));
            int t=Math.Max(0,(int)MathF.Min(a.Y,MathF.Min(b.Y,c.Y)));
            int bot=Math.Min(H-1,(int)MathF.Max(a.Y,MathF.Max(b.Y,c.Y)));
            if(l>r||t>bot)return;
            b-=a;c-=a;
            float area=b.X*c.Y-c.X*b.Y;
            if(MathF.Abs(area)<1e-8f)return;
            float inv=1f/area;
            for(int y=t;y<=bot;y++)for(int x=l;x<=r;x++){
                float X=x+.5f-a.X,Y=y+.5f-a.Y;
                float s=(X*c.Y-Y*c.X)*inv;
                if(s<0||s>1)continue;
                float u=(Y*b.X-X*b.Y)*inv;
                if(u<0||s+u>1)continue;
                float w=1-s-u,z=a.Z+s*b.Z+u*c.Z;
                int p=x+y*W;
                if(z<=depth[p])continue;
                depth[p]=z;
                Vector3 n=unit(normals[i]*w+normals[j]*s+normals[k]*u);
                if(n.Z<0)n=-n;
                float diffuse=saturate(Vector3.Dot(n,sun));
                float rim=(1-n.Z)*(1-n.Z);
                Vector3 col;
                if(kind==0){
                    Vector3 v=world[i]*w+world[j]*s+world[k]*u;
                    float mask=saturate((z+3f)*.5f);
                    float line=Math.Max(grid(v.X),grid(v.Z));
                    col=new Vector3(26,45,60)+new Vector3(16,29,34)*(mask*(.45f+line*.48f));
                }else if(kind==1){
                    col=new Vector3(122,150,174)*(.43f+.58f*diffuse);
                }else if(kind==2){
                    Vector2 q=uv[i]*w+uv[j]*s+uv[k]*u;
                    float edge=MathF.Min(MathF.Min(q.X,1-q.X)*.22f,MathF.Min(q.Y,1-q.Y));
                    col=Vector3.Lerp(new Vector3(240,135,51),new Vector3(255,207,101),saturate(edge*12));
                    if(edge<.005f)col=new Vector3(255,220,143);
                    col*=.59f+.46f*diffuse+.10f*rim;
                }else{
                    var dye=kind==3?new Vector3(137,201,222):kind==4?new Vector3(109,159,192):new Vector3(82,222,201);
                    col=dye*(.36f+.70f*diffuse)+new Vector3(39,58,70)*rim;
                }
                color[p]=col;
            }
        }
    }
    static void Flush(Stream stream){
        int o=0;
        for(int y=0;y<H;y+=2)for(int x=0;x<W;x+=2){
            int p=y*W+x;
            var c=(color[p]+color[p+1]+color[p+W]+color[p+W+1])*.25f;
            output[o++]=(byte)Math.Clamp(c.X,0,255);
            output[o++]=(byte)Math.Clamp(c.Y,0,255);
            output[o++]=(byte)Math.Clamp(c.Z,0,255);
        }
        stream.Write(output,0,output.Length);
    }
    static void Main(){
        using var input=new BinaryReader(Console.OpenStandardInput());
        using var stdout=Console.OpenStandardOutput();
        int n=input.ReadInt32();
        origin=V(input);side=V(input);up=V(input);eye=V(input);scale=SS*input.ReadSingle();
        var scenery=new Shape(input);var person=new Shape(input);
        var panels=new[]{new Shape(input),new Shape(input),new Shape(input)};
        Array.Fill(depth,float.NegativeInfinity);
        for(int y=0;y<H;y++)Array.Fill(color,new Vector3(19,32,48)+new Vector3(10,16,19)*(y/(float)H),y*W,W);
        scenery.Draw(input);
        var floor=(Vector3[])color.Clone();var floorZ=(float[])depth.Clone();
        for(int t=0;t<n;t++){
            floor.CopyTo(color,0);floorZ.CopyTo(depth,0);
            person.Draw(input);
            color.CopyTo(baseColor,0);depth.CopyTo(baseDepth,0);
            foreach(var sheet in panels){
                baseColor.CopyTo(color,0);baseDepth.CopyTo(depth,0);
                sheet.Draw(input);
                Flush(stdout);
            }
            stdout.Flush();
        }
        if(input.BaseStream.ReadByte()!=-1)throw new InvalidDataException();
    }
}
