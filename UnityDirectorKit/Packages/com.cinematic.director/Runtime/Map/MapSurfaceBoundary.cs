using System;
using UnityEngine;

namespace CinematicDirector
{
    // 把参考格的类别还原成连续覆盖率；着色器按距路边的实际米数混合地表。
    internal sealed class MapSurfaceBoundary : IDisposable
    {
        Texture2D palette,geometry;
        const float DefaultShoulder=.35f;
        internal static float Shoulder(MapData data) => data.hasRoadShoulder ? data.roadShoulderMeters : DefaultShoulder;

        struct Sample
        {
            public Color background;
            public float road,ridge,water,shallow,protectedArea;

            public void Add(MapSurface kind,float weight,Color[] colors,bool blank)
            {
                if(kind==MapSurface.Road){road+=weight;return;}
                var tint=blank && kind==MapSurface.Ground ? new Color(.35f,.36f,.37f) : colors[(int)kind];
                background+=tint*weight;
                if(kind==MapSurface.Ridge) ridge+=weight;
                if(kind==MapSurface.Water || kind==MapSurface.Shallows) water+=weight;
                if(kind==MapSurface.Shallows) shallow+=weight;
                if(kind==MapSurface.Water || kind==MapSurface.Shallows || kind==MapSurface.Bridge) protectedArea+=weight;
            }
        }

        public void Build(MapData data,Material material,Color[] colors)
        {
            float width=MapLayout.Width(data);
            // 常用 24 米地图每个材质采样约 9 厘米。更大的场地控制贴图上限，几何与碰撞维持独立分辨率。
            bool haveReference=data.resolution>0 && data.referenceCells?.Length==data.resolution*data.resolution;
            bool blank=!haveReference && data.topology==null && data.regions.Count==0;
            int n=blank ? 1 : Mathf.Clamp(Mathf.CeilToInt(width*10f),256,640);
            float step=width/n;
            var samples=new Sample[n*n];
            var road=new bool[samples.Length];
            for(int z=0;z<n;z++)
                for(int x=0;x<n;x++)
                {
                    var p=new Vector2((x+.5f)*step-width*.5f,(z+.5f)*step-width*.5f);
                    int i=z*n+x;
                    samples[i]=At(data,colors,p,width,haveReference);
                    road[i]=samples[i].road>=.5f;
                }

            int[] offRoad=Closest(road,false,n), onRoad=Closest(road,true,n);
            var tints=new Color32[road.Length];
            var fields=new Color[road.Length];
            for(int i=0;i<road.Length;i++)
            {
                var sample=samples[i];
                // 路中央没有露出土壤颜色。沿用最近路肩的地表，防止把远处森林/水域染进整条道路。
                var under=sample;
                if(under.road>.9999f)
                {
                    if(offRoad[i]>=0) under=samples[offRoad[i]];
                    else {under=default;under.Add(MapSurface.Ground,1f,colors,!haveReference);}
                }
                float weight=Mathf.Max(.00001f,1f-under.road);
                Color tint=under.background/weight;
                tint.a=under.shallow/weight;
                tints[i]=tint;

                int opposite=road[i]?offRoad[i]:onRoad[i];
                float distance=width;
                if(opposite>=0)
                {
                    int dx=i%n-opposite%n, dz=i/n-opposite/n;
                    distance=(Mathf.Sqrt(dx*dx+dz*dz)-.5f)*step;
                }
                fields[i]=new Color(road[i]?distance:-distance,under.ridge/weight,under.water/weight,sample.protectedArea);
            }
            Ensure(ref palette,n,TextureFormat.RGBA32,"地表底色与浅滩");
            Ensure(ref geometry,n,TextureFormat.RGBAHalf,"距路边米数与地表权重");
            palette.SetPixels32(tints);palette.Apply(false);
            geometry.SetPixels(fields);geometry.Apply(false);
            material.SetTexture("_SurfaceTint",palette);
            material.SetTexture("_BoundaryField",geometry);
            material.SetVector("_RoadTint",colors[(int)MapSurface.Road]);
            material.SetFloat("_MapMeters",width);
            material.SetFloat("_RoadShoulder",Shoulder(data));
        }

        static Sample At(MapData data,Color[] colors,Vector2 p,float width,bool haveReference)
        {
            var sample=new Sample();
            if(!haveReference)
            {
                sample.Add(MapLayout.ApplyLayers(data,data.topology,p,MapSurface.Ground,out _),1f,colors,true);
                return sample;
            }
            int n=data.resolution;
            // 类别存在格心。先在原始分辨率上混合，再以实际坐标覆盖导演的多边形和道路。
            float gx=Mathf.Clamp((p.x/width+.5f)*n-.5f,0f,n-1),gz=Mathf.Clamp((p.y/width+.5f)*n-.5f,0f,n-1);
            int x=(int)gx,z=(int)gz, right=Mathf.Min(n-1,x+1),top=Mathf.Min(n-1,z+1);
            float fx=gx-x,fz=gz-z;
            var cells=data.referenceCells;
            int a=cells[z*n+x],b=cells[z*n+right],c=cells[top*n+x],d=cells[top*n+right];
            MapSurface Apply(int source) => MapLayout.ApplyLayers(data,data.topology,p,(MapSurface)source,out _);
            var s0=Apply(a);
            if(a==b && a==c && a==d){sample.Add(s0,1f,colors,false);return sample;}
            var s1=b==a?s0:Apply(b);
            var s2=c==a?s0:Apply(c);
            var s3=d==a?s0:Apply(d);
            sample.Add(s0,(1-fx)*(1-fz),colors,false);
            sample.Add(s1,fx*(1-fz),colors,false);
            sample.Add(s2,(1-fx)*fz,colors,false);
            sample.Add(s3,fx*fz,colors,false);
            // 湿岸允许混色；脚下已属于深水、浅滩或桥板时，路肩不能扩展到这里。
            var surface=fz<.5f ? (fx<.5f?s0:s1) : (fx<.5f?s2:s3);
            if(surface==MapSurface.Water || surface==MapSurface.Shallows || surface==MapSurface.Bridge) sample.protectedArea=1f;
            return sample;
        }

        static void Ensure(ref Texture2D texture,int size,TextureFormat format,string name)
        {
            if(texture && texture.width==size) return;
            if(texture) UnityEngine.Object.Destroy(texture);
            texture=new Texture2D(size,size,format,false,true){name=name,wrapMode=TextureWrapMode.Clamp,filterMode=FilterMode.Bilinear};
        }

        // 二维平方欧氏距离可以按行、列分解。返回最近的异侧格心，用于量米数和延拓路肩底色。
        static int[] Closest(bool[] road,bool target,int n)
        {
            var rows=new int[road.Length];
            for(int z=0;z<n;z++)
            {
                int start=z*n,last=-1;
                for(int x=0;x<n;x++){int i=start+x;if(road[i]==target)last=i;rows[i]=last;}
                last=-1;
                for(int x=n-1;x>=0;x--)
                {
                    int i=start+x;
                    if(road[i]==target)last=i;
                    if(last>=0 && (rows[i]<0 || last-i < i-rows[i])) rows[i]=last;
                }
            }
            var nearest=new int[rows.Length];
            var sites=new int[n];
            var starts=new float[n];
            for(int x=0;x<n;x++)
            {
                int count=0;
                for(int z=0;z<n;z++)
                {
                    int site=rows[z*n+x];if(site<0)continue;
                    int dx=site%n-x;
                    float cross=float.NegativeInfinity;
                    while(count>0)
                    {
                        int prior=sites[count-1], dz=prior/n,otherX=prior%n-x;
                        // 两行抛物线代价交点。交点落在上一行控制区左侧时，上一行不会再成为最近点。
                        cross=(float)(dx*dx+z*z-otherX*otherX-dz*dz)/(2*(z-dz));
                        if(cross>starts[count-1])break;
                        count--;
                    }
                    starts[count]=count==0?float.NegativeInfinity:cross;sites[count++]=site;
                }
                int best=0;
                for(int z=0;z<n;z++)
                {
                    while(best+1<count && starts[best+1]<=z)best++;
                    nearest[z*n+x]=count>0?sites[best]:-1;
                }
            }
            return nearest;
        }

        public void Dispose()
        {
            if(palette) UnityEngine.Object.Destroy(palette);
            if(geometry) UnityEngine.Object.Destroy(geometry);
        }
    }
}
