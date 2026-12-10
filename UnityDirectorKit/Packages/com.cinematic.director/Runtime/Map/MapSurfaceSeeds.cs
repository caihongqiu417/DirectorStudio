using System;
using System.Collections.Generic;
using UnityEngine;

namespace CinematicDirector
{
    // 标记分水岭沿原图四邻边传播作者指定的地表。跨过最小颜色屏障的标记赢得该格。
    internal sealed partial class MapSurfaceSeeds : IDisposable
    {
        const int N=MapReference.Size;
        byte[] rgb;
        MapCellMark[] accepted=Array.Empty<MapCellMark>();
        int[] regions;
        public bool Active=>regions!=null;

        public void Read(Color[] pixels)
        {
            Dispose();rgb=new byte[3*pixels.Length];
            for(int i=0;i<pixels.Length;i++)
            {
                Color32 c=pixels[i];rgb[3*i]=c.r;rgb[3*i+1]=c.g;rgb[3*i+2]=c.b;
            }
        }

        public void Restore(MapData data,Texture2D source)
        {
            Dispose();
            if(!string.IsNullOrEmpty(data.referenceSeedRgb))rgb=Convert.FromBase64String(data.referenceSeedRgb);
            else
            {
                // 旧工程只有预览图；下一次保存时写入这次使用的准确采样。
                var pixels=new Color[N*N];
                for(int y=0;y<N;y++)for(int x=0;x<N;x++)pixels[y*N+x]=source.GetPixelBilinear((x+.5f)/N,(y+.5f)/N);
                Read(pixels);
            }
            if(data.referenceSeeds!=null && data.referenceSeeds.Length>0)Set(data.referenceSeeds);
        }

        public void Save(MapData data)
        {
            data.referenceSeeds=(MapCellMark[])accepted.Clone();
            data.referenceSeedRgb=Convert.ToBase64String(rgb);
        }

        public void Set(MapCellMark[] seeds)
        {
            if(seeds.Length==0){accepted=Array.Empty<MapCellMark>();regions=null;return;}
            int[] result=Grow(seeds);
            if(result==null)throw new ArgumentException("请在图中至少指定两种地表，每格只标一次。");
            accepted=(MapCellMark[])seeds.Clone();regions=result;
        }

        public void ApplyTo(int[] cells)
        {
            if(regions!=null)Array.Copy(regions,cells,cells.Length);
        }

        int[] Grow(IReadOnlyList<MapCellMark> seeds)
        {
            var roots=new List<MapCellMark>(seeds);roots.Sort((a,b)=>a.cell.CompareTo(b.cell));
            var classes=new HashSet<MapSurface>();
            for(int i=0;i<roots.Count;i++)
            {
                var mark=roots[i];
                if(mark.cell<0 || mark.cell>=N*N || Array.IndexOf(MapLayout.PaintSurfaces,mark.surface)<0 ||
                    (i>0 && roots[i-1].cell==mark.cell))return null;
                classes.Add(mark.surface);
            }
            if(classes.Count<2)return null;

            var owner=new int[N*N];var cost=new int[N*N];
            for(int i=0;i<cost.Length;i++)cost[i]=int.MaxValue;
            int order=0;
            var open=new SortedSet<(int barrier,int order,int cell)>();
            foreach(var root in roots)
            {
                cost[root.cell]=0;owner[root.cell]=(int)root.surface;
                open.Add((0,order++,root.cell));
            }
            while(open.Count>0)
            {
                var entry=open.Min;open.Remove(entry);int at=entry.cell;
                if(entry.barrier!=cost[at])continue;
                if(at%N>0)Extend(at-1);
                if(at%N<N-1)Extend(at+1);
                if(at>=N)Extend(at-N);
                if(at<N*(N-1))Extend(at+N);

                void Extend(int neighbor)
                {
                    int a=at*3,b=neighbor*3;
                    int r=rgb[a]-rgb[b],g=rgb[a+1]-rgb[b+1],blue=rgb[a+2]-rgb[b+2];
                    // 路径代价为沿途最大的 RGB 跳变平方；颜色平台上的等价路径按入队次序扩展。
                    int barrier=Math.Max(entry.barrier,r*r+g*g+blue*blue);
                    if(barrier>=cost[neighbor])return;
                    cost[neighbor]=barrier;owner[neighbor]=owner[at];open.Add((barrier,order++,neighbor));
                }
            }
            return owner;
        }

        public void Dispose()
        {
            rgb=null;accepted=Array.Empty<MapCellMark>();regions=null;EndDraft();
        }
    }
}
