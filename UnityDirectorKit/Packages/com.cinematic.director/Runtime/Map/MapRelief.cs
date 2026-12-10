using System.Globalization;
using System.Text.RegularExpressions;
using UnityEngine;

namespace CinematicDirector
{
    // 已圈入的顶点才调用。留出一个三角形的最大跨度，插值后的地表也不会越过套索。
    internal static class MapRelief
    {
        public static float Offset(MapRegion region,Vector2 p,float inset)
        {
            float nearestSquared=float.PositiveInfinity;
            var ring=region.outline;
            for(int i=0,j=ring.Length-1;i<ring.Length;j=i++)
            {
                Vector2 edge=ring[i]-ring[j];
                float t=edge.sqrMagnitude>0f ? Mathf.Clamp01(Vector2.Dot(p-ring[j],edge)/edge.sqrMagnitude):0f;
                nearestSquared=Mathf.Min(nearestSquared,(p-ring[j]-t*edge).sqrMagnitude);
            }
            float inside=Mathf.Sqrt(nearestSquared)-inset;
            if(inside<=0f)return 0f;
            float weight=region.featherMeters>0f ? Mathf.SmoothStep(0f,1f,inside/region.featherMeters):1f;
            return region.heightDeltaMeters*weight;
        }

        // 带单位的升降指令只描述这一项操作。其它文字留给原有地貌意图或编辑器提示。
        static readonly Regex Instruction=new Regex(
            @"^(?:把|将|让|在|the|this|selected|selection|area|圈内|选区内?|区域内?|这里|这块|整块|的|地面|地形|土地|地表|terrain|ground|\s)*(?<verb>抬高|升高|升起|抬升|上升|提高|降低|下挖|挖低|下沉|下降|raise|lift|lower|sink)(?:the|this|selected|selection|area|terrain|ground|by|圈内|选区|地面|地形|地表|\s)*(?<value>\d+(?:\.\d+)?|\.\d+|半)\s*(?<unit>厘米|公分|cm|米|metres?|meters?|m)\s*[。.!！]?\s*$",
            RegexOptions.IgnoreCase|RegexOptions.CultureInvariant);

        public static bool ReadIntent(string words,out float meters)
        {
            meters=0f;
            var hit=Instruction.Match(words);
            if(!hit.Success)return false;
            string number=hit.Groups["value"].Value;
            if(number=="半")meters=.5f;
            else if(!ReadMeters(number,out meters))return false;
            string unit=hit.Groups["unit"].Value.ToLowerInvariant();
            if(unit=="厘米" || unit=="公分" || unit=="cm")meters*=.01f;
            switch(hit.Groups["verb"].Value.ToLowerInvariant())
            {
                case "降低": case "下挖": case "挖低": case "下沉": case "下降": case "lower": case "sink":
                    meters=-meters;
                    break;
            }
            return true;
        }

        public static bool ReadMeters(string value,out float meters)
        {
            return float.TryParse(value,NumberStyles.Float,CultureInfo.InvariantCulture,out meters) &&
                !float.IsNaN(meters) && !float.IsInfinity(meters);
        }
    }
}
