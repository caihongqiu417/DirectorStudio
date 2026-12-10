using System;
using System.Collections.Generic;
using UnityEngine;

namespace CinematicDirector
{
    // 玩家与宿主都可用同一张参考图和取色框提出一组灯，调用者选择预览或采用。
    public static class ReferenceLighting
    {
        /// <summary>以排演场本地坐标、米制布光距离和相机右向建立灯光候选。取色框使用原图左下原点的归一化坐标。</summary>
        public static List<SceneLightData> Create(string treatment,Texture2D image,int sideChoice,Vector3 target,
            Vector3 viewRight,float span,Rect keyRegion=default,Rect fillRegion=default)
        {
            // 这些是内置渲染管线的创作起始值。方向光强度为倍率，聚光灯位置、有效距离用米。
            Color key=Color.white, fill=new Color(.85f,.91f,1f);
            float strength=1f, fillRatio=.36f, elevation=.8f, rimRatio=.18f;
            string title="参考主光";
            bool local=false;
            switch(treatment)
            {
                case "daylight": title="日光";key=new Color(1f,.96f,.86f);strength=1.2f;elevation=1.4f;break;
                case "overcast": title="阴天天光";key=new Color(.88f,.93f,1f);fillRatio=.73f;rimRatio=.09f;break;
                case "warmWindow": title="窗边暖光";key=new Color(1f,.72f,.44f);fill=new Color(.65f,.78f,1f);local=true;break;
                case "coolMoon": title="月光";key=new Color(.48f,.67f,1f);strength=.62f;fillRatio=.22f;rimRatio=.36f;break;
                case "studio": title="棚拍主光";local=true;break;
            }
            float side=-1f;
            if(image!=null)
            {
                ReferencePalette(image,keyRegion,fillRegion,out Color light,out Color shade,out side,out float contrast);
                float mix=treatment=="reference"?1f:.5f;
                key=Color.Lerp(key,light,mix);fill=Color.Lerp(fill,shade,mix);
                fillRatio=Mathf.Lerp(fillRatio,Mathf.Lerp(.7f,.2f,contrast),mix);
            }
            if(sideChoice!=0)side=sideChoice==1?-1f:1f;
            Vector3 right=Vector3.ProjectOnPlane(viewRight,Vector3.up).normalized;
            if(right.sqrMagnitude<.01f)right=Vector3.right;
            Vector3 forward=Vector3.Cross(right,Vector3.up);
            Vector3 keyArm=(side*right+Vector3.up*elevation-forward*.6f).normalized;
            Vector3 fillArm=(-side*right+Vector3.up*.65f-forward*.45f).normalized;
            Vector3 rimArm=(forward+Vector3.up*.7f-side*right*.4f).normalized;
            var result=new List<SceneLightData>(3);
            Add("assist-key",title,keyArm,key,strength,treatment!="overcast",local);
            Add("assist-fill","补光",fillArm,fill,strength*fillRatio,false,false);
            Add("assist-rim","轮廓光",rimArm,Color.Lerp(key,Color.white,.35f),strength*rimRatio,false,false);
            return result;

            void Add(string id,string name,Vector3 arm,Color color,float power,bool shadows,bool spot)
            {
                var rotation=Quaternion.LookRotation(-arm).eulerAngles;
                result.Add(new SceneLightData{id=id,name=name,kind=spot?DirectorLightKind.Spot:DirectorLightKind.Directional,
                    position=target+arm*span,rotation=new Vector3(Mathf.DeltaAngle(0,rotation.x),Mathf.DeltaAngle(0,rotation.y),0),
                    color=color,intensity=spot?Mathf.Min(12f,power*span):power,range=span*2.5f,spotAngle=65f,shadows=shadows});
            }
        }

        // 亮暗四分位在近似线性 RGB 中取色。明亮物体也会影响结果，导演可手动纠正来光侧。
        static void ReferencePalette(Texture2D image,Rect keyRegion,Rect fillRegion,out Color bright,out Color dark,out float side,out float contrast)
        {
            const int n=16;
            var swatches=new Color[n*n];
            float l=0,r=0;
            for(int y=0;y<n;y++)for(int x=0;x<n;x++)
            {
                var c=image.GetPixelBilinear((x+.5f)/n,(y+.5f)/n).linear;
                swatches[y*n+x]=c;
                if(x<n/2)l+=Luminance(c);else r+=Luminance(c);
            }
            Array.Sort(swatches,(a,b)=>Luminance(a).CompareTo(Luminance(b)));
            bright=Color.black;dark=Color.black;
            int count=swatches.Length/4;
            for(int i=0;i<count;i++){dark+=swatches[i];bright+=swatches[swatches.Length-1-i];}
            bright/=count;
            dark/=count;
            if (keyRegion.width>0 && TrySampleRegion(image,keyRegion,out var key)) bright=key;
            if (fillRegion.width>0 && TrySampleRegion(image,fillRegion,out var fill)) dark=fill;
            contrast=Mathf.Clamp01((Luminance(bright)-Luminance(dark))/Mathf.Max(.001f,Luminance(bright)));
            bright=Tint(bright);dark=Tint(dark);side=l>=r?-1f:1f;
        }
        // 以原画区域的线性 RGB 均值取色；按 alpha 加权排除透明笔画之外的背景。
        static bool TrySampleRegion(Texture2D image,Rect region,out Color mean)
        {
            int cols=Mathf.Clamp(Mathf.CeilToInt(region.width*image.width),1,32);
            int rows=Mathf.Clamp(Mathf.CeilToInt(region.height*image.height),1,32);
            float totalWeight=0;
            mean=Color.clear;
            for(int row=0;row<rows;row++)
                for(int col=0;col<cols;col++)
                {
                    float u=region.xMin+region.width*(col+.5f)/cols;
                    float v=region.yMin+region.height*(row+.5f)/rows;
                    Color sample=image.GetPixelBilinear(u,v).linear;
                    mean+=sample*sample.a;
                    totalWeight+=sample.a;
                }
            if(totalWeight<=0) return false;
            mean/=totalWeight;
            return true;
        }

        static float Luminance(Color c)=>c.r*.2126f+c.g*.7152f+c.b*.0722f;
        static Color Tint(Color sum)
        {
            float peak=Mathf.Max(sum.r,sum.g,sum.b);
            if(peak<.001f)return Color.white;
            var tint=(sum/peak).gamma;tint.a=1f;return tint;
        }
    }
}
