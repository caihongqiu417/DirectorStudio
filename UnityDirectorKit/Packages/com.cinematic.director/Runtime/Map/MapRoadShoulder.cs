using System;
using System.Globalization;
using UnityEngine;

namespace CinematicDirector
{
    public sealed partial class MapWorkbench
    {
        float shownShoulder=-1f;
        string shoulderText;
        public float RoadShoulderMeters => MapSurfaceBoundary.Shoulder(Data);

        /// <summary>设置道路材质从路面过渡到周边地表的总宽度，单位为米。</summary>
        public void SetRoadShoulderMeters(float metres)
        {
            if(!(metres>=0f && metres<=4f))throw new ArgumentOutOfRangeException(nameof(metres),"路肩宽度为 0 至 4 米。");
            if(metres==RoadShoulderMeters)return;
            Remember();
            Data.roadShoulderMeters=metres;
            Data.hasRoadShoulder=true;
            stage.SetRoadShoulder(metres);
        }

        void DrawRoadShoulder()
        {
            float current=RoadShoulderMeters;
            if(shownShoulder!=current)
            {
                shownShoulder=current;
                shoulderText=current.ToString("0.##",CultureInfo.InvariantCulture);
            }
            GUILayout.BeginHorizontal();
            GUILayout.Label(new GUIContent("路肩软边 (米)","道路材质的渐变总宽度。0 为硬边，桥面尺寸与地形碰撞独立保存。"));
            shoulderText=GUILayout.TextField(shoulderText,GUILayout.Width(62));
            if(GUILayout.Button("应用",GUILayout.Width(50)))
            {
                if(float.TryParse(shoulderText,NumberStyles.Float,CultureInfo.InvariantCulture,out float width) && width>=0 && width<=4)
                {
                    SetRoadShoulderMeters(width);
                    status="路肩软边 "+width.ToString("0.##")+" 米。";
                }
                else status="请输入 0 至 4 米的路肩宽度。";
            }
            GUILayout.EndHorizontal();
        }
    }
}
