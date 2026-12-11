using System;
using System.Security.Cryptography;
using UnityEngine;

namespace CinematicDirector
{
    // 在 CPU 上对顶视 PNG 做确定性色彩聚类，类别由导演确认。
    internal sealed class MapReference : IDisposable
    {
        public const int Size = 64;
        public readonly int[] labels = new int[Size * Size];
        public readonly Color[] colors = new Color[12];
        public readonly MapSurface[] categories = new MapSurface[12];
        public readonly MapReferenceCorrections Corrections = new MapReferenceCorrections();
        public readonly MapSurfaceSeeds Seeds=new MapSurfaceSeeds();
        string previewJpeg, originalBase64;
        string imageHash;
        int[] underlay;
        public MapImageFootprint Footprint;
        public int Count { get; private set; }
        public string Name { get; private set; }
        public string SourceId => imageHash;
        public Texture2D Preview { get; private set; }

        public void Read(byte[] png, string name, MapData current)
        {
            string hash;
            using (var sha = SHA256.Create()) hash = Convert.ToBase64String(sha.ComputeHash(png));
            if (hash == current.referenceImageHash)
            {
                RestoreMapping(current,png);
                Name = name;
                return;
            }
            var archived=current.ArchivedContourSheet(hash);
            if (archived!=null)
            {
                RestoreMapping(archived.ToMapping(current.contourOriginals),png);
                Name=name;
                return;
            }
            var texture = new Texture2D(2, 2, TextureFormat.RGBA32, false);
            if (!ImageConversion.LoadImage(texture, png))
            {
                UnityEngine.Object.Destroy(texture);
                throw new ArgumentException("无法解码图像。");
            }
            Color[] pixels = new Color[labels.Length];
            for (int z = 0; z < Size; z++)
                for (int x = 0; x < Size; x++)
                {
                    Color c = texture.GetPixelBilinear((x + .5f) / Size, (z + .5f) / Size);
                    c.a = 1f;
                    pixels[z * Size + x] = c;
                }
            if (Preview != null) UnityEngine.Object.Destroy(Preview);
            Preview = texture;
            Name = name;
            imageHash = hash;
            originalBase64 = Convert.ToBase64String(png);
            Footprint = new MapImageFootprint { pixels = new Vector2Int(texture.width, texture.height),
                preserveAspect = true, longEdge = 1f };
            underlay = CaptureUnderlay(current);
            Corrections.Restore(null);
            previewJpeg = EncodePreview(texture);
            Seeds.Read(pixels);

            // 从实际像素中做最远点初始化，可保留面积较小的桥面颜色。
            Count = 1;
            colors[0] = pixels[0];
            while (Count < colors.Length)
            {
                float farthest = 0;
                int candidate = 0;
                for (int p = 0; p < pixels.Length; p++)
                {
                    float distance;
                    Nearest(pixels[p], colors, Count, out distance);
                    if (distance > farthest) { farthest = distance; candidate = p; }
                }
                if (farthest < (Count<8 ? .002f : .045f)) break;
                colors[Count++] = pixels[candidate];
            }
            for (int pass = 0; pass < 10; pass++)
            {
                var sums = new Color[Count];
                var counts = new int[Count];
                for (int p = 0; p < pixels.Length; p++)
                {
                    int k = Nearest(pixels[p], colors, Count, out _);
                    labels[p] = k;
                    sums[k] += pixels[p];
                    counts[k]++;
                }
                for (int k = 0; k < Count; k++)
                    if (counts[k] > 0) colors[k] = sums[k] / counts[k];
            }
            Color[] reference = Array.ConvertAll(MapLayout.PaintSurfaces, surface => ColorTag(MapLayout.Ink[(int)surface]));
            for (int k = 0; k < Count; k++)
                categories[k] = MapLayout.PaintSurfaces[Nearest(ColorTag(colors[k]), reference, reference.Length, out _)];
        }

        // 色相沿圆周比较，让颜色跨过红色起点时仍相邻。
        static Color ColorTag(Color c)
        {
            Color.RGBToHSV(c,out float h,out float s,out float v);
            return new Color(s*Mathf.Cos(h*2*Mathf.PI),s*Mathf.Sin(h*2*Mathf.PI),v*.85f);
        }

        static int Nearest(Color sample, Color[] centers, int count, out float distance)
        {
            int best = 0;
            distance = float.PositiveInfinity;
            for (int i = 0; i < count; i++)
            {
                Color diff = sample - centers[i];
                float d = diff.r * diff.r + diff.g * diff.g + diff.b * diff.b;
                if (d < distance) { best = i; distance = d; }
            }
            return best;
        }

        int[] MakeCells()
        {
            int[] cells = new int[labels.Length];
            for (int i = 0; i < cells.Length; i++) cells[i] = (int)categories[labels[i]];
            Seeds.ApplyTo(cells);
            Corrections.ApplyTo(cells);
            return Footprint.Project(cells, underlay);
        }

        // 仅取原始地表，圈改、路网与摆件依旧由各自的图层求值。外来宿主可提供不同分辨率的旧底格。
        static int[] CaptureUnderlay(MapData data)
        {
            int n = data.resolution;
            if (n <= 0 || data.referenceCells == null || (long)n * n != data.referenceCells.Length) return null;
            if (n == Size) return (int[])data.referenceCells.Clone();
            var cells = new int[Size * Size];
            for (int z = 0; z < Size; z++)
                for (int x = 0; x < Size; x++)
                {
                    int row = Mathf.FloorToInt((z + .5f) / Size * n);
                    int col = Mathf.FloorToInt((x + .5f) / Size * n);
                    cells[z * Size + x] = data.referenceCells[row * n + col];
                }
            return cells;
        }

        // 预览图用于重开原稿，色块及相似连选用 64×64 底格，手画轮廓另存原图 UV。
        static string EncodePreview(Texture2D source)
        {
            float scale = Mathf.Min(1f, 640f / Mathf.Max(source.width, source.height));
            int width = Mathf.Max(1, Mathf.RoundToInt(source.width * scale));
            int height = Mathf.Max(1, Mathf.RoundToInt(source.height * scale));
            var small = new Texture2D(width, height, TextureFormat.RGB24, false);
            var pixels = new Color32[width * height];
            for (int y = 0; y < height; y++)
                for (int x = 0; x < width; x++)
                    pixels[y * width + x] = source.GetPixelBilinear((x + .5f) / width, (y + .5f) / height);
            small.SetPixels32(pixels); small.Apply();
            string result = Convert.ToBase64String(ImageConversion.EncodeToJPG(small, 83));
            UnityEngine.Object.Destroy(small);
            return result;
        }

        public void SaveMapping(MapData data)
        {
            data.ChangeContourSource(imageHash);
            data.KeepContourOriginal(imageHash,originalBase64);
            Seeds.Save(data);
            data.referenceName=Name;
            data.referenceFootprint=Footprint;
            data.referenceImageHash=imageHash;
            data.referenceUnderlay=underlay;
            data.resolution=Size;
            data.referenceCells=MakeCells();
            data.referenceColors=new Color[Count];
            data.referenceTags=new MapSurface[Count];
            data.referenceLabels=(int[])labels.Clone();
            data.referenceMarks=Corrections.Records();
            data.referencePreviewJpeg=previewJpeg;
            Array.Copy(colors,data.referenceColors,Count);
            Array.Copy(categories,data.referenceTags,Count);
        }

        public void RestoreMapping(MapData data,byte[] supplied=null)
        {
            Dispose();
            if(data.referenceLabels==null || data.referenceLabels.Length!=labels.Length ||
                data.referenceColors==null || data.referenceTags==null) return;
            Name=data.referenceName;
            imageHash=data.referenceImageHash;
            underlay=data.referenceUnderlay;
            Footprint=data.referenceFootprint;
            Count=data.referenceColors.Length;
            Array.Copy(data.referenceColors,colors,Count);
            Array.Copy(data.referenceTags,categories,Count);
            Array.Copy(data.referenceLabels,labels,labels.Length);
            Corrections.Restore(data.referenceMarks);
            previewJpeg = data.referencePreviewJpeg;
            originalBase64=data.OriginalContourImage(imageHash);
            if(originalBase64==null && supplied!=null)originalBase64=Convert.ToBase64String(supplied);
            string savedPixels=originalBase64 ?? previewJpeg;
            if (!string.IsNullOrEmpty(savedPixels))
            {
                Preview = new Texture2D(2,2,TextureFormat.RGB24,false);
                ImageConversion.LoadImage(Preview,supplied ?? Convert.FromBase64String(savedPixels));
            }
            else
            {
                Color[] pixels=Array.ConvertAll(labels,index=>colors[index]);
                Preview=new Texture2D(Size,Size,TextureFormat.RGBA32,false) {filterMode=FilterMode.Point};
                Preview.SetPixels(pixels);Preview.Apply();
            }
            // 旧工程只有预览图可供重新标尺，打开时仍照原来的方台拉伸。
            if (Footprint.pixels.x <= 0 || Footprint.pixels.y <= 0)
                Footprint = new MapImageFootprint { pixels = new Vector2Int(Preview.width, Preview.height), longEdge = 1f };
            // 早期稿没有原文件摘要。从作品里确实保存的预览建立首个来源，改图名不会改键。
            if (string.IsNullOrEmpty(imageHash))
            {
                previewJpeg ??= EncodePreview(Preview);
                using (var sha=SHA256.Create()) imageHash=Convert.ToBase64String(sha.ComputeHash(Convert.FromBase64String(previewJpeg)));
            }
            Seeds.Restore(data,Preview);
        }

        public void Dispose()
        {
            if (Preview != null) UnityEngine.Object.Destroy(Preview);
            Preview=null;
            previewJpeg=null;
            originalBase64=null;
            imageHash=null;
            underlay=null;
            Footprint=default;
            Corrections.Reset();
            Seeds.Dispose();
            Name="";
            Count=0;
        }
    }
}
